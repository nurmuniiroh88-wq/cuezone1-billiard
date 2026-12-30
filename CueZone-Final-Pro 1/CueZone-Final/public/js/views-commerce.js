// Commerce Views: Cashier POS, F&B Orders (Drawer + Timeline + Full-Page Order), Products & Stock, Pro Shop Photo Grid, Product Orders, Menus

// ============================================================
// 1. CASHIER POS (Unified Checkout Station with Photo Thumbnails + Inline QRIS)
// ============================================================
CZ.views.pos = async function () {
  if (CZ.me.role === 'customer') return CZ.go('dashboard');
  const [sesRes, prodRes, menuRes, custRes] = await Promise.all([
    api('/api/sessions?status=ongoing'),
    api('/api/products'),
    api('/api/menus'),
    api('/api/customers')
  ]);
  const ongoing = sesRes.data || [];
  const products = (prodRes.data || []).filter(p => p.stock > 0);
  const menus = (menuRes.data || []).filter(m => m.stock > 0);
  const customers = custRes.data || [];
  const st = CZ.posState;

  if (st.sessionId && !ongoing.some(s => s.id === Number(st.sessionId))) {
    st.sessionId = null;
    st.sessionSnap = null;
  }
  if (st.sessionId) {
    try {
      const sr = await api(`/api/sessions/${st.sessionId}?apply_minimum=${st.applyMin ? '1' : '0'}`);
      st.sessionSnap = sr.data;
    } catch { st.sessionId = null; st.sessionSnap = null; }
  }

  const catalog = [
    ...menus.map(m => ({ type: 'food', id: m.id, name: m.menu_name, cat: m.category_name || 'F&B', price: Number(m.price), stock: m.stock, image: m.image })),
    ...products.map(p => ({ type: 'product', id: p.id, name: p.product_name, cat: p.category_name || 'Pro Shop', price: Number(p.price), stock: p.stock, image: p.image }))
  ];
  window._posCatalog = catalog;

  const paintCatalog = () => {
    const q = (st.q || '').toLowerCase();
    const list = catalog.filter(it => {
      if (st.tab === 'food' && it.type !== 'food') return false;
      if (st.tab === 'product' && it.type !== 'product') return false;
      if (q && !it.name.toLowerCase().includes(q) && !it.cat.toLowerCase().includes(q)) return false;
      return true;
    });
    const grid = $('#posCatalogGrid');
    if (!grid) return;
    if (!list.length) {
      grid.innerHTML = emptyState('box', 'Item tidak ditemukan', 'Coba kata kunci atau kategori lain.');
      return;
    }
    grid.innerHTML = `<div class="catalog-grid">${list.map(it => `
      <button type="button" class="catalog-card pos-photo-card" onclick="posAddCart('${it.type}', ${it.id})">
        ${imgTag(it.image, it.name, 'pos-thumb', it.type)}
        <div class="pos-card-pad">
          <span class="cat-kind ${it.type}">${it.type === 'food' ? 'F&B' : 'PRO SHOP'}</span>
          <b>${esc(it.name)}</b>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-top:auto;padding-top:4px">
            <span class="cat-price" style="padding:0;margin:0">${esc(money(it.price))}</span>
            <span class="cat-stock">${esc(it.stock)}</span>
          </div>
        </div>
      </button>`).join('')}</div>`;
  };

  const paintCart = () => {
    const body = $('#posCartBody');
    const foot = $('#posCartFoot');
    if (!body || !foot) return;

    const lines = [];
    let subtotal = 0;
    if (st.sessionSnap) {
      subtotal += Number(st.sessionSnap.estimated_table_cost || 0);
      lines.push(`
        <div class="cart-line" style="background:var(--gold-soft);margin:-4px -6px 6px;padding:9px 8px;border-radius:9px;border:1px solid #eed9b0">
          <div class="cart-line-info">
            <b>Sewa ${esc(st.sessionSnap.table_name)} (${esc(st.sessionSnap.billed_minutes)} mnt)</b>
            <small>${esc(st.sessionSnap.session_code)} · ${esc(money(st.sessionSnap.estimated_table_cost))}</small>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" onclick="posSelectSession(null)">${ico('x')}</button>
        </div>`);
      for (const fi of (st.sessionSnap.food_items || [])) {
        subtotal += Number(fi.subtotal || 0);
        lines.push(`
          <div class="cart-line">
            <div class="cart-line-info">
              <b>${esc(fi.menu_name)} <span class="pill no-dot pending" style="font-size:9px;padding:2px 6px">F&B Meja</span></b>
              <small>${esc(fi.quantity)} × ${esc(money(fi.price))} = ${esc(money(fi.subtotal))}</small>
            </div>
          </div>`);
      }
    }

    st.cart.forEach((c, idx) => {
      const sub = c.price * c.quantity;
      subtotal += sub;
      lines.push(`
        <div class="cart-line">
          <div class="cart-line-info">
            <b>${esc(c.name)}</b>
            <small>${esc(money(c.price))} = ${esc(money(sub))}</small>
          </div>
          <div class="qty-step">
            <button type="button" onclick="posCartQty(${idx}, -1)">−</button>
            <span>${c.quantity}</span>
            <button type="button" onclick="posCartQty(${idx}, 1)">+</button>
          </div>
        </div>`);
    });

    body.innerHTML = lines.length ? lines.join('') : emptyState('cart', 'Keranjang kosong', 'Pilih sesi meja aktif atau klik kartu katalog bergambar.');
    const disc = Math.min(subtotal, Math.max(0, Number(st.discount || 0)));
    const taxPct = Number(CZ.settings.tax_percentage || 0);
    const taxable = Math.max(0, subtotal - disc);
    const tax = Math.round(taxable * taxPct / 100);
    const total = taxable + tax;
    const paid = st.paidInput === '' ? total : Math.max(0, Number(st.paidInput || 0));
    const change = Math.max(0, paid - total);
    const chips = smartCashChips(total);

    let methodExtra = '';
    if (st.method === 'qris' && total > 0 && window.CZQR) {
      const s = CZ.settings || {};
      const payload = CZQR.buildQrisPayload({ merchantName: s.qris_merchant_name || s.business_name, city: s.qris_city || 'JAKARTA', nmid: s.qris_nmid || 'ID1026000889900', amount: total, refCode: 'POS' + Date.now().toString().slice(-6) });
      methodExtra = `
        <div class="pos-inline-qris">
          ${CZQR.qrSvg(payload, { size: 78, quiet: 1 })}
          <div style="flex:1;min-width:0">
            <b>QRIS Siap Dipindai</b>
            <small>Nominal exact ${esc(money(total))}</small>
            <button type="button" class="btn btn-soft-emerald btn-xs" style="margin-top:6px" onclick="openQrisQuickModal(${total}, 'POS-${Date.now().toString().slice(-5)}')">Perbesar QR</button>
          </div>
        </div>
        <input id="posRef" placeholder="No. RRN / Referensi QRIS (opsional)" value="${esc(st.refNo)}" style="padding:8px 10px;border:1.5px solid var(--line);border-radius:8px;font-size:12px">`;
    } else if (st.method === 'transfer') {
      const s = CZ.settings || {};
      methodExtra = `
        <div style="padding:8px 10px;background:var(--surface-2);border:1px solid var(--line);border-radius:9px;font-size:11.5px">
          <b>BCA:</b> <span class="mono">${esc(s.bank_bca || '8830-4521-9901')}</span> · <b>Mandiri:</b> <span class="mono">${esc(s.bank_mandiri || '1240-0098-7712-3')}</span>
          <div class="muted" style="font-size:10.5px">a.n. ${esc(s.bank_account_name || 'PT CueZone Billiard Indonesia')}</div>
        </div>
        <input id="posRef" placeholder="Nama pengirim / No. referensi transfer" value="${esc(st.refNo)}" style="padding:8px 10px;border:1.5px solid var(--line);border-radius:8px;font-size:12px">`;
    } else if (st.method === 'debit' || st.method === 'credit') {
      methodExtra = `<input id="posRef" placeholder="Approval Code / 4 digit akhir kartu EDC" value="${esc(st.refNo)}" style="padding:8px 10px;border:1.5px solid var(--line);border-radius:8px;font-size:12px">`;
    } else if (st.method === 'cash' && chips.length) {
      methodExtra = `
        <div class="smart-cash-row" style="margin:0">
          ${chips.map(c => `<button type="button" class="cash-chip ${paid === c ? 'active' : ''}" onclick="posQuickCash(${c})">${c === total ? 'Pas' : (c / 1000) + 'rb'}</button>`).join('')}
        </div>`;
    }

    foot.innerHTML = `
      <div class="field" style="margin:0">
        <label style="margin-bottom:4px">Pelanggan (opsional)</label>
        <select id="posCust" style="padding:8px 10px;font-size:12.5px">
          <option value="">— Walk-in Umum —</option>
          ${customers.map(c => `<option value="${c.id}" ${Number(st.customerId || st.sessionSnap?.customer_id) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-grid-2" style="gap:0 10px">
        <div class="field" style="margin:0">
          <label style="margin-bottom:4px">Diskon (Rp)</label>
          <input type="number" id="posDisc" min="0" value="${esc(st.discount)}" style="padding:8px 10px;font-size:12.5px">
        </div>
        <div class="field" style="margin:0">
          <label style="margin-bottom:4px">Bayar (Rp)</label>
          <input type="number" id="posPaid" min="0" value="${esc(st.paidInput === '' ? total : st.paidInput)}" style="padding:8px 10px;font-size:12.5px">
        </div>
      </div>
      <div class="pay-methods">
        ${['qris', 'cash', 'transfer', 'debit', 'credit'].map(m =>
          `<button type="button" class="pay-chip ${st.method === m ? 'active' : ''}" onclick="posSetMethod('${m}')">${esc(payLabel(m))}</button>`
        ).join('')}
      </div>
      ${methodExtra}
      <div style="display:grid;gap:4px;padding-top:4px">
        <div class="summary-row"><span>Subtotal</span><span class="mono">${esc(money(subtotal))}</span></div>
        ${disc > 0 ? `<div class="summary-row"><span>Diskon</span><span class="mono text-red">-${esc(money(disc))}</span></div>` : ''}
        ${tax > 0 ? `<div class="summary-row"><span>Pajak (${esc(taxPct)}%)</span><span class="mono">${esc(money(tax))}</span></div>` : ''}
        <div class="summary-row total"><span>TOTAL</span><span>${esc(money(total))}</span></div>
        <div id="posChangeRow">${paid > 0 && change > 0 ? `<div class="summary-row change"><span>Kembalian</span><span class="mono">${esc(money(change))}</span></div>` : (paid > 0 && paid < total ? `<div class="summary-row text-red"><span>Kurang (Sebagian)</span><span class="mono">${esc(money(total - paid))}</span></div>` : '')}</div>
      </div>
      <button type="button" class="btn btn-primary btn-lg btn-block" id="posCheckoutBtn" ${lines.length ? '' : 'disabled'}>
        ${ico('check')} <span id="posBtnLbl">${paid === 0 ? 'Simpan Belum Bayar' : (paid < total ? `Bayar Sebagian (${esc(money(paid))})` : `Proses Pembayaran (${esc(money(total))})`)}</span>
      </button>`;

    $('#posCust').onchange = e => { st.customerId = e.target.value || null; };
    $('#posDisc').oninput = e => { st.discount = Math.max(0, Number(e.target.value || 0)); st.paidInput = ''; paintCart(); };
    $('#posPaid').oninput = e => {
      st.paidInput = e.target.value;
      const p = e.target.value === '' ? total : Math.max(0, Number(e.target.value || 0));
      const ch = Math.max(0, p - total);
      const row = $('#posChangeRow');
      const btnLbl = $('#posBtnLbl');
      if (row) {
        row.innerHTML = p > 0 && ch > 0
          ? `<div class="summary-row change"><span>Kembalian</span><span class="mono">${esc(money(ch))}</span></div>`
          : (p > 0 && p < total ? `<div class="summary-row text-red"><span>Kurang (Sebagian)</span><span class="mono">${esc(money(total - p))}</span></div>` : '');
      }
      if (btnLbl) btnLbl.textContent = p === 0 ? 'Simpan Belum Bayar' : (p < total ? `Bayar Sebagian (${money(p)})` : `Proses Pembayaran (${money(total)})`);
    };
    const ref = $('#posRef'); if (ref) ref.oninput = e => { st.refNo = e.target.value; };
    $('#posCheckoutBtn').onclick = () => submitPosCheckout(total);
  };

  window._posPaintCatalog = paintCatalog;
  window._posPaintCart = paintCart;

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>Kasir / Point of Sale (POS)</h2>
        <p>Tagih sesi meja billiard, F&amp;B &amp; Pro Shop dengan QRIS barcode real-time, Transfer, EDC, atau Tunai.</p>
      </div>
      <button class="btn btn-outline btn-sm" onclick="posReset()">${ico('x')} Bersihkan Keranjang</button>
    </div>

    <div class="pos-layout">
      <div>
        <div class="panel" style="margin-bottom:16px">
          <div class="panel-head" style="margin-bottom:10px">
            <div><h3>1. Pilih Sesi Meja Aktif (Opsional)</h3><p>Otomatis menarik tagihan sewa &amp; F&amp;B meja</p></div>
          </div>
          ${ongoing.length ? `<div class="pos-sessions-strip">${ongoing.map(s => `
            <button type="button" class="pos-sess-chip ${Number(st.sessionId) === s.id ? 'selected' : ''}" onclick="posSelectSession(${Number(st.sessionId) === s.id ? null : s.id})">
              <b>${esc(s.table_name)}</b>
              <small>${esc(s.customer_name || 'Walk-in')}</small>
              <span class="mono">${esc(hms(s.elapsed_seconds || 0))}${Number(s.food_total) > 0 ? ' +F&B' : ''}</span>
            </button>`).join('')}</div>`
            : `<p class="muted" style="margin:0;font-size:12.5px">Tidak ada sesi meja aktif — Anda dapat langsung memproses transaksi Pro Shop / F&amp;B.</p>`}
        </div>

        <div class="panel">
          <div class="panel-head"><div><h3>2. Katalog F&amp;B &amp; Pro Shop</h3></div></div>
          <div class="toolbar">
            <div class="search-box">${ico('search')}<input id="posSearch" placeholder="Cari produk atau menu..." value="${esc(st.q)}"></div>
            <div class="chip-tabs">
              ${[['all', 'Semua'], ['food', 'F&B'], ['product', 'Pro Shop']].map(([k, l]) =>
                `<button type="button" class="chip-tab ${st.tab === k ? 'active' : ''}" onclick="posSetTab('${k}')">${l}</button>`
              ).join('')}
            </div>
          </div>
          <div id="posCatalogGrid"></div>
        </div>
      </div>

      <aside class="pos-cart">
        <div class="pos-cart-head">
          <div>
            <h3>Ringkasan Tagihan</h3>
            <small>${st.sessionSnap ? `Meja: ${esc(st.sessionSnap.table_name)}` : 'Transaksi Walk-in'}</small>
          </div>
          ${ico('receipt')}
        </div>
        <div class="pos-cart-body" id="posCartBody"></div>
        <div class="pos-cart-foot" id="posCartFoot"></div>
      </aside>
    </div>`;

  $('#posSearch').oninput = e => { st.q = e.target.value; paintCatalog(); };
  paintCatalog();
  paintCart();
};

function posSelectSession(id) { CZ.posState.sessionId = id; CZ.posState.paidInput = ''; CZ.views.pos(); }
function posSetTab(t) { CZ.posState.tab = t; CZ.views.pos(); }
function posSetMethod(m) { CZ.posState.method = m; CZ.posState.paidInput = ''; window._posPaintCart(); }
function posQuickCash(val) { CZ.posState.paidInput = String(val); window._posPaintCart(); }
function posReset() { CZ.posState = { sessionId: null, sessionSnap: null, customerId: null, cart: [], discount: 0, method: 'qris', paidInput: '', refNo: '', notes: '', tab: 'all', q: '', applyMin: true }; CZ.views.pos(); }
function posAddCart(type, id) {
  const it = (window._posCatalog || []).find(x => x.type === type && x.id === id);
  if (!it) return;
  const ex = CZ.posState.cart.find(c => c.type === type && c.id === id);
  if (ex) {
    if (ex.quantity >= it.stock) return toast(`Maksimal stok ${it.name} adalah ${it.stock}.`, 'warning');
    ex.quantity++;
  } else {
    CZ.posState.cart.push({ type, id, name: it.name, price: it.price, stock: it.stock, quantity: 1 });
  }
  CZ.posState.paidInput = '';
  window._posPaintCart();
}
function posCartQty(idx, delta) {
  const c = CZ.posState.cart[idx];
  if (!c) return;
  const next = c.quantity + delta;
  if (next <= 0) CZ.posState.cart.splice(idx, 1);
  else if (next > c.stock) return toast(`Stok maksimal hanya ${c.stock}.`, 'warning');
  else c.quantity = next;
  CZ.posState.paidInput = '';
  window._posPaintCart();
}
async function submitPosCheckout(computedTotal) {
  const st = CZ.posState;
  const paidVal = st.paidInput === '' ? computedTotal : Math.max(0, Number(st.paidInput || 0));
  const btn = $('#posCheckoutBtn');
  if (btn) btn.disabled = true;
  try {
    const res = await api('/api/pos/checkout', {
      method: 'POST',
      body: JSON.stringify({
        session_id: st.sessionId || null,
        apply_minimum: st.applyMin,
        customer_id: st.customerId || st.sessionSnap?.customer_id || null,
        table_id: st.sessionSnap?.table_id || null,
        discount: Number(st.discount || 0),
        items: st.cart.map(c => ({ type: c.type, id: c.id, quantity: c.quantity })),
        payment: paidVal > 0 ? { method: st.method, amount: paidVal, reference_number: st.refNo } : null
      })
    });
    toast(res.message || 'Transaksi berhasil!');
    CZ.posState = { sessionId: null, sessionSnap: null, customerId: null, cart: [], discount: 0, method: 'qris', paidInput: '', refNo: '', notes: '', tab: 'all', q: '', applyMin: true };
    renderUnifiedReceiptPage(res.transaction, res.payment_status === 'paid' ? 'Pembayaran Berhasil & Lunas!' : 'Tagihan POS Disimpan');
  } catch (e) {
    toast(e.message, 'error');
    if (btn) btn.disabled = false;
  }
}

// ============================================================
// 2. FOOD ORDERS (Slide-Over Drawer + Fixed Cancellation Timeline + Full-Page Composer)
// ============================================================
let foodFilter = '';

CZ.views.food = async function () {
  const params = new URLSearchParams();
  if (foodFilter) params.set('status', foodFilter);
  const d = await api('/api/food-orders?' + params.toString());

  const rows = (d.data || []).map(o => {
    let acts = `<button class="btn btn-outline btn-xs" onclick="openFoodDetailModal(${o.id})">Detail</button>`;
    if (CZ.me.role !== 'customer') {
      const next = {
        pending: `<button class="btn btn-soft-gold btn-xs" onclick="updateFoodStatus(${o.id},'preparing')">Proses</button>`,
        preparing: `<button class="btn btn-soft-blue btn-xs" onclick="updateFoodStatus(${o.id},'delivering')">Antar</button>`,
        delivering: `<button class="btn btn-soft-emerald btn-xs" onclick="updateFoodStatus(${o.id},'completed')">Selesai</button>`
      }[o.status] || '';
      const cancelBtn = ['pending', 'preparing'].includes(o.status)
        ? `<button class="btn btn-danger btn-xs" onclick="updateFoodStatus(${o.id},'cancelled')">Batal</button>` : '';
      acts = `<div class="cell-actions">${acts}${next}${cancelBtn}</div>`;
    }
    return `<tr>
      <td><span class="cell-main mono" style="font-size:12px">${esc(o.order_code)}</span><span class="cell-sub">${esc(dateTimeID(o.order_date))}</span></td>
      <td><span class="cell-main">${esc(o.table_name)}</span>${o.session_code ? `<span class="cell-sub mono">${esc(o.session_code)}</span>` : ''}</td>
      <td>${esc(o.customer_name || 'Walk-in')}</td>
      <td style="max-width:240px;white-space:normal">${esc(o.items_summary || '-')}</td>
      <td class="mono fw-700">${esc(money(o.total_amount))}</td>
      <td>${pill(o.status)}</td>
      <td>${acts}</td>
    </tr>`;
  });

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>Pesanan Makanan &amp; Minuman</h2>
        <p>${CZ.me.role === 'customer' ? 'Pesan makanan & minuman dengan foto lengkap langsung ke meja Anda.' : 'Kelola antrean dapur, pengantaran ke meja & pembatalan otomatis menghentikan pengantaran.'}</p>
      </div>
      <div class="bar-actions">
        <button class="btn btn-primary btn-sm" onclick="openFoodOrderModal()">${ico('plus')} Buat Pesanan F&amp;B</button>
      </div>
    </div>

    <div class="toolbar">
      <div class="chip-tabs">
        ${[['', 'Semua'], ['pending', 'Menunggu'], ['preparing', 'Diproses'], ['delivering', 'Diantar'], ['completed', 'Selesai'], ['cancelled', 'Dibatalkan']].map(([k, l]) =>
          `<button class="chip-tab ${foodFilter === k ? 'active' : ''}" onclick="setFoodFilter('${k}')">${l}</button>`
        ).join('')}
      </div>
    </div>

    <div class="panel panel-tight">
      ${dataTable(['Kode', 'Meja', 'Pelanggan', 'Daftar Menu', 'Total', 'Status', 'Aksi'], rows, 'Belum ada pesanan makanan/minuman.')}
    </div>`;
};
function setFoodFilter(f) { foodFilter = f; CZ.views.food(); }

async function updateFoodStatus(id, status) {
  if (status === 'cancelled') {
    const ok = await confirmDialog({
      title: 'Batalkan Pesanan F&B',
      message: 'Batalkan pesanan ini? Status pengantaran akan dihentikan (Tidak Diantar) dan stok menu dikembalikan otomatis.',
      confirmText: 'Ya, Batalkan',
      danger: true
    });
    if (!ok) return;
  }
  try {
    const r = await api(`/api/food-orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast(r.message || 'Status pesanan diperbarui.');
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

// Upgraded Slide-Over Detail Drawer with Vertical Delivery Timeline
async function openFoodDetailModal(id) {
  try {
    const r = await api(`/api/food-orders/${id}`);
    const o = r.data;
    const isCancelled = o.status === 'cancelled';
    const staffName = (o.delivery && o.delivery[0]?.staff_name) || '-';
    const delivTime = o.delivery && o.delivery[0]?.delivery_time;

    let timelineHtml = '';
    if (isCancelled) {
      timelineHtml = `
        <div class="cancelled-banner">
          ${ico('x')}
          <div>
            <b style="display:block">Pengantaran Dihentikan — Tidak Diantar</b>
            <small style="font-weight:500">Pesanan telah dibatalkan &amp; stok menu sudah dikembalikan ke inventaris dapur.</small>
          </div>
        </div>
        <div class="deliv-timeline" style="margin-top:14px">
          <div class="dt-step done"><span class="dt-dot"></span><div><b>Pesanan Dibuat</b><small>${esc(dateTimeID(o.order_date))}</small></div></div>
          <div class="dt-step cancelled"><span class="dt-dot"></span><div><b class="text-red">Dibatalkan (Tidak Diantar)</b><small>Oleh ${esc(staffName !== '-' ? staffName : 'Sistem / Staf')}</small></div></div>
        </div>`;
    } else {
      const stageMap = { pending: 0, preparing: 1, delivering: 2, completed: 3 };
      const cur = stageMap[o.status] ?? 0;
      const steps = [
        ['Pesanan Diterima', 'Menunggu antrean dapur', 0],
        ['Sedang Diproses Dapur', 'Dimasak / disiapkan barista', 1],
        ['Sedang Diantar ke Meja', `Oleh ${staffName} menuju ${o.table_name}`, 2],
        ['Selesai Diterima', delivTime ? dateTimeID(delivTime) : `Telah diantar ke ${o.table_name}`, 3]
      ];
      timelineHtml = `<div class="deliv-timeline">${steps.map(([lbl, sub, idx]) => {
        const cls = cur > idx ? 'done' : cur === idx ? (cur === 3 ? 'done' : 'active') : '';
        return `<div class="dt-step ${cls}"><span class="dt-dot"></span><div><b>${esc(lbl)}</b><small>${esc(sub)}</small></div></div>`;
      }).join('')}</div>`;
    }

    let footerActs = `<button class="btn btn-outline btn-sm" onclick="closeModal()">Tutup</button>`;
    if (CZ.me.role !== 'customer' && !isCancelled && o.status !== 'completed') {
      if (o.status === 'pending') footerActs += `<button class="btn btn-danger btn-sm" onclick="closeModal();updateFoodStatus(${o.id},'cancelled')">Batalkan</button><button class="btn btn-primary btn-sm" onclick="closeModal();updateFoodStatus(${o.id},'preparing')">Proses Dapur</button>`;
      if (o.status === 'preparing') footerActs += `<button class="btn btn-danger btn-sm" onclick="closeModal();updateFoodStatus(${o.id},'cancelled')">Batalkan</button><button class="btn btn-primary btn-sm" onclick="closeModal();updateFoodStatus(${o.id},'delivering')">Antar ke Meja</button>`;
      if (o.status === 'delivering') footerActs += `<button class="btn btn-primary btn-sm" onclick="closeModal();updateFoodStatus(${o.id},'completed')">Tandai Selesai</button>`;
    }

    openDrawer({
      title: `Pesanan ${o.order_code}`,
      subtitle: `${o.table_name} · ${o.customer_name || 'Walk-in'}`,
      body: `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
          ${pill(o.status)}
          <small class="muted">${esc(dateTimeID(o.order_date))}</small>
        </div>
        ${dataTable(['Menu', 'Qty', 'Harga', 'Subtotal'], (o.items || []).map(it => `
          <tr>
            <td><b>${esc(it.menu_name)}</b>${it.notes ? `<span class="cell-sub">${esc(it.notes)}</span>` : ''}</td>
            <td class="mono">${esc(it.quantity)}</td>
            <td class="mono">${esc(money(it.price))}</td>
            <td class="mono fw-700">${esc(money(it.subtotal))}</td>
          </tr>`))}
        <div class="calc-box" style="margin:14px 0 18px">
          <div class="summary-row total" style="font-size:16px"><span>Total Pesanan</span><span>${esc(money(o.total_amount))}</span></div>
          ${o.notes ? `<small class="muted">Catatan: ${esc(o.notes)}</small>` : ''}
        </div>
        <h4 style="font-size:13.5px;margin-bottom:8px;color:var(--ink)">Status &amp; Riwayat Pengantaran</h4>
        ${timelineHtml}`,
      footer: footerActs
    });
  } catch (e) { toast(e.message, 'error'); }
}

// Redirect to Dedicated Full-Page F&B Order Composer (no cramped popup!)
function openFoodOrderModal(preTableId = null, preSessionId = null) {
  CZ.foodDraft = { tableId: preTableId || null, sessionId: preSessionId || null, cat: '', q: '', notes: '', cart: {} };
  CZ.go('foodOrderPage');
}

CZ.views.foodOrderPage = async function () {
  const [mRes, cRes, tRes] = await Promise.all([api('/api/menus'), api('/api/menu-categories'), api('/api/tables')]);
  const menus = (mRes.data || []).filter(m => m.stock > 0);
  const cats = cRes.data || [];
  const tables = (tRes.data || []).filter(t => t.status !== 'maintenance');
  const fd = CZ.foodDraft;
  if (!tables.length) {
    $('#content').innerHTML = emptyState('table', 'Tidak ada meja aktif', 'Semua meja sedang maintenance.', `<button class="btn btn-outline btn-sm" onclick="CZ.go('food')">Kembali</button>`);
    return;
  }
  if (!fd.tableId || !tables.some(t => t.id === Number(fd.tableId))) fd.tableId = tables[0].id;

  const q = (fd.q || '').toLowerCase();
  const shown = menus.filter(m => {
    if (fd.cat && String(m.category_id) !== String(fd.cat)) return false;
    if (q && !m.menu_name.toLowerCase().includes(q)) return false;
    return true;
  });
  const cartItems = Object.entries(fd.cart).filter(([, qty]) => qty > 0).map(([id, qty]) => {
    const m = menus.find(x => x.id === Number(id));
    return m ? { m, qty, sub: Number(m.price) * qty } : null;
  }).filter(Boolean);
  const total = cartItems.reduce((s, x) => s + x.sub, 0);

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('food')">← Kembali ke Pesanan F&amp;B</button>
      <span class="muted" style="font-size:12.5px">Pesanan otomatis terhubung ke sesi aktif meja bila tersedia</span>
    </div>

    <div class="checkout-page-grid" style="grid-template-columns:minmax(0,1.45fr) minmax(320px,0.75fr)">
      <div>
        <div class="panel" style="margin-bottom:16px">
          <h3 style="margin-bottom:10px;font-size:15px">1. Antar ke Meja</h3>
          <div class="dur-chips">
            ${tables.map(t => `<button type="button" class="dur-chip ${Number(fd.tableId) === t.id ? 'active' : ''}" onclick="CZ.foodDraft.tableId=${t.id};CZ.views.foodOrderPage()">${esc(t.table_name)} ${t.status === 'occupied' ? '• Main' : ''}</button>`).join('')}
          </div>
        </div>
        <div class="panel">
          <div class="toolbar">
            <div class="search-box">${ico('search')}<input id="fopSearch" placeholder="Cari makanan atau minuman..." value="${esc(fd.q || '')}"></div>
            <div class="chip-tabs">
              <button class="chip-tab ${!fd.cat ? 'active' : ''}" onclick="CZ.foodDraft.cat='';CZ.views.foodOrderPage()">Semua</button>
              ${cats.map(c => `<button class="chip-tab ${String(fd.cat) === String(c.id) ? 'active' : ''}" onclick="CZ.foodDraft.cat='${c.id}';CZ.views.foodOrderPage()">${esc(c.category_name)}</button>`).join('')}
            </div>
          </div>
          <div class="photo-shop-grid" style="grid-template-columns:repeat(auto-fill,minmax(195px,1fr))">
            ${shown.map(m => {
              const qty = Number(fd.cart[m.id] || 0);
              return `
                <article class="photo-card">
                  <div class="photo-card-media">
                    ${imgTag(m.image, m.menu_name, '', 'food')}
                    <span class="photo-card-badge">${esc(m.category_name || 'F&B')}</span>
                    <span class="photo-card-stock">Stok ${esc(m.stock)}</span>
                  </div>
                  <div class="photo-card-body">
                    <h4>${esc(m.menu_name)}</h4>
                    <p>${esc(m.description || 'Menu segar siap diantar ke meja.')}</p>
                    <div class="photo-card-foot">
                      <span class="photo-price" style="font-size:13px">${esc(money(m.price))}</span>
                      ${qty > 0
                        ? `<div class="qty-step"><button type="button" onclick="fopQty(${m.id},-1,${m.stock})">−</button><span>${qty}</span><button type="button" onclick="fopQty(${m.id},1,${m.stock})">+</button></div>`
                        : `<button type="button" class="btn btn-soft-emerald btn-xs" onclick="fopQty(${m.id},1,${m.stock})">${ico('plus')} Pilih</button>`}
                    </div>
                  </div>
                </article>`;
            }).join('')}
          </div>
        </div>
      </div>

      <aside class="panel checkout-sticky">
        <div class="panel-head"><div><h3>Keranjang Pesanan</h3><p>Meja: <b>${esc(tables.find(t => t.id === Number(fd.tableId))?.table_name || '-')}</b></p></div></div>
        <div class="inv-lines" style="max-height:280px;overflow-y:auto">
          ${cartItems.length ? cartItems.map(x => `
            <div class="inv-line">
              <div><b>${esc(x.m.menu_name)}</b><small>${esc(x.qty)} × ${esc(money(x.m.price))}</small></div>
              <strong class="mono">${esc(money(x.sub))}</strong>
            </div>`).join('') : emptyState('food', 'Belum ada menu', 'Pilih menu dari katalog bergambar di samping.')}
        </div>
        <div class="field" style="margin-top:12px"><label>Catatan untuk Dapur</label><input id="fopNotes" value="${esc(fd.notes)}" placeholder="Contoh: Es sedikit, sambal pisah"></div>
        <div class="calc-box">
          <div class="summary-row total"><span>Total</span><span>${esc(money(total))}</span></div>
        </div>
        <button class="btn btn-primary btn-lg btn-block" id="fopSubmit" style="margin-top:12px" ${cartItems.length ? '' : 'disabled'}>
          ${ico('check')} Kirim ke Dapur &amp; Bar
        </button>
      </aside>
    </div>`;

  $('#fopSearch').onkeydown = e => { if (e.key === 'Enter') { fd.q = e.target.value; CZ.views.foodOrderPage(); } };
  $('#fopNotes').oninput = e => { fd.notes = e.target.value; };
  $('#fopSubmit').onclick = async () => {
    const btn = $('#fopSubmit');
    btn.disabled = true;
    try {
      const r = await api('/api/food-orders', {
        method: 'POST',
        body: JSON.stringify({
          table_id: Number(fd.tableId),
          session_id: fd.sessionId || null,
          notes: fd.notes,
          items: cartItems.map(x => ({ id: x.m.id, quantity: x.qty }))
        })
      });
      toast(r.message || 'Pesanan dikirim ke dapur!');
      CZ.go('food');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
};
function fopQty(id, delta, max) {
  const cur = Number(CZ.foodDraft.cart[id] || 0);
  const next = Math.max(0, Math.min(max, cur + delta));
  if (next === 0) delete CZ.foodDraft.cart[id];
  else CZ.foodDraft.cart[id] = next;
  CZ.views.foodOrderPage();
}

// ============================================================
// 3. PRODUCTS, INVENTORY LOGS & CUSTOMER PHOTO PRO SHOP
// ============================================================
let prodTab = 'list';
let prodFilter = { q: '', cat: '', low: false };
let shopCatFilter = '';
let shopSearchQ = '';

CZ.views.products = async function () {
  if (CZ.me.role === 'customer') return renderCustomerShop();

  const catRes = await api('/api/product-categories');
  const cats = catRes.data || [];
  window._prodCats = cats;

  if (prodTab === 'logs') {
    const lr = await api('/api/inventory-logs');
    const rows = (lr.data || []).map(l => `<tr>
      <td>${esc(dateTimeID(l.created_at))}</td>
      <td><span class="cell-main">${esc(l.product_name)}</span><span class="cell-sub mono">${esc(l.product_code)}</span></td>
      <td>${pill(l.movement_type)}</td>
      <td class="mono fw-700">${l.movement_type === 'out' ? '-' : l.movement_type === 'in' ? '+' : ''}${esc(l.quantity)}</td>
      <td class="mono">${esc(l.stock_before)} → <b>${esc(l.stock_after)}</b></td>
      <td>${esc(l.staff_name || '-')}</td>
      <td>${esc(l.description || '-')}</td>
    </tr>`);
    $('#content').innerHTML = `
      <div class="section-bar">
        <div><h2>Inventaris &amp; Log Mutasi Stok</h2><p>Riwayat lengkap barang masuk, keluar, dan penyesuaian stok.</p></div>
        <div class="bar-actions"><button class="btn btn-outline btn-sm" onclick="prodTab='list';CZ.views.products()">Kembali ke Produk</button></div>
      </div>
      <div class="panel panel-tight">${dataTable(['Waktu', 'Produk', 'Jenis', 'Jumlah', 'Perubahan Stok', 'Petugas', 'Keterangan'], rows, 'Belum ada log mutasi stok.')}</div>`;
    return;
  }

  const params = new URLSearchParams({ all: '1' });
  if (prodFilter.q) params.set('q', prodFilter.q);
  if (prodFilter.cat) params.set('category_id', prodFilter.cat);
  if (prodFilter.low) params.set('low_stock', '1');
  const d = await api('/api/products?' + params.toString());
  const list = d.data || [];
  window._productsCache = list;

  const rows = list.map(p => {
    const isLow = p.stock <= p.minimum_stock;
    return `<tr>
      <td><div style="display:flex;align-items:center;gap:10px">${imgTag(p.image, p.product_name, 'table-thumb', 'product')}<div><span class="cell-main">${esc(p.product_name)}</span><span class="cell-sub mono">${esc(p.product_code)}</span></div></div></td>
      <td>${esc(p.category_name || '-')}</td>
      <td class="mono fw-700">${esc(money(p.price))}</td>
      <td><span class="mono fw-700">${esc(p.stock)}</span>${isLow ? `<span class="low-stock-tag">TIPIS</span>` : ''}<span class="cell-sub">min. ${esc(p.minimum_stock)}</span></td>
      <td>${pill(p.status)}</td>
      <td><div class="cell-actions">
        <button class="btn btn-soft-emerald btn-xs" onclick="openStockModal(${p.id})">Stok</button>
        ${CZ.me.role === 'admin' ? `
          <button class="btn btn-ghost btn-xs" onclick="openProductModal(${p.id})">${ico('edit')}</button>
          <button class="btn btn-danger btn-xs" onclick="deleteProduct(${p.id},'${esc(p.product_name)}')">${ico('trash')}</button>` : ''}
      </div></td>
    </tr>`;
  });

  $('#content').innerHTML = `
    <div class="section-bar">
      <div><h2>Produk Billiard &amp; Pro Shop (${list.length} Item)</h2><p>Seluruh katalog stick, shaft, tip, bola &amp; perawatan dilengkapi foto.</p></div>
      <div class="bar-actions">
        <button class="btn btn-outline btn-sm" onclick="prodTab='logs';CZ.views.products()">${ico('history')} Log Stok</button>
        ${CZ.me.role === 'admin' ? `<button class="btn btn-outline btn-sm" onclick="openCategoryModal('product')">${ico('plus')} Kategori</button>
        <button class="btn btn-primary btn-sm" onclick="openProductModal()">${ico('plus')} Tambah Produk</button>` : ''}
      </div>
    </div>

    <div class="panel panel-tight">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line)">
        <div class="toolbar" style="margin:0">
          <div class="search-box">${ico('search')}<input id="prodSearch" placeholder="Cari kode atau nama produk..." value="${esc(prodFilter.q)}"></div>
          <select id="prodCat">
            <option value="">Semua Kategori</option>
            ${cats.map(c => `<option value="${c.id}" ${Number(prodFilter.cat) === c.id ? 'selected' : ''}>${esc(c.category_name)}</option>`).join('')}
          </select>
          <button class="chip-tab ${prodFilter.low ? 'active' : ''}" id="prodLowBtn">Stok Tipis Saja</button>
        </div>
      </div>
      ${dataTable(['Produk', 'Kategori', 'Harga', 'Stok', 'Status', 'Aksi'], rows, 'Belum ada data produk.')}
    </div>`;

  $('#prodSearch').onkeydown = e => { if (e.key === 'Enter') { prodFilter.q = e.target.value.trim(); CZ.views.products(); } };
  $('#prodCat').onchange = e => { prodFilter.cat = e.target.value; CZ.views.products(); };
  $('#prodLowBtn').onclick = () => { prodFilter.low = !prodFilter.low; CZ.views.products(); };
};

async function renderCustomerShop() {
  const [pRes, cRes] = await Promise.all([api('/api/products'), api('/api/product-categories')]);
  const allProds = (pRes.data || []).filter(p => p.stock > 0);
  const cats = cRes.data || [];
  const q = shopSearchQ.toLowerCase();
  const prods = allProds.filter(p => {
    if (shopCatFilter && String(p.category_id) !== String(shopCatFilter)) return false;
    if (q && !p.product_name.toLowerCase().includes(q) && !String(p.description || '').toLowerCase().includes(q)) return false;
    return true;
  });
  const cartCount = CZ.shopCart.reduce((s, c) => s + c.quantity, 0);
  const cartTotal = CZ.shopCart.reduce((s, c) => s + c.quantity * c.price, 0);
  window._shopProducts = allProds;

  $('#content').innerHTML = `
    <div class="section-bar">
      <div><h2>Pro Shop CueZone</h2><p>Koleksi lengkap perlengkapan billiard profesional — bayar langsung via QRIS, Transfer, atau di kasir.</p></div>
      <div class="bar-actions">
        <button class="btn btn-outline btn-sm" onclick="CZ.go('productOrders')">Pesanan Saya</button>
        <button class="btn btn-primary btn-sm" onclick="CZ.go('shopCart')">${ico('cart')} Keranjang (${cartCount})</button>
      </div>
    </div>
    <div class="toolbar">
      <div class="search-box">${ico('search')}<input id="shopSearch" placeholder="Cari stick, tip, chalk, bola..." value="${esc(shopSearchQ)}"></div>
      <div class="chip-tabs">
        <button type="button" class="chip-tab ${!shopCatFilter ? 'active' : ''}" onclick="shopCatFilter='';renderCustomerShop()">Semua (${allProds.length})</button>
        ${cats.map(c => `<button type="button" class="chip-tab ${String(shopCatFilter) === String(c.id) ? 'active' : ''}" onclick="shopCatFilter='${c.id}';renderCustomerShop()">${esc(c.category_name)}</button>`).join('')}
      </div>
    </div>
    <div class="photo-shop-grid">
      ${prods.length ? prods.map(p => {
        const inCart = CZ.shopCart.find(c => c.id === p.id);
        return `
          <article class="photo-card">
            <div class="photo-card-media">
              ${imgTag(p.image, p.product_name, '', 'product')}
              <span class="photo-card-badge">${esc(p.category_name || 'Pro Shop')}</span>
              <span class="photo-card-stock ${p.stock <= p.minimum_stock ? 'low' : ''}">Stok ${esc(p.stock)}</span>
            </div>
            <div class="photo-card-body">
              <h4>${esc(p.product_name)}</h4>
              <p>${esc(p.description || 'Perlengkapan billiard berkualitas.')}</p>
              <div class="photo-card-foot">
                <span class="photo-price">${esc(money(p.price))}</span>
                ${inCart
                  ? `<div class="qty-step"><button onclick="shopGridQty(${p.id},-1)">−</button><span>${inCart.quantity}</span><button onclick="shopGridQty(${p.id},1)">+</button></div>`
                  : `<button class="btn btn-primary btn-xs" onclick="addToShopCart(${p.id})">${ico('plus')} Beli</button>`}
              </div>
            </div>
          </article>`;
      }).join('') : emptyState('bag', 'Produk tidak ditemukan', 'Coba kata kunci atau kategori lain.')}
    </div>
    ${cartCount > 0 ? `
      <div class="floating-cart-bar">
        <div>
          <b>${cartCount} Item di Keranjang Pro Shop</b>
          <small>Total: ${esc(money(cartTotal))}</small>
        </div>
        <button class="btn btn-gold" onclick="CZ.go('shopCart')">Lanjut ke Checkout &amp; Pembayaran →</button>
      </div>` : ''}`;
  $('#shopSearch').onkeydown = e => { if (e.key === 'Enter') { shopSearchQ = e.target.value; renderCustomerShop(); } };
}
function addToShopCart(id) {
  const p = (window._shopProducts || []).find(x => x.id === id);
  if (!p) return;
  CZ.shopCart.push({ id: p.id, name: p.product_name, image: p.image, price: Number(p.price), stock: p.stock, quantity: 1 });
  toast(`${p.product_name} ditambahkan ke keranjang.`);
  renderCustomerShop();
}
function shopGridQty(id, delta) {
  const idx = CZ.shopCart.findIndex(x => x.id === id);
  if (idx < 0) return;
  const next = CZ.shopCart[idx].quantity + delta;
  if (next <= 0) CZ.shopCart.splice(idx, 1);
  else if (next > CZ.shopCart[idx].stock) return toast(`Stok maksimal ${CZ.shopCart[idx].stock}.`, 'warning');
  else CZ.shopCart[idx].quantity = next;
  renderCustomerShop();
}

// Dedicated Full-Page Pro Shop Checkout (NO cramped popup!)
CZ.views.shopCart = async function () {
  if (!CZ.shopCart.length) {
    $('#content').innerHTML = emptyState('cart', 'Keranjang Pro Shop kosong', 'Yuk pilih perlengkapan billiard favorit Anda!', `<button class="btn btn-primary btn-sm" onclick="CZ.go('products')">Belanja di Pro Shop</button>`);
    return;
  }
  const subtotal = CZ.shopCart.reduce((s, c) => s + c.price * c.quantity, 0);
  const taxPct = Number(CZ.settings.tax_percentage || 0);
  const tax = Math.round(subtotal * taxPct / 100);
  const grand = subtotal + tax;
  let payNow = true;

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('products')">← Kembali ke Pro Shop</button>
    </div>
    <div class="checkout-page-grid">
      <div class="panel">
        <div class="panel-head"><div><h3>Keranjang Belanja (${CZ.shopCart.reduce((s, c) => s + c.quantity, 0)} Item)</h3></div></div>
        <div class="inv-lines">
          ${CZ.shopCart.map((c, i) => `
            <div class="inv-line">
              <div style="display:flex;align-items:center;gap:12px">
                ${imgTag(c.image, c.name, 'table-thumb', 'product')}
                <div><b>${esc(c.name)}</b><small>${esc(money(c.price))} / unit</small></div>
              </div>
              <div style="display:flex;align-items:center;gap:10px">
                <div class="qty-step">
                  <button onclick="shopCartPageQty(${i},-1)">−</button>
                  <span>${c.quantity}</span>
                  <button onclick="shopCartPageQty(${i},1)">+</button>
                </div>
                <strong class="mono" style="min-width:85px;text-align:right">${esc(money(c.price * c.quantity))}</strong>
              </div>
            </div>`).join('')}
        </div>
        <div class="field" style="margin-top:14px"><label>Catatan Pesanan (opsional)</label><input id="scNotes" placeholder="Contoh: Ambil di kasir saat jadwal main malam ini"></div>
        <div class="calc-box">
          <div class="summary-row"><span>Subtotal</span><span class="mono">${esc(money(subtotal))}</span></div>
          ${tax > 0 ? `<div class="summary-row"><span>Pajak (${esc(taxPct)}%)</span><span class="mono">${esc(money(tax))}</span></div>` : ''}
          <div class="summary-row total"><span>TOTAL</span><span>${esc(money(grand))}</span></div>
        </div>
      </div>

      <div class="panel checkout-sticky">
        <div class="panel-head"><div><h3>Pembayaran Pro Shop</h3><p>Bayar langsung sekarang atau saat ambil di kasir</p></div></div>
        <div class="toggle-row">
          <div><b>Bayar Sekarang (Online)</b><small>QRIS barcode, Transfer Bank, atau EDC</small></div>
          <label class="switch"><input type="checkbox" id="scPayNow" checked><span></span></label>
        </div>
        <div id="scPayWidget"></div>
        <button class="btn btn-primary btn-lg btn-block" id="scSubmit" style="margin-top:14px">${ico('check')} Buat Pesanan &amp; Bayar (${esc(money(grand))})</button>
      </div>
    </div>`;

  const widget = mountPaymentWidget($('#scPayWidget'), { amount: grand, refCode: 'PO' + Date.now().toString().slice(-6), initialMethod: 'qris' });
  $('#scPayNow').onchange = e => {
    payNow = e.target.checked;
    $('#scPayWidget').classList.toggle('hide', !payNow);
    $('#scSubmit').innerHTML = payNow ? `${ico('check')} Buat Pesanan &amp; Bayar (${esc(money(grand))})` : `${ico('check')} Buat Pesanan (Bayar di Kasir)`;
  };
  $('#scSubmit').onclick = async () => {
    const btn = $('#scSubmit');
    btn.disabled = true;
    try {
      const orderRes = await api('/api/product-orders', {
        method: 'POST',
        body: JSON.stringify({ items: CZ.shopCart.map(c => ({ id: c.id, quantity: c.quantity })), notes: $('#scNotes').value.trim() })
      });
      if (payNow && orderRes.transaction_id) {
        const p = widget.getState();
        await api('/api/payments', {
          method: 'POST',
          body: JSON.stringify({ transaction_id: orderRes.transaction_id, payment_method: p.method, amount: p.amount, reference_number: p.reference_number })
        });
      }
      widget.destroy();
      CZ.shopCart = [];
      toast('Pesanan Pro Shop berhasil diproses!');
      const txDetail = await api(`/api/transactions/${orderRes.transaction_id}`);
      renderUnifiedReceiptPage(txDetail.data, payNow ? 'Pembelian Pro Shop Lunas!' : 'Pesanan Pro Shop Dibuat');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
};
function shopCartPageQty(idx, delta) {
  const c = CZ.shopCart[idx];
  if (!c) return;
  const next = c.quantity + delta;
  if (next <= 0) CZ.shopCart.splice(idx, 1);
  else if (next > c.stock) return toast(`Stok maksimal ${c.stock}.`, 'warning');
  else c.quantity = next;
  CZ.views.shopCart();
}

function openProductModal(id = null) {
  CZ.editingProductId = id ? Number(id) : null;
  CZ.go('productEditor');
}

CZ.views.productEditor = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('products');
  const [pRes, cRes] = await Promise.all([api('/api/products?all=1'), api('/api/product-categories')]);
  const all = pRes.data || [];
  const cats = cRes.data || [];
  const existing = CZ.editingProductId ? all.find(x => x.id === Number(CZ.editingProductId)) : null;

  const state = {
    product_code: existing?.product_code || `PRD${String(all.length + 1).padStart(3, '0')}`,
    product_name: existing?.product_name || '',
    category_id: existing?.category_id || (cats[0]?.id || ''),
    price: existing?.price ?? 150000,
    stock: existing?.stock ?? 10,
    minimum_stock: existing?.minimum_stock ?? 3,
    status: existing?.status || 'active',
    image: existing?.image || catalogImg('', 'product', existing?.product_name || ''),
    description: existing?.description || ''
  };

  const paintPreview = () => {
    const pv = $('#pePreview');
    if (!pv) return;
    const catName = cats.find(c => String(c.id) === String(state.category_id))?.category_name || 'Pro Shop';
    pv.innerHTML = `
      <article class="photo-card" style="box-shadow:var(--shadow)">
        <div class="photo-card-media">
          ${imgTag(state.image, state.product_name || 'Produk', '', 'product')}
          <span class="photo-card-badge">${esc(catName)}</span>
          <span class="photo-card-stock ${Number(state.stock) <= Number(state.minimum_stock) ? 'low' : ''}">Stok ${esc(state.stock)}</span>
        </div>
        <div class="photo-card-body">
          <h4>${esc(state.product_name || 'Nama Produk Baru')}</h4>
          <p>${esc(state.description || 'Deskripsi singkat perlengkapan billiard.')}</p>
          <div class="photo-card-foot">
            <span class="photo-price">${esc(money(state.price))}</span>
            ${pill(state.status)}
          </div>
        </div>
      </article>`;
  };

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('products')">← Kembali ke Produk &amp; Stok</button>
      <span class="muted" style="font-size:12.5px">${existing ? `Mode Edit · ${esc(existing.product_code)}` : 'Tambah Produk Pro Shop Baru'}</span>
    </div>
    <div class="studio-grid">
      <form id="peForm" class="panel">
        <div class="panel-head"><div><h3>${existing ? `Edit ${esc(existing.product_name)}` : 'Detail Produk Baru'}</h3><p>Pilih foto dari galeri bawaan atau masukkan URL gambar sendiri</p></div></div>
        <div class="form-grid-2">
          <div class="field"><label>Kode Produk *</label><input id="peCode" value="${esc(state.product_code)}" required></div>
          <div class="field"><label>Kategori</label>
            <select id="peCat">
              <option value="">— Tanpa Kategori —</option>
              ${cats.map(c => `<option value="${c.id}" ${String(state.category_id) === String(c.id) ? 'selected' : ''}>${esc(c.category_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field full"><label>Nama Produk *</label><input id="peName" value="${esc(state.product_name)}" placeholder="Contoh: Stick Billiard Carbon Pro" required></div>
          <div class="field"><label>Harga Jual (Rp) *</label><input type="number" id="pePrice" min="0" value="${state.price}" required></div>
          ${existing
            ? `<div class="field"><label>Status Produk</label><select id="peStatus"><option value="active" ${state.status === 'active' ? 'selected' : ''}>Aktif</option><option value="inactive" ${state.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select></div>`
            : `<div class="field"><label>Stok Awal *</label><input type="number" id="peStock" min="0" value="${state.stock}" required></div>`}
          <div class="field"><label>Batas Stok Minimum</label><input type="number" id="peMin" min="0" value="${state.minimum_stock}"></div>
          <div class="field"><label>URL Gambar (otomatis terisi dari galeri)</label><input id="peImg" value="${esc(state.image)}"></div>
          <div class="field full">
            <label>Galeri Foto Pro Shop</label>
            <div class="gallery-picker" id="peGallery">
              ${PRODUCT_CATALOG_GALLERY.map(([url, lbl]) => `
                <button type="button" class="gp-item ${state.image === url ? 'active' : ''}" data-url="${esc(url)}">
                  <img src="${esc(url)}" alt="${esc(lbl)}" loading="lazy">
                  <span>${esc(lbl)}</span>
                </button>`).join('')}
            </div>
          </div>
          <div class="field full"><label>Deskripsi Produk</label><textarea id="peDesc" rows="2">${esc(state.description)}</textarea></div>
        </div>
        <div class="bar-actions" style="margin-top:6px">
          <button type="submit" class="btn btn-primary btn-lg">${ico('check')} ${existing ? 'Simpan Perubahan' : 'Tambahkan Produk'}</button>
          <button type="button" class="btn btn-outline btn-lg" onclick="CZ.go('products')">Batal</button>
        </div>
      </form>
      <div class="studio-preview-card">
        <p class="eyebrow" style="margin-bottom:8px">PRATINJAU KARTU PRO SHOP</p>
        <div id="pePreview"></div>
      </div>
    </div>`;

  paintPreview();
  $('#peCode').oninput = e => { state.product_code = e.target.value; };
  $('#peCat').onchange = e => { state.category_id = e.target.value; paintPreview(); };
  $('#peName').oninput = e => { state.product_name = e.target.value; paintPreview(); };
  $('#pePrice').oninput = e => { state.price = Number(e.target.value || 0); paintPreview(); };
  $('#peMin').oninput = e => { state.minimum_stock = Number(e.target.value || 0); paintPreview(); };
  $('#peImg').oninput = e => { state.image = e.target.value; paintPreview(); };
  $('#peDesc').oninput = e => { state.description = e.target.value; paintPreview(); };
  const stEl = $('#peStatus'); if (stEl) stEl.onchange = e => { state.status = e.target.value; paintPreview(); };
  const stkEl = $('#peStock'); if (stkEl) stkEl.oninput = e => { state.stock = Number(e.target.value || 0); paintPreview(); };
  $$('#peGallery .gp-item').forEach(btn => {
    btn.onclick = () => {
      state.image = btn.dataset.url;
      $('#peImg').value = state.image;
      $$('#peGallery .gp-item').forEach(b => b.classList.toggle('active', b === btn));
      paintPreview();
    };
  });
  $('#peForm').onsubmit = async e => {
    e.preventDefault();
    try {
      if (existing) await api(`/api/products/${existing.id}`, { method: 'PUT', body: JSON.stringify(state) });
      else await api('/api/products', { method: 'POST', body: JSON.stringify(state) });
      toast(existing ? 'Produk diperbarui.' : 'Produk baru ditambahkan.');
      CZ.go('products');
    } catch (err) { toast(err.message, 'error'); }
  };
};

function openStockModal(id) {
  const p = (window._productsCache || []).find(x => x.id === id);
  if (!p) return;
  let type = 'in';
  let qty = 5;
  let desc = 'Restock supplier';

  openDrawer({
    title: 'Mutasi Stok Produk',
    subtitle: `${p.product_code} · Batas minimum: ${p.minimum_stock} unit`,
    body: `
      <div class="stock-preview-hero">
        ${imgTag(p.image, p.product_name, 'table-thumb', 'product')}
        <div style="min-width:0;flex:1">
          <b style="display:block;font-size:15px">${esc(p.product_name)}</b>
          <small class="muted">${esc(p.category_name || 'Pro Shop')} · ${esc(money(p.price))}</small>
        </div>
        ${p.stock <= p.minimum_stock ? `<span class="low-stock-tag">STOK TIPIS</span>` : pill('active')}
      </div>

      <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:6px">Pilih Jenis Mutasi</label>
      <div class="seg-tabs" id="skSegTabs">
        <button type="button" class="seg-tab in active" data-t="in">+ Masuk<small>Restock</small></button>
        <button type="button" class="seg-tab out" data-t="out">− Keluar<small>Rusak/Pakai</small></button>
        <button type="button" class="seg-tab adj" data-t="adjustment">= Opname<small>Set Akhir</small></button>
      </div>

      <div class="field">
        <label id="skQtyLabel">Jumlah Stok Masuk *</label>
        <input type="number" id="skQty" class="cash-big-input mono" min="0" value="${qty}">
        <div class="smart-cash-row" style="margin-bottom:0" id="skQuickBtns">
          ${[1, 5, 10, 25].map(n => `<button type="button" class="cash-chip" data-n="${n}">+${n}</button>`).join('')}
        </div>
      </div>

      <div class="stock-delta-bar" id="skDeltaBar"></div>

      <div class="field" style="margin-top:14px">
        <label>Keterangan Mutasi</label>
        <div class="reason-chips" style="margin-bottom:8px">
          ${['Restock supplier', 'Hasil stock opname', 'Barang rusak', 'Bonus / event'].map(r =>
            `<button type="button" class="reason-chip" data-rsn="${esc(r)}">${esc(r)}</button>`
          ).join('')}
        </div>
        <input id="skDesc" value="${esc(desc)}" placeholder="Catatan mutasi stok...">
      </div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Batal</button><button class="btn btn-primary btn-sm" id="saveStkBtn">${ico('check')} Simpan Mutasi Stok</button>`,
    onMount: bd => {
      const calc = () => {
        const before = Number(p.stock || 0);
        const after = type === 'in' ? before + qty : type === 'out' ? before - qty : qty;
        const bar = $('#skDeltaBar', bd);
        const lbl = $('#skQtyLabel', bd);
        lbl.textContent = type === 'in' ? 'Jumlah Stok Masuk *' : type === 'out' ? 'Jumlah Stok Keluar *' : 'Set Total Stok Akhir *';
        const invalid = after < 0;
        bar.innerHTML = `
          <div><small>Stok Saat Ini</small><strong>${before}</strong></div>
          <div style="font-size:20px;color:var(--muted)">→</div>
          <div><small>Stok Setelah Mutasi</small><strong class="${invalid ? 'down' : after > before ? 'up' : after < before ? 'down' : ''}">${invalid ? 'Kurang!' : after}</strong></div>`;
        $('#saveStkBtn', bd).disabled = invalid || (type !== 'adjustment' && qty <= 0);
      };
      calc();
      $$('#skSegTabs .seg-tab', bd).forEach(btn => {
        btn.onclick = () => {
          type = btn.dataset.t;
          $$('#skSegTabs .seg-tab', bd).forEach(b => b.classList.toggle('active', b === btn));
          if (type === 'adjustment') { qty = Number(p.stock); $('#skQty', bd).value = qty; }
          calc();
        };
      });
      $('#skQty', bd).oninput = e => { qty = Math.max(0, Math.floor(Number(e.target.value || 0))); calc(); };
      $$('#skQuickBtns button', bd).forEach(btn => {
        btn.onclick = () => { qty = Number(btn.dataset.n); $('#skQty', bd).value = qty; calc(); };
      });
      $$('[data-rsn]', bd).forEach(btn => {
        btn.onclick = () => { desc = btn.dataset.rsn; $('#skDesc', bd).value = desc; };
      });
      $('#skDesc', bd).oninput = e => { desc = e.target.value; };
      $('#saveStkBtn', bd).onclick = async () => {
        try {
          const r = await api(`/api/products/${id}/stock`, { method: 'POST', body: JSON.stringify({ movement_type: type, quantity: qty, description: desc }) });
          toast(r.message);
          closeModal();
          CZ.refresh();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

async function openCategoryModal(kind) {
  const isProd = kind === 'product';
  const existing = await api(isProd ? '/api/product-categories' : '/api/menu-categories').then(r => r.data || []).catch(() => []);
  openDrawer({
    title: isProd ? 'Kategori Produk Pro Shop' : 'Kategori Menu F&B',
    subtitle: `${existing.length} kategori terdaftar`,
    body: `
      <div style="margin-bottom:16px">
        <label style="display:block;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:8px">Kategori Saat Ini</label>
        <div class="dur-chips">${existing.length ? existing.map(c => `<span class="pill no-dot confirmed" style="font-size:12px;padding:6px 12px">${esc(c.category_name)}</span>`).join('') : '<small class="muted">Belum ada kategori.</small>'}</div>
      </div>
      <form id="catForm">
        <div class="field"><label>Nama Kategori Baru *</label><input name="category_name" placeholder="${isProd ? 'Contoh: Sarung & Grip' : 'Contoh: Dessert'}" required></div>
        <div class="field"><label>Deskripsi</label><input name="description" placeholder="Keterangan singkat kategori"></div>
      </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Tutup</button><button class="btn btn-primary btn-sm" id="saveCatBtn">${ico('plus')} Tambah Kategori</button>`,
    onMount: bd => {
      $('#saveCatBtn', bd).onclick = async () => {
        const body = Object.fromEntries(new FormData($('#catForm', bd)));
        try {
          await api(isProd ? '/api/product-categories' : '/api/menu-categories', { method: 'POST', body: JSON.stringify(body) });
          toast('Kategori baru ditambahkan.');
          closeModal();
          CZ.refresh();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

// ============================================================
// 4. PRODUCT ORDERS (Upgraded Pill Action Buttons — NO ugly native <select>!)
// ============================================================
CZ.views.productOrders = async function () {
  const d = await api('/api/product-orders');
  const rows = (d.data || []).map(o => {
    const acts = [`<button class="btn btn-outline btn-xs" onclick="openProductOrderDetail(${o.id})">Detail</button>`];
    if (o.transaction_id && ['unpaid', 'partial'].includes(o.payment_status)) {
      acts.push(`<button class="btn btn-gold btn-xs" onclick="openPayPage(${o.transaction_id})">${ico('wallet')} Bayar</button>`);
    } else if (o.transaction_id && o.payment_status === 'paid') {
      acts.push(`<button class="btn btn-soft-emerald btn-xs" onclick="viewTransactionReceipt(${o.transaction_id})">${ico('receipt')} Struk</button>`);
    }
    if (CZ.me.role !== 'customer') {
      if (o.status === 'pending' || o.status === 'paid') acts.push(`<button class="btn btn-soft-blue btn-xs" onclick="updateProdOrderStatus(${o.id},'processing')">Proses</button>`);
      if (o.status === 'processing' || o.status === 'paid') acts.push(`<button class="btn btn-primary btn-xs" onclick="updateProdOrderStatus(${o.id},'completed')">Selesai</button>`);
      if (['pending', 'paid', 'processing'].includes(o.status)) acts.push(`<button class="btn btn-danger btn-xs" onclick="updateProdOrderStatus(${o.id},'cancelled')">Batal</button>`);
    }
    return `<tr>
      <td><span class="cell-main mono" style="font-size:12px">${esc(o.order_code)}</span><span class="cell-sub">${esc(dateTimeID(o.order_date))}</span></td>
      <td>${esc(o.customer_name || 'Walk-in')}</td>
      <td style="max-width:220px;white-space:normal">${esc(o.items_summary || (o.item_count + ' item'))}</td>
      <td class="mono fw-700">${esc(money(o.total_amount))}</td>
      <td><div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start">${pill(o.status)}${o.payment_status ? pill(o.payment_status) : ''}</div></td>
      <td><div class="cell-actions">${acts.join('')}</div></td>
    </tr>`;
  });
  $('#content').innerHTML = `
    <div class="section-bar"><div><h2>Pesanan Produk Pro Shop</h2><p>Kelola pesanan stick, aksesoris &amp; perlengkapan billiard dengan tombol aksi cepat dan integrasi kasir.</p></div></div>
    <div class="panel panel-tight">${dataTable(['Kode', 'Pelanggan', 'Item', 'Total', 'Status & Bayar', 'Aksi'], rows, 'Belum ada pesanan produk.')}</div>`;
};
async function openProductOrderDetail(id) {
  try {
    const r = await api(`/api/product-orders/${id}`);
    const o = r.data;
    openDrawer({
      title: `Order Produk ${o.order_code}`,
      subtitle: `${o.customer_name || 'Walk-in'} · ${dateTimeID(o.order_date)}`,
      body: `<div style="margin-bottom:14px">${pill(o.status)}</div>
        ${dataTable(['Produk', 'Qty', 'Harga', 'Subtotal'], (o.items || []).map(i => `<tr><td><b>${esc(i.product_name)}</b></td><td class="mono">${esc(i.quantity)}</td><td class="mono">${esc(money(i.price))}</td><td class="mono fw-700">${esc(money(i.subtotal))}</td></tr>`))}
        <div class="calc-box" style="margin-top:12px"><div class="summary-row total"><span>Total</span><span>${esc(money(o.total_amount))}</span></div>${o.notes ? `<small class="muted">Catatan: ${esc(o.notes)}</small>` : ''}</div>`,
      footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Tutup</button>`
    });
  } catch (e) { toast(e.message, 'error'); }
}
async function updateProdOrderStatus(id, status) {
  if (status === 'cancelled') {
    const ok = await confirmDialog({
      title: 'Batalkan Pesanan Produk',
      message: 'Batalkan pesanan ini? Stok produk akan dikembalikan otomatis ke inventaris.',
      confirmText: 'Ya, Batalkan',
      danger: true
    });
    if (!ok) return;
  }
  try {
    await api(`/api/product-orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast('Status pesanan produk diperbarui.');
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

// ============================================================
// 5. MENUS (F&B Photo Grid for Customers, Thumbnail Table for Admin/Staff)
// ============================================================
let menuFilter = { q: '', cat: '' };

CZ.views.menus = async function () {
  const catRes = await api('/api/menu-categories');
  const cats = catRes.data || [];
  window._menuCats = cats;
  const params = new URLSearchParams();
  if (CZ.me.role !== 'customer') params.set('all', '1');
  if (menuFilter.q) params.set('q', menuFilter.q);
  if (menuFilter.cat) params.set('category_id', menuFilter.cat);
  const d = await api('/api/menus?' + params.toString());
  const list = d.data || [];
  window._menusCache = list;

  if (CZ.me.role === 'customer') {
    $('#content').innerHTML = `
      <div class="section-bar">
        <div><h2>Daftar Menu Makanan &amp; Minuman</h2><p>Seluruh hidangan hangat, kopi spesial, mocktail &amp; camilan CueZone Lounge.</p></div>
        <div class="bar-actions"><button class="btn btn-primary btn-sm" onclick="openFoodOrderModal()">${ico('food')} Pesan ke Meja</button></div>
      </div>
      <div class="toolbar">
        <div class="search-box">${ico('search')}<input id="menuSearch" placeholder="Cari menu..." value="${esc(menuFilter.q)}"></div>
        <div class="chip-tabs">
          <button type="button" class="chip-tab ${!menuFilter.cat ? 'active' : ''}" onclick="menuFilter.cat='';CZ.views.menus()">Semua</button>
          ${cats.map(c => `<button type="button" class="chip-tab ${Number(menuFilter.cat) === c.id ? 'active' : ''}" onclick="menuFilter.cat='${c.id}';CZ.views.menus()">${esc(c.category_name)}</button>`).join('')}
        </div>
      </div>
      <div class="photo-shop-grid">
        ${list.length ? list.map(m => `
          <article class="photo-card">
            <div class="photo-card-media">
              ${imgTag(m.image, m.menu_name, '', 'food')}
              <span class="photo-card-badge">${esc(m.category_name || 'F&B')}</span>
              <span class="photo-card-stock ${m.stock <= 5 ? 'low' : ''}">${m.stock > 0 ? `Stok ${esc(m.stock)}` : 'Habis'}</span>
            </div>
            <div class="photo-card-body">
              <h4>${esc(m.menu_name)}</h4>
              <p>${esc(m.description || 'Menu favorit CueZone Lounge.')}</p>
              <div class="photo-card-foot">
                <span class="photo-price">${esc(money(m.price))}</span>
                ${m.stock > 0 ? `<button class="btn btn-primary btn-xs" onclick="CZ.foodDraft={tableId:null,sessionId:null,cat:'',q:'',notes:'',cart:{${m.id}:1}};CZ.go('foodOrderPage')">Pesan</button>` : `<button class="btn btn-outline btn-xs" disabled>Habis</button>`}
              </div>
            </div>
          </article>`).join('') : emptyState('utensils', 'Menu tidak ditemukan', 'Coba kata kunci atau kategori lain.')}
      </div>`;
    $('#menuSearch').onkeydown = e => { if (e.key === 'Enter') { menuFilter.q = e.target.value.trim(); CZ.views.menus(); } };
    return;
  }

  const rows = list.map(m => `<tr>
    <td><div style="display:flex;align-items:center;gap:10px">${imgTag(m.image, m.menu_name, 'table-thumb', 'food')}<div><span class="cell-main">${esc(m.menu_name)}</span><span class="cell-sub mono">${esc(m.menu_code)}</span></div></div></td>
    <td>${esc(m.category_name || '-')}</td>
    <td class="mono fw-700">${esc(money(m.price))}</td>
    <td class="mono">${esc(m.stock)}</td>
    <td>${pill(m.status)}</td>
    <td>${CZ.me.role === 'admin' ? `<div class="cell-actions">
      <button class="btn btn-ghost btn-xs" onclick="openMenuModal(${m.id})">${ico('edit')} Edit</button>
      <button class="btn btn-danger btn-xs" onclick="deleteMenu(${m.id},'${esc(m.menu_name)}')">${ico('trash')}</button>
    </div>` : '<span class="muted">-</span>'}</td>
  </tr>`);

  $('#content').innerHTML = `
    <div class="section-bar">
      <div><h2>Menu Makanan &amp; Minuman (${list.length} Item)</h2><p>Kelola katalog dapur, kafe, foto menu, harga jual &amp; stok harian.</p></div>
      <div class="bar-actions">
        ${CZ.me.role === 'admin' ? `<button class="btn btn-outline btn-sm" onclick="openCategoryModal('menu')">${ico('plus')} Kategori</button>
        <button class="btn btn-primary btn-sm" onclick="openMenuModal()">${ico('plus')} Tambah Menu</button>` : ''}
      </div>
    </div>
    <div class="panel panel-tight">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line)">
        <div class="toolbar" style="margin:0">
          <div class="search-box">${ico('search')}<input id="menuSearch" placeholder="Cari menu makanan/minuman..." value="${esc(menuFilter.q)}"></div>
          <select id="menuCat">
            <option value="">Semua Kategori</option>
            ${cats.map(c => `<option value="${c.id}" ${Number(menuFilter.cat) === c.id ? 'selected' : ''}>${esc(c.category_name)}</option>`).join('')}
          </select>
        </div>
      </div>
      ${dataTable(['Menu', 'Kategori', 'Harga', 'Stok', 'Status', 'Aksi'], rows, 'Belum ada data menu.')}
    </div>`;
  $('#menuSearch').onkeydown = e => { if (e.key === 'Enter') { menuFilter.q = e.target.value.trim(); CZ.views.menus(); } };
  $('#menuCat').onchange = e => { menuFilter.cat = e.target.value; CZ.views.menus(); };
};

async function deleteProduct(id, name) {
  const ok = await confirmDialog({ title: 'Hapus Produk', message: `Hapus produk "${name}"?`, confirmText: 'Hapus', danger: true });
  if (!ok) return;
  try {
    const r = await api(`/api/products/${id}`, { method: 'DELETE' });
    toast(r.message);
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

function openMenuModal(id = null) {
  CZ.editingMenuId = id ? Number(id) : null;
  CZ.go('menuEditor');
}

CZ.views.menuEditor = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('menus');
  const [mRes, cRes] = await Promise.all([api('/api/menus?all=1'), api('/api/menu-categories')]);
  const all = mRes.data || [];
  const cats = cRes.data || [];
  const existing = CZ.editingMenuId ? all.find(x => x.id === Number(CZ.editingMenuId)) : null;

  const state = {
    menu_code: existing?.menu_code || `MNU${String(all.length + 1).padStart(3, '0')}`,
    menu_name: existing?.menu_name || '',
    category_id: existing?.category_id || (cats[0]?.id || ''),
    price: existing?.price ?? 20000,
    stock: existing?.stock ?? 20,
    status: existing?.status || 'available',
    image: existing?.image || catalogImg('', 'food', existing?.menu_name || ''),
    description: existing?.description || ''
  };

  const paintPreview = () => {
    const pv = $('#mePreview');
    if (!pv) return;
    const catName = cats.find(c => String(c.id) === String(state.category_id))?.category_name || 'F&B';
    pv.innerHTML = `
      <article class="photo-card" style="box-shadow:var(--shadow)">
        <div class="photo-card-media">
          ${imgTag(state.image, state.menu_name || 'Menu', '', 'food')}
          <span class="photo-card-badge">${esc(catName)}</span>
          <span class="photo-card-stock ${Number(state.stock) <= 5 ? 'low' : ''}">Stok ${esc(state.stock)}</span>
        </div>
        <div class="photo-card-body">
          <h4>${esc(state.menu_name || 'Nama Menu Baru')}</h4>
          <p>${esc(state.description || 'Menu hangat & minuman segar CueZone Lounge.')}</p>
          <div class="photo-card-foot">
            <span class="photo-price">${esc(money(state.price))}</span>
            ${pill(state.status)}
          </div>
        </div>
      </article>`;
  };

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('menus')">← Kembali ke Menu F&amp;B</button>
      <span class="muted" style="font-size:12.5px">${existing ? `Mode Edit · ${esc(existing.menu_code)}` : 'Tambah Menu F&B Baru'}</span>
    </div>
    <div class="studio-grid">
      <form id="meForm" class="panel">
        <div class="panel-head"><div><h3>${existing ? `Edit ${esc(existing.menu_name)}` : 'Detail Menu Baru'}</h3><p>Pilih foto dari galeri makanan/minuman atau tempel URL gambar</p></div></div>
        <div class="form-grid-2">
          <div class="field"><label>Kode Menu *</label><input id="meCode" value="${esc(state.menu_code)}" required></div>
          <div class="field"><label>Kategori</label>
            <select id="meCat">
              <option value="">— Tanpa Kategori —</option>
              ${cats.map(c => `<option value="${c.id}" ${String(state.category_id) === String(c.id) ? 'selected' : ''}>${esc(c.category_name)}</option>`).join('')}
            </select>
          </div>
          <div class="field full"><label>Nama Menu *</label><input id="meName" value="${esc(state.menu_name)}" placeholder="Contoh: Nasi Goreng Wagyu" required></div>
          <div class="field"><label>Harga (Rp) *</label><input type="number" id="mePrice" min="0" value="${state.price}" required></div>
          <div class="field"><label>Stok Porsi *</label><input type="number" id="meStock" min="0" value="${state.stock}" required></div>
          <div class="field"><label>Status</label><select id="meStatus"><option value="available" ${state.status === 'available' ? 'selected' : ''}>Tersedia</option><option value="unavailable" ${state.status === 'unavailable' ? 'selected' : ''}>Habis / Tutup</option></select></div>
          <div class="field"><label>URL Gambar</label><input id="meImg" value="${esc(state.image)}"></div>
          <div class="field full">
            <label>Galeri Foto F&amp;B</label>
            <div class="gallery-picker" id="meGallery">
              ${MENU_CATALOG_GALLERY.map(([url, lbl]) => `
                <button type="button" class="gp-item ${state.image === url ? 'active' : ''}" data-url="${esc(url)}">
                  <img src="${esc(url)}" alt="${esc(lbl)}" loading="lazy">
                  <span>${esc(lbl)}</span>
                </button>`).join('')}
            </div>
          </div>
          <div class="field full"><label>Deskripsi Menu</label><textarea id="meDesc" rows="2">${esc(state.description)}</textarea></div>
        </div>
        <div class="bar-actions" style="margin-top:6px">
          <button type="submit" class="btn btn-primary btn-lg">${ico('check')} ${existing ? 'Simpan Perubahan' : 'Tambahkan Menu'}</button>
          <button type="button" class="btn btn-outline btn-lg" onclick="CZ.go('menus')">Batal</button>
        </div>
      </form>
      <div class="studio-preview-card">
        <p class="eyebrow" style="margin-bottom:8px">PRATINJAU KARTU MENU F&amp;B</p>
        <div id="mePreview"></div>
      </div>
    </div>`;

  paintPreview();
  $('#meCode').oninput = e => { state.menu_code = e.target.value; };
  $('#meCat').onchange = e => { state.category_id = e.target.value; paintPreview(); };
  $('#meName').oninput = e => { state.menu_name = e.target.value; paintPreview(); };
  $('#mePrice').oninput = e => { state.price = Number(e.target.value || 0); paintPreview(); };
  $('#meStock').oninput = e => { state.stock = Number(e.target.value || 0); paintPreview(); };
  $('#meStatus').onchange = e => { state.status = e.target.value; paintPreview(); };
  $('#meImg').oninput = e => { state.image = e.target.value; paintPreview(); };
  $('#meDesc').oninput = e => { state.description = e.target.value; paintPreview(); };
  $$('#meGallery .gp-item').forEach(btn => {
    btn.onclick = () => {
      state.image = btn.dataset.url;
      $('#meImg').value = state.image;
      $$('#meGallery .gp-item').forEach(b => b.classList.toggle('active', b === btn));
      paintPreview();
    };
  });
  $('#meForm').onsubmit = async e => {
    e.preventDefault();
    try {
      if (existing) await api(`/api/menus/${existing.id}`, { method: 'PUT', body: JSON.stringify(state) });
      else await api('/api/menus', { method: 'POST', body: JSON.stringify(state) });
      toast(existing ? 'Menu diperbarui.' : 'Menu baru ditambahkan.');
      CZ.go('menus');
    } catch (err) { toast(err.message, 'error'); }
  };
};

async function deleteMenu(id, name) {
  const ok = await confirmDialog({ title: 'Hapus Menu', message: `Hapus menu "${name}"?`, confirmText: 'Hapus', danger: true });
  if (!ok) return;
  try {
    const r = await api(`/api/menus/${id}`, { method: 'DELETE' });
    toast(r.message);
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}
