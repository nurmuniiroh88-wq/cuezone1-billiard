const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const mysql = require("mysql2/promise");

function loadEnv() {
  const p = path.join(__dirname, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([\w]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]])
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
  }
}
loadEnv();

const PORT = Number(process.env.PORT || 3000);
const MAX_BODY_BYTES = 1024 * 1024;

const pool = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "cuezone_billiard",
  ssl: {
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
  },
  waitForConnections: true,
  connectionLimit: 12,
  decimalNumbers: true,
  dateStrings: true,
});

const publicDir = path.join(__dirname, "public");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// Simple in-memory login rate limiter (max 10 failed attempts / 15 min per IP+email)
const loginAttempts = new Map();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILS = 10;

function getClientIp(req) {
  return String(
    req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown",
  )
    .split(",")[0]
    .trim();
}
function checkRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.firstAt > RATE_WINDOW_MS) return { blocked: false };
  if (entry.count >= RATE_MAX_FAILS) {
    const mins = Math.max(
      1,
      Math.ceil((RATE_WINDOW_MS - (now - entry.firstAt)) / 60000),
    );
    return { blocked: true, mins };
  }
  return { blocked: false };
}
function recordLoginFail(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.firstAt > RATE_WINDOW_MS) {
    loginAttempts.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}
function clearLoginFail(key) {
  loginAttempts.delete(key);
}

// Periodic cleanup for expired auth sessions & stale rate limit buckets
setInterval(
  () => {
    const now = Date.now();
    for (const [k, v] of loginAttempts.entries()) {
      if (now - v.firstAt > RATE_WINDOW_MS) loginAttempts.delete(k);
    }
    pool
      .query("DELETE FROM auth_sessions WHERE expires_at <= NOW()")
      .catch(() => {});
  },
  60 * 60 * 1000,
).unref();

// Helpers
function setSecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
}
function send(res, status, data) {
  setSecurityHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
function sendCsv(res, filename, content) {
  setSecurityHeaders(res);
  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  });
  res.end("\uFEFF" + content);
}
function csvCell(v) {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function cookie(req, name) {
  const s = req.headers.cookie || "";
  const item = s
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
function hashToken(t) {
  return crypto.createHash("sha256").update(t).digest("hex");
}
function hashPassword(p, salt) {
  return new Promise((resolve, reject) =>
    crypto.scrypt(p, salt, 64, (e, k) =>
      e ? reject(e) : resolve(k.toString("hex")),
    ),
  );
}
function safeEqualHex(a, b) {
  if (
    typeof a !== "string" ||
    typeof b !== "string" ||
    a.length !== b.length ||
    a.length === 0
  )
    return false;
  try {
    const ba = Buffer.from(a, "hex");
    const bb = Buffer.from(b, "hex");
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}
async function readBody(req) {
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const e = new Error("Ukuran data terlalu besar (maksimal 1 MB).");
      e.status = 413;
      throw e;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const e = new Error("Format JSON tidak valid.");
    e.status = 400;
    throw e;
  }
}
function verifyOrigin(req) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    return o.host === req.headers.host;
  } catch {
    return false;
  }
}
function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}
function code(prefix) {
  return (
    prefix +
    Date.now().toString().slice(-8) +
    crypto.randomBytes(2).toString("hex").toUpperCase()
  );
}
function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDaysLocal(dateStr, days) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}
function isValidDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return (
    dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  );
}
function isValidTime(s) {
  return (
    typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s)
  );
}
function normalizeTime(s) {
  if (!isValidTime(s)) return null;
  return s.length === 5 ? s + ":00" : s;
}
function timeToMinutes(s) {
  const parts = String(s || "")
    .split(":")
    .map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}
function parsePosInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function parseNonNegNum(v) {
  if (v === "" || v === null || v === undefined) return NaN;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
function cleanStr(v, maxLen = 255) {
  if (v === null || v === undefined) return "";
  return String(v).trim().slice(0, maxLen);
}
function moneyFmt(v) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(Number(v || 0));
}

