// CueZone App Bootstrap, Navigation, Collapsible Sidebar, Navbar Profile Dropdown, Theme & Router
const NAV_MENUS = {
  admin: [
    ['UTAMA', [
      ['dashboard', 'dashboard', 'Dashboard'],
      ['pos', 'pos', 'Kasir / POS'],
      ['reports', 'chart', 'Laporan & Analitik']
    ]],
    ['OPERASIONAL', [
      ['tables', 'table', 'Floor Map & Meja'],
      ['sessions', 'clock', 'Sesi Bermain'],
      ['bookings', 'calendar', 'Booking Meja'],
      ['food', 'food', 'Pesanan F&B']
    ]],
    ['KATALOG & TRANSAKSI', [
      ['products', 'box', 'Produk & Stok'],
      ['productOrders', 'bag', 'Pesanan Produk'],
      ['menus', 'utensils', 'Menu F&B'],
      ['transactions', 'receipt', 'Transaksi & Struk']
    ]],
    ['MANAJEMEN', [
      ['users', 'users', 'Pengguna & Staf'],
      ['settings', 'settings', 'Pengaturan Club']
    ]]
  ],
  staff: [
    ['UTAMA', [
      ['dashboard', 'dashboard', 'Dashboard'],
      ['pos', 'pos', 'Kasir / POS']
    ]],
    ['OPERASIONAL', [
      ['tables', 'table', 'Floor Map & Meja'],
      ['sessions', 'clock', 'Sesi Bermain'],
      ['bookings', 'calendar', 'Booking Meja'],
      ['food', 'food', 'Pesanan F&B']
    ]],
    ['PENJUALAN', [
      ['products', 'box', 'Produk & Stok'],
      ['productOrders', 'bag', 'Pesanan Produk'],
      ['menus', 'utensils', 'Menu F&B'],
      ['transactions', 'receipt', 'Transaksi & Struk']
    ]]
  ],
  customer: [
    ['MENU PELANGGAN', [
      ['dashboard', 'dashboard', 'Beranda'],
      ['tables', 'table', 'Pilih & Booking Meja'],
      ['bookings', 'calendar', 'Booking Saya'],
      ['food', 'food', 'Pesan F&B ke Meja'],
      ['menus', 'utensils', 'Daftar Menu'],
      ['products', 'bag', 'Pro Shop'],
      ['productOrders', 'box', 'Pesanan Produk'],
      ['transactions', 'receipt', 'Riwayat Transaksi']
    ]]
  ]
};

const PAGE_TITLES = {
  dashboard: ['OVERVIEW', 'Dashboard'],
  pos: ['POINT OF SALE', 'Kasir / POS'],
  reports: ['ANALYTICS', 'Laporan & Analitik'],
  tables: ['FLOOR OPERATIONS', 'Meja Billiard'],
  sessions: ['LIVE TIMERS', 'Sesi Bermain'],
  bookings: ['RESERVATIONS', 'Booking Meja'],
  food: ['KITCHEN & BAR', 'Pesanan F&B'],
  products: ['INVENTORY / SHOP', 'Produk Billiard'],
  productOrders: ['ORDERS', 'Pesanan Produk'],
  menus: ['CULINARY', 'Menu F&B'],
  transactions: ['FINANCE', 'Transaksi & Struk'],
  users: ['ADMINISTRATION', 'Pengguna & Staf'],
  settings: ['CONFIGURATION', 'Pengaturan Club'],
  bookingWizard: ['RESERVATION & CHECKOUT', 'Booking Meja & Bundling F&B'],
  foodOrderPage: ['KITCHEN & BAR ORDER', 'Pesan Makanan & Minuman'],
  checkoutSession: ['SESSION BILLING', 'Tutup Sesi & Pembayaran'],
  shopCart: ['PRO SHOP CHECKOUT', 'Keranjang & Pembayaran'],
  pay: ['PAYMENT CHECKOUT', 'Pembayaran Invoice'],
  tableEditor: ['TABLE STUDIO', 'Konfigurasi Meja Billiard'],
  startSession: ['NEW PLAY SESSION', 'Mulai Sesi Walk-in'],
  productEditor: ['PRODUCT STUDIO', 'Editor Produk Pro Shop'],
  menuEditor: ['MENU STUDIO', 'Editor Menu F&B'],
  profile: ['MY ACCOUNT', 'Profil & Keamanan']
};

CZ.applyBranding = function () {
  const shortName = (CZ.settings.business_name || 'CueZone').split(' ')[0];
  if ($('#sideClubName')) $('#sideClubName').textContent = shortName;
  if ($('#mobileClubName')) $('#mobileClubName').textContent = shortName;
  document.title = `${(PAGE_TITLES[CZ.active]?.[1] || 'Dashboard')} | ${CZ.settings.business_name || 'CueZone'}`;
};

