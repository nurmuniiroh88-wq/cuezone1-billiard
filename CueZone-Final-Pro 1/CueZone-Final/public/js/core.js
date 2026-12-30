// CueZone Core Utilities, Icons, SVG Tables, Charts, Modal & Receipt System
window.CZ = {
  me: null,
  settings: {
    business_name: 'CueZone Billiard & Lounge',
    business_address: '',
    business_phone: '',
    business_hours: '10:00 - 02:00 WIB',
    minimum_play_minutes: 60,
    tax_percentage: 0,
    booking_enabled: true,
    receipt_footer: 'Terima kasih telah bermain di CueZone!'
  },
  active: 'dashboard',
  badges: {},
  liveTimers: [], // [{ id, startedAtMs, rate, foodTotal, minMinutes, timerElId, billElId }]
  clockOffsetMs: 0,
  views: {},
  posState: { sessionId: null, sessionSnap: null, customerId: null, cart: [], discount: 0, method: 'qris', paidInput: '', refNo: '', notes: '', tab: 'all', q: '', applyMin: true },
  shopCart: [],
  pendingPayTxId: null,
  pendingCheckoutSessionId: null,
  bookingDraft: { step: 1, tableId: null, date: '', startTime: '19:00', durationHours: 2, customerId: '', notes: '', foodCart: {}, payNow: true, discount: 0 },
  foodDraft: { tableId: null, sessionId: null, cat: '', q: '', notes: '', cart: {} },
  editingTableId: null,
  editingProductId: null,
  editingMenuId: null,
  startSessionTableId: null
};

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PRODUCT_CATALOG_GALLERY = [
  ['/images/catalog/cue-maple.jpg', 'Stick Maple Pro'],
  ['/images/catalog/cue-carbon.svg', 'Stick Carbon Elite'],
  ['/images/catalog/cue-break.svg', 'Break & Jump Cue'],
  ['/images/catalog/glove.svg', 'Sarung Tangan'],
  ['/images/catalog/chalk.svg', 'Chalk Billiard'],
  ['/images/catalog/cue-case.svg', 'Tas Stick Hardcase'],
  ['/images/catalog/tip-shaper.svg', 'Tip Shaper'],
  ['/images/catalog/balls-set.svg', 'Set Bola Resin'],
  ['/images/catalog/extension.svg', 'Cue Extension'],
  ['/images/catalog/cue-tip.svg', 'Tip Layered Pro'],
  ['/images/catalog/towel.svg', 'Microfiber Towel'],
  ['/images/catalog/brush-set.svg', 'Rail & Felt Brush']
];
const MENU_CATALOG_GALLERY = [
  ['/images/catalog/mie-goreng.jpg', 'Mie Goreng'],
  ['/images/catalog/nasi-goreng.jpg', 'Nasi Goreng'],
  ['/images/catalog/rice-bowl.jpg', 'Rice Bowl Katsu'],
  ['/images/catalog/club-sandwich.jpg', 'Club Sandwich'],
  ['/images/catalog/es-teh.jpg', 'Es Teh Manis'],
  ['/images/catalog/kopi-aren.svg', 'Kopi Susu Aren'],
  ['/images/catalog/americano.svg', 'Iced Americano'],
  ['/images/catalog/matcha-latte.svg', 'Matcha Latte'],
  ['/images/catalog/mojito-lime.jpg', 'Lime Mint Mojito'],
  ['/images/catalog/kentang-goreng.jpg', 'Kentang Goreng'],
  ['/images/catalog/chicken-wings.jpg', 'Chicken Wings'],
  ['/images/catalog/nachos.svg', 'Loaded Nachos']
];