async function currentUser(req) {
  const token = cookie(req, "cuezone_session");
  if (!token) return null;
  const [rows] = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.phone, u.status,
            c.id AS customer_id, c.address AS customer_address,
            e.id AS employee_id, e.employee_code, e.position
     FROM auth_sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN customers c ON c.user_id = u.id
     LEFT JOIN employees e ON e.user_id = u.id
     WHERE s.session_token_hash = ? AND s.expires_at > NOW() AND u.status = 'active'
     LIMIT 1`,
    [hashToken(token)],
  );
  return rows[0] || null;
}
function requireRole(user, roles) {
  if (!user) throw httpError(401, "Silakan login terlebih dahulu.");
  if (roles && !roles.includes(user.role))
    throw httpError(403, "Akses tidak diizinkan untuk role Anda.");
}
async function getSettingsMap(conn = pool) {
  const defaults = {
    business_name: "CueZone Billiard & Lounge",
    business_address: "Jl. Championship Boulevard No. 8, Jakarta",
    business_phone: "0812-8800-9900",
    business_hours: "10:00 - 02:00 WIB",
    currency: "IDR",
    minimum_play_minutes: "60",
    tax_percentage: "0",
    booking_enabled: "1",
    receipt_footer:
      "Terima kasih telah bermain di CueZone! Sampai jumpa kembali.",
    qris_merchant_name: "CUEZONE BILLIARD & LOUNGE",
    qris_nmid: "ID1026000889900",
    qris_city: "JAKARTA",
    bank_bca: "8830-4521-9901",
    bank_mandiri: "1240-0098-7712-3",
    bank_bni: "0982-3344-11",
    bank_account_name: "PT CueZone Billiard Indonesia",
  };
  try {
    const [rows] = await conn.query(
      "SELECT setting_key, setting_value FROM settings",
    );
    for (const r of rows) defaults[r.setting_key] = r.setting_value ?? "";
  } catch {
    /* fallback to defaults */
  }
  return defaults;
}
async function getEmployeeId(conn, userId) {
  const [[row]] = await conn.query(
    "SELECT id FROM employees WHERE user_id = ? LIMIT 1",
    [userId],
  );
  return row ? row.id : null;
}
async function getCustomerIdByUser(conn, userId) {
  const [[row]] = await conn.query(
    "SELECT id FROM customers WHERE user_id = ? LIMIT 1",
    [userId],
  );
  return row ? row.id : null;
}

const VALID_PAY_METHODS = ["cash", "transfer", "qris", "debit", "credit"];
const ALLOWED_SETTINGS = new Set([
  "business_name",
  "business_address",
  "business_phone",
  "business_hours",
  "currency",
  "minimum_play_minutes",
  "tax_percentage",
  "booking_enabled",
  "receipt_footer",
  "qris_merchant_name",
  "qris_nmid",
  "qris_city",
  "bank_bca",
  "bank_mandiri",
  "bank_bni",
  "bank_account_name",
]);

function cleanImageUrl(v) {
  const s = cleanStr(v, 255);
  if (!s) return null;
  if (s.startsWith("/images/") || /^https?:\/\//i.test(s)) return s;
  return null;
}

async function loadTransactionDetail(conn, txId) {
  const [[tx]] = await conn.query(
    `SELECT tr.*, u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
            eu.name AS staff_name, ps.session_code, ps.start_time AS session_start, ps.end_time AS session_end,
            ps.duration_minutes, ps.hourly_rate, t.table_name, t.table_code, tb.booking_code
     FROM transactions tr
     LEFT JOIN customers c ON c.id = tr.customer_id
     LEFT JOIN users u ON u.id = c.user_id
     LEFT JOIN employees e ON e.id = tr.staff_id
     LEFT JOIN users eu ON eu.id = e.user_id
     LEFT JOIN play_sessions ps ON ps.id = tr.session_id
     LEFT JOIN billiard_tables t ON t.id = ps.table_id
     LEFT JOIN table_bookings tb ON tb.id = tr.booking_id
     WHERE tr.id = ? LIMIT 1`,
    [txId],
  );
  if (!tx) return null;
  const [details] = await conn.query(
    "SELECT * FROM transaction_details WHERE transaction_id = ? ORDER BY id",
    [txId],
  );
  const [payments] = await conn.query(
    `SELECT p.*, eu.name AS received_by_name
     FROM payments p
     LEFT JOIN employees e ON e.id = p.received_by
     LEFT JOIN users eu ON eu.id = e.user_id
     WHERE p.transaction_id = ? ORDER BY p.payment_date DESC, p.id DESC`,
    [txId],
  );
  const paidAmount = payments
    .filter((p) => p.payment_status === "success")
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const settings = await getSettingsMap(conn);
  return {
    ...tx,
    paid_amount: paidAmount,
    remaining_amount: Math.max(0, Number(tx.total_amount || 0) - paidAmount),
    details,
    payments,
    business: {
      name: settings.business_name,
      address: settings.business_address,
      phone: settings.business_phone,
      hours: settings.business_hours,
      footer: settings.receipt_footer,
    },
  };
}

async function computeSessionSnapshot(conn, sessionId, applyMinimum = true) {
  const [[s]] = await conn.query(
    `SELECT s.*, t.table_name, t.table_code, t.table_type,
            u.name AS customer_name, u.phone AS customer_phone,
            tb.booking_code, tb.start_time AS booking_start, tb.end_time AS booking_end,
            GREATEST(1, TIMESTAMPDIFF(SECOND, s.start_time, COALESCE(s.end_time, NOW()))) AS elapsed_seconds
     FROM play_sessions s
     JOIN billiard_tables t ON t.id = s.table_id
     LEFT JOIN customers c ON c.id = s.customer_id
     LEFT JOIN users u ON u.id = c.user_id
     LEFT JOIN table_bookings tb ON tb.id = s.booking_id
     WHERE s.id = ? LIMIT 1`,
    [sessionId],
  );
  if (!s) return null;
  const settings = await getSettingsMap(conn);
  const minMinutes = Math.max(0, Number(settings.minimum_play_minutes || 60));
  const actualMinutes = Math.max(
    1,
    Math.ceil(Number(s.elapsed_seconds || 60) / 60),
  );
  const billedMinutes =
    s.status === "completed"
      ? Number(s.duration_minutes || actualMinutes)
      : applyMinimum
        ? Math.max(minMinutes, actualMinutes)
        : actualMinutes;
  const tableCost =
    s.status === "completed"
      ? Number(s.table_cost || 0)
      : Math.round((billedMinutes / 60) * Number(s.hourly_rate || 0));

  const [foodOrders] = await conn.query(
    `SELECT fo.* FROM food_orders fo
     WHERE fo.session_id = ? AND fo.status != 'cancelled'
     ORDER BY fo.id`,
    [sessionId],
  );
  let foodItems = [];
  if (foodOrders.length) {
    const ids = foodOrders.map((f) => f.id);
    const [dRows] = await conn.query(
      `SELECT d.*, m.menu_name, fo.order_code, fo.status AS order_status
       FROM food_order_details d
       JOIN menus m ON m.id = d.menu_id
       JOIN food_orders fo ON fo.id = d.food_order_id
       WHERE d.food_order_id IN (?)
       ORDER BY d.id`,
      [ids],
    );
    foodItems = dRows;
  }
  const foodTotal = foodOrders.reduce(
    (sum, f) => sum + Number(f.total_amount || 0),
    0,
  );
  const taxPct = Math.max(
    0,
    Math.min(100, Number(settings.tax_percentage || 0)),
  );
  const subtotal = tableCost + foodTotal;
  const tax = Math.round((subtotal * taxPct) / 100);
  return {
    ...s,
    actual_minutes: actualMinutes,
    minimum_play_minutes: minMinutes,
    billed_minutes: billedMinutes,
    estimated_table_cost: tableCost,
    food_orders: foodOrders,
    food_items: foodItems,
    food_total: foodTotal,
    tax_percentage: taxPct,
    estimated_subtotal: subtotal,
    estimated_tax: tax,
    estimated_total: subtotal + tax,
  };
}

async function processCheckout(conn, user, b) {
  const empId = await getEmployeeId(conn, user.id);
  const settings = await getSettingsMap(conn);
  const minMinutes = Math.max(0, Number(settings.minimum_play_minutes || 60));
  const taxPct = Math.max(
    0,
    Math.min(100, Number(settings.tax_percentage || 0)),
  );

  let session = null;
  let customerId = b.customer_id ? parsePosInt(b.customer_id) : null;
  let bookingId = null;
  let tableId = b.table_id ? parsePosInt(b.table_id) : null;
  const detailLines = [];
  let foodTotalFromSession = 0;

  // 1. Optional active session checkout
  if (b.session_id) {
    const sid = parsePosInt(b.session_id);
    if (!sid) throw httpError(400, "ID sesi tidak valid.");
    const [[s]] = await conn.query(
      `SELECT s.*, t.table_name, t.table_code,
              GREATEST(1, TIMESTAMPDIFF(SECOND, s.start_time, NOW())) AS elapsed_seconds
       FROM play_sessions s
       JOIN billiard_tables t ON t.id = s.table_id
       WHERE s.id = ? FOR UPDATE`,
      [sid],
    );
    if (!s) throw httpError(404, "Sesi tidak ditemukan.");
    if (s.status !== "ongoing")
      throw httpError(409, "Sesi ini sudah selesai atau dibatalkan.");
    session = s;
    tableId = s.table_id;
    bookingId = s.booking_id || null;
    if (!customerId && s.customer_id) customerId = s.customer_id;

    const actualMinutes = Math.max(
      1,
      Math.ceil(Number(s.elapsed_seconds || 60) / 60),
    );
    const applyMin = b.apply_minimum !== false;
    const billedMinutes = applyMin
      ? Math.max(minMinutes, actualMinutes)
      : actualMinutes;
    const tableCost = Math.round(
      (billedMinutes / 60) * Number(s.hourly_rate || 0),
    );

    await conn.query(
      `UPDATE play_sessions SET end_time = NOW(), duration_minutes = ?, table_cost = ?, status = 'completed', notes = COALESCE(?, notes) WHERE id = ?`,
      [billedMinutes, tableCost, cleanStr(b.notes, 500) || null, sid],
    );
    await conn.query(
      "UPDATE billiard_tables SET status = 'available' WHERE id = ?",
      [s.table_id],
    );
    if (bookingId) {
      await conn.query(
        "UPDATE table_bookings SET status = 'completed' WHERE id = ?",
        [bookingId],
      );
    }
    const labelMin =
      billedMinutes > actualMinutes
        ? `${billedMinutes} mnt (min. ${actualMinutes} mnt aktual)`
        : `${billedMinutes} mnt`;
    detailLines.push({
      item_type: "table_rental",
      item_id: s.table_id,
      item_name: `Sewa ${s.table_name} (${labelMin})`,
      quantity: 1,
      price: tableCost,
      subtotal: tableCost,
    });

    // Bundle all non-cancelled food orders linked to this session
    const [fOrders] = await conn.query(
      "SELECT id FROM food_orders WHERE session_id = ? AND status != 'cancelled' FOR UPDATE",
      [sid],
    );
    if (fOrders.length) {
      const fIds = fOrders.map((x) => x.id);
      const [fDetails] = await conn.query(
        `SELECT d.menu_id, m.menu_name, d.quantity, d.price, d.subtotal
         FROM food_order_details d
         JOIN menus m ON m.id = d.menu_id
         WHERE d.food_order_id IN (?)`,
        [fIds],
      );
      for (const fd of fDetails) {
        foodTotalFromSession += Number(fd.subtotal || 0);
        detailLines.push({
          item_type: "food",
          item_id: fd.menu_id,
          item_name: fd.menu_name,
          quantity: Number(fd.quantity),
          price: Number(fd.price),
          subtotal: Number(fd.subtotal),
        });
      }
      await conn.query(
        "UPDATE food_orders SET status = 'completed' WHERE id IN (?)",
        [fIds],
      );
      await conn.query(
        "UPDATE delivery_logs SET delivery_status = 'delivered', delivery_time = COALESCE(delivery_time, NOW()), staff_id = COALESCE(staff_id, ?) WHERE food_order_id IN (?)",
        [empId, fIds],
      );
    }
  }

  // 2. Optional extra items (products & food/menus added directly at POS/checkout)
  const extraItems = Array.isArray(b.items) ? b.items : [];
  const productItems = [];
  const foodItems = [];

  for (const raw of extraItems) {
    const qty = parsePosInt(raw.quantity);
    const id = parsePosInt(raw.id);
    if (!qty || !id || !["product", "food"].includes(raw.type)) {
      throw httpError(400, "Format item belanja tidak valid.");
    }
    if (raw.type === "product") {
      const [[p]] = await conn.query(
        "SELECT id, product_name, price, stock FROM products WHERE id = ? AND status = 'active' FOR UPDATE",
        [id],
      );
      if (!p) throw httpError(400, "Produk tidak ditemukan atau nonaktif.");
      if (p.stock < qty)
        throw httpError(
          400,
          `Stok produk "${p.product_name}" tidak cukup (sisa ${p.stock}).`,
        );
      productItems.push({ p, qty });
    } else {
      const [[m]] = await conn.query(
        "SELECT id, menu_name, price, stock FROM menus WHERE id = ? AND status = 'available' FOR UPDATE",
        [id],
      );
      if (!m) throw httpError(400, "Menu tidak ditemukan atau tidak tersedia.");
      if (m.stock < qty)
        throw httpError(
          400,
          `Stok menu "${m.menu_name}" tidak cukup (sisa ${m.stock}).`,
        );
      foodItems.push({ m, qty });
    }
  }

  if (productItems.length) {
    const pTotal = productItems.reduce(
      (s, x) => s + Number(x.p.price) * x.qty,
      0,
    );
    let pOrderId = null;
    try {
      const [poRes] = await conn.query(
        "INSERT INTO product_orders(order_code, customer_id, total_amount, status, notes) VALUES(?, ?, ?, 'completed', ?)",
        [
          code("PO"),
          customerId,
          pTotal,
          cleanStr(b.notes, 255) || "Penjualan POS",
        ],
      );
      pOrderId = poRes.insertId;
    } catch (e) {
      if (e.code === "ER_BAD_NULL_ERROR") {
        throw httpError(
          400,
          "Pilih pelanggan terlebih dahulu, atau jalankan database/migrate_upgrade.sql agar penjualan produk walk-in tanpa akun didukung.",
        );
      }
      throw e;
    }
    for (const x of productItems) {
      const sub = Number(x.p.price) * x.qty;
      await conn.query(
        "INSERT INTO product_order_details(order_id, product_id, quantity, price, subtotal) VALUES(?, ?, ?, ?, ?)",
        [pOrderId, x.p.id, x.qty, x.p.price, sub],
      );
      const after = x.p.stock - x.qty;
      await conn.query("UPDATE products SET stock = ? WHERE id = ?", [
        after,
        x.p.id,
      ]);
      await conn.query(
        "INSERT INTO inventory_logs(product_id, staff_id, movement_type, quantity, stock_before, stock_after, description) VALUES(?, ?, 'out', ?, ?, ?, ?)",
        [x.p.id, empId, x.qty, x.p.stock, after, "Penjualan Kasir POS"],
      );
      detailLines.push({
        item_type: "product",
        item_id: x.p.id,
        item_name: x.p.product_name,
        quantity: x.qty,
        price: Number(x.p.price),
        subtotal: sub,
      });
    }
  }

  if (foodItems.length) {
    // Ensure a table_id exists when recording food_orders (schema requires NOT NULL)
    let fTableId = tableId;
    if (!fTableId) {
      const [[firstTbl]] = await conn.query(
        "SELECT id FROM billiard_tables ORDER BY id LIMIT 1",
      );
      fTableId = firstTbl ? firstTbl.id : null;
    }
    if (fTableId) {
      const fTotal = foodItems.reduce(
        (s, x) => s + Number(x.m.price) * x.qty,
        0,
      );
      const [foRes] = await conn.query(
        "INSERT INTO food_orders(order_code, customer_id, session_id, table_id, staff_id, total_amount, status, notes) VALUES(?, ?, ?, ?, ?, ?, 'completed', ?)",
        [
          code("FOOD"),
          customerId,
          session ? session.id : null,
          fTableId,
          empId,
          fTotal,
          cleanStr(b.notes, 255) || "Penjualan Kasir POS",
        ],
      );
      for (const x of foodItems) {
        const sub = Number(x.m.price) * x.qty;
        await conn.query(
          "INSERT INTO food_order_details(food_order_id, menu_id, quantity, price, subtotal) VALUES(?, ?, ?, ?, ?)",
          [foRes.insertId, x.m.id, x.qty, x.m.price, sub],
        );
        await conn.query("UPDATE menus SET stock = stock - ? WHERE id = ?", [
          x.qty,
          x.m.id,
        ]);
        detailLines.push({
          item_type: "food",
          item_id: x.m.id,
          item_name: x.m.menu_name,
          quantity: x.qty,
          price: Number(x.m.price),
          subtotal: sub,
        });
      }
      await conn.query(
        "INSERT INTO delivery_logs(food_order_id, staff_id, delivery_status, delivery_time, notes) VALUES(?, ?, 'delivered', NOW(), 'Diserahkan langsung di kasir')",
        [foRes.insertId, empId],
      );
    } else {
      for (const x of foodItems) {
        const sub = Number(x.m.price) * x.qty;
        await conn.query("UPDATE menus SET stock = stock - ? WHERE id = ?", [
          x.qty,
          x.m.id,
        ]);
        detailLines.push({
          item_type: "food",
          item_id: x.m.id,
          item_name: x.m.menu_name,
          quantity: x.qty,
          price: Number(x.m.price),
          subtotal: sub,
        });
      }
    }
  }

  if (!detailLines.length) {
    throw httpError(
      400,
      "Pilih sesi meja atau minimal satu produk/menu untuk ditagih.",
    );
  }

  const subtotal = detailLines.reduce((s, l) => s + Number(l.subtotal), 0);
  const rawDiscount = parseNonNegNum(b.discount ?? 0);
  const discount = Number.isFinite(rawDiscount)
    ? Math.min(subtotal, Math.round(rawDiscount))
    : 0;
  const taxable = Math.max(0, subtotal - discount);
  const tax = Math.round((taxable * taxPct) / 100);
  const totalAmount = taxable + tax;

  const [txRes] = await conn.query(
    `INSERT INTO transactions(transaction_code, customer_id, session_id, booking_id, staff_id, subtotal, discount, tax, total_amount, payment_status, notes)
     VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'unpaid', ?)`,
    [
      code("TRX"),
      customerId,
      session ? session.id : null,
      bookingId,
      empId,
      subtotal,
      discount,
      tax,
      totalAmount,
      cleanStr(b.notes, 500) || null,
    ],
  );
  const txId = txRes.insertId;

  for (const l of detailLines) {
    await conn.query(
      "INSERT INTO transaction_details(transaction_id, item_type, item_id, item_name, quantity, price, subtotal) VALUES(?, ?, ?, ?, ?, ?, ?)",
      [
        txId,
        l.item_type,
        l.item_id,
        l.item_name,
        l.quantity,
        l.price,
        l.subtotal,
      ],
    );
  }

  let receivedAmount = 0;
  let changeAmount = 0;
  let paymentStatus = "unpaid";

  if (b.payment && b.payment.method) {
    const method = String(b.payment.method).toLowerCase();
    if (!VALID_PAY_METHODS.includes(method))
      throw httpError(400, "Metode pembayaran tidak valid.");
    const rawPaid = parseNonNegNum(b.payment.amount);
    if (Number.isFinite(rawPaid) && rawPaid > 0) {
      receivedAmount = rawPaid;
      const recordedAmount = Math.min(rawPaid, totalAmount);
      changeAmount = Math.max(0, rawPaid - totalAmount);
      const payNote =
        changeAmount > 0
          ? `Diterima ${moneyFmt(rawPaid)}, kembalian ${moneyFmt(changeAmount)}`
          : null;
      await conn.query(
        `INSERT INTO payments(transaction_id, payment_code, amount, payment_method, payment_status, reference_number, received_by, notes)
         VALUES(?, ?, ?, ?, 'success', ?, ?, ?)`,
        [
          txId,
          code("PAY"),
          recordedAmount,
          method,
          cleanStr(b.payment.reference_number, 100) || null,
          empId,
          payNote,
        ],
      );
      paymentStatus = recordedAmount >= totalAmount ? "paid" : "partial";
      await conn.query(
        "UPDATE transactions SET payment_status = ? WHERE id = ?",
        [paymentStatus, txId],
      );
    }
  } else if (totalAmount === 0) {
    paymentStatus = "paid";
    await conn.query(
      "UPDATE transactions SET payment_status = 'paid' WHERE id = ?",
      [txId],
    );
  }

  const detail = await loadTransactionDetail(conn, txId);
  return {
    ok: true,
    id: txId,
    transaction_code: detail.transaction_code,
    payment_status: paymentStatus,
    received_amount: receivedAmount,
    change_amount: changeAmount,
    food_total_from_session: foodTotalFromSession,
    transaction: detail,
  };
}

// Route Handler
async function api(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  if (!verifyOrigin(req)) {
    return send(res, 403, { error: "Origin permintaan tidak valid." });
  }

  try {
    // Public endpoints
    if (method === "GET" && p === "/api/health") {
      await pool.query("SELECT 1");
      return send(res, 200, {
        ok: true,
        message: "CueZone server dan database terhubung.",
      });
    }
    if (method === "GET" && p === "/api/public/settings") {
      const s = await getSettingsMap();
      return send(res, 200, {
        business_name: s.business_name,
        business_address: s.business_address,
        business_phone: s.business_phone,
        business_hours: s.business_hours,
        booking_enabled: s.booking_enabled === "1",
      });
    }
    if (method === "POST" && p === "/api/auth/register") {
      const b = await readBody(req);
      const name = cleanStr(b.name, 100);
      const email = cleanStr(b.email, 100).toLowerCase();
      const phone = cleanStr(b.phone, 20) || null;
      const address = cleanStr(b.address, 500) || null;
      const password = String(b.password || "");
      if (!name || !email || !email.includes("@") || password.length < 6) {
        return send(res, 400, {
          error:
            "Nama, email valid, dan password minimal 6 karakter wajib diisi.",
        });
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const salt = crypto.randomBytes(16).toString("hex");
        const pass = await hashPassword(password, salt);
        const [r] = await conn.query(
          "INSERT INTO users(name,email,password,role,phone,status) VALUES(?,?,?,'customer',?,'active')",
          [name, email, salt + ":" + pass, phone],
        );
        await conn.query("INSERT INTO customers(user_id,address) VALUES(?,?)", [
          r.insertId,
          address,
        ]);
        await conn.commit();
        return send(res, 201, {
          ok: true,
          message: "Pendaftaran berhasil! Silakan login dengan akun Anda.",
        });
      } catch (e) {
        await conn.rollback();
        return send(res, 400, {
          error:
            e.code === "ER_DUP_ENTRY" ? "Email sudah terdaftar." : e.message,
        });
      } finally {
        conn.release();
      }
    }
    if (method === "POST" && p === "/api/auth/login") {
      const b = await readBody(req);
      const email = cleanStr(b.email, 100).toLowerCase();
      const password = String(b.password || "");
      const rlKey = `${getClientIp(req)}|${email}`;
      const rl = checkRateLimit(rlKey);
      if (rl.blocked) {
        return send(res, 429, {
          error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${rl.mins} menit.`,
        });
      }
      const [rows] = await pool.query(
        "SELECT id, name, email, role, password, phone FROM users WHERE email = ? AND status = 'active' LIMIT 1",
        [email],
      );
      if (!rows.length || !rows[0].password.includes(":")) {
        recordLoginFail(rlKey);
        return send(res, 401, { error: "Email atau password salah." });
      }
      const [salt, stored] = rows[0].password.split(":");
      const candidate = await hashPassword(password, salt);
      if (!safeEqualHex(candidate, stored)) {
        recordLoginFail(rlKey);
        return send(res, 401, { error: "Email atau password salah." });
      }
      clearLoginFail(rlKey);
      const token = crypto.randomBytes(32).toString("hex");
      const days = Math.max(1, Number(process.env.SESSION_DAYS || 7));
      const sessionId = (
        BigInt(Date.now()) * 1000000n +
        BigInt(crypto.randomInt(0, 1000000))
      ).toString();

      await pool.query(
        "INSERT INTO auth_sessions(id,user_id,session_token_hash,expires_at) VALUES(?,?,?,DATE_ADD(NOW(),INTERVAL ? DAY))",
        [sessionId, rows[0].id, hashToken(token), days],
      );
      const secureFlag = process.env.COOKIE_SECURE === "1" ? "; Secure" : "";
      res.setHeader(
        "Set-Cookie",
        `cuezone_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${days * 86400}${secureFlag}`,
      );
      return send(res, 200, {
        ok: true,
        user: {
          id: rows[0].id,
          name: rows[0].name,
          email: rows[0].email,
          role: rows[0].role,
          phone: rows[0].phone,
        },
      });
    }
    if (method === "POST" && p === "/api/auth/logout") {
      const t = cookie(req, "cuezone_session");
      if (t)
        await pool.query(
          "DELETE FROM auth_sessions WHERE session_token_hash = ?",
          [hashToken(t)],
        );
      res.setHeader(
        "Set-Cookie",
        "cuezone_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
      );
      return send(res, 200, { ok: true });
    }
    if (method === "GET" && p === "/api/auth/me") {
      const u = await currentUser(req);
      if (!u) return send(res, 401, { error: "Belum login." });
      const s = await getSettingsMap();
      return send(res, 200, {
        user: u,
        settings: {
          business_name: s.business_name,
          business_address: s.business_address,
          business_phone: s.business_phone,
          business_hours: s.business_hours,
          currency: s.currency,
          minimum_play_minutes: Number(s.minimum_play_minutes || 60),
          tax_percentage: Number(s.tax_percentage || 0),
          booking_enabled: s.booking_enabled === "1",
          receipt_footer: s.receipt_footer,
          qris_merchant_name: s.qris_merchant_name,
          qris_nmid: s.qris_nmid,
          qris_city: s.qris_city,
          bank_bca: s.bank_bca,
          bank_mandiri: s.bank_mandiri,
          bank_bni: s.bank_bni,
          bank_account_name: s.bank_account_name,
        },
      });
    }

    // Authenticated area
    const user = await currentUser(req);
    requireRole(user, ["admin", "staff", "customer"]);

    // Profile
    if (method === "PATCH" && p === "/api/profile") {
      const b = await readBody(req);
      const name = cleanStr(b.name, 100);
      const phone = cleanStr(b.phone, 20) || null;
      const address = cleanStr(b.address, 500) || null;
      if (!name) throw httpError(400, "Nama wajib diisi.");
      await pool.query("UPDATE users SET name = ?, phone = ? WHERE id = ?", [
        name,
        phone,
        user.id,
      ]);
      if (user.role === "customer") {
        await pool.query("UPDATE customers SET address = ? WHERE user_id = ?", [
          address,
          user.id,
        ]);
      }
      const updated = await currentUser(req);
      return send(res, 200, {
        ok: true,
        user: updated,
        message: "Profil berhasil diperbarui.",
      });
    }
    if (method === "PATCH" && p === "/api/profile/password") {
      const b = await readBody(req);
      const currentPw = String(b.current_password || "");
      const newPw = String(b.new_password || "");
      if (newPw.length < 6)
        throw httpError(400, "Password baru minimal 6 karakter.");
      const [[row]] = await pool.query(
        "SELECT password FROM users WHERE id = ?",
        [user.id],
      );
      const [salt, stored] = (row?.password || ":").split(":");
      const cand = await hashPassword(currentPw, salt);
      if (!safeEqualHex(cand, stored))
        throw httpError(400, "Password saat ini salah.");
      const newSalt = crypto.randomBytes(16).toString("hex");
      const newHash = await hashPassword(newPw, newSalt);
      await pool.query("UPDATE users SET password = ? WHERE id = ?", [
        newSalt + ":" + newHash,
        user.id,
      ]);
      return send(res, 200, {
        ok: true,
        message: "Password berhasil diganti.",
      });
    }

    // Dashboard
    if (method === "GET" && p === "/api/dashboard") {
      if (user.role === "customer") {
        const cid = user.customer_id || 0;
        const [[bookings]] = await pool.query(
          "SELECT COUNT(*) total, SUM(status IN ('pending','confirmed','ongoing')) active FROM table_bookings WHERE customer_id = ?",
          [cid],
        );
        const [[foodOrders]] = await pool.query(
          "SELECT COUNT(*) total FROM food_orders WHERE customer_id = ?",
          [cid],
        );
        const [[prodOrders]] = await pool.query(
          "SELECT COUNT(*) total FROM product_orders WHERE customer_id = ?",
          [cid],
        );
        const [[tx]] = await pool.query(
          "SELECT COALESCE(SUM(total_amount),0) total FROM transactions WHERE customer_id = ? AND payment_status IN ('paid','partial')",
          [cid],
        );
        const [[tbl]] = await pool.query(
          "SELECT COUNT(*) total, SUM(status='available') available FROM billiard_tables",
        );
        const [upcoming] = await pool.query(
          `SELECT b.*, t.table_name, t.table_code, t.table_type
           FROM table_bookings b JOIN billiard_tables t ON t.id = b.table_id
           WHERE b.customer_id = ? AND b.status IN ('pending','confirmed','ongoing')
           ORDER BY b.booking_date ASC, b.start_time ASC LIMIT 5`,
          [cid],
        );
        const [recentTx] = await pool.query(
          `SELECT id, transaction_code, transaction_date, total_amount, payment_status
           FROM transactions WHERE customer_id = ? ORDER BY transaction_date DESC LIMIT 5`,
          [cid],
        );
        return send(res, 200, {
          role: user.role,
          stats: {
            bookings: bookings.total || 0,
            activeBookings: bookings.active || 0,
            orders: foodOrders.total || 0,
            productOrders: prodOrders.total || 0,
            spending: Number(tx.total || 0),
            availableTables: tbl.available || 0,
            totalTables: tbl.total || 0,
          },
          upcomingBookings: upcoming,
          recentTransactions: recentTx,
        });
      }

      const [[tables]] = await pool.query(
        "SELECT COUNT(*) total, SUM(status='available') available, SUM(status='occupied') occupied, SUM(status='maintenance') maintenance FROM billiard_tables",
      );
      const [[sales]] = await pool.query(
        "SELECT COALESCE(SUM(amount),0) total, COUNT(*) payments FROM payments WHERE payment_status='success' AND DATE(payment_date)=CURDATE()",
      );
      const [[monthSales]] = await pool.query(
        "SELECT COALESCE(SUM(amount),0) total FROM payments WHERE payment_status='success' AND YEAR(payment_date)=YEAR(CURDATE()) AND MONTH(payment_date)=MONTH(CURDATE())",
      );
      const [[sessions]] = await pool.query(
        "SELECT COUNT(*) total FROM play_sessions WHERE status='ongoing'",
      );
      const [[pendingBkg]] = await pool.query(
        "SELECT COUNT(*) total FROM table_bookings WHERE status='pending'",
      );
      const [[pendingFood]] = await pool.query(
        "SELECT COUNT(*) total FROM food_orders WHERE status IN ('pending','preparing','delivering')",
      );
      const [[lowStock]] = await pool.query(
        "SELECT COUNT(*) total FROM products WHERE status='active' AND stock <= minimum_stock",
      );
      const [[unpaidTx]] = await pool.query(
        "SELECT COUNT(*) total, COALESCE(SUM(total_amount),0) amount FROM transactions WHERE payment_status IN ('unpaid','partial')",
      );

      const today = todayLocal();
      const weekAgo = addDaysLocal(today, -6);
      const [dailyRaw] = await pool.query(
        `SELECT DATE(payment_date) AS day, COALESCE(SUM(amount),0) AS revenue, COUNT(*) AS count
         FROM payments WHERE payment_status='success' AND DATE(payment_date) BETWEEN ? AND ?
         GROUP BY DATE(payment_date) ORDER BY day`,
        [weekAgo, today],
      );
      const dailyMap = new Map(dailyRaw.map((r) => [r.day, r]));
      const daily7 = [];
      for (let i = 0; i < 7; i++) {
        const d = addDaysLocal(weekAgo, i);
        const found = dailyMap.get(d);
        daily7.push({
          day: d,
          revenue: Number(found?.revenue || 0),
          count: Number(found?.count || 0),
        });
      }

      const [activeTableList] = await pool.query(
        `SELECT t.*, COALESCE(r.price_per_hour, 0) AS price_per_hour,
                s.id AS session_id, s.session_code, s.start_time AS session_start, s.hourly_rate,
                u.name AS customer_name,
                GREATEST(0, TIMESTAMPDIFF(SECOND, s.start_time, NOW())) AS elapsed_seconds
         FROM billiard_tables t
         LEFT JOIN table_rates r ON r.table_id = t.id AND r.is_active = 1
         LEFT JOIN play_sessions s ON s.table_id = t.id AND s.status = 'ongoing'
         LEFT JOIN customers c ON c.id = s.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         ORDER BY t.id`,
      );
      const [pendingBookingsList] = await pool.query(
        `SELECT b.id, b.booking_code, b.booking_date, b.start_time, b.end_time, b.total_price, b.status,
                t.table_name, u.name AS customer_name
         FROM table_bookings b
         JOIN billiard_tables t ON t.id = b.table_id
         JOIN customers c ON c.id = b.customer_id
         JOIN users u ON u.id = c.user_id
         WHERE b.status IN ('pending','confirmed')
         ORDER BY b.status = 'pending' DESC, b.booking_date ASC, b.start_time ASC LIMIT 5`,
      );
      const [activeFoodList] = await pool.query(
        `SELECT f.id, f.order_code, f.status, f.total_amount, f.order_date, t.table_name, u.name AS customer_name
         FROM food_orders f
         JOIN billiard_tables t ON t.id = f.table_id
         LEFT JOIN customers c ON c.id = f.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         WHERE f.status IN ('pending','preparing','delivering')
         ORDER BY f.id DESC LIMIT 5`,
      );
      const [recentTx] = await pool.query(
        `SELECT tr.id, tr.transaction_code, tr.transaction_date, tr.total_amount, tr.payment_status, u.name AS customer_name
         FROM transactions tr
         LEFT JOIN customers c ON c.id = tr.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         ORDER BY tr.transaction_date DESC, tr.id DESC LIMIT 6`,
      );

      return send(res, 200, {
        role: user.role,
        stats: {
          tables: tables.total || 0,
          available: tables.available || 0,
          occupied: tables.occupied || 0,
          maintenance: tables.maintenance || 0,
          todaySales: Number(sales.total || 0),
          todayPayments: sales.payments || 0,
          monthSales: Number(monthSales.total || 0),
          activeSessions: sessions.total || 0,
          pendingBookings: pendingBkg.total || 0,
          pendingFood: pendingFood.total || 0,
          lowStock: lowStock.total || 0,
          unpaidCount: unpaidTx.total || 0,
          unpaidAmount: Number(unpaidTx.amount || 0),
        },
        daily7,
        tables: activeTableList,
        pendingBookingsList,
        activeFoodList,
        recentTransactions: recentTx,
      });
    }

    // Customers lookup
    if (method === "GET" && p === "/api/customers") {
      requireRole(user, ["admin", "staff"]);
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT c.id, c.user_id, c.address, u.name, u.email, u.phone, u.status, u.created_at
                 FROM customers c JOIN users u ON u.id = c.user_id WHERE u.status = 'active'`;
      const args = [];
      if (q) {
        sql += " AND (u.name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)";
        args.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY u.name ASC LIMIT 100";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/customers") {
      requireRole(user, ["admin", "staff"]);
      const b = await readBody(req);
      const name = cleanStr(b.name, 100);
      const phone = cleanStr(b.phone, 20) || null;
      const email =
        cleanStr(b.email, 100).toLowerCase() ||
        `member_${Date.now()}_${crypto.randomBytes(2).toString("hex")}@cuezone.local`;
      const address = cleanStr(b.address, 500) || null;
      if (!name) throw httpError(400, "Nama pelanggan wajib diisi.");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const salt = crypto.randomBytes(16).toString("hex");
        const pass = await hashPassword(
          crypto.randomBytes(12).toString("hex"),
          salt,
        );
        const [uRes] = await conn.query(
          "INSERT INTO users(name,email,password,role,phone,status) VALUES(?,?,?,'customer',?,'active')",
          [name, email, salt + ":" + pass, phone],
        );
        const [cRes] = await conn.query(
          "INSERT INTO customers(user_id,address) VALUES(?,?)",
          [uRes.insertId, address],
        );
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: cRes.insertId,
          user_id: uRes.insertId,
          name,
          email,
          phone,
        });
      } catch (e) {
        await conn.rollback();
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY"
            ? "Email pelanggan sudah digunakan."
            : e.message,
        );
      } finally {
        conn.release();
      }
    }

    // Tables & Rates
    if (method === "GET" && p === "/api/tables") {
      const [rows] = await pool.query(
        `SELECT t.*,
                COALESCE(r.price_per_hour, 0) AS price_per_hour,
                r.rate_name, r.start_time AS rate_start, r.end_time AS rate_end,
                s.id AS session_id, s.session_code, s.start_time AS session_start,
                s.hourly_rate AS session_rate, s.customer_id AS session_customer_id,
                u.name AS session_customer_name,
                GREATEST(0, TIMESTAMPDIFF(SECOND, s.start_time, NOW())) AS elapsed_seconds,
                (SELECT COALESCE(SUM(fo.total_amount),0) FROM food_orders fo WHERE fo.session_id = s.id AND fo.status != 'cancelled') AS session_food_total
         FROM billiard_tables t
         LEFT JOIN table_rates r ON r.table_id = t.id AND r.is_active = 1
         LEFT JOIN play_sessions s ON s.table_id = t.id AND s.status = 'ongoing'
         LEFT JOIN customers c ON c.id = s.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         ORDER BY t.id`,
      );
      // Hide private customer identity on occupied tables from other customers
      const data = rows.map((r) => {
        if (user.role === "customer") {
          return {
            id: r.id,
            table_code: r.table_code,
            table_name: r.table_name,
            table_type: r.table_type,
            capacity: r.capacity,
            status: r.status,
            description: r.description,
            price_per_hour: r.price_per_hour,
            rate_name: r.rate_name,
          };
        }
        return r;
      });
      return send(res, 200, { data });
    }
    if (method === "POST" && p === "/api/tables") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const tableCode = cleanStr(b.table_code, 20).toUpperCase();
      const tableName = cleanStr(b.table_name, 100);
      const tableType = cleanStr(b.table_type, 50) || "Standard";
      const capacity = parsePosInt(b.capacity) || 4;
      const description = cleanStr(b.description, 500) || null;
      const pricePerHour = parseNonNegNum(b.price_per_hour);
      const rateName = cleanStr(b.rate_name, 100) || `Tarif ${tableType}`;
      if (!tableCode || !tableName || !Number.isFinite(pricePerHour)) {
        throw httpError(
          400,
          "Kode meja, nama meja, dan tarif per jam wajib diisi.",
        );
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [r] = await conn.query(
          "INSERT INTO billiard_tables(table_code,table_name,table_type,capacity,status,description) VALUES(?,?,?,?,'available',?)",
          [tableCode, tableName, tableType, capacity, description],
        );
        await conn.query(
          "INSERT INTO table_rates(table_id,rate_name,price_per_hour,start_time,end_time,is_active) VALUES(?,?,?,'08:00:00','23:59:59',1)",
          [r.insertId, rateName, pricePerHour],
        );
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          message: "Meja baru berhasil ditambahkan.",
        });
      } catch (e) {
        await conn.rollback();
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY" ? "Kode meja sudah digunakan." : e.message,
        );
      } finally {
        conn.release();
      }
    }
    let m;
    if ((m = p.match(/^\/api\/tables\/(\d+)$/)) && method === "PUT") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[existing]] = await conn.query(
          "SELECT * FROM billiard_tables WHERE id = ? FOR UPDATE",
          [id],
        );
        if (!existing) throw httpError(404, "Meja tidak ditemukan.");
        const tableCode =
          cleanStr(b.table_code, 20).toUpperCase() || existing.table_code;
        const tableName = cleanStr(b.table_name, 100) || existing.table_name;
        const tableType = cleanStr(b.table_type, 50) || existing.table_type;
        const capacity = parsePosInt(b.capacity) || existing.capacity;
        const description =
          b.description !== undefined
            ? cleanStr(b.description, 500) || null
            : existing.description;
        let status = existing.status;
        if (b.status && ["available", "maintenance"].includes(b.status)) {
          if (existing.status === "occupied" && b.status !== "occupied") {
            throw httpError(
              409,
              "Meja sedang digunakan. Selesaikan sesi aktif terlebih dahulu.",
            );
          }
          status = b.status;
        }
        await conn.query(
          "UPDATE billiard_tables SET table_code=?, table_name=?, table_type=?, capacity=?, status=?, description=? WHERE id=?",
          [tableCode, tableName, tableType, capacity, status, description, id],
        );
        if (b.price_per_hour !== undefined) {
          const price = parseNonNegNum(b.price_per_hour);
          if (!Number.isFinite(price))
            throw httpError(400, "Tarif per jam tidak valid.");
          const rateName = cleanStr(b.rate_name, 100) || `Tarif ${tableType}`;
          const [[rateRow]] = await conn.query(
            "SELECT id FROM table_rates WHERE table_id=? AND is_active=1 LIMIT 1",
            [id],
          );
          if (rateRow) {
            await conn.query(
              "UPDATE table_rates SET rate_name=?, price_per_hour=? WHERE id=?",
              [rateName, price, rateRow.id],
            );
          } else {
            await conn.query(
              "INSERT INTO table_rates(table_id,rate_name,price_per_hour,start_time,end_time,is_active) VALUES(?,?,?,'08:00:00','23:59:59',1)",
              [id, rateName, price],
            );
          }
        }
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: "Data meja berhasil diperbarui.",
        });
      } catch (e) {
        await conn.rollback();
        throw httpError(
          e.status || 400,
          e.code === "ER_DUP_ENTRY" ? "Kode meja sudah digunakan." : e.message,
        );
      } finally {
        conn.release();
      }
    }
    if ((m = p.match(/^\/api\/tables\/(\d+)\/status$/)) && method === "PATCH") {
      requireRole(user, ["admin", "staff"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      if (!["available", "maintenance"].includes(b.status))
        throw httpError(400, "Status hanya boleh available atau maintenance.");
      const [[t]] = await pool.query(
        "SELECT status FROM billiard_tables WHERE id=?",
        [id],
      );
      if (!t) throw httpError(404, "Meja tidak ditemukan.");
      if (t.status === "occupied")
        throw httpError(409, "Meja sedang digunakan dalam sesi aktif.");
      await pool.query("UPDATE billiard_tables SET status=? WHERE id=?", [
        b.status,
        id,
      ]);
      return send(res, 200, { ok: true, message: "Status meja diperbarui." });
    }
    if ((m = p.match(/^\/api\/tables\/(\d+)$/)) && method === "DELETE") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      try {
        await pool.query("DELETE FROM billiard_tables WHERE id = ?", [id]);
        return send(res, 200, { ok: true, message: "Meja berhasil dihapus." });
      } catch (e) {
        if (e.code === "ER_ROW_IS_REFERENCED_2") {
          throw httpError(
            409,
            "Meja sudah memiliki riwayat booking/sesi dan tidak dapat dihapus. Ubah status ke maintenance jika nonaktif.",
          );
        }
        throw e;
      }
    }

    // Bookings
    if (method === "GET" && p === "/api/bookings/availability") {
      const tableId = parsePosInt(url.searchParams.get("table_id"));
      const date = url.searchParams.get("date");
      if (!tableId || !isValidDate(date))
        throw httpError(400, "table_id dan date (YYYY-MM-DD) wajib valid.");
      const [slots] = await pool.query(
        `SELECT start_time, end_time, status FROM table_bookings
         WHERE table_id = ? AND booking_date = ? AND status NOT IN ('cancelled','completed')
         ORDER BY start_time ASC`,
        [tableId, date],
      );
      return send(res, 200, { slots });
    }
    if (method === "GET" && p === "/api/bookings") {
      const statusFilter = cleanStr(url.searchParams.get("status"), 20);
      const dateFilter = cleanStr(url.searchParams.get("date"), 20);
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT b.*, t.table_name, t.table_code, t.table_type, u.name AS customer_name, u.phone AS customer_phone,
                        (SELECT tr.id FROM transactions tr WHERE tr.booking_id = b.id ORDER BY tr.id DESC LIMIT 1) AS transaction_id,
                        (SELECT tr.transaction_code FROM transactions tr WHERE tr.booking_id = b.id ORDER BY tr.id DESC LIMIT 1) AS transaction_code,
                        (SELECT tr.total_amount FROM transactions tr WHERE tr.booking_id = b.id ORDER BY tr.id DESC LIMIT 1) AS tx_total,
                        (SELECT tr.payment_status FROM transactions tr WHERE tr.booking_id = b.id ORDER BY tr.id DESC LIMIT 1) AS payment_status,
                        (SELECT COALESCE(SUM(td.subtotal),0) FROM transactions tr JOIN transaction_details td ON td.transaction_id = tr.id WHERE tr.booking_id = b.id AND td.item_type = 'food') AS food_total
                 FROM table_bookings b
                 JOIN customers c ON c.id = b.customer_id
                 JOIN users u ON u.id = c.user_id
                 JOIN billiard_tables t ON t.id = b.table_id
                 WHERE 1=1`;
      const args = [];
      if (user.role === "customer") {
        sql += " AND c.user_id = ?";
        args.push(user.id);
      }
      if (
        statusFilter &&
        ["pending", "confirmed", "ongoing", "completed", "cancelled"].includes(
          statusFilter,
        )
      ) {
        sql += " AND b.status = ?";
        args.push(statusFilter);
      }
      if (dateFilter && isValidDate(dateFilter)) {
        sql += " AND b.booking_date = ?";
        args.push(dateFilter);
      }
      if (q) {
        sql +=
          " AND (b.booking_code LIKE ? OR u.name LIKE ? OR t.table_name LIKE ?)";
        args.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY b.booking_date DESC, b.start_time DESC, b.id DESC";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/bookings") {
      const b = await readBody(req);
      const settings = await getSettingsMap();
      if (user.role === "customer" && settings.booking_enabled !== "1") {
        throw httpError(
          403,
          "Booking online sedang ditutup sementara oleh pengelola.",
        );
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        let customerId = null;
        if (user.role === "customer") {
          customerId = await getCustomerIdByUser(conn, user.id);
        } else {
          customerId = parsePosInt(b.customer_id);
        }
        if (!customerId)
          throw httpError(400, "Data pelanggan tidak ditemukan.");
        const empId =
          user.role !== "customer" ? await getEmployeeId(conn, user.id) : null;
        const tableId = parsePosInt(b.table_id);
        const date = cleanStr(b.booking_date, 20);
        const start = normalizeTime(b.start_time);
        const end = normalizeTime(b.end_time);
        if (!tableId || !isValidDate(date) || !start || !end) {
          throw httpError(
            400,
            "Meja, tanggal, jam mulai, dan jam selesai wajib valid.",
          );
        }
        if (date < todayLocal())
          throw httpError(400, "Tanggal booking tidak boleh di masa lalu.");
        const startMin = timeToMinutes(start);
        const endMin = timeToMinutes(end);
        if (endMin <= startMin || endMin - startMin < 30) {
          throw httpError(
            400,
            "Jam selesai harus lebih besar dari jam mulai (minimal 30 menit).",
          );
        }
        const [[tbl]] = await conn.query(
          "SELECT id, status, table_name, table_type FROM billiard_tables WHERE id = ? FOR UPDATE",
          [tableId],
        );
        if (!tbl) throw httpError(404, "Meja tidak ditemukan.");
        if (tbl.status === "maintenance")
          throw httpError(
            400,
            "Meja sedang dalam maintenance dan belum bisa dibooking.",
          );

        const [conflict] = await conn.query(
          `SELECT id, start_time, end_time FROM table_bookings
           WHERE table_id = ? AND booking_date = ? AND status NOT IN ('cancelled','completed')
           AND NOT (end_time <= ? OR start_time >= ?)`,
          [tableId, date, start, end],
        );
        if (conflict.length) {
          throw httpError(
            409,
            `Jadwal bentrok dengan booking lain (${String(conflict[0].start_time).slice(0, 5)} - ${String(conflict[0].end_time).slice(0, 5)}).`,
          );
        }
        const [[rate]] = await conn.query(
          "SELECT price_per_hour FROM table_rates WHERE table_id=? AND is_active=1 LIMIT 1",
          [tableId],
        );
        const hours = Number(((endMin - startMin) / 60).toFixed(2));
        const tablePrice = Math.round(
          Number(rate?.price_per_hour || 35000) * hours,
        );
        // Auto-confirm immediately whenever the slot is available!
        const initStatus = "confirmed";
        const bType =
          user.role === "customer"
            ? "online"
            : b.booking_type === "online"
              ? "online"
              : "walk_in";
        const bCode = code("BKG");
        const notesClean = cleanStr(b.notes, 500) || null;
        const [r] = await conn.query(
          `INSERT INTO table_bookings(booking_code,customer_id,table_id,booking_date,start_time,end_time,duration_hours,total_price,booking_type,status,notes)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          [
            bCode,
            customerId,
            tableId,
            date,
            start,
            end,
            hours,
            tablePrice,
            bType,
            initStatus,
            notesClean,
          ],
        );
        const bookingId = r.insertId;

        // Optional bundled F&B items (1 Struk!)
        const rawFood = Array.isArray(b.food_items) ? b.food_items : [];
        const foodResolved = [];
        let foodTotal = 0;
        for (const it of rawFood) {
          const mid = parsePosInt(it.id);
          const qty = parsePosInt(it.quantity);
          if (!mid || !qty) continue;
          const [[mRow]] = await conn.query(
            "SELECT id, menu_name, price, stock FROM menus WHERE id=? AND status='available' FOR UPDATE",
            [mid],
          );
          if (!mRow || mRow.stock < qty) {
            throw httpError(
              400,
              `Stok menu "${mRow?.menu_name || ""}" tidak mencukupi.`,
            );
          }
          foodTotal += Number(mRow.price) * qty;
          foodResolved.push({ m: mRow, qty });
        }

        let foodOrderId = null;
        let foodOrderCode = null;
        if (foodResolved.length) {
          foodOrderCode = code("FOOD");
          const [foRes] = await conn.query(
            "INSERT INTO food_orders(order_code,customer_id,session_id,table_id,staff_id,total_amount,status,notes) VALUES(?,?,NULL,?,?,?,'pending',?)",
            [
              foodOrderCode,
              customerId,
              tableId,
              empId,
              foodTotal,
              `Bundling Booking ${bCode}`,
            ],
          );
          foodOrderId = foRes.insertId;
          for (const x of foodResolved) {
            const sub = Number(x.m.price) * x.qty;
            await conn.query(
              "INSERT INTO food_order_details(food_order_id,menu_id,quantity,price,subtotal,notes) VALUES(?,?,?,?,?,?)",
              [foodOrderId, x.m.id, x.qty, x.m.price, sub, `Booking ${bCode}`],
            );
            await conn.query(
              "UPDATE menus SET stock = stock - ? WHERE id = ?",
              [x.qty, x.m.id],
            );
          }
          await conn.query(
            "INSERT INTO delivery_logs(food_order_id,staff_id,delivery_status,notes) VALUES(?,?,'waiting',?)",
            [
              foodOrderId,
              empId,
              `Menunggu jadwal booking ${date} ${start.slice(0, 5)}`,
            ],
          );
        }

        // Create 1 UNIFIED Transaction (Table Rental + F&B Bundle)
        const subtotal = tablePrice + foodTotal;
        const rawDisc =
          user.role !== "customer" ? parseNonNegNum(b.discount ?? 0) : 0;
        const discount = Number.isFinite(rawDisc)
          ? Math.min(subtotal, Math.round(rawDisc))
          : 0;
        const taxPct = Math.max(
          0,
          Math.min(100, Number(settings.tax_percentage || 0)),
        );
        const taxable = Math.max(0, subtotal - discount);
        const tax = Math.round((taxable * taxPct) / 100);
        const totalAmount = taxable + tax;

        const txNotes = [
          `Booking ${bCode} (${date} ${start.slice(0, 5)}-${end.slice(0, 5)})`,
          foodOrderCode ? `F&B ${foodOrderCode}` : "",
          notesClean || "",
        ]
          .filter(Boolean)
          .join(" · ");

        const [txRes] = await conn.query(
          `INSERT INTO transactions(transaction_code,customer_id,session_id,booking_id,staff_id,subtotal,discount,tax,total_amount,payment_status,notes)
           VALUES(?,?,NULL,?,?,?, ?,?,?,'unpaid',?)`,
          [
            code("TRX"),
            customerId,
            bookingId,
            empId,
            subtotal,
            discount,
            tax,
            totalAmount,
            txNotes,
          ],
        );
        const txId = txRes.insertId;

        await conn.query(
          "INSERT INTO transaction_details(transaction_id,item_type,item_id,item_name,quantity,price,subtotal) VALUES(?, 'table_rental', ?, ?, 1, ?, ?)",
          [
            txId,
            tableId,
            `Booking ${tbl.table_name} (${date} ${start.slice(0, 5)}-${end.slice(0, 5)}, ${hours} jam)`,
            tablePrice,
            tablePrice,
          ],
        );
        for (const x of foodResolved) {
          const sub = Number(x.m.price) * x.qty;
          await conn.query(
            "INSERT INTO transaction_details(transaction_id,item_type,item_id,item_name,quantity,price,subtotal) VALUES(?, 'food', ?, ?, ?, ?, ?)",
            [txId, x.m.id, x.m.menu_name, x.qty, x.m.price, sub],
          );
        }

        // Optional immediate payment in the same step
        let paymentStatus = "unpaid";
        if (b.payment && b.payment.method) {
          const payMethod = cleanStr(b.payment.method, 20).toLowerCase();
          if (!VALID_PAY_METHODS.includes(payMethod))
            throw httpError(400, "Metode pembayaran tidak valid.");
          const rawPaid = parseNonNegNum(b.payment.amount);
          if (Number.isFinite(rawPaid) && rawPaid > 0) {
            const recorded = Math.min(rawPaid, totalAmount);
            const change = Math.max(0, rawPaid - totalAmount);
            const pNote =
              [
                user.role === "customer"
                  ? `Pembayaran Online (${payMethod.toUpperCase()})`
                  : "",
                change > 0
                  ? `Diterima ${moneyFmt(rawPaid)}, kembalian ${moneyFmt(change)}`
                  : "",
              ]
                .filter(Boolean)
                .join(" | ") || null;
            await conn.query(
              "INSERT INTO payments(transaction_id,payment_code,amount,payment_method,payment_status,reference_number,received_by,notes) VALUES(?,?,?,?,'success',?,?,?)",
              [
                txId,
                code("PAY"),
                recorded,
                payMethod,
                cleanStr(b.payment.reference_number, 100) || null,
                empId,
                pNote,
              ],
            );
            paymentStatus = recorded >= totalAmount ? "paid" : "partial";
            await conn.query(
              "UPDATE transactions SET payment_status = ? WHERE id = ?",
              [paymentStatus, txId],
            );
          }
        }

        const txDetail = await loadTransactionDetail(conn, txId);
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: bookingId,
          booking_code: bCode,
          food_order_id: foodOrderId,
          food_order_code: foodOrderCode,
          transaction_id: txId,
          payment_status: paymentStatus,
          status: initStatus,
          total_price: totalAmount,
          duration_hours: hours,
          transaction: txDetail,
          message:
            paymentStatus === "paid"
              ? "Booking langsung terkonfirmasi & lunas dalam 1 struk!"
              : "Booking langsung terkonfirmasi! Tidak perlu menunggu konfirmasi admin.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (p === "/api/bookings/status" ||
        (m = p.match(/^\/api\/bookings\/(\d+)\/status$/))) &&
      method === "PATCH"
    ) {
      const b = await readBody(req);
      const id = m ? Number(m[1]) : parsePosInt(b.id);
      const status = cleanStr(b.status, 20);
      if (!id) throw httpError(400, "ID booking tidak valid.");
      const [[existing]] = await pool.query(
        "SELECT b.*, c.user_id FROM table_bookings b JOIN customers c ON c.id = b.customer_id WHERE b.id = ?",
        [id],
      );
      if (!existing) throw httpError(404, "Booking tidak ditemukan.");
      if (user.role === "customer") {
        if (
          existing.user_id !== user.id ||
          status !== "cancelled" ||
          !["pending", "confirmed"].includes(existing.status)
        ) {
          throw httpError(
            403,
            "Pelanggan hanya dapat membatalkan booking miliknya yang belum dimulai.",
          );
        }
      } else {
        if (
          !["confirmed", "cancelled", "completed", "ongoing"].includes(status)
        ) {
          throw httpError(400, "Status booking tidak valid.");
        }
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query("UPDATE table_bookings SET status = ? WHERE id = ?", [
          status,
          id,
        ]);
        if (status === "cancelled" && existing.status !== "cancelled") {
          const empId =
            user.role !== "customer"
              ? await getEmployeeId(conn, user.id)
              : null;
          const [linkedFoods] = await conn.query(
            "SELECT id FROM food_orders WHERE notes = ? AND status NOT IN ('cancelled','completed') FOR UPDATE",
            [`Bundling Booking ${existing.booking_code}`],
          );
          for (const fo of linkedFoods) {
            const [dets] = await conn.query(
              "SELECT menu_id, quantity FROM food_order_details WHERE food_order_id = ?",
              [fo.id],
            );
            for (const d of dets) {
              await conn.query(
                "UPDATE menus SET stock = stock + ? WHERE id = ?",
                [d.quantity, d.menu_id],
              );
            }
            await conn.query(
              "UPDATE food_orders SET status = 'cancelled' WHERE id = ?",
              [fo.id],
            );
            try {
              await conn.query(
                "UPDATE delivery_logs SET delivery_status = 'cancelled', notes = 'Booking dibatalkan — tidak diantar', staff_id = COALESCE(staff_id, ?) WHERE food_order_id = ?",
                [empId, fo.id],
              );
            } catch {
              await conn.query(
                "UPDATE delivery_logs SET notes = 'DIBATALKAN — Tidak diantar', staff_id = COALESCE(staff_id, ?) WHERE food_order_id = ?",
                [empId, fo.id],
              );
            }
          }
        }
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      return send(res, 200, {
        ok: true,
        message:
          status === "cancelled"
            ? "Booking dibatalkan & pesanan F&B terkait (bila ada) dihentikan."
            : "Status booking diperbarui.",
      });
    }
    if (
      (m = p.match(/^\/api\/bookings\/(\d+)\/checkin$/)) &&
      method === "POST"
    ) {
      requireRole(user, ["admin", "staff"]);
      const bookingId = Number(m[1]);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[bk]] = await conn.query(
          "SELECT * FROM table_bookings WHERE id = ? FOR UPDATE",
          [bookingId],
        );
        if (!bk) throw httpError(404, "Booking tidak ditemukan.");
        if (!["pending", "confirmed"].includes(bk.status)) {
          throw httpError(
            409,
            "Booking ini tidak dapat di-check-in karena statusnya " +
              bk.status +
              ".",
          );
        }
        const [[tbl]] = await conn.query(
          "SELECT id FROM billiard_tables WHERE id = ? AND status = 'available' FOR UPDATE",
          [bk.table_id],
        );
        if (!tbl)
          throw httpError(
            409,
            "Meja belum tersedia atau masih dipakai sesi lain.",
          );
        const [[rate]] = await conn.query(
          "SELECT price_per_hour FROM table_rates WHERE table_id = ? AND is_active = 1 LIMIT 1",
          [bk.table_id],
        );
        const empId = await getEmployeeId(conn, user.id);
        const [sRes] = await conn.query(
          `INSERT INTO play_sessions(session_code, booking_id, customer_id, table_id, staff_id, start_time, hourly_rate, status, notes)
           VALUES(?, ?, ?, ?, ?, NOW(), ?, 'ongoing', ?)`,
          [
            code("SES"),
            bookingId,
            bk.customer_id,
            bk.table_id,
            empId,
            Number(rate?.price_per_hour || 35000),
            bk.notes || "Check-in booking",
          ],
        );
        await conn.query(
          "UPDATE table_bookings SET status = 'ongoing' WHERE id = ?",
          [bookingId],
        );
        await conn.query(
          "UPDATE billiard_tables SET status = 'occupied' WHERE id = ?",
          [bk.table_id],
        );
        await conn.commit();
        return send(res, 201, {
          ok: true,
          session_id: sRes.insertId,
          message: "Check-in berhasil! Sesi meja sudah aktif.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Play Sessions
    if (method === "GET" && p === "/api/sessions") {
      requireRole(user, ["admin", "staff"]);
      const statusFilter = cleanStr(url.searchParams.get("status"), 20);
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT s.*, t.table_name, t.table_code, t.table_type,
                        u.name AS customer_name, eu.name AS staff_name, tb.booking_code,
                        GREATEST(0, TIMESTAMPDIFF(SECOND, s.start_time, COALESCE(s.end_time, NOW()))) AS elapsed_seconds,
                        (SELECT COALESCE(SUM(fo.total_amount),0) FROM food_orders fo WHERE fo.session_id = s.id AND fo.status != 'cancelled') AS food_total
                 FROM play_sessions s
                 JOIN billiard_tables t ON t.id = s.table_id
                 LEFT JOIN customers c ON c.id = s.customer_id
                 LEFT JOIN users u ON u.id = c.user_id
                 LEFT JOIN employees e ON e.id = s.staff_id
                 LEFT JOIN users eu ON eu.id = e.user_id
                 LEFT JOIN table_bookings tb ON tb.id = s.booking_id
                 WHERE 1=1`;
      const args = [];
      if (
        statusFilter &&
        ["ongoing", "completed", "cancelled"].includes(statusFilter)
      ) {
        sql += " AND s.status = ?";
        args.push(statusFilter);
      }
      if (q) {
        sql +=
          " AND (s.session_code LIKE ? OR t.table_name LIKE ? OR u.name LIKE ?)";
        args.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY s.status = 'ongoing' DESC, s.id DESC LIMIT 200";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if ((m = p.match(/^\/api\/sessions\/(\d+)$/)) && method === "GET") {
      requireRole(user, ["admin", "staff"]);
      const applyMin = url.searchParams.get("apply_minimum") !== "0";
      const snap = await computeSessionSnapshot(pool, Number(m[1]), applyMin);
      if (!snap) throw httpError(404, "Sesi tidak ditemukan.");
      return send(res, 200, { data: snap });
    }
    if (method === "POST" && p === "/api/sessions/start") {
      requireRole(user, ["admin", "staff"]);
      const b = await readBody(req);
      const tableId = parsePosInt(b.table_id);
      if (!tableId) throw httpError(400, "Pilih meja terlebih dahulu.");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[busy]] = await conn.query(
          "SELECT id, table_name FROM billiard_tables WHERE id=? AND status='available' FOR UPDATE",
          [tableId],
        );
        if (!busy)
          throw httpError(409, "Meja sedang digunakan atau dalam maintenance.");
        const [[rate]] = await conn.query(
          "SELECT price_per_hour FROM table_rates WHERE table_id=? AND is_active=1 LIMIT 1",
          [tableId],
        );
        const empId = await getEmployeeId(conn, user.id);
        const customerId = b.customer_id ? parsePosInt(b.customer_id) : null;
        const [r] = await conn.query(
          `INSERT INTO play_sessions(session_code,customer_id,table_id,staff_id,start_time,hourly_rate,status,notes)
           VALUES(?,?,?,?,NOW(),?,'ongoing',?)`,
          [
            code("SES"),
            customerId,
            tableId,
            empId,
            Number(rate?.price_per_hour || 35000),
            cleanStr(b.notes, 500) || null,
          ],
        );
        await conn.query(
          "UPDATE billiard_tables SET status='occupied' WHERE id=?",
          [tableId],
        );
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          message: `Sesi dimulai di ${busy.table_name}.`,
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (m = p.match(/^\/api\/sessions\/(\d+)\/transfer$/)) &&
      method === "POST"
    ) {
      requireRole(user, ["admin", "staff"]);
      const sid = Number(m[1]);
      const b = await readBody(req);
      const toTableId = parsePosInt(b.to_table_id);
      if (!toTableId) throw httpError(400, "Pilih meja tujuan.");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[s]] = await conn.query(
          "SELECT * FROM play_sessions WHERE id=? FOR UPDATE",
          [sid],
        );
        if (!s || s.status !== "ongoing")
          throw httpError(409, "Sesi aktif tidak ditemukan.");
        if (s.table_id === toTableId)
          throw httpError(400, "Meja tujuan sama dengan meja saat ini.");
        const [[target]] = await conn.query(
          "SELECT id, table_name FROM billiard_tables WHERE id=? AND status='available' FOR UPDATE",
          [toTableId],
        );
        if (!target) throw httpError(409, "Meja tujuan tidak tersedia.");
        let newRate = Number(s.hourly_rate);
        if (b.use_new_rate) {
          const [[rate]] = await conn.query(
            "SELECT price_per_hour FROM table_rates WHERE table_id=? AND is_active=1 LIMIT 1",
            [toTableId],
          );
          if (rate) newRate = Number(rate.price_per_hour);
        }
        await conn.query(
          "UPDATE billiard_tables SET status='available' WHERE id=?",
          [s.table_id],
        );
        await conn.query(
          "UPDATE billiard_tables SET status='occupied' WHERE id=?",
          [toTableId],
        );
        await conn.query(
          "UPDATE play_sessions SET table_id=?, hourly_rate=? WHERE id=?",
          [toTableId, newRate, sid],
        );
        await conn.query(
          "UPDATE food_orders SET table_id=? WHERE session_id=? AND status!='cancelled'",
          [toTableId, sid],
        );
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: `Sesi dipindahkan ke ${target.table_name}.`,
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if ((m = p.match(/^\/api\/sessions\/(\d+)\/end$/)) && method === "POST") {
      requireRole(user, ["admin", "staff"]);
      const sid = Number(m[1]);
      const b = await readBody(req);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await processCheckout(conn, user, {
          ...b,
          session_id: sid,
        });
        await conn.commit();
        return send(res, 201, {
          ...result,
          message: "Sesi selesai dan tagihan berhasil dibuat.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (m = p.match(/^\/api\/sessions\/(\d+)\/cancel$/)) &&
      method === "POST"
    ) {
      requireRole(user, ["admin", "staff"]);
      const sid = Number(m[1]);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[s]] = await conn.query(
          "SELECT * FROM play_sessions WHERE id=? FOR UPDATE",
          [sid],
        );
        if (!s || s.status !== "ongoing")
          throw httpError(409, "Sesi aktif tidak ditemukan.");
        await conn.query(
          "UPDATE play_sessions SET status='cancelled', end_time=NOW() WHERE id=?",
          [sid],
        );
        await conn.query(
          "UPDATE billiard_tables SET status='available' WHERE id=?",
          [s.table_id],
        );
        if (s.booking_id) {
          await conn.query(
            "UPDATE table_bookings SET status='cancelled' WHERE id=?",
            [s.booking_id],
          );
        }
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: "Sesi dibatalkan dan meja kembali tersedia.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Categories
    if (method === "GET" && p === "/api/product-categories") {
      const [rows] = await pool.query(
        "SELECT * FROM product_categories ORDER BY category_name ASC",
      );
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/product-categories") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const name = cleanStr(b.category_name, 100);
      if (!name) throw httpError(400, "Nama kategori wajib diisi.");
      const [r] = await pool.query(
        "INSERT INTO product_categories(category_name,description) VALUES(?,?)",
        [name, cleanStr(b.description, 255) || null],
      );
      return send(res, 201, { ok: true, id: r.insertId });
    }
    if (method === "GET" && p === "/api/menu-categories") {
      const [rows] = await pool.query(
        "SELECT * FROM menu_categories ORDER BY category_name ASC",
      );
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/menu-categories") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const name = cleanStr(b.category_name, 100);
      if (!name) throw httpError(400, "Nama kategori wajib diisi.");
      const [r] = await pool.query(
        "INSERT INTO menu_categories(category_name,description) VALUES(?,?)",
        [name, cleanStr(b.description, 255) || null],
      );
      return send(res, 201, { ok: true, id: r.insertId });
    }

    // Products & Inventory
    if (method === "GET" && p === "/api/products") {
      const showAll =
        user.role !== "customer" && url.searchParams.get("all") === "1";
      const catId = parsePosInt(url.searchParams.get("category_id"));
      const lowOnly = url.searchParams.get("low_stock") === "1";
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT p.*, c.category_name FROM products p LEFT JOIN product_categories c ON c.id = p.category_id WHERE 1=1`;
      const args = [];
      if (!showAll) sql += " AND p.status = 'active'";
      if (catId) {
        sql += " AND p.category_id = ?";
        args.push(catId);
      }
      if (lowOnly) sql += " AND p.stock <= p.minimum_stock";
      if (q) {
        sql += " AND (p.product_name LIKE ? OR p.product_code LIKE ?)";
        args.push(`%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY p.id DESC";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/products") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const pCode = cleanStr(b.product_code, 30).toUpperCase();
      const pName = cleanStr(b.product_name, 150);
      const price = parseNonNegNum(b.price);
      const stock = Number(b.stock);
      const minStock = Number(b.minimum_stock ?? 5);
      if (
        !pCode ||
        !pName ||
        !Number.isFinite(price) ||
        !Number.isInteger(stock) ||
        stock < 0
      ) {
        throw httpError(
          400,
          "Kode, nama, harga, dan stok awal produk wajib valid.",
        );
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [r] = await conn.query(
          "INSERT INTO products(category_id,product_code,product_name,description,price,stock,minimum_stock,image,status) VALUES(?,?,?,?,?,?,?,?,'active')",
          [
            parsePosInt(b.category_id),
            pCode,
            pName,
            cleanStr(b.description, 500) || null,
            price,
            stock,
            Number.isInteger(minStock) && minStock >= 0 ? minStock : 5,
            cleanImageUrl(b.image),
          ],
        );
        if (stock > 0) {
          const empId = await getEmployeeId(conn, user.id);
          await conn.query(
            "INSERT INTO inventory_logs(product_id,staff_id,movement_type,quantity,stock_before,stock_after,description) VALUES(?,?,'in',?,0,?,'Stok awal produk baru')",
            [r.insertId, empId, stock, stock],
          );
        }
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          message: "Produk berhasil ditambahkan.",
        });
      } catch (e) {
        await conn.rollback();
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY"
            ? "Kode produk sudah digunakan."
            : e.message,
        );
      } finally {
        conn.release();
      }
    }
    if ((m = p.match(/^\/api\/products\/(\d+)$/)) && method === "PUT") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const [[existing]] = await pool.query(
        "SELECT * FROM products WHERE id=?",
        [id],
      );
      if (!existing) throw httpError(404, "Produk tidak ditemukan.");
      const price =
        b.price !== undefined ? parseNonNegNum(b.price) : existing.price;
      if (!Number.isFinite(price)) throw httpError(400, "Harga tidak valid.");
      const status =
        b.status && ["active", "inactive"].includes(b.status)
          ? b.status
          : existing.status;
      const minStock =
        b.minimum_stock !== undefined
          ? Math.max(0, Number(b.minimum_stock))
          : existing.minimum_stock;
      try {
        await pool.query(
          "UPDATE products SET category_id=?, product_code=?, product_name=?, description=?, price=?, minimum_stock=?, image=?, status=? WHERE id=?",
          [
            b.category_id !== undefined
              ? parsePosInt(b.category_id)
              : existing.category_id,
            cleanStr(b.product_code, 30).toUpperCase() || existing.product_code,
            cleanStr(b.product_name, 150) || existing.product_name,
            b.description !== undefined
              ? cleanStr(b.description, 500) || null
              : existing.description,
            price,
            minStock,
            b.image !== undefined ? cleanImageUrl(b.image) : existing.image,
            status,
            id,
          ],
        );
        return send(res, 200, {
          ok: true,
          message: "Produk berhasil diperbarui.",
        });
      } catch (e) {
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY"
            ? "Kode produk sudah digunakan."
            : e.message,
        );
      }
    }
    if ((m = p.match(/^\/api\/products\/(\d+)\/stock$/)) && method === "POST") {
      requireRole(user, ["admin", "staff"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const type = cleanStr(b.movement_type, 20);
      const qty = Number(b.quantity);
      if (
        !["in", "out", "adjustment"].includes(type) ||
        !Number.isInteger(qty) ||
        qty < 0 ||
        (type !== "adjustment" && qty === 0)
      ) {
        throw httpError(400, "Jenis mutasi dan jumlah stok tidak valid.");
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[pRow]] = await conn.query(
          "SELECT id, product_name, stock FROM products WHERE id=? FOR UPDATE",
          [id],
        );
        if (!pRow) throw httpError(404, "Produk tidak ditemukan.");
        const before = Number(pRow.stock);
        let after = before;
        let logQty = qty;
        if (type === "in") after = before + qty;
        else if (type === "out") {
          if (before < qty)
            throw httpError(400, `Stok tidak mencukupi (tersedia ${before}).`);
          after = before - qty;
        } else {
          after = qty;
          logQty = Math.abs(after - before);
        }
        const empId = await getEmployeeId(conn, user.id);
        await conn.query("UPDATE products SET stock = ? WHERE id = ?", [
          after,
          id,
        ]);
        await conn.query(
          "INSERT INTO inventory_logs(product_id,staff_id,movement_type,quantity,stock_before,stock_after,description) VALUES(?,?,?,?,?,?,?)",
          [
            id,
            empId,
            type,
            logQty,
            before,
            after,
            cleanStr(b.description, 255) ||
              (type === "in"
                ? "Stok masuk"
                : type === "out"
                  ? "Stok keluar"
                  : "Penyesuaian stok"),
          ],
        );
        await conn.commit();
        return send(res, 200, {
          ok: true,
          stock: after,
          message: `Stok ${pRow.product_name} diperbarui menjadi ${after}.`,
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if ((m = p.match(/^\/api\/products\/(\d+)$/)) && method === "DELETE") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      try {
        await pool.query("DELETE FROM products WHERE id = ?", [id]);
        return send(res, 200, { ok: true, message: "Produk dihapus." });
      } catch (e) {
        if (e.code === "ER_ROW_IS_REFERENCED_2") {
          await pool.query("UPDATE products SET status='inactive' WHERE id=?", [
            id,
          ]);
          return send(res, 200, {
            ok: true,
            message:
              "Produk memiliki riwayat transaksi sehingga dinonaktifkan.",
          });
        }
        throw e;
      }
    }
    if (method === "GET" && p === "/api/inventory-logs") {
      requireRole(user, ["admin", "staff"]);
      const [rows] = await pool.query(
        `SELECT l.*, p.product_name, p.product_code, eu.name AS staff_name
         FROM inventory_logs l
         JOIN products p ON p.id = l.product_id
         LEFT JOIN employees e ON e.id = l.staff_id
         LEFT JOIN users eu ON eu.id = e.user_id
         ORDER BY l.id DESC LIMIT 100`,
      );
      return send(res, 200, { data: rows });
    }

    // Product Orders (Shop)
    if (method === "GET" && p === "/api/product-orders") {
      let sql = `SELECT o.*, u.name AS customer_name,
                        (SELECT COUNT(*) FROM product_order_details d WHERE d.order_id = o.id) AS item_count,
                        (SELECT GROUP_CONCAT(CONCAT(d.quantity,'x ',p.product_name) SEPARATOR ', ')
                         FROM product_order_details d JOIN products p ON p.id = d.product_id WHERE d.order_id = o.id) AS items_summary,
                        (SELECT tr.id FROM transactions tr WHERE tr.notes LIKE CONCAT('%', o.order_code, '%') ORDER BY tr.id DESC LIMIT 1) AS transaction_id,
                        (SELECT tr.payment_status FROM transactions tr WHERE tr.notes LIKE CONCAT('%', o.order_code, '%') ORDER BY tr.id DESC LIMIT 1) AS payment_status
                 FROM product_orders o
                 LEFT JOIN customers c ON c.id = o.customer_id
                 LEFT JOIN users u ON u.id = c.user_id WHERE 1=1`;
      const args = [];
      if (user.role === "customer") {
        sql += " AND c.user_id = ?";
        args.push(user.id);
      }
      sql += " ORDER BY o.id DESC LIMIT 150";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if ((m = p.match(/^\/api\/product-orders\/(\d+)$/)) && method === "GET") {
      const id = Number(m[1]);
      const [[order]] = await pool.query(
        `SELECT o.*, u.name AS customer_name, c.user_id AS customer_user_id
         FROM product_orders o
         LEFT JOIN customers c ON c.id = o.customer_id
         LEFT JOIN users u ON u.id = c.user_id WHERE o.id = ?`,
        [id],
      );
      if (!order) throw httpError(404, "Pesanan produk tidak ditemukan.");
      if (user.role === "customer" && order.customer_user_id !== user.id)
        throw httpError(403, "Akses ditolak.");
      const [items] = await pool.query(
        "SELECT d.*, p.product_name, p.product_code FROM product_order_details d JOIN products p ON p.id = d.product_id WHERE d.order_id = ?",
        [id],
      );
      return send(res, 200, { data: { ...order, items } });
    }
    if (method === "POST" && p === "/api/product-orders") {
      const b = await readBody(req);
      if (!Array.isArray(b.items) || !b.items.length)
        throw httpError(400, "Keranjang produk kosong.");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const customerId =
          user.role === "customer"
            ? await getCustomerIdByUser(conn, user.id)
            : b.customer_id
              ? parsePosInt(b.customer_id)
              : null;
        if (user.role === "customer" && !customerId)
          throw httpError(400, "Profil pelanggan tidak ditemukan.");
        const empId =
          user.role !== "customer" ? await getEmployeeId(conn, user.id) : null;
        let total = 0;
        const resolved = [];
        for (const it of b.items) {
          const pid = parsePosInt(it.id);
          const qty = parsePosInt(it.quantity);
          if (!pid || !qty)
            throw httpError(400, "Item produk atau kuantitas tidak valid.");
          const [[pr]] = await conn.query(
            "SELECT id, product_name, price, stock FROM products WHERE id=? AND status='active' FOR UPDATE",
            [pid],
          );
          if (!pr || pr.stock < qty)
            throw httpError(
              400,
              `Stok "${pr?.product_name || "produk"}" tidak cukup.`,
            );
          total += Number(pr.price) * qty;
          resolved.push({ pr, qty });
        }
        const poCode = code("PO");
        const [poRes] = await conn.query(
          "INSERT INTO product_orders(order_code,customer_id,total_amount,status,notes) VALUES(?,?,?,'pending',?)",
          [poCode, customerId, total, cleanStr(b.notes, 300) || null],
        );
        const settings = await getSettingsMap(conn);
        const taxPct = Math.max(
          0,
          Math.min(100, Number(settings.tax_percentage || 0)),
        );
        const tax = Math.round((total * taxPct) / 100);
        const grand = total + tax;
        const txNoteStr = [`Order Pro Shop ${poCode}`, cleanStr(b.notes, 200)]
          .filter(Boolean)
          .join(" · ");
        const [txRes] = await conn.query(
          "INSERT INTO transactions(transaction_code,customer_id,staff_id,subtotal,discount,tax,total_amount,payment_status,notes) VALUES(?,?,?,?,0,?,?,'unpaid',?)",
          [code("TRX"), customerId, empId, total, tax, grand, txNoteStr],
        );
        for (const x of resolved) {
          const sub = Number(x.pr.price) * x.qty;
          await conn.query(
            "INSERT INTO product_order_details(order_id,product_id,quantity,price,subtotal) VALUES(?,?,?,?,?)",
            [poRes.insertId, x.pr.id, x.qty, x.pr.price, sub],
          );
          await conn.query(
            "INSERT INTO transaction_details(transaction_id,item_type,item_id,item_name,quantity,price,subtotal) VALUES(?, 'product', ?, ?, ?, ?, ?)",
            [
              txRes.insertId,
              x.pr.id,
              x.pr.product_name,
              x.qty,
              x.pr.price,
              sub,
            ],
          );
          const after = x.pr.stock - x.qty;
          await conn.query("UPDATE products SET stock=? WHERE id=?", [
            after,
            x.pr.id,
          ]);
          await conn.query(
            "INSERT INTO inventory_logs(product_id,staff_id,movement_type,quantity,stock_before,stock_after,description) VALUES(?,?,'out',?,?,?,'Pesanan toko online/pelanggan')",
            [x.pr.id, empId, x.qty, x.pr.stock, after],
          );
        }
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: poRes.insertId,
          transaction_id: txRes.insertId,
          total: grand,
          message:
            "Pesanan produk berhasil dibuat. Silakan selesaikan pembayaran di kasir.",
        });
      } catch (e) {
        await conn.rollback();
        if (e.code === "ER_BAD_NULL_ERROR") {
          throw httpError(
            400,
            "Pilih pelanggan terlebih dahulu, atau jalankan database/migrate_upgrade.sql agar penjualan produk walk-in didukung.",
          );
        }
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (m = p.match(/^\/api\/product-orders\/(\d+)\/status$/)) &&
      method === "PATCH"
    ) {
      requireRole(user, ["admin", "staff"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const status = cleanStr(b.status, 20);
      if (
        !["pending", "paid", "processing", "completed", "cancelled"].includes(
          status,
        )
      ) {
        throw httpError(400, "Status pesanan produk tidak valid.");
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[order]] = await conn.query(
          "SELECT * FROM product_orders WHERE id=? FOR UPDATE",
          [id],
        );
        if (!order) throw httpError(404, "Pesanan tidak ditemukan.");
        if (status === "cancelled" && order.status !== "cancelled") {
          const empId = await getEmployeeId(conn, user.id);
          const [details] = await conn.query(
            "SELECT product_id, quantity FROM product_order_details WHERE order_id=?",
            [id],
          );
          for (const d of details) {
            const [[pr]] = await conn.query(
              "SELECT stock FROM products WHERE id=? FOR UPDATE",
              [d.product_id],
            );
            if (pr) {
              const after = pr.stock + d.quantity;
              await conn.query("UPDATE products SET stock=? WHERE id=?", [
                after,
                d.product_id,
              ]);
              await conn.query(
                "INSERT INTO inventory_logs(product_id,staff_id,movement_type,quantity,stock_before,stock_after,description) VALUES(?,?,'in',?,?,?,'Pembatalan pesanan produk')",
                [d.product_id, empId, d.quantity, pr.stock, after],
              );
            }
          }
        }
        await conn.query("UPDATE product_orders SET status=? WHERE id=?", [
          status,
          id,
        ]);
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: "Status pesanan produk diperbarui.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Menus (F&B)
    if (method === "GET" && p === "/api/menus") {
      const showAll =
        user.role !== "customer" && url.searchParams.get("all") === "1";
      const catId = parsePosInt(url.searchParams.get("category_id"));
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT m.*, c.category_name FROM menus m LEFT JOIN menu_categories c ON c.id = m.category_id WHERE 1=1`;
      const args = [];
      if (!showAll) sql += " AND m.status = 'available'";
      if (catId) {
        sql += " AND m.category_id = ?";
        args.push(catId);
      }
      if (q) {
        sql += " AND (m.menu_name LIKE ? OR m.menu_code LIKE ?)";
        args.push(`%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY m.id DESC";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/menus") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const mCode = cleanStr(b.menu_code, 30).toUpperCase();
      const mName = cleanStr(b.menu_name, 150);
      const price = parseNonNegNum(b.price);
      const stock = Number(b.stock);
      if (
        !mCode ||
        !mName ||
        !Number.isFinite(price) ||
        !Number.isInteger(stock) ||
        stock < 0
      ) {
        throw httpError(400, "Kode, nama, harga, dan stok menu wajib valid.");
      }
      try {
        const [r] = await pool.query(
          "INSERT INTO menus(category_id,menu_code,menu_name,description,price,stock,image,status) VALUES(?,?,?,?,?,?,?,'available')",
          [
            parsePosInt(b.category_id),
            mCode,
            mName,
            cleanStr(b.description, 500) || null,
            price,
            stock,
            cleanImageUrl(b.image),
          ],
        );
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          message: "Menu baru berhasil ditambahkan.",
        });
      } catch (e) {
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY" ? "Kode menu sudah digunakan." : e.message,
        );
      }
    }
    if ((m = p.match(/^\/api\/menus\/(\d+)$/)) && method === "PUT") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const [[existing]] = await pool.query("SELECT * FROM menus WHERE id=?", [
        id,
      ]);
      if (!existing) throw httpError(404, "Menu tidak ditemukan.");
      const price =
        b.price !== undefined ? parseNonNegNum(b.price) : existing.price;
      const stock = b.stock !== undefined ? Number(b.stock) : existing.stock;
      if (!Number.isFinite(price) || !Number.isInteger(stock) || stock < 0)
        throw httpError(400, "Harga/stok tidak valid.");
      const status =
        b.status && ["available", "unavailable"].includes(b.status)
          ? b.status
          : existing.status;
      try {
        await pool.query(
          "UPDATE menus SET category_id=?, menu_code=?, menu_name=?, description=?, price=?, stock=?, image=?, status=? WHERE id=?",
          [
            b.category_id !== undefined
              ? parsePosInt(b.category_id)
              : existing.category_id,
            cleanStr(b.menu_code, 30).toUpperCase() || existing.menu_code,
            cleanStr(b.menu_name, 150) || existing.menu_name,
            b.description !== undefined
              ? cleanStr(b.description, 500) || null
              : existing.description,
            price,
            stock,
            b.image !== undefined ? cleanImageUrl(b.image) : existing.image,
            status,
            id,
          ],
        );
        return send(res, 200, {
          ok: true,
          message: "Menu berhasil diperbarui.",
        });
      } catch (e) {
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY" ? "Kode menu sudah digunakan." : e.message,
        );
      }
    }
    if ((m = p.match(/^\/api\/menus\/(\d+)$/)) && method === "DELETE") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      try {
        await pool.query("DELETE FROM menus WHERE id=?", [id]);
        return send(res, 200, { ok: true, message: "Menu berhasil dihapus." });
      } catch (e) {
        if (e.code === "ER_ROW_IS_REFERENCED_2") {
          await pool.query("UPDATE menus SET status='unavailable' WHERE id=?", [
            id,
          ]);
          return send(res, 200, {
            ok: true,
            message:
              "Menu memiliki riwayat pesanan sehingga ditandai tidak tersedia.",
          });
        }
        throw e;
      }
    }

    // Food Orders
    if (method === "GET" && p === "/api/food-orders") {
      const statusFilter = cleanStr(url.searchParams.get("status"), 20);
      const tableFilter = parsePosInt(url.searchParams.get("table_id"));
      let sql = `SELECT f.*, t.table_name, t.table_code, u.name AS customer_name, ps.session_code,
                        (SELECT GROUP_CONCAT(CONCAT(d.quantity,'x ',m.menu_name) SEPARATOR ', ')
                         FROM food_order_details d JOIN menus m ON m.id = d.menu_id WHERE d.food_order_id = f.id) AS items_summary
                 FROM food_orders f
                 JOIN billiard_tables t ON t.id = f.table_id
                 LEFT JOIN customers c ON c.id = f.customer_id
                 LEFT JOIN users u ON u.id = c.user_id
                 LEFT JOIN play_sessions ps ON ps.id = f.session_id
                 WHERE 1=1`;
      const args = [];
      if (user.role === "customer") {
        sql += " AND c.user_id = ?";
        args.push(user.id);
      }
      if (
        statusFilter &&
        [
          "pending",
          "preparing",
          "delivering",
          "completed",
          "cancelled",
        ].includes(statusFilter)
      ) {
        sql += " AND f.status = ?";
        args.push(statusFilter);
      }
      if (tableFilter) {
        sql += " AND f.table_id = ?";
        args.push(tableFilter);
      }
      sql +=
        " ORDER BY FIELD(f.status,'pending','preparing','delivering','completed','cancelled'), f.id DESC LIMIT 200";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if ((m = p.match(/^\/api\/food-orders\/(\d+)$/)) && method === "GET") {
      const id = Number(m[1]);
      const [[order]] = await pool.query(
        `SELECT f.*, t.table_name, t.table_code, u.name AS customer_name, c.user_id AS customer_user_id, ps.session_code
         FROM food_orders f
         JOIN billiard_tables t ON t.id = f.table_id
         LEFT JOIN customers c ON c.id = f.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         LEFT JOIN play_sessions ps ON ps.id = f.session_id
         WHERE f.id = ?`,
        [id],
      );
      if (!order) throw httpError(404, "Pesanan tidak ditemukan.");
      if (user.role === "customer" && order.customer_user_id !== user.id)
        throw httpError(403, "Akses ditolak.");
      const [items] = await pool.query(
        "SELECT d.*, m.menu_name, m.menu_code FROM food_order_details d JOIN menus m ON m.id = d.menu_id WHERE d.food_order_id = ?",
        [id],
      );
      const [delivery] = await pool.query(
        `SELECT dl.*, eu.name AS staff_name FROM delivery_logs dl
         LEFT JOIN employees e ON e.id = dl.staff_id
         LEFT JOIN users eu ON eu.id = e.user_id
         WHERE dl.food_order_id = ? ORDER BY dl.id DESC`,
        [id],
      );
      return send(res, 200, { data: { ...order, items, delivery } });
    }
    if (method === "POST" && p === "/api/food-orders") {
      const b = await readBody(req);
      const tableId = parsePosInt(b.table_id);
      if (!tableId) throw httpError(400, "Pilih meja tujuan pengantaran.");
      if (!Array.isArray(b.items) || !b.items.length)
        throw httpError(400, "Pilih minimal satu menu.");
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const customerId =
          user.role === "customer"
            ? await getCustomerIdByUser(conn, user.id)
            : b.customer_id
              ? parsePosInt(b.customer_id)
              : null;
        if (user.role === "customer" && !customerId)
          throw httpError(400, "Profil pelanggan tidak ditemukan.");
        const empId =
          user.role !== "customer" ? await getEmployeeId(conn, user.id) : null;

        // Auto-link active session on that table if not explicitly provided
        let sessionId = b.session_id ? parsePosInt(b.session_id) : null;
        if (!sessionId) {
          const [[activeSess]] = await conn.query(
            "SELECT id, customer_id FROM play_sessions WHERE table_id=? AND status='ongoing' ORDER BY id DESC LIMIT 1",
            [tableId],
          );
          if (
            activeSess &&
            (user.role !== "customer" || activeSess.customer_id === customerId)
          ) {
            sessionId = activeSess.id;
          }
        }

        let total = 0;
        const items = [];
        for (const it of b.items) {
          const mid = parsePosInt(it.id);
          const q = parsePosInt(it.quantity);
          if (!mid || !q)
            throw httpError(400, "Menu atau jumlah pesanan tidak valid.");
          const [[menuRow]] = await conn.query(
            "SELECT id, menu_name, price, stock FROM menus WHERE id=? AND status='available' FOR UPDATE",
            [mid],
          );
          if (!menuRow || menuRow.stock < q) {
            throw httpError(
              400,
              `Menu "${menuRow?.menu_name || ""}" tidak tersedia atau stok tidak cukup.`,
            );
          }
          total += Number(menuRow.price) * q;
          items.push({ m: menuRow, q, notes: cleanStr(it.notes, 200) || null });
        }
        const [r] = await conn.query(
          "INSERT INTO food_orders(order_code,customer_id,session_id,table_id,staff_id,total_amount,status,notes) VALUES(?,?,?,?,?,?,'pending',?)",
          [
            code("FOOD"),
            customerId,
            sessionId,
            tableId,
            empId,
            total,
            cleanStr(b.notes, 400) || null,
          ],
        );
        for (const it of items) {
          await conn.query(
            "INSERT INTO food_order_details(food_order_id,menu_id,quantity,price,subtotal,notes) VALUES(?,?,?,?,?,?)",
            [
              r.insertId,
              it.m.id,
              it.q,
              it.m.price,
              Number(it.m.price) * it.q,
              it.notes,
            ],
          );
          await conn.query("UPDATE menus SET stock = stock - ? WHERE id = ?", [
            it.q,
            it.m.id,
          ]);
        }
        await conn.query(
          "INSERT INTO delivery_logs(food_order_id,staff_id,delivery_status) VALUES(?,?,'waiting')",
          [r.insertId, empId],
        );
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          total,
          session_id: sessionId,
          message: sessionId
            ? "Pesanan dikirim ke dapur & otomatis terhubung ke tagihan meja."
            : "Pesanan makanan berhasil dibuat.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (p === "/api/food-orders/status" ||
        (m = p.match(/^\/api\/food-orders\/(\d+)\/status$/))) &&
      method === "PATCH"
    ) {
      requireRole(user, ["admin", "staff"]);
      const b = await readBody(req);
      const id = m ? Number(m[1]) : parsePosInt(b.id);
      const status = cleanStr(b.status, 20);
      if (
        !id ||
        !["preparing", "delivering", "completed", "cancelled"].includes(status)
      ) {
        throw httpError(400, "ID atau status pesanan tidak valid.");
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[order]] = await conn.query(
          "SELECT * FROM food_orders WHERE id=? FOR UPDATE",
          [id],
        );
        if (!order) throw httpError(404, "Pesanan tidak ditemukan.");
        const empId = await getEmployeeId(conn, user.id);
        if (status === "cancelled" && order.status !== "cancelled") {
          const [details] = await conn.query(
            "SELECT menu_id, quantity FROM food_order_details WHERE food_order_id=?",
            [id],
          );
          for (const d of details) {
            await conn.query(
              "UPDATE menus SET stock = stock + ? WHERE id = ?",
              [d.quantity, d.menu_id],
            );
          }
        }
        await conn.query("UPDATE food_orders SET status=? WHERE id=?", [
          status,
          id,
        ]);
        if (status === "preparing") {
          await conn.query(
            "UPDATE delivery_logs SET notes='Sedang disiapkan di dapur', staff_id=COALESCE(staff_id,?) WHERE food_order_id=?",
            [empId, id],
          );
        } else if (status === "delivering") {
          await conn.query(
            "UPDATE delivery_logs SET delivery_status='picked_up', notes='Sedang diantar ke meja', staff_id=COALESCE(staff_id,?) WHERE food_order_id=?",
            [empId, id],
          );
        } else if (status === "completed") {
          await conn.query(
            "UPDATE delivery_logs SET delivery_status='delivered', delivery_time=COALESCE(delivery_time,NOW()), notes='Pesanan sudah diterima di meja', staff_id=COALESCE(staff_id,?) WHERE food_order_id=?",
            [empId, id],
          );
        } else if (status === "cancelled") {
          try {
            await conn.query(
              "UPDATE delivery_logs SET delivery_status='cancelled', notes='Pesanan dibatalkan — tidak diantar', staff_id=COALESCE(staff_id,?) WHERE food_order_id=?",
              [empId, id],
            );
          } catch {
            // Fallback bila database lama belum menjalankan migrate_upgrade.sql (ENUM belum ada 'cancelled')
            await conn.query(
              "UPDATE delivery_logs SET notes='DIBATALKAN — Tidak diantar', staff_id=COALESCE(staff_id,?) WHERE food_order_id=?",
              [empId, id],
            );
          }
        }
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message:
            status === "cancelled"
              ? "Pesanan dibatalkan, pengantaran dihentikan & stok dikembalikan."
              : "Status pesanan makanan diperbarui.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Cashier POS Checkout
    if (method === "POST" && p === "/api/pos/checkout") {
      requireRole(user, ["admin", "staff"]);
      const b = await readBody(req);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await processCheckout(conn, user, b);
        await conn.commit();
        return send(res, 201, {
          ...result,
          message: "Transaksi kasir berhasil disimpan.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Transactions & Payments
    if (method === "GET" && p === "/api/transactions") {
      const statusFilter = cleanStr(url.searchParams.get("status"), 20);
      const from = cleanStr(url.searchParams.get("from"), 20);
      const to = cleanStr(url.searchParams.get("to"), 20);
      const q = cleanStr(url.searchParams.get("q"), 80);
      let sql = `SELECT tr.*, u.name AS customer_name, eu.name AS staff_name, t.table_name,
                        (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.transaction_id = tr.id AND p.payment_status='success') AS paid_amount,
                        (SELECT GROUP_CONCAT(DISTINCT p.payment_method SEPARATOR ', ') FROM payments p WHERE p.transaction_id = tr.id AND p.payment_status='success') AS payment_methods,
                        (SELECT COUNT(*) FROM transaction_details d WHERE d.transaction_id = tr.id) AS item_count
                 FROM transactions tr
                 LEFT JOIN customers c ON c.id = tr.customer_id
                 LEFT JOIN users u ON u.id = c.user_id
                 LEFT JOIN employees e ON e.id = tr.staff_id
                 LEFT JOIN users eu ON eu.id = e.user_id
                 LEFT JOIN play_sessions ps ON ps.id = tr.session_id
                 LEFT JOIN billiard_tables t ON t.id = ps.table_id
                 WHERE 1=1`;
      const args = [];
      if (user.role === "customer") {
        sql += " AND c.user_id = ?";
        args.push(user.id);
      }
      if (
        statusFilter &&
        ["unpaid", "partial", "paid", "refunded"].includes(statusFilter)
      ) {
        sql += " AND tr.payment_status = ?";
        args.push(statusFilter);
      }
      if (from && isValidDate(from)) {
        sql += " AND DATE(tr.transaction_date) >= ?";
        args.push(from);
      }
      if (to && isValidDate(to)) {
        sql += " AND DATE(tr.transaction_date) <= ?";
        args.push(to);
      }
      if (q) {
        sql +=
          " AND (tr.transaction_code LIKE ? OR u.name LIKE ? OR t.table_name LIKE ?)";
        args.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      sql += " ORDER BY tr.transaction_date DESC, tr.id DESC LIMIT 250";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if ((m = p.match(/^\/api\/transactions\/(\d+)$/)) && method === "GET") {
      const id = Number(m[1]);
      const detail = await loadTransactionDetail(pool, id);
      if (!detail) throw httpError(404, "Transaksi tidak ditemukan.");
      if (user.role === "customer") {
        const [[cust]] = await pool.query(
          "SELECT user_id FROM customers WHERE id=?",
          [detail.customer_id || 0],
        );
        if (!cust || cust.user_id !== user.id)
          throw httpError(403, "Akses ditolak.");
      }
      return send(res, 200, { data: detail });
    }
    if (method === "POST" && p === "/api/payments") {
      const b = await readBody(req);
      const txId = parsePosInt(b.transaction_id);
      const methodPay = cleanStr(b.payment_method, 20).toLowerCase();
      const rawAmount = parseNonNegNum(b.amount);
      if (
        !txId ||
        !VALID_PAY_METHODS.includes(methodPay) ||
        !Number.isFinite(rawAmount) ||
        rawAmount <= 0
      ) {
        throw httpError(
          400,
          "ID transaksi, metode pembayaran, dan nominal (> 0) wajib valid.",
        );
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[tr]] = await conn.query(
          "SELECT * FROM transactions WHERE id=? FOR UPDATE",
          [txId],
        );
        if (!tr) throw httpError(404, "Transaksi tidak ditemukan.");
        if (user.role === "customer") {
          const [[cust]] = await conn.query(
            "SELECT user_id FROM customers WHERE id=?",
            [tr.customer_id || 0],
          );
          if (!cust || cust.user_id !== user.id)
            throw httpError(
              403,
              "Anda hanya dapat membayar transaksi milik sendiri.",
            );
        }
        if (tr.payment_status === "refunded")
          throw httpError(409, "Transaksi sudah di-refund.");
        const [[sumBefore]] = await conn.query(
          "SELECT COALESCE(SUM(amount),0) paid FROM payments WHERE transaction_id=? AND payment_status='success'",
          [txId],
        );
        const remaining = Math.max(
          0,
          Number(tr.total_amount) - Number(sumBefore.paid),
        );
        if (remaining <= 0) throw httpError(409, "Transaksi ini sudah lunas.");
        const recorded = Math.min(rawAmount, remaining);
        const change = Math.max(0, rawAmount - remaining);
        const empId =
          user.role !== "customer" ? await getEmployeeId(conn, user.id) : null;
        const note =
          [
            user.role === "customer"
              ? `Pembayaran Online (${methodPay.toUpperCase()})`
              : "",
            cleanStr(b.notes, 200),
            change > 0
              ? `Diterima ${moneyFmt(rawAmount)}, kembalian ${moneyFmt(change)}`
              : "",
          ]
            .filter(Boolean)
            .join(" | ") || null;
        const [r] = await conn.query(
          "INSERT INTO payments(transaction_id,payment_code,amount,payment_method,payment_status,reference_number,received_by,notes) VALUES(?,?,?,?,'success',?,?,?)",
          [
            txId,
            code("PAY"),
            recorded,
            methodPay,
            cleanStr(b.reference_number, 100) || null,
            empId,
            note,
          ],
        );
        const newPaid = Number(sumBefore.paid) + recorded;
        const newStatus =
          newPaid >= Number(tr.total_amount) ? "paid" : "partial";
        await conn.query(
          "UPDATE transactions SET payment_status=? WHERE id=?",
          [newStatus, txId],
        );
        // Auto-sync linked Pro Shop product order status when fully paid
        if (newStatus === "paid" && tr.notes) {
          const poMatch = String(tr.notes).match(/PO[A-Z0-9]+/);
          if (poMatch) {
            await conn.query(
              "UPDATE product_orders SET status='paid' WHERE order_code=? AND status='pending'",
              [poMatch[0]],
            );
          }
        }
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          payment_status: newStatus,
          recorded_amount: recorded,
          change_amount: change,
          message:
            newStatus === "paid"
              ? `Pembayaran lunas!${change > 0 ? " Kembalian: " + moneyFmt(change) : ""}`
              : "Pembayaran sebagian berhasil dicatat.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (m = p.match(/^\/api\/transactions\/(\d+)\/refund$/)) &&
      method === "POST"
    ) {
      requireRole(user, ["admin"]);
      const txId = Number(m[1]);
      const b = await readBody(req);
      const reason = cleanStr(b.reason, 255) || "Refund oleh admin";
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[tr]] = await conn.query(
          "SELECT * FROM transactions WHERE id=? FOR UPDATE",
          [txId],
        );
        if (!tr) throw httpError(404, "Transaksi tidak ditemukan.");
        if (tr.payment_status === "refunded")
          throw httpError(409, "Transaksi sudah di-refund.");
        await conn.query(
          "UPDATE transactions SET payment_status='refunded', notes=CONCAT(COALESCE(notes,''), ?) WHERE id=?",
          [`\n[REFUND] ${reason}`, txId],
        );
        await conn.query(
          "UPDATE payments SET payment_status='refunded', notes=CONCAT(COALESCE(notes,''), ?) WHERE transaction_id=? AND payment_status='success'",
          [` | Refund: ${reason}`, txId],
        );
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: "Transaksi berhasil ditandai refund.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    // Reports & Export
    if (method === "GET" && p === "/api/reports") {
      requireRole(user, ["admin"]);
      const today = todayLocal();
      const from = isValidDate(url.searchParams.get("from"))
        ? url.searchParams.get("from")
        : addDaysLocal(today, -6);
      const to = isValidDate(url.searchParams.get("to"))
        ? url.searchParams.get("to")
        : today;

      const [[sales]] = await pool.query(
        `SELECT COALESCE(SUM(amount),0) AS revenue, COUNT(*) AS payments
         FROM payments WHERE payment_status='success' AND DATE(payment_date) BETWEEN ? AND ?`,
        [from, to],
      );
      const [[txStats]] = await pool.query(
        `SELECT COUNT(*) AS count, COALESCE(AVG(total_amount),0) AS avg_ticket,
                COALESCE(SUM(CASE WHEN payment_status IN ('unpaid','partial') THEN total_amount ELSE 0 END),0) AS unpaid_amount
         FROM transactions WHERE DATE(transaction_date) BETWEEN ? AND ? AND payment_status != 'refunded'`,
        [from, to],
      );
      const [[rentals]] = await pool.query(
        `SELECT COUNT(*) AS count, COALESCE(SUM(duration_minutes),0) AS minutes, COALESCE(SUM(table_cost),0) AS revenue
         FROM play_sessions WHERE status='completed' AND DATE(start_time) BETWEEN ? AND ?`,
        [from, to],
      );
      const [[booking]] = await pool.query(
        `SELECT COUNT(*) AS count,
                SUM(status='confirmed') AS confirmed,
                SUM(status='completed') AS completed,
                SUM(status='cancelled') AS cancelled,
                SUM(booking_type='online') AS online_count,
                SUM(booking_type='walk_in') AS walkin_count
         FROM table_bookings WHERE booking_date BETWEEN ? AND ?`,
        [from, to],
      );
      const [dailyRaw] = await pool.query(
        `SELECT DATE(payment_date) AS day, COALESCE(SUM(amount),0) AS revenue, COUNT(*) AS count
         FROM payments WHERE payment_status='success' AND DATE(payment_date) BETWEEN ? AND ?
         GROUP BY DATE(payment_date) ORDER BY day`,
        [from, to],
      );
      // Fill gap dates up to 90 days range
      const dMap = new Map(dailyRaw.map((r) => [r.day, r]));
      const daily = [];
      let cursor = from;
      let guard = 0;
      while (cursor <= to && guard < 95) {
        const hit = dMap.get(cursor);
        daily.push({
          day: cursor,
          revenue: Number(hit?.revenue || 0),
          count: Number(hit?.count || 0),
        });
        cursor = addDaysLocal(cursor, 1);
        guard++;
      }
      const [byCategory] = await pool.query(
        `SELECT d.item_type, COALESCE(SUM(d.subtotal),0) AS revenue, COALESCE(SUM(d.quantity),0) AS quantity
         FROM transaction_details d
         JOIN transactions tr ON tr.id = d.transaction_id
         WHERE tr.payment_status != 'refunded' AND DATE(tr.transaction_date) BETWEEN ? AND ?
         GROUP BY d.item_type ORDER BY revenue DESC`,
        [from, to],
      );
      const [byMethod] = await pool.query(
        `SELECT payment_method, COALESCE(SUM(amount),0) AS revenue, COUNT(*) AS count
         FROM payments WHERE payment_status='success' AND DATE(payment_date) BETWEEN ? AND ?
         GROUP BY payment_method ORDER BY revenue DESC`,
        [from, to],
      );
      const [topProducts] = await pool.query(
        `SELECT p.product_name, SUM(d.quantity) AS quantity, SUM(d.subtotal) AS revenue
         FROM product_order_details d
         JOIN products p ON p.id = d.product_id
         JOIN product_orders o ON o.id = d.order_id
         WHERE o.status IN ('paid','processing','completed') AND DATE(o.order_date) BETWEEN ? AND ?
         GROUP BY p.id ORDER BY revenue DESC LIMIT 8`,
        [from, to],
      );
      const [topMenus] = await pool.query(
        `SELECT m.menu_name, SUM(d.quantity) AS quantity, SUM(d.subtotal) AS revenue
         FROM food_order_details d
         JOIN menus m ON m.id = d.menu_id
         JOIN food_orders o ON o.id = d.food_order_id
         WHERE o.status = 'completed' AND DATE(o.order_date) BETWEEN ? AND ?
         GROUP BY m.id ORDER BY revenue DESC LIMIT 8`,
        [from, to],
      );
      const [tableUtilization] = await pool.query(
        `SELECT t.table_code, t.table_name, t.table_type,
                COUNT(s.id) AS sessions,
                COALESCE(SUM(s.duration_minutes),0) AS total_minutes,
                COALESCE(SUM(s.table_cost),0) AS revenue
         FROM billiard_tables t
         LEFT JOIN play_sessions s ON s.table_id = t.id AND s.status = 'completed' AND DATE(s.start_time) BETWEEN ? AND ?
         GROUP BY t.id ORDER BY revenue DESC, t.id ASC`,
        [from, to],
      );
      return send(res, 200, {
        from,
        to,
        sales,
        txStats,
        rentals,
        booking,
        daily,
        byCategory,
        byMethod,
        topProducts,
        topMenus,
        tableUtilization,
      });
    }
    if (method === "GET" && p === "/api/reports/export") {
      requireRole(user, ["admin"]);
      const today = todayLocal();
      const from = isValidDate(url.searchParams.get("from"))
        ? url.searchParams.get("from")
        : addDaysLocal(today, -6);
      const to = isValidDate(url.searchParams.get("to"))
        ? url.searchParams.get("to")
        : today;
      const [rows] = await pool.query(
        `SELECT tr.transaction_code, tr.transaction_date, COALESCE(u.name,'Walk-in') AS customer_name,
                COALESCE(t.table_name,'-') AS table_name, tr.subtotal, tr.discount, tr.tax, tr.total_amount,
                tr.payment_status,
                (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.transaction_id = tr.id AND p.payment_status='success') AS paid_amount,
                (SELECT GROUP_CONCAT(DISTINCT p.payment_method SEPARATOR '/') FROM payments p WHERE p.transaction_id = tr.id AND p.payment_status='success') AS methods
         FROM transactions tr
         LEFT JOIN customers c ON c.id = tr.customer_id
         LEFT JOIN users u ON u.id = c.user_id
         LEFT JOIN play_sessions ps ON ps.id = tr.session_id
         LEFT JOIN billiard_tables t ON t.id = ps.table_id
         WHERE DATE(tr.transaction_date) BETWEEN ? AND ?
         ORDER BY tr.transaction_date DESC`,
        [from, to],
      );
      const header = [
        "Kode Transaksi",
        "Tanggal",
        "Pelanggan",
        "Meja",
        "Subtotal",
        "Diskon",
        "Pajak",
        "Total",
        "Dibayar",
        "Metode",
        "Status",
      ];
      const lines = [header.map(csvCell).join(",")];
      for (const r of rows) {
        lines.push(
          [
            r.transaction_code,
            r.transaction_date,
            r.customer_name,
            r.table_name,
            r.subtotal,
            r.discount,
            r.tax,
            r.total_amount,
            r.paid_amount,
            r.methods || "-",
            r.payment_status,
          ]
            .map(csvCell)
            .join(","),
        );
      }
      return sendCsv(
        res,
        `cuezone-laporan-${from}_sd_${to}.csv`,
        lines.join("\r\n"),
      );
    }

    // Users & Staff Management
    if (method === "GET" && p === "/api/users") {
      requireRole(user, ["admin"]);
      const roleFilter = cleanStr(url.searchParams.get("role"), 20);
      let sql = `SELECT u.id, u.name, u.email, u.role, u.phone, u.status, u.created_at,
                        e.employee_code, e.position, e.salary, e.hire_date,
                        c.address
                 FROM users u
                 LEFT JOIN employees e ON e.user_id = u.id
                 LEFT JOIN customers c ON c.user_id = u.id
                 WHERE 1=1`;
      const args = [];
      if (roleFilter && ["admin", "staff", "customer"].includes(roleFilter)) {
        sql += " AND u.role = ?";
        args.push(roleFilter);
      }
      sql += " ORDER BY FIELD(u.role,'admin','staff','customer'), u.id DESC";
      const [rows] = await pool.query(sql, args);
      return send(res, 200, { data: rows });
    }
    if (method === "POST" && p === "/api/users") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const name = cleanStr(b.name, 100);
      const email = cleanStr(b.email, 100).toLowerCase();
      const role = cleanStr(b.role, 20);
      const phone = cleanStr(b.phone, 20) || null;
      const password = String(b.password || "");
      if (
        !name ||
        !email.includes("@") ||
        !["admin", "staff", "customer"].includes(role) ||
        password.length < 6
      ) {
        throw httpError(
          400,
          "Nama, email valid, role, dan password min. 6 karakter wajib diisi.",
        );
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const salt = crypto.randomBytes(16).toString("hex");
        const pass = await hashPassword(password, salt);
        const [r] = await conn.query(
          "INSERT INTO users(name,email,password,role,phone,status) VALUES(?,?,?,?,?,'active')",
          [name, email, salt + ":" + pass, role, phone],
        );
        if (role === "customer") {
          await conn.query(
            "INSERT INTO customers(user_id,address) VALUES(?,?)",
            [r.insertId, cleanStr(b.address, 500) || null],
          );
        } else {
          const empCode =
            cleanStr(b.employee_code, 30).toUpperCase() ||
            `EMP-${role.toUpperCase().slice(0, 3)}-${String(r.insertId).padStart(3, "0")}`;
          await conn.query(
            "INSERT INTO employees(user_id,employee_code,position,hire_date,salary) VALUES(?,?,?,CURDATE(),?)",
            [
              r.insertId,
              empCode,
              cleanStr(b.position, 50) ||
                (role === "admin" ? "Administrator" : "Kasir / Staff"),
              parseNonNegNum(b.salary) || 0,
            ],
          );
        }
        await conn.commit();
        return send(res, 201, {
          ok: true,
          id: r.insertId,
          message: "Akun pengguna berhasil dibuat.",
        });
      } catch (e) {
        await conn.rollback();
        throw httpError(
          400,
          e.code === "ER_DUP_ENTRY"
            ? "Email atau kode pegawai sudah digunakan."
            : e.message,
        );
      } finally {
        conn.release();
      }
    }
    if ((m = p.match(/^\/api\/users\/(\d+)$/)) && method === "PUT") {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [[existing]] = await conn.query(
          "SELECT * FROM users WHERE id=?",
          [id],
        );
        if (!existing) throw httpError(404, "Pengguna tidak ditemukan.");
        if (id === user.id && b.status === "inactive") {
          throw httpError(
            400,
            "Anda tidak dapat menonaktifkan akun Anda sendiri.",
          );
        }
        const name = cleanStr(b.name, 100) || existing.name;
        const phone =
          b.phone !== undefined
            ? cleanStr(b.phone, 20) || null
            : existing.phone;
        const role =
          b.role && ["admin", "staff", "customer"].includes(b.role)
            ? b.role
            : existing.role;
        const status =
          b.status && ["active", "inactive"].includes(b.status)
            ? b.status
            : existing.status;
        await conn.query(
          "UPDATE users SET name=?, phone=?, role=?, status=? WHERE id=?",
          [name, phone, role, status, id],
        );
        if (role === "customer") {
          await conn.query(
            "INSERT IGNORE INTO customers(user_id,address) VALUES(?,?)",
            [id, cleanStr(b.address, 500) || null],
          );
          if (b.address !== undefined)
            await conn.query("UPDATE customers SET address=? WHERE user_id=?", [
              cleanStr(b.address, 500) || null,
              id,
            ]);
        } else {
          const [[emp]] = await conn.query(
            "SELECT id FROM employees WHERE user_id=?",
            [id],
          );
          if (!emp) {
            await conn.query(
              "INSERT INTO employees(user_id,employee_code,position,hire_date,salary) VALUES(?,?,?,CURDATE(),?)",
              [
                id,
                `EMP-${role.toUpperCase().slice(0, 3)}-${String(id).padStart(3, "0")}`,
                cleanStr(b.position, 50) ||
                  (role === "admin" ? "Administrator" : "Kasir / Staff"),
                parseNonNegNum(b.salary) || 0,
              ],
            );
          } else {
            await conn.query(
              "UPDATE employees SET position=?, salary=? WHERE user_id=?",
              [
                cleanStr(b.position, 50) || "Staff",
                Number.isFinite(parseNonNegNum(b.salary))
                  ? parseNonNegNum(b.salary)
                  : 0,
                id,
              ],
            );
          }
        }
        if (status === "inactive") {
          await conn.query("DELETE FROM auth_sessions WHERE user_id=?", [id]);
        }
        await conn.commit();
        return send(res, 200, {
          ok: true,
          message: "Data pengguna berhasil diperbarui.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
    if (
      (m = p.match(/^\/api\/users\/(\d+)\/password$/)) &&
      method === "PATCH"
    ) {
      requireRole(user, ["admin"]);
      const id = Number(m[1]);
      const b = await readBody(req);
      const newPw = String(b.password || "");
      if (newPw.length < 6)
        throw httpError(400, "Password baru minimal 6 karakter.");
      const salt = crypto.randomBytes(16).toString("hex");
      const pass = await hashPassword(newPw, salt);
      await pool.query("UPDATE users SET password=? WHERE id=?", [
        salt + ":" + pass,
        id,
      ]);
      return send(res, 200, {
        ok: true,
        message: "Password pengguna berhasil direset.",
      });
    }

    // Settings
    if (method === "GET" && p === "/api/settings") {
      requireRole(user, ["admin"]);
      return send(res, 200, { data: await getSettingsMap() });
    }
    if (method === "PUT" && p === "/api/settings") {
      requireRole(user, ["admin"]);
      const b = await readBody(req);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        for (const [k, v] of Object.entries(b)) {
          if (!ALLOWED_SETTINGS.has(k)) continue;
          let val = cleanStr(v, 500);
          if (k === "tax_percentage") {
            const num = Math.max(0, Math.min(100, Number(val) || 0));
            val = String(num);
          } else if (k === "minimum_play_minutes") {
            const num = Math.max(
              0,
              Math.min(720, Math.round(Number(val) || 0)),
            );
            val = String(num);
          } else if (k === "booking_enabled") {
            val = v === true || v === "1" || v === 1 ? "1" : "0";
          }
          await conn.query(
            "INSERT INTO settings(setting_key, setting_value) VALUES(?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)",
            [k, val],
          );
        }
        await conn.commit();
        return send(res, 200, {
          ok: true,
          data: await getSettingsMap(),
          message: "Pengaturan berhasil disimpan.",
        });
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }

    return send(res, 404, { error: "Endpoint tidak ditemukan." });
  } catch (e) {
    const dbErrCode =
      e?.code || (Array.isArray(e?.errors) ? e.errors[0]?.code : "");
    if (
      ["ECONNREFUSED", "EACCES", "ETIMEDOUT", "ENOTFOUND"].includes(dbErrCode)
    ) {
      return send(res, 503, {
        error:
          "Koneksi ke database MySQL gagal. Pastikan XAMPP/MySQL aktif dan konfigurasi .env sesuai.",
      });
    }
    if (dbErrCode === "ER_BAD_DB_ERROR") {
      return send(res, 503, {
        error:
          "Database belum ditemukan. Impor database/cuezone_billiard.sql melalui phpMyAdmin terlebih dahulu.",
      });
    }
    if (dbErrCode === "ER_ACCESS_DENIED_ERROR") {
      return send(res, 503, {
        error:
          "Akses database ditolak. Periksa DB_USER dan DB_PASSWORD pada file .env.",
      });
    }
    return send(res, e.status || 500, {
      error: e.message || "Terjadi kesalahan pada server.",
    });
  }
}

async function serve(req, res) {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/api/")) return api(req, res, url);

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/" || pathname === "/login") pathname = "/index.html";
  if (pathname === "/register") pathname = "/register.html";
  if (pathname === "/dashboard") pathname = "/app.html";

  if (pathname === "/app.html") {
    const u = await currentUser(req).catch(() => null);
    if (!u) {
      res.writeHead(302, { Location: "/" });
      return res.end();
    }
  }

  const file = path.normalize(path.join(publicDir, pathname));
  if (!file.startsWith(publicDir + path.sep) && file !== publicDir) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Halaman tidak ditemukan.");
    }
    setSecurityHeaders(res);
    const ext = path.extname(file).toLowerCase();
    const isAsset = [
      ".jpg",
      ".jpeg",
      ".png",
      ".webp",
      ".svg",
      ".ico",
      ".woff2",
    ].includes(ext);
    res.writeHead(200, {
      "Content-Type": mime[ext] || "application/octet-stream",
      "Cache-Control": isAsset ? "public, max-age=86400" : "no-store",
    });
    res.end(data);
  });
}

module.exports = async (req, res) => {
  try {
    await serve(req, res);
  } catch (e) {
    send(res, 500, { error: e.message });
  }
};