CZ.renderProfileHeader = function () {
  if (!CZ.me) return;
  const init = (CZ.me.name || 'C')[0].toUpperCase();
  const roleText = STATUS_LABELS[CZ.me.role] || CZ.me.role;
  $('#userName').textContent = CZ.me.name;
  $('#userRole').textContent = roleText;
  $('#avatar').textContent = init;
  $('#pdAvatar').textContent = init;
  $('#pdName').textContent = CZ.me.name;
  $('#pdEmail').textContent = CZ.me.email;
  $('#pdRole').textContent = roleText;
  const settingsBtn = $('#pdSettingsBtn');
  if (settingsBtn) settingsBtn.classList.toggle('hide', CZ.me.role !== 'admin');
};

CZ.renderNav = function () {
  const root = $('#navMenu');
  if (!root || !CZ.me) return;
  const groups = NAV_MENUS[CZ.me.role] || [];
  root.innerHTML = groups.map(([label, items]) => `
    <div class="nav-label">${esc(label)}</div>
    ${items.map(([key, iconKey, text]) => {
      const bVal = Number(CZ.badges[key] || 0);
      const isAlert = key === 'products' || key === 'bookings';
      return `<button type="button" class="nav-item ${key === CZ.active ? 'active' : ''}" data-nav="${esc(key)}" data-tip="${esc(text)}" title="${esc(text)}">
        ${ico(iconKey)}
        <span class="nav-text">${esc(text)}</span>
        ${bVal > 0 ? `<span class="nav-badge ${isAlert ? 'alert' : ''}">${bVal}</span>` : ''}
      </button>`;
    }).join('')}
  `).join('');

  $$('[data-nav]', root).forEach(btn => {
    btn.onclick = () => CZ.go(btn.dataset.nav);
  });
};

function closeProfileDropdown() {
  const dd = $('#profileDropdown');
  const trg = $('#profileTrigger');
  if (dd) dd.classList.add('hide');
  if (trg) trg.setAttribute('aria-expanded', 'false');
}

CZ.go = function (key) {
  if (!CZ.views[key]) key = 'dashboard';
  CZ.active = key;
  closeProfileDropdown();
  const [eyebrow, title] = PAGE_TITLES[key] || ['OVERVIEW', 'Dashboard'];
  $('#pageEyebrow').textContent = `${eyebrow} / ${(STATUS_LABELS[CZ.me?.role] || '').toUpperCase()}`;
  $('#pageTitle').textContent = title;
  CZ.applyBranding();
  CZ.renderNav();
  $('#sidebar').classList.remove('open');
  $('#sidebarScrim').classList.remove('open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  CZ.refresh();
};

CZ.refresh = async function () {
  const content = $('#content');
  content.innerHTML = '<div class="page-loader"><div class="spinner"></div><p>Memuat data...</p></div>';
  try {
    await CZ.views[CZ.active]();
    tickLiveTimers();
  } catch (e) {
    content.innerHTML = `<div class="alert-box error">${esc(e.message)}</div>`;
  }
};

async function logout() {
  closeProfileDropdown();
  try { await api('/api/auth/logout', { method: 'POST' }); } catch {}
  location.href = '/';
}

async function init() {
  applyTheme(getTheme());
  try {
    const res = await api('/api/auth/me');
    CZ.me = res.user;
    if (res.settings) CZ.settings = { ...CZ.settings, ...res.settings };

    CZ.renderProfileHeader();
    $('#topDate').textContent = new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date());

    CZ.applyBranding();
    CZ.renderNav();
    await CZ.refresh();
    setInterval(tickLiveTimers, 1000);
  } catch {
    location.href = '/';
  }
}

// Navbar profile dropdown bindings
$('#profileTrigger').onclick = e => {
  e.stopPropagation();
  const dd = $('#profileDropdown');
  const open = dd.classList.contains('hide');
  dd.classList.toggle('hide', !open);
  $('#profileTrigger').setAttribute('aria-expanded', String(open));
};
$('#pdProfileBtn').onclick = () => { closeProfileDropdown(); CZ.go('profile'); };
$('#pdSettingsBtn').onclick = () => { closeProfileDropdown(); CZ.go('settings'); };
$('#pdThemeBtn').onclick = () => { toggleTheme(); };
$('#logoutBtn').onclick = logout;

// Theme toggles
$('#themeToggleBtn').onclick = () => { toggleTheme(); if (CZ.active === 'dashboard' || CZ.active === 'reports') CZ.refresh(); };
$('#themeToggleMobile').onclick = () => { toggleTheme(); if (CZ.active === 'dashboard' || CZ.active === 'reports') CZ.refresh(); };

// Sidebar collapse (desktop) + slide drawer (mobile)
$('#sidebarCollapseBtn').onclick = toggleSidebarCollapse;
$('#refreshBtn').onclick = () => { CZ.refresh(); toast('Data dimuat ulang.', 'success'); };
$('#mobileQuickPos').onclick = () => CZ.refresh();
$('#menuToggle').onclick = () => {
  $('#sidebar').classList.add('open');
  $('#sidebarScrim').classList.add('open');
};
$('#sidebarScrim').onclick = () => {
  $('#sidebar').classList.remove('open');
  $('#sidebarScrim').classList.remove('open');
};

document.addEventListener('click', e => {
  const wrap = $('#profileMenuWrap');
  if (wrap && !wrap.contains(e.target)) closeProfileDropdown();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeModal(); closeProfileDropdown(); }
});

init();