function inferCatalogImage(name, kind = 'food') {
  const n = String(name || '').toLowerCase();
  if (kind === 'product') {
    if (n.includes('carbon')) return '/images/catalog/cue-carbon.svg';
    if (n.includes('break') || n.includes('jump')) return '/images/catalog/cue-break.svg';
    if (n.includes('tas') || n.includes('case')) return '/images/catalog/cue-case.svg';
    if (n.includes('sarung') || n.includes('glove')) return '/images/catalog/glove.svg';
    if (n.includes('chalk') || n.includes('kapur')) return '/images/catalog/chalk.svg';
    if (n.includes('shaper') || n.includes('scuffer')) return '/images/catalog/tip-shaper.svg';
    if (n.includes('extension') || n.includes('sambung')) return '/images/catalog/extension.svg';
    if (n.includes('tip')) return '/images/catalog/cue-tip.svg';
    if (n.includes('handuk') || n.includes('towel')) return '/images/catalog/towel.svg';
    if (n.includes('sikat') || n.includes('brush')) return '/images/catalog/brush-set.svg';
    if (n.includes('bola') || n.includes('ball')) return '/images/catalog/balls-set.svg';
    if (n.includes('stick') || n.includes('cue') || n.includes('maple')) return '/images/catalog/cue-maple.jpg';
    return '/images/catalog/balls-set.svg';
  }
  if (n.includes('mie')) return '/images/catalog/mie-goreng.jpg';
  if (n.includes('nasi')) return '/images/catalog/nasi-goreng.jpg';
  if (n.includes('katsu') || n.includes('bowl')) return '/images/catalog/rice-bowl.jpg';
  if (n.includes('sandwich') || n.includes('toast') || n.includes('roti')) return '/images/catalog/club-sandwich.jpg';
  if (n.includes('teh')) return '/images/catalog/es-teh.jpg';
  if (n.includes('aren') || n.includes('susu')) return '/images/catalog/kopi-aren.svg';
  if (n.includes('americano') || n.includes('kopi')) return '/images/catalog/americano.svg';
  if (n.includes('matcha')) return '/images/catalog/matcha-latte.svg';
  if (n.includes('mojito') || n.includes('lime') || n.includes('soda')) return '/images/catalog/mojito-lime.jpg';
  if (n.includes('kentang') || n.includes('fries')) return '/images/catalog/kentang-goreng.jpg';
  if (n.includes('wing') || n.includes('sayap') || n.includes('ayam')) return '/images/catalog/chicken-wings.jpg';
  if (n.includes('nacho') || n.includes('keju')) return '/images/catalog/nachos.svg';
  return '/images/catalog/nasi-goreng.jpg';
}

function catalogFallbackSvg(kind = 'food') {
  return kind === 'product' ? '/images/catalog/balls-set.svg' : '/images/catalog/nasi-goreng.jpg';
}
function catalogImg(src, kind = 'food', name = '') {
  if (src && typeof src === 'string' && (src.startsWith('/images/') || /^https?:\/\//i.test(src))) return src;
  return inferCatalogImage(name, kind);
}
function imgTag(src, alt, cls = '', kind = 'food') {
  const url = catalogImg(src, kind, alt);
  const fb = catalogFallbackSvg(kind);
  return `<img src="${esc(url)}" alt="${esc(alt)}" class="${esc(cls)}" loading="lazy" onerror="this.onerror=null;this.src='${esc(fb)}'">`;
}

function money(v) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(Number(v || 0));
}

function moneyShort(v) {
  const n = Number(v || 0);
  if (n >= 1000000) return (n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1) + 'jt';
  if (n >= 1000) return Math.round(n / 1000) + 'rb';
  return String(Math.round(n));
}

function num(v) {
  return new Intl.NumberFormat('id-ID').format(Number(v || 0));
}

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDaysStr(baseStr, delta) {
  const [y, m, d] = baseStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function firstOfMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function dateID(str) {
  if (!str) return '-';
  const s = String(str).slice(0, 10);
  const parts = s.split('-').map(Number);
  if (parts.length !== 3 || isNaN(parts[0])) return esc(str);
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(dt);
}

function dateTimeID(str) {
  if (!str) return '-';
  const clean = String(str).replace(' ', 'T');
  const dt = new Date(clean);
  if (isNaN(dt.getTime())) return esc(str);
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  }).format(dt);
}

function hm(str) {
  if (!str) return '-';
  return String(str).slice(0, 5);
}

function hms(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds || 0)));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function durLabel(minutes) {
  const m = Math.max(0, Math.round(Number(minutes || 0)));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h && rem) return `${h}j ${rem}m`;
  if (h) return `${h} jam`;
  return `${rem} mnt`;
}

async function api(url, opts = {}) {
  const init = {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts
  };
  const r = await fetch(url, init);
  let d = {};
  try { d = await r.json(); } catch {}
  if (r.status === 401 && !url.includes('/api/auth/')) {
    location.href = '/';
    throw new Error('Sesi Anda berakhir. Silakan login kembali.');
  }
  if (!r.ok) throw new Error(d.error || 'Terjadi kesalahan saat memproses permintaan.');
  return d;
}

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  pos: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h4M7 16h4M15 12h2M15 16h2"/>',
  table: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><circle cx="5.5" cy="9.5" r=".9"/><circle cx="18.5" cy="9.5" r=".9"/><circle cx="5.5" cy="14.5" r=".9"/><circle cx="18.5" cy="14.5" r=".9"/><path d="M12 6v12" opacity=".4"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  food: '<path d="M4 11h12a4 4 0 0 1 0 8H8a4 4 0 0 1-4-4v-4z"/><path d="M16 12h2a2.5 2.5 0 0 1 0 5h-2"/><path d="M7 4c0 1.5 1 2 1 3.5M11 4c0 1.5 1 2 1 3.5"/>',
  utensils: '<path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M16 3v18M16 3c2.5 0 4 2 4 5s-1.5 5-4 5"/>',
  bag: '<path d="M6 8h12l1 12H5L6 8z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M12 12 20 7.5M12 12v9M12 12 4 7.5"/>',
  receipt: '<path d="M5 3h14v18l-2.3-1.6L14.3 21 12 19.4 9.7 21l-2.4-1.6L5 21V3z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V7M17 16v-8"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17.5 14c2.1.4 3.5 2 3.5 4.2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 14h10l1-14"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  printer: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><rect x="6" y="14" width="12" height="7"/>',
  download: '<path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h.01"/>',
  arrowSwap: '<path d="M7 10h14l-4-4"/><path d="M17 14H3l4 4"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
  alert: '<path d="m12 3 9.5 17h-19L12 3z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M12 12v4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.4 11h10.8L20 8H7"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8.5 8 9 4.5-.5 8-4 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'
};

function ico(name, cls = '') {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
}

const STATUS_LABELS = {
  available: 'Tersedia',
  occupied: 'Digunakan',
  maintenance: 'Maintenance',
  pending: 'Menunggu',
  confirmed: 'Dikonfirmasi',
  ongoing: 'Berlangsung',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
  preparing: 'Diproses',
  delivering: 'Diantar',
  waiting: 'Menunggu',
  picked_up: 'Diambil',
  delivered: 'Diantar',
  unpaid: 'Belum Bayar',
  partial: 'Sebagian',
  paid: 'Lunas',
  refunded: 'Refund',
  success: 'Sukses',
  failed: 'Gagal',
  active: 'Aktif',
  inactive: 'Nonaktif',
  unavailable: 'Habis / Tutup',
  processing: 'Diproses',
  in: 'Masuk',
  out: 'Keluar',
  adjustment: 'Penyesuaian',
  admin: 'Admin',
  staff: 'Kasir / Staff',
  customer: 'Pelanggan'
};

function pill(status) {
  const key = String(status || '').toLowerCase();
  const label = STATUS_LABELS[key] || String(status || '-').replace(/_/g, ' ');
  return `<span class="pill ${esc(key)}">${esc(label)}</span>`;
}

const PAY_METHOD_LABELS = {
  cash: 'Tunai',
  qris: 'QRIS',
  transfer: 'Transfer',
  debit: 'Debit',
  credit: 'Kredit'
};
function payLabel(m) { return PAY_METHOD_LABELS[String(m || '').toLowerCase()] || String(m || '-'); }

function toast(msg, type = 'success') {
  const stack = $('#toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast-item ${type}`;
  const iconName = type === 'error' ? 'x' : type === 'warning' ? 'alert' : 'check';
  el.innerHTML = `${ico(iconName)}<span>${esc(msg)}</span>`;
  stack.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'all .2s ease';
    setTimeout(() => el.remove(), 220);
  }, 3400);
}

function emptyState(iconName, title, desc, actionHtml = '') {
  return `<div class="empty-state">${ico(iconName)}<b>${esc(title)}</b><p>${esc(desc)}</p>${actionHtml}</div>`;
}

function dataTable(headers, rowsHtml, emptyMsg = 'Belum ada data untuk ditampilkan.') {
  const th = headers.map(h => {
    if (typeof h === 'object') return `<th class="${esc(h.cls || '')}">${esc(h.label)}</th>`;
    return `<th>${esc(h)}</th>`;
  }).join('');
  const body = rowsHtml.length
    ? rowsHtml.join('')
    : `<tr><td colspan="${headers.length}" class="text-center muted" style="padding:36px 16px">${esc(emptyMsg)}</td></tr>`;
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table></div>`;
}

// Modals
function openModal({ title, subtitle = '', body = '', footer = '', size = '', onMount = null }) {
  closeModal();
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="activeModalBackdrop">
      <div class="modal-dialog ${esc(size)}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div>
            <h3>${esc(title)}</h3>
            ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
          </div>
          <button type="button" class="modal-close" id="modalCloseBtn" aria-label="Tutup">${ico('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>
    </div>`;
  const bd = $('#activeModalBackdrop');
  $('#modalCloseBtn').onclick = closeModal;
  bd.addEventListener('click', e => { if (e.target === bd) closeModal(); });
  if (typeof onMount === 'function') onMount(bd);
}

function closeModal() {
  const root = $('#modalRoot');
  if (root) root.innerHTML = '';
}

function openDrawer({ title, subtitle = '', body = '', footer = '', size = '', onMount = null }) {
  closeModal();
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="drawer-backdrop" id="activeDrawerBackdrop">
      <div class="drawer-panel ${esc(size)}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div>
            <h3>${esc(title)}</h3>
            ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
          </div>
          <button type="button" class="modal-close" id="drawerCloseBtn" aria-label="Tutup">${ico('x')}</button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>
    </div>`;
  const bd = $('#activeDrawerBackdrop');
  $('#drawerCloseBtn').onclick = closeModal;
  bd.addEventListener('click', e => { if (e.target === bd) closeModal(); });
  if (typeof onMount === 'function') onMount(bd);
}

// Theme Manager (Siang / Malam)
function getTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
}
function applyTheme(mode) {
  const isDark = mode === 'dark';
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  try { localStorage.setItem('cuezone_theme', isDark ? 'dark' : 'light'); } catch {}
  const iconHtml = isDark ? ico('sun') : ico('moon');
  const tb = $('#themeToggleBtn');
  if (tb) { tb.innerHTML = iconHtml; tb.title = isDark ? 'Beralih ke Mode Siang' : 'Beralih ke Mode Malam'; }
  const tm = $('#themeToggleMobile');
  if (tm) tm.innerHTML = iconHtml;
  const pdIco = $('#pdThemeIcon');
  if (pdIco) pdIco.innerHTML = iconHtml;
  const pdLbl = $('#pdThemeLabel');
  if (pdLbl) pdLbl.textContent = isDark ? 'Mode Siang (Terang)' : 'Mode Malam (Gelap)';
}
function toggleTheme() {
  applyTheme(getTheme() === 'dark' ? 'light' : 'dark');
}

// Collapsible Sidebar
function toggleSidebarCollapse() {
  const isCol = document.documentElement.getAttribute('data-sidebar') === 'collapsed';
  if (isCol) document.documentElement.removeAttribute('data-sidebar');
  else document.documentElement.setAttribute('data-sidebar', 'collapsed');
  try { localStorage.setItem('cuezone_sidebar_collapsed', isCol ? '0' : '1'); } catch {}
}

function confirmDialog({ title, message, confirmText = 'Ya, Lanjutkan', cancelText = 'Batal', danger = false }) {
  return new Promise(resolve => {
    let settled = false;
    const finish = val => {
      if (settled) return;
      settled = true;
      closeModal();
      resolve(val);
    };
    openModal({
      title,
      size: 'sm',
      body: `<p style="margin:0;color:var(--ink-2);font-size:13.5px;line-height:1.55">${esc(message)}</p>`,
      footer: `
        <button type="button" class="btn btn-outline btn-sm" id="dlgCancel">${esc(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'} btn-sm" id="dlgOk">${esc(confirmText)}</button>`,
      onMount: bd => {
        $('#dlgCancel', bd).onclick = () => finish(false);
        $('#dlgOk', bd).onclick = () => finish(true);
        $('#modalCloseBtn', bd).onclick = () => finish(false);
        bd.addEventListener('click', e => { if (e.target === bd) finish(false); });
      }
    });
  });
}

// Top-down Championship Billiard Table SVG
function billiardTableSvg(t) {
  const status = t.status || 'available';
  const isVip = String(t.table_type || '').toLowerCase() === 'vip';
  const isPrem = String(t.table_type || '').toLowerCase() === 'premium';
  const railDark = isVip ? '#23160f' : isPrem ? '#3b2416' : '#4a2e1d';
  const railLight = isVip ? '#442b1c' : isPrem ? '#5a3822' : '#6b442b';
  const feltA = status === 'maintenance' ? '#586461' : status === 'occupied' ? '#146f50' : '#167a58';
  const feltB = status === 'maintenance' ? '#3d4745' : status === 'occupied' ? '#0b4431' : '#0d4e38';
  const uid = `tbl_${t.id || Math.random().toString(36).slice(2, 7)}_${status}`;
  return `
  <svg viewBox="0 0 280 156" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <radialGradient id="felt_${uid}" cx="50%" cy="42%" r="65%">
        <stop offset="0%" stop-color="${feltA}"/>
        <stop offset="100%" stop-color="${feltB}"/>
      </radialGradient>
      <linearGradient id="rail_${uid}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${railLight}"/>
        <stop offset="100%" stop-color="${railDark}"/>
      </linearGradient>
    </defs>
    <!-- Outer table shadow -->
    <rect x="6" y="8" width="268" height="142" rx="18" fill="rgba(4,16,12,0.18)"/>
    <!-- Wooden cabinet rails -->
    <rect x="4" y="4" width="272" height="144" rx="16" fill="url(#rail_${uid})" stroke="#2a1910" stroke-width="1"/>
    <!-- Brass corner castings -->
    <path d="M4 20 Q4 4 20 4 L28 4 L28 11 L20 11 Q11 11 11 20 L11 28 L4 28 Z" fill="#c9a25c"/>
    <path d="M276 20 Q276 4 260 4 L252 4 L252 11 L260 11 Q269 11 269 20 L269 28 L276 28 Z" fill="#c9a25c"/>
    <path d="M4 132 Q4 148 20 148 L28 148 L28 141 L20 141 Q11 141 11 132 L11 124 L4 124 Z" fill="#c9a25c"/>
    <path d="M276 132 Q276 148 260 148 L252 148 L252 141 L260 141 Q269 141 269 132 L269 124 L276 124 Z" fill="#c9a25c"/>
    <!-- Center side pocket brass plates -->
    <rect x="130" y="4" width="20" height="8" rx="2" fill="#c9a25c"/>
    <rect x="130" y="140" width="20" height="8" rx="2" fill="#c9a25c"/>
    <!-- Inner cushion border -->
    <rect x="19" y="19" width="242" height="114" rx="6" fill="#093828"/>
    <!-- Playing felt -->
    <rect x="23" y="23" width="234" height="106" rx="4" fill="url(#felt_${uid})"/>
    <!-- Baulk line & spots -->
    <line x1="78" y1="23" x2="78" y2="129" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
    <circle cx="78" cy="76" r="2.2" fill="rgba(255,255,255,0.4)"/>
    <circle cx="204" cy="76" r="2.2" fill="rgba(255,255,255,0.4)"/>
    <!-- Diamond sights -->
    <g fill="#ebd7ab" opacity="0.85">
      <circle cx="52" cy="11.5" r="1.6"/><circle cx="80" cy="11.5" r="1.6"/><circle cx="108" cy="11.5" r="1.6"/>
      <circle cx="172" cy="11.5" r="1.6"/><circle cx="200" cy="11.5" r="1.6"/><circle cx="228" cy="11.5" r="1.6"/>
      <circle cx="52" cy="140.5" r="1.6"/><circle cx="80" cy="140.5" r="1.6"/><circle cx="108" cy="140.5" r="1.6"/>
      <circle cx="172" cy="140.5" r="1.6"/><circle cx="200" cy="140.5" r="1.6"/><circle cx="228" cy="140.5" r="1.6"/>
      <circle cx="11.5" cy="50" r="1.5"/><circle cx="11.5" cy="76" r="1.5"/><circle cx="11.5" cy="102" r="1.5"/>
      <circle cx="268.5" cy="50" r="1.5"/><circle cx="268.5" cy="76" r="1.5"/><circle cx="268.5" cy="102" r="1.5"/>
    </g>
    <!-- 6 Pockets -->
    <circle cx="23" cy="23" r="9.5" fill="#0d0e0e"/>
    <circle cx="257" cy="23" r="9.5" fill="#0d0e0e"/>
    <circle cx="23" cy="129" r="9.5" fill="#0d0e0e"/>
    <circle cx="257" cy="129" r="9.5" fill="#0d0e0e"/>
    <circle cx="140" cy="18" r="8.5" fill="#0d0e0e"/>
    <circle cx="140" cy="134" r="8.5" fill="#0d0e0e"/>
    ${status === 'available' ? `
      <!-- Subtle racked balls decoration -->
      <g>
        <circle cx="64" cy="76" r="4.3" fill="#f7f3e8"/>
        <circle cx="204" cy="76" r="4.2" fill="#e6b635"/>
        <circle cx="211.5" cy="71.5" r="4.2" fill="#1e5fa8"/>
        <circle cx="211.5" cy="80.5" r="4.2" fill="#c7373a"/>
        <circle cx="219" cy="67" r="4.2" fill="#5e328a"/>
        <circle cx="219" cy="76" r="4.2" fill="#161818"/>
        <circle cx="219" cy="85" r="4.2" fill="#df6e22"/>
      </g>
    ` : ''}
    ${status === 'occupied' ? `
      <!-- Warm pendant glow + scattered active balls -->
      <ellipse cx="140" cy="76" rx="88" ry="42" fill="rgba(255,232,175,0.12)"/>
      <circle cx="60" cy="52" r="4.2" fill="#f7f3e8"/>
      <circle cx="222" cy="100" r="4.2" fill="#e6b635"/>
      <circle cx="195" cy="46" r="4.2" fill="#c7373a"/>
      <circle cx="88" cy="108" r="4.2" fill="#1e5fa8"/>
    ` : ''}
    <!-- Top glossy felt rim highlight -->
    <rect x="23" y="23" width="234" height="106" rx="4" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
  </svg>`;
}

// Pure SVG Interactive Bar Chart
function renderBarChart(container, items, opts = {}) {
  if (!container) return;
  if (!items || !items.length) {
    container.innerHTML = emptyState('chart', 'Belum ada data grafik', 'Grafik akan muncul setelah transaksi tercatat.');
    return;
  }
  const height = opts.height || 230;
  const padL = 56, padR = 16, padT = 18, padB = 34;
  const width = Math.max(520, items.length * 36 + padL + padR);
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const values = items.map(x => Number(x.revenue || 0));
  const rawMax = Math.max(...values, 0);
  const maxVal = rawMax > 0 ? Math.ceil(rawMax / 50000) * 50000 || rawMax : 100000;
  const step = items.length > 0 ? plotW / items.length : plotW;
  const barW = Math.min(38, Math.max(8, step * 0.62));
  const gradId = 'barGrad_' + Math.random().toString(36).slice(2, 7);

  let grid = '';
  const isDark = getTheme() === 'dark';
  const gridCol = isDark ? 'rgba(210,230,220,0.12)' : '#e3e9e5';
  const tickCol = isDark ? '#8ba298' : '#778780';
  const lblCol = isDark ? '#9eb4aa' : '#65756f';
  const emptyBarCol = isDark ? 'rgba(255,255,255,0.08)' : '#e4eae6';
  for (let i = 0; i <= 4; i++) {
    const y = padT + plotH - (i / 4) * plotH;
    const val = (maxVal * i) / 4;
    grid += `<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="${gridCol}" stroke-dasharray="${i === 0 ? '' : '4 4'}"/>`;
    grid += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="${tickCol}" font-family="JetBrains Mono, monospace">${esc(moneyShort(val))}</text>`;
  }

  let bars = '';
  const showEvery = Math.ceil(items.length / 10);
  items.forEach((it, idx) => {
    const val = Number(it.revenue || 0);
    const bh = maxVal > 0 ? Math.max(val > 0 ? 4 : 2, (val / maxVal) * plotH) : 2;
    const x = padL + idx * step + (step - barW) / 2;
    const y = padT + plotH - bh;
    const label = String(it.day || '').slice(5);
    bars += `<rect class="chart-bar-rect" data-idx="${idx}" x="${x}" y="${y}" width="${barW}" height="${bh}" rx="5" fill="${val > 0 ? `url(#${gradId})` : emptyBarCol}" style="cursor:pointer;transition:opacity .15s"/>`;
    if (idx % showEvery === 0 || idx === items.length - 1) {
      bars += `<text x="${x + barW / 2}" y="${height - 10}" text-anchor="middle" font-size="10" fill="${lblCol}" font-family="JetBrains Mono, monospace">${esc(label)}</text>`;
    }
  });

  container.innerHTML = `
    <div class="svg-chart-wrap" style="overflow-x:auto">
      <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#c9a25c"/>
            <stop offset="45%" stop-color="#1a825f"/>
            <stop offset="100%" stop-color="#0f3e2e"/>
          </linearGradient>
        </defs>
        ${grid}
        ${bars}
      </svg>
      <div class="chart-tooltip"></div>
    </div>`;

  const wrap = container.querySelector('.svg-chart-wrap');
  const tip = container.querySelector('.chart-tooltip');
  wrap.querySelectorAll('.chart-bar-rect').forEach(rect => {
    rect.addEventListener('mouseenter', () => {
      const it = items[Number(rect.dataset.idx)];
      tip.innerHTML = `<span>${esc(dateID(it.day))}</span><b>${esc(money(it.revenue))}</b><small>${esc(it.count || 0)} pembayaran</small>`;
      const rBounds = rect.getBoundingClientRect();
      const wBounds = wrap.getBoundingClientRect();
      tip.style.left = `${rBounds.left - wBounds.left + rBounds.width / 2}px`;
      tip.style.top = `${rBounds.top - wBounds.top}px`;
      tip.classList.add('show');
    });
    rect.addEventListener('mouseleave', () => tip.classList.remove('show'));
  });
}

// Receipt Builder & Printer
function buildReceiptMarkup(tx) {
  const b = tx.business || CZ.settings;
  const items = (tx.details || []).map(d => `
    <div>
      <span class="receipt-item-name">${esc(d.item_name)}</span>
      <div class="receipt-item-row">
        <span>${esc(d.quantity)} x ${esc(money(d.price))}</span>
        <span>${esc(money(d.subtotal))}</span>
      </div>
    </div>`).join('');

  const pays = (tx.payments || []).filter(p => p.payment_status === 'success').map(p => `
    <div style="display:flex;justify-content:space-between;font-size:11px;margin-top:3px">
      <span>Bayar (${esc(payLabel(p.payment_method))})</span>
      <span>${esc(money(p.amount))}</span>
    </div>
    ${p.notes ? `<div style="font-size:10px;color:#555">${esc(p.notes)}</div>` : ''}`).join('');

  return `
    <div class="receipt-paper">
      <div class="receipt-head">
        <h4>${esc(b.name || b.business_name || 'CueZone Billiard')}</h4>
        <p>${esc(b.address || b.business_address || '')}</p>
        <p>${esc(b.phone || b.business_phone || '')}</p>
      </div>
      <div class="receipt-meta">
        <div><span>No. Struk</span><b>${esc(tx.transaction_code)}</b></div>
        <div><span>Tanggal</span><span>${esc(dateTimeID(tx.transaction_date))}</span></div>
        <div><span>Pelanggan</span><span>${esc(tx.customer_name || 'Walk-in')}</span></div>
        ${tx.table_name ? `<div><span>Meja</span><span>${esc(tx.table_name)}</span></div>` : ''}
        ${tx.staff_name ? `<div><span>Kasir</span><span>${esc(tx.staff_name)}</span></div>` : ''}
        <div><span>Status</span><b>${esc(STATUS_LABELS[tx.payment_status] || tx.payment_status)}</b></div>
      </div>
      <div class="receipt-items">${items || '<div class="muted">Tidak ada detail item</div>'}</div>
      <div class="receipt-totals">
        <div><span>Subtotal</span><span>${esc(money(tx.subtotal))}</span></div>
        ${Number(tx.discount) > 0 ? `<div><span>Diskon</span><span>-${esc(money(tx.discount))}</span></div>` : ''}
        ${Number(tx.tax) > 0 ? `<div><span>Pajak / PPN</span><span>${esc(money(tx.tax))}</span></div>` : ''}
        <div class="grand"><span>TOTAL</span><span>${esc(money(tx.total_amount))}</span></div>
      </div>
      ${pays ? `<div style="border-top:1px dashed #999;margin-top:8px;padding-top:6px">${pays}</div>` : ''}
      ${Number(tx.remaining_amount) > 0 ? `<div style="display:flex;justify-content:space-between;font-weight:700;color:#b42318;margin-top:6px;font-size:11.5px"><span>SISA TAGIHAN</span><span>${esc(money(tx.remaining_amount))}</span></div>` : ''}
      ${tx.booking_code && window.CZQR ? `
        <div style="text-align:center;border-top:1px dashed #999;margin-top:10px;padding-top:10px">
          <div style="display:inline-block;padding:4px;border:1px solid #ddd;border-radius:6px;background:#fff">${CZQR.qrSvg('CUEZONE-CHECKIN:' + tx.booking_code + ':' + tx.transaction_code, { size: 96, quiet: 1 })}</div>
          <div style="font-size:10px;font-weight:700;margin-top:4px">CHECK-IN: ${esc(tx.booking_code)}</div>
        </div>` : ''}
      <div class="receipt-foot">
        <p>${esc(b.footer || b.receipt_footer || 'Terima kasih telah bermain di CueZone!')}</p>
        <p style="margin-top:4px;font-size:9.5px">Powered by CueZone Billiard System</p>
      </div>
    </div>`;
}

function printReceipt(tx) {
  const area = $('#printArea');
  area.innerHTML = buildReceiptMarkup(tx);
  document.body.classList.add('printing-receipt');
  window.print();
  setTimeout(() => {
    document.body.classList.remove('printing-receipt');
    area.innerHTML = '';
  }, 400);
}

// Track live ticking timers for billiard tables & active sessions
function registerLiveTimer(entry) {
  CZ.liveTimers.push(entry);
}
function clearLiveTimers() {
  CZ.liveTimers = [];
}
function tickLiveTimers() {
  const now = Date.now();
  const d = new Date();
  const clockEl = $('#liveClock');
  if (clockEl) {
    clockEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }
  for (const t of CZ.liveTimers) {
    const elapsedSec = Math.max(0, Math.floor(t.baseSeconds + (now - t.capturedAt) / 1000));
    const timerEl = document.getElementById(t.timerElId);
    if (timerEl) timerEl.textContent = hms(elapsedSec);
    if (t.billElId) {
      const billEl = document.getElementById(t.billElId);
      if (billEl) {
        const mins = Math.max(1, Math.ceil(elapsedSec / 60));
        const billed = Math.max(Number(t.minMinutes || 60), mins);
        const tableEst = Math.round((billed / 60) * Number(t.rate || 0));
        billEl.textContent = `Est. ${money(tableEst + Number(t.foodTotal || 0))}`;
      }
    }
  }
}

function kpiCard(label, value, foot, iconName, tone = '', extraCls = '') {
  return `
    <article class="kpi-card ${esc(extraCls)}">
      <div class="kpi-top">
        <div>
          <span class="kpi-label">${esc(label)}</span>
          <strong class="kpi-val">${value}</strong>
        </div>
        <span class="kpi-icon ${esc(tone)}">${ico(iconName)}</span>
      </div>
      <span class="kpi-foot">${foot}</span>
    </article>`;
}

function parseSqlDate(s) {
  if (!s) return new Date();
  const dt = new Date(String(s).replace(' ', 'T'));
  return isNaN(dt.getTime()) ? new Date() : dt;
}
