// Operational Views: Dashboard, Tables (Floor Map + CRUD), Bookings, 3-Step Booking Wizard, Sessions & Full-Page Checkout

// ============================================================
// 1. DASHBOARD
// ============================================================
CZ.views.dashboard = async function () {
  clearLiveTimers();
  const d = await api('/api/dashboard');
  const s = d.stats;
  const content = $('#content');

  if (CZ.me.role === 'customer') {
    const first = (CZ.me.name || 'Member').split(' ')[0];
    const upcomingRows = (d.upcomingBookings || []).map(b => `
      <div class="mini-row">
        <div>
          <b>${esc(b.table_name)} · ${esc(b.booking_code)}</b>
          <small>${esc(dateID(b.booking_date))} • ${esc(hm(b.start_time))} - ${esc(hm(b.end_time))}</small>
        </div>
        <div class="mini-row-right">
          ${pill(b.status)}
          <small class="mono">${esc(money(b.total_price))}</small>
        </div>
      </div>`).join('');

    const txRows = (d.recentTransactions || []).map(t => `
      <div class="mini-row">
        <div>
          <b class="mono" style="font-size:12.5px">${esc(t.transaction_code)}</b>
          <small>${esc(dateTimeID(t.transaction_date))}</small>
        </div>
        <div class="mini-row-right">
          ${pill(t.payment_status)}
          <div class="cell-actions">
            <small class="mono fw-700">${esc(money(t.total_amount))}</small>
            ${['unpaid', 'partial'].includes(t.payment_status) ? `<button class="btn btn-gold btn-xs" onclick="openPayPage(${t.id})">Bayar</button>` : ''}
          </div>
        </div>
      </div>`).join('');

    content.innerHTML = `
      <section class="club-banner">
        <img src="/images/club-banner.jpg" alt="CueZone Billiard Lounge">
        <div class="club-banner-body">
          <div class="club-banner-eyebrow"><span class="live-dot"></span> ${esc(CZ.settings.business_name)}</div>
          <h2>Selamat datang, ${esc(first)}!</h2>
          <p>Booking meja langsung terkonfirmasi tanpa tunggu admin — sekalian pesan F&amp;B &amp; bayar QRIS dalam 1 struk E-Tiket.</p>
          <div class="club-banner-actions">
            <button class="btn btn-gold" onclick="openBookingModal()">${ico('calendar')} Booking &amp; Bayar Sekarang</button>
            <button class="btn btn-glass" onclick="CZ.go('food')">${ico('food')} Pesan F&amp;B</button>
            <button class="btn btn-glass" onclick="CZ.go('products')">${ico('bag')} Pro Shop</button>
          </div>
        </div>
        <div class="club-banner-badge">
          <small>Meja Kosong</small>
          <strong>${esc(s.availableTables)} / ${esc(s.totalTables)}</strong>
          <span>Langsung Terkonfirmasi</span>
        </div>
      </section>

      <div class="kpi-grid">
        ${kpiCard('Total Booking', num(s.bookings), `${s.activeBookings} booking aktif`, 'calendar', 'gold')}
        ${kpiCard('Pesanan F&B', num(s.orders), 'Riwayat pesan ke meja', 'food', 'amber')}
        ${kpiCard('Pesanan Produk', num(s.productOrders), 'Pembelian Pro Shop', 'bag', 'blue')}
        ${kpiCard('Total Pengeluaran', money(s.spending), 'Transaksi terbayar', 'wallet', '', 'is-highlight')}
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head">
            <div><h3>Jadwal Booking Aktif</h3><p>Langsung check-in dengan E-Tiket QR</p></div>
            <button class="btn btn-outline btn-xs" onclick="CZ.go('bookings')">Lihat Semua</button>
          </div>
          ${upcomingRows ? `<div class="mini-list">${upcomingRows}</div>` : emptyState('calendar', 'Belum ada booking aktif', 'Reservasi meja sekarang — langsung terkonfirmasi!', `<button class="btn btn-primary btn-sm" onclick="openBookingModal()">Booking Meja</button>`)}
        </div>
        <div class="panel">
          <div class="panel-head">
            <div><h3>Transaksi Terakhir</h3><p>Riwayat tagihan &amp; struk Anda</p></div>
            <button class="btn btn-outline btn-xs" onclick="CZ.go('transactions')">Lihat Semua</button>
          </div>
          ${txRows ? `<div class="mini-list">${txRows}</div>` : emptyState('receipt', 'Belum ada transaksi', 'Transaksi akan muncul setelah booking atau pembelian diproses.')}
        </div>
      </div>`;
    return;
  }

  // Admin / Staff Dashboard
  CZ.badges = {
    bookings: s.pendingBookings,
    sessions: s.activeSessions,
    food: s.pendingFood,
    products: s.lowStock
  };
  CZ.renderNav();

  const capturedAt = Date.now();
  const tableCards = (d.tables || []).map(t => {
    const isOcc = t.status === 'occupied';
    const tId = `dash_tmr_${t.id}`;
    const bId = `dash_bill_${t.id}`;
    if (isOcc && t.session_id) {
      registerLiveTimer({
        baseSeconds: Number(t.elapsed_seconds || 0),
        capturedAt,
        rate: Number(t.hourly_rate || t.price_per_hour || 0),
        foodTotal: 0,
        minMinutes: CZ.settings.minimum_play_minutes,
        timerElId: tId,
        billElId: bId
      });
    }
    return `
      <div class="mini-row" style="gap:10px">
        <div>
          <b>${esc(t.table_name)} <span class="tier-badge ${esc(String(t.table_type).toLowerCase())}" style="margin-left:4px">${esc(t.table_type)}</span></b>
          <small>${isOcc ? esc(t.customer_name || 'Walk-in') : esc(money(t.price_per_hour) + ' / jam')}</small>
        </div>
        <div class="mini-row-right">
          ${isOcc
            ? `<span class="mono fw-700 text-gold" id="${tId}">${hms(t.elapsed_seconds || 0)}</span><button class="btn btn-soft-gold btn-xs" onclick="openCheckoutSessionModal(${t.session_id})">Tagih</button>`
            : `${pill(t.status)}${t.status === 'available' ? `<button class="btn btn-soft-emerald btn-xs" onclick="openStartSessionModal(${t.id})">Mulai</button>` : ''}`}
        </div>
      </div>`;
  }).join('');

  const bkgRows = (d.pendingBookingsList || []).map(b => `
    <div class="mini-row">
      <div>
        <b>${esc(b.customer_name)} · ${esc(b.table_name)}</b>
        <small>${esc(dateID(b.booking_date))} • ${esc(hm(b.start_time))}-${esc(hm(b.end_time))}</small>
      </div>
      <div class="mini-row-right">
        ${pill(b.status)}
        <div class="cell-actions">
          ${b.status === 'pending' ? `<button class="btn btn-soft-emerald btn-xs" onclick="quickConfirmBooking(${b.id},'confirmed')">Terima</button>` : ''}
          ${b.status === 'confirmed' ? `<button class="btn btn-primary btn-xs" onclick="checkInBooking(${b.id})">Check-in</button>` : ''}
        </div>
      </div>
    </div>`).join('');

  const foodRows = (d.activeFoodList || []).map(f => `
    <div class="mini-row">
      <div>
        <b>${esc(f.table_name)} · ${esc(f.order_code)}</b>
        <small>${esc(f.customer_name || 'Walk-in')} • ${esc(money(f.total_amount))}</small>
      </div>
      <div class="mini-row-right">
        ${pill(f.status)}
        <button class="btn btn-outline btn-xs" onclick="CZ.go('food')">Proses</button>
      </div>
    </div>`).join('');

  const txRows = (d.recentTransactions || []).map(t => `
    <div class="mini-row">
      <div>
        <b class="mono" style="font-size:12px">${esc(t.transaction_code)}</b>
        <small>${esc(t.customer_name || 'Walk-in')} • ${esc(dateTimeID(t.transaction_date))}</small>
      </div>
      <div class="mini-row-right">
        <b class="mono" style="font-size:12.5px">${esc(money(t.total_amount))}</b>
        ${pill(t.payment_status)}
      </div>
    </div>`).join('');

  content.innerHTML = `
    <section class="club-banner">
      <img src="/images/club-banner.jpg" alt="CueZone Billiard Lounge">
      <div class="club-banner-body">
        <div class="club-banner-eyebrow"><span class="live-dot"></span> ${esc(CZ.settings.business_name)} · LIVE OPERATIONS</div>
        <h2>Halo, ${esc((CZ.me.name || 'Tim').split(' ')[0])}</h2>
        <p>${s.activeSessions} sesi meja sedang berjalan, ${s.pendingFood} pesanan F&amp;B aktif, dan ${s.unpaidCount} tagihan menunggu pelunasan hari ini.</p>
        <div class="club-banner-actions">
          <button class="btn btn-gold" onclick="openStartSessionModal()">${ico('play')} Mulai Sesi Walk-in</button>
          <button class="btn btn-glass" onclick="CZ.go('pos')">${ico('pos')} Buka Kasir POS</button>
          <button class="btn btn-glass" onclick="openBookingModal()">${ico('calendar')} Booking + F&amp;B</button>
        </div>
      </div>
      <div class="club-banner-badge">
        <small>Pendapatan Hari Ini</small>
        <strong style="font-size:24px">${esc(money(s.todaySales))}</strong>
        <span>${s.todayPayments} pembayaran sukses</span>
      </div>
    </section>

    <div class="kpi-grid">
      ${kpiCard('Pendapatan Bulan Ini', money(s.monthSales), `Hari ini: ${money(s.todaySales)}`, 'wallet', '', 'is-highlight')}
      ${kpiCard('Status Meja', `${s.available} / ${s.tables} Siap`, `${s.occupied} dipakai • ${s.maintenance} maint.`, 'table', 'gold')}
      ${kpiCard('Sesi & Booking', `${s.activeSessions} Aktif`, `${s.pendingBookings} booking pending`, 'clock', 'blue')}
      ${kpiCard('Alert Operasional', `${s.pendingFood + s.lowStock + s.unpaidCount} Perlu Cek`, `${s.lowStock} stok tipis • ${s.unpaidCount} belum lunas`, 'alert', s.lowStock > 0 || s.unpaidCount > 0 ? 'red' : 'amber', s.lowStock > 0 ? 'is-alert' : '')}
    </div>

    <div class="grid-asymmetric">
      <div class="panel">
        <div class="panel-head">
          <div><h3>Tren Pendapatan 7 Hari Terakhir</h3><p>Akumulasi pembayaran berstatus sukses</p></div>
          ${CZ.me.role === 'admin' ? `<button class="btn btn-outline btn-xs" onclick="CZ.go('reports')">Laporan Lengkap</button>` : ''}
        </div>
        <div id="dashRevenueChart"></div>
      </div>
      <div class="panel">
        <div class="panel-head">
          <div><h3>Monitor Meja Live</h3><p>Status &amp; timer berjalan</p></div>
          <button class="btn btn-outline btn-xs" onclick="CZ.go('tables')">Floor Map</button>
        </div>
        <div class="mini-list">${tableCards || '<p class="muted">Belum ada meja.</p>'}</div>
      </div>
    </div>

    <div class="grid-3">
      <div class="panel">
        <div class="panel-head">
          <div><h3>Jadwal Booking Aktif</h3></div>
          <button class="btn btn-outline btn-xs" onclick="CZ.go('bookings')">Kelola</button>
        </div>
        ${bkgRows ? `<div class="mini-list">${bkgRows}</div>` : emptyState('calendar', 'Belum ada jadwal', 'Tidak ada booking mendatang saat ini.')}
      </div>
      <div class="panel">
        <div class="panel-head">
          <div><h3>Antrean Dapur &amp; Bar</h3></div>
          <button class="btn btn-outline btn-xs" onclick="CZ.go('food')">Buka</button>
        </div>
        ${foodRows ? `<div class="mini-list">${foodRows}</div>` : emptyState('food', 'Dapur lengang', 'Tidak ada pesanan F&B aktif saat ini.')}
      </div>
      <div class="panel">
        <div class="panel-head">
          <div><h3>Transaksi Terbaru</h3></div>
          <button class="btn btn-outline btn-xs" onclick="CZ.go('transactions')">Riwayat</button>
        </div>
        ${txRows ? `<div class="mini-list">${txRows}</div>` : emptyState('receipt', 'Belum ada transaksi', 'Selesaikan sesi atau buat transaksi POS.')}
      </div>
    </div>`;

  renderBarChart($('#dashRevenueChart'), d.daily7 || [], { height: 225 });
};

// ============================================================
// 2. BILLIARD TABLES (Interactive Floor Map + Admin CRUD)
// ============================================================
let tableFilter = 'all';

CZ.views.tables = async function () {
  clearLiveTimers();
  const d = await api('/api/tables');
  const all = d.data || [];
  const filtered = tableFilter === 'all' ? all : all.filter(t => t.status === tableFilter);
  const availCnt = all.filter(t => t.status === 'available').length;
  const occCnt = all.filter(t => t.status === 'occupied').length;
  const mntCnt = all.filter(t => t.status === 'maintenance').length;
  const capturedAt = Date.now();

  const cards = filtered.map(t => {
    const isOcc = t.status === 'occupied';
    const isMaint = t.status === 'maintenance';
    const tierCls = String(t.table_type || '').toLowerCase();
    const timerId = `tbl_tmr_${t.id}`;
    const billId = `tbl_bill_${t.id}`;

    if (isOcc && t.session_id && CZ.me.role !== 'customer') {
      registerLiveTimer({
        baseSeconds: Number(t.elapsed_seconds || 0),
        capturedAt,
        rate: Number(t.session_rate || t.price_per_hour || 0),
        foodTotal: Number(t.session_food_total || 0),
        minMinutes: CZ.settings.minimum_play_minutes,
        timerElId: timerId,
        billElId: billId
      });
    }

    let actionBtns = '';
    if (CZ.me.role === 'customer') {
      actionBtns = !isMaint
        ? `<button class="btn btn-primary btn-sm" onclick="openBookingModal(${t.id})">${ico('calendar')} Booking + F&amp;B</button>`
        : `<button class="btn btn-outline btn-sm" disabled>Sedang Perawatan</button>`;
    } else if (isOcc && t.session_id) {
      actionBtns = `
        <button class="btn btn-gold btn-sm" onclick="openCheckoutSessionModal(${t.session_id})">${ico('wallet')} Tagih / Stop</button>
        <button class="btn btn-soft-blue btn-sm" onclick="openFoodOrderModal(${t.id}, ${t.session_id})">${ico('food')} F&amp;B</button>
        <button class="btn btn-outline btn-icon" title="Pindah Meja" onclick="openTransferSessionModal(${t.session_id}, ${t.id})">${ico('arrowSwap')}</button>`;
    } else if (t.status === 'available') {
      actionBtns = `
        <button class="btn btn-primary btn-sm" onclick="openStartSessionModal(${t.id})">${ico('play')} Mulai Sesi</button>
        <button class="btn btn-outline btn-sm" onclick="openBookingModal(${t.id})">${ico('calendar')} Booking</button>`;
    } else {
      actionBtns = `<button class="btn btn-soft-emerald btn-sm" onclick="setTableStatus(${t.id},'available')">${ico('check')} Aktifkan Kembali</button>`;
    }

    const adminControls = CZ.me.role === 'admin' ? `
      <div class="btable-admin-links">
        ${!isOcc ? `<button class="btn btn-ghost btn-xs" onclick="setTableStatus(${t.id}, '${isMaint ? 'available' : 'maintenance'}')">${isMaint ? 'Set Tersedia' : 'Set Maint.'}</button>` : ''}
        <button class="btn btn-ghost btn-xs" onclick="openTableFormModal(${t.id})">${ico('edit')} Edit</button>
        <button class="btn btn-danger btn-xs" onclick="deleteTable(${t.id}, '${esc(t.table_name)}')">${ico('trash')}</button>
      </div>` : (CZ.me.role === 'staff' && !isOcc ? `
      <div class="btable-admin-links">
        <button class="btn btn-ghost btn-xs" onclick="setTableStatus(${t.id}, '${isMaint ? 'available' : 'maintenance'}')">${isMaint ? 'Set Tersedia' : 'Set Maintenance'}</button>
      </div>` : '');

    return `
      <article class="btable-card status-${esc(t.status)}">
        <div class="btable-top">
          <div>
            <h3>${esc(t.table_name)}</h3>
            <div class="btable-code">${esc(t.table_code)} · Kapasitas ${esc(t.capacity)} org</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px">
            <span class="tier-badge ${esc(tierCls)}">${esc(t.table_type)}</span>
            ${pill(t.status)}
          </div>
        </div>

        <div class="btable-visual">
          ${billiardTableSvg(t)}
          <div class="btable-felt-overlay">
            ${isOcc && CZ.me.role !== 'customer'
              ? `<span class="table-live-timer" id="${timerId}">${hms(t.elapsed_seconds || 0)}</span>
                 <span class="table-live-bill" id="${billId}">Est. -</span>`
              : isOcc
                ? `<span class="table-avail-tag" style="background:rgba(180,114,14,0.85)">SEDANG DIPAKAI</span>`
                : isMaint
                  ? `<span class="table-avail-tag maint">MAINTENANCE</span>`
                  : `<span class="table-avail-tag">TERSEDIA · AUTO-CONFIRM</span>`}
          </div>
        </div>

        <div class="btable-meta">
          <span>${esc(t.description || 'Meja 9-ft laken turnamen')}</span>
          <span class="btable-price">${esc(money(t.price_per_hour))}/jam</span>
        </div>

        ${isOcc && CZ.me.role !== 'customer' ? `
          <div class="btable-session-info">
            <span><b>${esc(t.session_customer_name || 'Walk-in')}</b></span>
            <span>${Number(t.session_food_total) > 0 ? `+ F&B ${esc(money(t.session_food_total))}` : esc(t.session_code || '')}</span>
          </div>` : ''}

        <div class="btable-actions">${actionBtns}</div>
        ${adminControls}
      </article>`;
  }).join('');

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>${CZ.me.role === 'customer' ? 'Pilih Meja Billiard' : 'Floor Map & Status Meja'}</h2>
        <p>${availCnt} tersedia · ${occCnt} sedang digunakan · ${mntCnt} maintenance</p>
      </div>
      <div class="bar-actions">
        ${CZ.me.role === 'admin' ? `<button class="btn btn-primary btn-sm" onclick="openTableFormModal()">${ico('plus')} Tambah Meja</button>` : ''}
      </div>
    </div>

    <div class="toolbar">
      <div class="chip-tabs">
        <button class="chip-tab ${tableFilter === 'all' ? 'active' : ''}" onclick="setTableFilter('all')">Semua (${all.length})</button>
        <button class="chip-tab ${tableFilter === 'available' ? 'active' : ''}" onclick="setTableFilter('available')">Tersedia (${availCnt})</button>
        <button class="chip-tab ${tableFilter === 'occupied' ? 'active' : ''}" onclick="setTableFilter('occupied')">Digunakan (${occCnt})</button>
        <button class="chip-tab ${tableFilter === 'maintenance' ? 'active' : ''}" onclick="setTableFilter('maintenance')">Maintenance (${mntCnt})</button>
      </div>
    </div>

    ${filtered.length ? `<div class="table-grid">${cards}</div>` : emptyState('table', 'Tidak ada meja pada filter ini', 'Ubah filter untuk melihat meja lainnya.')}`;
  window._tablesCache = all;
};

function setTableFilter(f) { tableFilter = f; CZ.views.tables(); }

async function setTableStatus(id, status) {
  try {
    await api(`/api/tables/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast(`Status meja diubah ke ${STATUS_LABELS[status] || status}.`);
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

function openTableFormModal(id = null) {
  CZ.editingTableId = id ? Number(id) : null;
  CZ.go('tableEditor');
}

CZ.views.tableEditor = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('tables');
  const tblRes = await api('/api/tables');
  const all = tblRes.data || [];
  const existing = CZ.editingTableId ? all.find(x => x.id === Number(CZ.editingTableId)) : null;

  const state = {
    table_code: existing?.table_code || `M${String(all.length + 1).padStart(3, '0')}`,
    table_name: existing?.table_name || `Meja ${String(all.length + 1).padStart(2, '0')}`,
    table_type: existing?.table_type || 'Standard',
    capacity: Number(existing?.capacity || 4),
    price_per_hour: Number(existing?.price_per_hour || 35000),
    rate_name: existing?.rate_name || 'Tarif Reguler',
    description: existing?.description || 'Meja 9-ft laken Simonis turnamen',
    status: existing?.status || 'available'
  };

  const paintPreview = () => {
    const pv = $('#tePreviewBox');
    if (!pv) return;
    pv.innerHTML = `
      <article class="btable-card status-${esc(state.status === 'occupied' ? 'occupied' : state.status)}" style="box-shadow:var(--shadow)">
        <div class="btable-top">
          <div>
            <h3>${esc(state.table_name || 'Nama Meja')}</h3>
            <div class="btable-code">${esc(state.table_code || 'KODE')} · Kapasitas ${esc(state.capacity)} org</div>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:5px">
            <span class="tier-badge ${esc(state.table_type.toLowerCase())}">${esc(state.table_type)}</span>
            ${pill(state.status)}
          </div>
        </div>
        <div class="btable-visual">${billiardTableSvg({ id: existing?.id || 999, table_type: state.table_type, status: state.status })}</div>
        <div class="btable-meta">
          <span>${esc(state.description || 'Meja billiard')}</span>
          <span class="btable-price">${esc(money(state.price_per_hour))}/jam</span>
        </div>
      </article>`;
  };

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('tables')">← Kembali ke Floor Map</button>
      <span class="muted" style="font-size:12.5px">${existing ? `Mode Edit · ${esc(existing.table_code)}` : 'Tambah Meja Billiard Baru'}</span>
    </div>
    <div class="studio-grid">
      <form id="teForm" class="panel">
        <div class="panel-head"><div><h3>${existing ? `Edit ${esc(existing.table_name)}` : 'Detail Meja Baru'}</h3><p>Atur identitas, kelas laken, kapasitas &amp; tarif per jam</p></div></div>
        <div class="form-grid-2">
          <div class="field"><label>Kode Meja *</label><input id="teCode" name="table_code" value="${esc(state.table_code)}" required></div>
          <div class="field"><label>Nama Meja *</label><input id="teName" name="table_name" value="${esc(state.table_name)}" required></div>
        </div>
        <div class="field">
          <label>Tipe / Kelas Meja</label>
          <div class="dur-chips" id="teTierChips">
            ${[['Standard', 35000, 'Tarif Reguler'], ['Premium', 50000, 'Tarif Premium'], ['VIP', 75000, 'Tarif VIP Lounge'], ['Match', 60000, 'Tarif Turnamen']].map(([tp, defPrice, defRate]) =>
              `<button type="button" class="dur-chip ${state.table_type === tp ? 'active' : ''}" data-tier="${tp}" data-price="${defPrice}" data-rate="${defRate}">${tp}</button>`
            ).join('')}
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label>Kapasitas Pemain</label>
            <div class="qty-step" style="height:42px;width:fit-content">
              <button type="button" id="teCapMinus" style="width:40px;height:100%">−</button>
              <span id="teCapVal" style="min-width:52px;font-size:15px">${state.capacity}</span>
              <button type="button" id="teCapPlus" style="width:40px;height:100%">+</button>
            </div>
          </div>
          <div class="field">
            <label>Tarif per Jam (Rp) *</label>
            <input type="number" id="tePrice" name="price_per_hour" min="0" step="1000" value="${state.price_per_hour}" required>
            <div class="dur-chips" style="margin-top:6px">
              ${[30000, 35000, 50000, 75000].map(pr => `<button type="button" class="chip-tab" style="padding:4px 9px;font-size:11px" data-quickprice="${pr}">${pr / 1000}rb</button>`).join('')}
            </div>
          </div>
          <div class="field full"><label>Nama Tarif</label><input id="teRateName" name="rate_name" value="${esc(state.rate_name)}"></div>
          <div class="field full"><label>Deskripsi Fasilitas</label><textarea id="teDesc" name="description" rows="2">${esc(state.description)}</textarea></div>
        </div>
        <div class="bar-actions" style="margin-top:6px">
          <button type="submit" class="btn btn-primary btn-lg">${ico('check')} ${existing ? 'Simpan Perubahan Meja' : 'Tambahkan Meja'}</button>
          <button type="button" class="btn btn-outline btn-lg" onclick="CZ.go('tables')">Batal</button>
        </div>
      </form>
      <div class="studio-preview-card">
        <p class="eyebrow" style="margin-bottom:8px">PRATINJAU LIVE DI FLOOR MAP</p>
        <div id="tePreviewBox"></div>
      </div>
    </div>`;

  paintPreview();
  $('#teCode').oninput = e => { state.table_code = e.target.value.toUpperCase(); paintPreview(); };
  $('#teName').oninput = e => { state.table_name = e.target.value; paintPreview(); };
  $('#tePrice').oninput = e => { state.price_per_hour = Number(e.target.value || 0); paintPreview(); };
  $('#teRateName').oninput = e => { state.rate_name = e.target.value; };
  $('#teDesc').oninput = e => { state.description = e.target.value; paintPreview(); };
  $('#teCapMinus').onclick = () => { state.capacity = Math.max(2, state.capacity - 1); $('#teCapVal').textContent = state.capacity; paintPreview(); };
  $('#teCapPlus').onclick = () => { state.capacity = Math.min(12, state.capacity + 1); $('#teCapVal').textContent = state.capacity; paintPreview(); };
  $$('#teTierChips button').forEach(btn => {
    btn.onclick = () => {
      state.table_type = btn.dataset.tier;
      state.rate_name = btn.dataset.rate;
      $('#teRateName').value = state.rate_name;
      if (!existing) { state.price_per_hour = Number(btn.dataset.price); $('#tePrice').value = state.price_per_hour; }
      $$('#teTierChips button').forEach(b => b.classList.toggle('active', b === btn));
      paintPreview();
    };
  });
  $$('[data-quickprice]').forEach(btn => {
    btn.onclick = () => { state.price_per_hour = Number(btn.dataset.quickprice); $('#tePrice').value = state.price_per_hour; paintPreview(); };
  });
  $('#teForm').onsubmit = async e => {
    e.preventDefault();
    try {
      if (existing) await api(`/api/tables/${existing.id}`, { method: 'PUT', body: JSON.stringify(state) });
      else await api('/api/tables', { method: 'POST', body: JSON.stringify(state) });
      toast(existing ? 'Data meja berhasil diperbarui.' : 'Meja baru berhasil ditambahkan.');
      CZ.go('tables');
    } catch (err) { toast(err.message, 'error'); }
  };
};

async function deleteTable(id, name) {
  const ok = await confirmDialog({
    title: 'Hapus Meja',
    message: `Yakin ingin menghapus "${name}"? Meja dengan riwayat booking/sesi tidak dapat dihapus.`,
    confirmText: 'Hapus',
    danger: true
  });
  if (!ok) return;
  try {
    await api(`/api/tables/${id}`, { method: 'DELETE' });
    toast('Meja berhasil dihapus.');
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

// ============================================================
// 3. BOOKINGS LIST (Auto-confirmed + Bundled F&B + Payment Status)
// ============================================================
let bookingFilter = { status: '', date: '', q: '' };

CZ.views.bookings = async function () {
  const params = new URLSearchParams();
  if (bookingFilter.status) params.set('status', bookingFilter.status);
  if (bookingFilter.date) params.set('date', bookingFilter.date);
  if (bookingFilter.q) params.set('q', bookingFilter.q);
  const d = await api('/api/bookings?' + params.toString());

  const rows = (d.data || []).map(b => {
    const acts = [];
    if (b.transaction_id) {
      acts.push(`<button class="btn btn-outline btn-xs" onclick="viewTransactionReceipt(${b.transaction_id})">${ico('receipt')} Struk</button>`);
      if (['unpaid', 'partial'].includes(b.payment_status)) {
        acts.push(`<button class="btn btn-gold btn-xs" onclick="openPayPage(${b.transaction_id})">${ico('wallet')} Bayar</button>`);
      }
    }
    if (CZ.me.role === 'customer') {
      if (['pending', 'confirmed'].includes(b.status) && b.payment_status !== 'paid') {
        acts.push(`<button class="btn btn-danger btn-xs" onclick="quickConfirmBooking(${b.id},'cancelled')">Batal</button>`);
      }
    } else {
      if (b.status === 'pending') {
        acts.push(`<button class="btn btn-soft-emerald btn-xs" onclick="quickConfirmBooking(${b.id},'confirmed')">Terima</button>`);
      }
      if (b.status === 'confirmed') {
        acts.push(`<button class="btn btn-primary btn-xs" onclick="checkInBooking(${b.id})">${ico('play')} Check-in</button>`);
      }
      if (['pending', 'confirmed'].includes(b.status)) {
        acts.push(`<button class="btn btn-danger btn-xs" onclick="quickConfirmBooking(${b.id},'cancelled')">Batal</button>`);
      }
    }
    const totalShow = Number(b.tx_total || b.total_price || 0);
    return `<tr>
      <td><span class="cell-main mono" style="font-size:12px">${esc(b.booking_code)}</span><span class="cell-sub">${esc(b.booking_type === 'walk_in' ? 'Walk-in' : 'Online')}</span></td>
      <td><span class="cell-main">${esc(b.customer_name)}</span><span class="cell-sub">${esc(b.customer_phone || '-')}</span></td>
      <td><span class="cell-main">${esc(b.table_name)}</span><span class="cell-sub">${esc(b.table_type)}${Number(b.food_total) > 0 ? ' · +F&B' : ''}</span></td>
      <td>${esc(dateID(b.booking_date))}</td>
      <td class="mono">${esc(hm(b.start_time))} - ${esc(hm(b.end_time))}<span class="cell-sub">${esc(b.duration_hours)} jam</span></td>
      <td class="mono fw-700">${esc(money(totalShow))}${Number(b.food_total) > 0 ? `<span class="cell-sub">incl. F&B ${esc(money(b.food_total))}</span>` : ''}</td>
      <td><div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start">${pill(b.status)}${b.payment_status ? pill(b.payment_status) : ''}</div></td>
      <td><div class="cell-actions">${acts.length ? acts.join('') : '<span class="muted">-</span>'}</div></td>
    </tr>`;
  });

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>${CZ.me.role === 'customer' ? 'Booking Saya' : 'Manajemen Booking Meja'}</h2>
        <p>Booking slot tersedia langsung <b>terkonfirmasi otomatis</b> (tanpa tunggu admin) &amp; bisa sekalian bundling F&amp;B + bayar QRIS 1 struk.</p>
      </div>
      <div class="bar-actions">
        <button class="btn btn-primary btn-sm" onclick="openBookingModal()">${ico('plus')} ${CZ.me.role === 'customer' ? 'Booking + F&B Baru' : 'Booking Walk-in + F&B'}</button>
      </div>
    </div>

    <div class="panel panel-tight">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line)">
        <div class="toolbar" style="margin:0">
          <div class="search-box">${ico('search')}<input id="bkgSearch" placeholder="Cari kode, nama pelanggan, meja..." value="${esc(bookingFilter.q)}"></div>
          <select id="bkgStatus">
            <option value="">Semua Status</option>
            ${['confirmed', 'ongoing', 'completed', 'cancelled', 'pending'].map(st => `<option value="${st}" ${bookingFilter.status === st ? 'selected' : ''}>${esc(STATUS_LABELS[st])}</option>`).join('')}
          </select>
          <input type="date" id="bkgDate" value="${esc(bookingFilter.date)}">
          ${(bookingFilter.status || bookingFilter.date || bookingFilter.q) ? `<button class="btn btn-ghost btn-sm" id="bkgReset">Reset</button>` : ''}
        </div>
      </div>
      ${dataTable(['Kode', 'Pelanggan', 'Meja', 'Tanggal', 'Jadwal', 'Total 1 Struk', 'Status & Bayar', 'Aksi'], rows, 'Belum ada data booking.')}
    </div>`;

  $('#bkgSearch').onkeydown = e => { if (e.key === 'Enter') { bookingFilter.q = e.target.value.trim(); CZ.views.bookings(); } };
  $('#bkgStatus').onchange = e => { bookingFilter.status = e.target.value; CZ.views.bookings(); };
  $('#bkgDate').onchange = e => { bookingFilter.date = e.target.value; CZ.views.bookings(); };
  const rs = $('#bkgReset');
  if (rs) rs.onclick = () => { bookingFilter = { status: '', date: '', q: '' }; CZ.views.bookings(); };
};

async function quickConfirmBooking(id, status) {
  if (status === 'cancelled') {
    const ok = await confirmDialog({
      title: 'Batalkan Booking',
      message: 'Yakin ingin membatalkan jadwal booking ini?',
      confirmText: 'Ya, Batalkan',
      danger: true
    });
    if (!ok) return;
  }
  try {
    await api(`/api/bookings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    toast(`Status booking diperbarui menjadi ${STATUS_LABELS[status] || status}.`);
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

async function checkInBooking(id) {
  try {
    const res = await api(`/api/bookings/${id}/checkin`, { method: 'POST' });
    toast(res.message || 'Check-in berhasil!');
    CZ.go('tables');
  } catch (e) { toast(e.message, 'error'); }
}

// ============================================================
// 4. DEDICATED FULL-PAGE 3-STEP BOOKING + F&B + PAYMENT WIZARD
// ============================================================
function openBookingModal(preselectTableId = null) {
  CZ.bookingDraft = {
    step: 1,
    tableId: preselectTableId ? Number(preselectTableId) : null,
    date: todayStr(),
    startTime: '19:00',
    durationHours: 2,
    customerId: '',
    notes: '',
    foodCart: {},
    foodCat: '',
    foodQ: '',
    payNow: true,
    discount: 0
  };
  CZ.go('bookingWizard');
}

function addHoursHm(startHm, hrs) {
  const [h, m] = String(startHm || '19:00').split(':').map(Number);
  const total = h * 60 + m + Math.round(Number(hrs) * 60);
  if (total >= 24 * 60) return '23:59';
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

CZ.views.bookingWizard = async function () {
  const dr = CZ.bookingDraft;
  const [tblRes, menuRes, catRes, custRes] = await Promise.all([
    api('/api/tables'),
    api('/api/menus'),
    api('/api/menu-categories'),
    CZ.me.role !== 'customer' ? api('/api/customers') : Promise.resolve({ data: [] })
  ]);
  const tables = (tblRes.data || []).filter(t => t.status !== 'maintenance');
  const menus = (menuRes.data || []).filter(m => m.stock > 0);
  const cats = catRes.data || [];
  const customers = custRes.data || [];

  if (!tables.length) {
    $('#content').innerHTML = emptyState('table', 'Tidak ada meja aktif', 'Semua meja sedang maintenance saat ini.', `<button class="btn btn-outline btn-sm" onclick="CZ.go('tables')">Kembali</button>`);
    return;
  }
  if (!dr.tableId || !tables.some(t => t.id === Number(dr.tableId))) dr.tableId = tables[0].id;
  if (!dr.date) dr.date = todayStr();

  const selTable = tables.find(t => t.id === Number(dr.tableId)) || tables[0];
  const endTime = addHoursHm(dr.startTime, dr.durationHours);
  const tableCost = Math.round(Number(selTable.price_per_hour || 0) * Number(dr.durationHours));
  const foodEntries = Object.entries(dr.foodCart).filter(([, q]) => q > 0).map(([id, qty]) => {
    const m = menus.find(x => x.id === Number(id));
    return m ? { m, qty, sub: Number(m.price) * qty } : null;
  }).filter(Boolean);
  const foodTotal = foodEntries.reduce((s, x) => s + x.sub, 0);
  const subtotal = tableCost + foodTotal;
  const disc = CZ.me.role !== 'customer' ? Math.min(subtotal, Math.max(0, Number(dr.discount || 0))) : 0;
  const taxPct = Number(CZ.settings.tax_percentage || 0);
  const tax = Math.round(Math.max(0, subtotal - disc) * taxPct / 100);
  const grandTotal = Math.max(0, subtotal - disc) + tax;

  // Fetch slot availability for Step 1
  let takenSlots = [];
  if (dr.step === 1) {
    try {
      const av = await api(`/api/bookings/availability?table_id=${dr.tableId}&date=${dr.date}`);
      takenSlots = av.slots || [];
    } catch {}
  }

  const isHourTaken = hr => {
    const s = hr * 60;
    const e = (hr + 1) * 60;
    return takenSlots.some(sl => {
      const [sh, sm] = sl.start_time.split(':').map(Number);
      const [eh, em] = sl.end_time.split(':').map(Number);
      return !(eh * 60 + em <= s || sh * 60 + sm >= e);
    });
  };
  const [stH, stM] = dr.startTime.split(':').map(Number);
  const startMin = stH * 60 + stM;
  const endMin = startMin + dr.durationHours * 60;
  const isRangeConflict = takenSlots.some(sl => {
    const [sh, sm] = sl.start_time.split(':').map(Number);
    const [eh, em] = sl.end_time.split(':').map(Number);
    return !(eh * 60 + em <= startMin || sh * 60 + sm >= endMin);
  });

  const hoursList = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];

  const stepperHtml = `
    <div class="wizard-stepper">
      ${[
        [1, 'Pilih Meja & Jadwal', 'Auto-confirm slot kosong'],
        [2, 'Tambah F&B (Opsional)', `${foodEntries.reduce((a, b) => a + b.qty, 0)} item dipilih`],
        [3, 'Bayar & E-Tiket', '1 struk terpadu']
      ].map(([n, title, sub]) => `
        <button type="button" class="wiz-step ${dr.step === n ? 'active' : dr.step > n ? 'done' : ''}" onclick="wizGoStep(${n})">
          <span class="wiz-step-num">${dr.step > n ? '✓' : n}</span>
          <div><b>${esc(title)}</b><small>${esc(sub)}</small></div>
        </button>`).join('')}
    </div>`;

  const summarySidebar = `
    <aside class="panel checkout-sticky">
      <div class="panel-head" style="margin-bottom:10px">
        <div><h3>Ringkasan 1 Struk</h3><p>Langsung terkonfirmasi saat slot tersedia</p></div>
        <span class="pill confirmed">Auto-Confirm</span>
      </div>
      <div class="inv-lines">
        <div class="inv-line">
          <div>
            <b>${esc(selTable.table_name)} · ${esc(selTable.table_type)}</b>
            <small>${esc(dateID(dr.date))} • ${esc(dr.startTime)}–${esc(endTime)} (${esc(dr.durationHours)} jam)</small>
          </div>
          <strong class="mono">${esc(money(tableCost))}</strong>
        </div>
        ${foodEntries.map(x => `
          <div class="inv-line">
            <div><b>${esc(x.m.menu_name)}</b><small>${esc(x.qty)} × ${esc(money(x.m.price))} · F&amp;B</small></div>
            <strong class="mono">${esc(money(x.sub))}</strong>
          </div>`).join('')}
      </div>
      <div class="calc-box" style="margin-top:12px">
        <div class="summary-row"><span>Subtotal</span><span class="mono">${esc(money(subtotal))}</span></div>
        ${disc > 0 ? `<div class="summary-row"><span>Diskon</span><span class="mono text-red">-${esc(money(disc))}</span></div>` : ''}
        ${tax > 0 ? `<div class="summary-row"><span>Pajak / PPN (${esc(taxPct)}%)</span><span class="mono">${esc(money(tax))}</span></div>` : ''}
        <div class="summary-row total"><span>TOTAL</span><span>${esc(money(grandTotal))}</span></div>
      </div>
      ${dr.step === 1 ? `
        <button class="btn btn-primary btn-lg btn-block" style="margin-top:14px" ${isRangeConflict ? 'disabled' : ''} onclick="wizGoStep(2)">
          ${isRangeConflict ? 'Jadwal Bentrok — Pilih Jam Lain' : 'Lanjut: Tawaran F&B →'}
        </button>` : ''}
      ${dr.step === 2 ? `
        <div style="display:grid;gap:8px;margin-top:14px">
          <button class="btn btn-primary btn-lg btn-block" onclick="wizGoStep(3)">Lanjut ke Pembayaran →</button>
          <button class="btn btn-outline btn-sm btn-block" onclick="wizGoStep(1)">← Ubah Meja / Jam</button>
        </div>` : ''}
      ${dr.step === 3 ? `
        <div style="display:grid;gap:8px;margin-top:14px">
          <button class="btn btn-primary btn-lg btn-block" id="wizSubmitBtn">
            ${ico('check')} ${dr.payNow ? `Bayar & Terbitkan E-Tiket (${esc(money(grandTotal))})` : 'Konfirmasi Booking (Bayar di Kasir)'}
          </button>
          <button class="btn btn-outline btn-sm btn-block" onclick="wizGoStep(2)">← Kembali ke F&B</button>
        </div>` : ''}
    </aside>`;

  let mainHtml = '';
  if (dr.step === 1) {
    mainHtml = `
      <div class="panel">
        <div class="panel-head"><div><h3>1. Pilih Meja Billiard</h3><p>Klik meja favorit Anda untuk melihat jadwal kosong</p></div></div>
        <div class="table-picker-grid">
          ${tables.map(t => `
            <button type="button" class="tp-card ${Number(dr.tableId) === t.id ? 'selected' : ''}" onclick="wizSelectTable(${t.id})">
              ${Number(dr.tableId) === t.id ? `<span class="tp-check-mark">${ico('check')}</span>` : ''}
              <div class="tp-card-mini">${billiardTableSvg(t)}</div>
              <b>${esc(t.table_name)}</b>
              <div class="tp-row"><span class="tier-badge ${esc(String(t.table_type).toLowerCase())}">${esc(t.table_type)}</span><strong class="mono text-emerald">${esc(money(t.price_per_hour))}/j</strong></div>
            </button>`).join('')}
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><div><h3>2. Pilih Tanggal, Jam Mulai &amp; Durasi</h3><p>Slot merah sudah terbooking • slot hijau langsung terkonfirmasi otomatis</p></div></div>
        <div class="form-grid-2">
          <div class="field">
            <label>Tanggal Bermain</label>
            <input type="date" id="wizDate" min="${todayStr()}" value="${esc(dr.date)}">
          </div>
          <div class="field">
            <label>Durasi Main</label>
            <div class="dur-chips">
              ${[1, 2, 3, 4].map(h => `<button type="button" class="dur-chip ${Number(dr.durationHours) === h ? 'active' : ''}" onclick="wizSetDur(${h})">${h} Jam</button>`).join('')}
            </div>
          </div>
        </div>
        <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-top:4px">Pilih Jam Mulai (Timeline ${esc(dateID(dr.date))})</label>
        <div class="slot-grid">
          ${hoursList.map(hr => {
            const hh = `${String(hr).padStart(2, '0')}:00`;
            const taken = isHourTaken(hr);
            const isStart = dr.startTime === hh;
            const inRange = !isStart && hr * 60 > startMin && hr * 60 < endMin;
            return `<button type="button" class="hour-slot ${taken ? 'taken' : isStart ? 'selected' : inRange ? 'in-range' : ''}" ${taken ? 'disabled' : ''} onclick="wizSetStart('${hh}')">
              ${hh}<small>${taken ? 'Terisi' : isStart ? 'Mulai' : inRange ? 'Main' : 'Kosong'}</small>
            </button>`;
          }).join('')}
        </div>
        ${isRangeConflict ? `<div class="cancelled-banner" style="margin-top:14px">${ico('alert')}<span>Rentang ${esc(dr.startTime)}–${esc(endTime)} bentrok dengan jadwal lain. Kurangi durasi atau pilih jam mulai lain.</span></div>` : ''}

        <div class="form-grid-2" style="margin-top:16px">
          ${CZ.me.role !== 'customer' ? `
            <div class="field">
              <label>Pelanggan *</label>
              <div style="display:flex;gap:8px">
                <select id="wizCust" style="flex:1">
                  <option value="">— Pilih Pelanggan —</option>
                  ${customers.map(c => `<option value="${c.id}" ${String(dr.customerId) === String(c.id) ? 'selected' : ''}>${esc(c.name)} ${c.phone ? '(' + esc(c.phone) + ')' : ''}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-outline btn-sm" id="wizAddCustBtn">${ico('plus')}</button>
              </div>
              <div id="wizNewCustBox" class="calc-box hide" style="margin-top:8px">
                <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:6px;align-items:end">
                  <input id="wncName" placeholder="Nama baru" style="padding:7px 9px;font-size:12px">
                  <input id="wncPhone" placeholder="No. HP" style="padding:7px 9px;font-size:12px">
                  <button type="button" class="btn btn-soft-emerald btn-xs" id="wncSave">Simpan</button>
                </div>
              </div>
            </div>` : ''}
          <div class="field ${CZ.me.role === 'customer' ? 'full' : ''}">
            <label>Catatan (opsional)</label>
            <input id="wizNotes" value="${esc(dr.notes)}" placeholder="Contoh: Dekat AC / minta bola 9-ball">
          </div>
        </div>
      </div>`;
  } else if (dr.step === 2) {
    const q = (dr.foodQ || '').toLowerCase();
    const shownMenus = menus.filter(m => {
      if (dr.foodCat && String(m.category_id) !== String(dr.foodCat)) return false;
      if (q && !m.menu_name.toLowerCase().includes(q)) return false;
      return true;
    });
    mainHtml = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Pesan Makanan &amp; Minuman Sekaligus (Opsional)</h3><p>Disatukan dalam 1 struk bersama booking meja Anda — langsung diantar saat tiba!</p></div>
          <button class="btn btn-ghost btn-xs" onclick="wizGoStep(3)">Lewati →</button>
        </div>
        <div class="toolbar">
          <div class="search-box">${ico('search')}<input id="wizFoodSearch" placeholder="Cari makanan/minuman..." value="${esc(dr.foodQ || '')}"></div>
          <div class="chip-tabs">
            <button class="chip-tab ${!dr.foodCat ? 'active' : ''}" onclick="wizSetFoodCat('')">Semua</button>
            ${cats.map(c => `<button class="chip-tab ${String(dr.foodCat) === String(c.id) ? 'active' : ''}" onclick="wizSetFoodCat('${c.id}')">${esc(c.category_name)}</button>`).join('')}
          </div>
        </div>
        <div class="photo-shop-grid" style="grid-template-columns:repeat(auto-fill,minmax(195px,1fr))">
          ${shownMenus.map(m => {
            const qty = Number(dr.foodCart[m.id] || 0);
            return `
              <article class="photo-card">
                <div class="photo-card-media">
                  ${imgTag(m.image, m.menu_name, '', 'food')}
                  <span class="photo-card-badge">${esc(m.category_name || 'F&B')}</span>
                  <span class="photo-card-stock">Stok ${esc(m.stock)}</span>
                </div>
                <div class="photo-card-body">
                  <h4>${esc(m.menu_name)}</h4>
                  <p>${esc(m.description || 'Menu favorit CueZone')}</p>
                  <div class="photo-card-foot">
                    <span class="photo-price" style="font-size:13px">${esc(money(m.price))}</span>
                    ${qty > 0
                      ? `<div class="qty-step"><button type="button" onclick="wizFoodQty(${m.id},-1,${m.stock})">−</button><span>${qty}</span><button type="button" onclick="wizFoodQty(${m.id},1,${m.stock})">+</button></div>`
                      : `<button type="button" class="btn btn-soft-emerald btn-xs" onclick="wizFoodQty(${m.id},1,${m.stock})">${ico('plus')} Tambah</button>`}
                  </div>
                </div>
              </article>`;
          }).join('')}
        </div>
      </div>`;
  } else {
    mainHtml = `
      <div class="panel">
        <div class="panel-head">
          <div><h3>Pembayaran &amp; Konfirmasi Instan</h3><p>Pilih bayar sekarang agar E-Tiket langsung Lunas, atau bayar di kasir saat tiba.</p></div>
        </div>
        <div class="toggle-row toggle-row-highlight">
          <div>
            <b>Bayar Sekarang (Langsung Lunas 1 Struk)</b>
            <small>Scan QRIS, Transfer Bank, EDC, atau Tunai — langsung dapat E-Tiket Check-in.</small>
          </div>
          <label class="switch"><input type="checkbox" id="wizPayNow" ${dr.payNow ? 'checked' : ''}><span></span></label>
        </div>
        ${CZ.me.role !== 'customer' ? `
          <div class="field" style="max-width:260px">
            <label>Diskon Promo (Rp)</label>
            <input type="number" id="wizDisc" min="0" value="${esc(dr.discount || 0)}">
          </div>` : ''}
        <div id="wizPayWidgetWrap" class="${dr.payNow ? '' : 'hide'}"></div>
        ${!dr.payNow ? `<div class="notice-banner" style="margin:0">${ico('info')}<span>Booking tetap <b>langsung terkonfirmasi otomatis</b>. Tagihan 1 struk sebesar <b>${esc(money(grandTotal))}</b> dibayar di kasir saat check-in.</span></div>` : ''}
      </div>`;
  }

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('bookings')">← Kembali ke Daftar Booking</button>
      <span class="pill confirmed">Slot Kosong = Langsung Terkonfirmasi</span>
    </div>
    ${stepperHtml}
    <div class="checkout-page-grid">${mainHtml}${summarySidebar}</div>`;

  // Bindings per step
  if (dr.step === 1) {
    $('#wizDate').onchange = e => { dr.date = e.target.value; CZ.views.bookingWizard(); };
    $('#wizNotes').oninput = e => { dr.notes = e.target.value; };
    const wc = $('#wizCust');
    if (wc) wc.onchange = e => { dr.customerId = e.target.value; };
    const addBtn = $('#wizAddCustBtn');
    if (addBtn) {
      addBtn.onclick = () => $('#wizNewCustBox').classList.toggle('hide');
      $('#wncSave').onclick = async () => {
        const name = $('#wncName').value.trim();
        const phone = $('#wncPhone').value.trim();
        if (!name) return toast('Masukkan nama pelanggan.', 'warning');
        try {
          const r = await api('/api/customers', { method: 'POST', body: JSON.stringify({ name, phone }) });
          dr.customerId = String(r.id);
          toast('Pelanggan baru ditambahkan!');
          CZ.views.bookingWizard();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  } else if (dr.step === 2) {
    $('#wizFoodSearch').onkeydown = e => { if (e.key === 'Enter') { dr.foodQ = e.target.value; CZ.views.bookingWizard(); } };
  } else if (dr.step === 3) {
    let widget = null;
    if (dr.payNow) {
      widget = mountPaymentWidget($('#wizPayWidgetWrap'), {
        amount: grandTotal,
        refCode: 'BKG' + Date.now().toString().slice(-6),
        initialMethod: 'qris'
      });
    }
    $('#wizPayNow').onchange = e => { dr.payNow = e.target.checked; CZ.views.bookingWizard(); };
    const wd = $('#wizDisc');
    if (wd) wd.onchange = e => { dr.discount = Math.max(0, Number(e.target.value || 0)); CZ.views.bookingWizard(); };

    $('#wizSubmitBtn').onclick = async () => {
      if (CZ.me.role !== 'customer' && !dr.customerId) {
        toast('Pilih pelanggan terlebih dahulu di Langkah 1.', 'warning');
        return wizGoStep(1);
      }
      const btn = $('#wizSubmitBtn');
      btn.disabled = true;
      btn.innerHTML = '<span class="btn-spin"></span><span>Memproses booking...</span>';
      try {
        const payState = dr.payNow && widget ? widget.getState() : null;
        const res = await api('/api/bookings', {
          method: 'POST',
          body: JSON.stringify({
            customer_id: dr.customerId || undefined,
            table_id: Number(dr.tableId),
            booking_date: dr.date,
            start_time: dr.startTime,
            end_time: addHoursHm(dr.startTime, dr.durationHours),
            notes: dr.notes,
            discount: dr.discount || 0,
            food_items: foodEntries.map(x => ({ id: x.m.id, quantity: x.qty })),
            payment: payState ? { method: payState.method, amount: payState.amount, reference_number: payState.reference_number } : null
          })
        });
        if (widget) widget.destroy();
        toast(res.message || 'Booking berhasil!');
        renderUnifiedReceiptPage(res.transaction, res.payment_status === 'paid' ? 'Booking Terkonfirmasi & Lunas!' : 'Booking Langsung Terkonfirmasi!');
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
        btn.innerHTML = `${ico('check')} ${dr.payNow ? `Bayar & Terbitkan E-Tiket (${esc(money(grandTotal))})` : 'Konfirmasi Booking (Bayar di Kasir)'}`;
      }
    };
  }
};

function wizGoStep(step) { CZ.bookingDraft.step = step; CZ.views.bookingWizard(); }
function wizSelectTable(id) { CZ.bookingDraft.tableId = id; CZ.views.bookingWizard(); }
function wizSetDur(h) { CZ.bookingDraft.durationHours = h; CZ.views.bookingWizard(); }
function wizSetStart(hmStr) { CZ.bookingDraft.startTime = hmStr; CZ.views.bookingWizard(); }
function wizSetFoodCat(c) { CZ.bookingDraft.foodCat = c; CZ.views.bookingWizard(); }
function wizFoodQty(id, delta, max) {
  const cur = Number(CZ.bookingDraft.foodCart[id] || 0);
  const next = Math.max(0, Math.min(max, cur + delta));
  if (next === 0) delete CZ.bookingDraft.foodCart[id];
  else CZ.bookingDraft.foodCart[id] = next;
  CZ.views.bookingWizard();
}

// ============================================================
// 5. PLAY SESSIONS (Live Timers, Start, Transfer, Full-Page Checkout)
// ============================================================
let sessionFilter = 'all';

CZ.views.sessions = async function () {
  clearLiveTimers();
  const params = new URLSearchParams();
  if (sessionFilter !== 'all') params.set('status', sessionFilter);
  const d = await api('/api/sessions?' + params.toString());
  const capturedAt = Date.now();

  const rows = (d.data || []).map(s => {
    const isOn = s.status === 'ongoing';
    const tId = `ses_tmr_${s.id}`;
    const bId = `ses_bill_${s.id}`;
    if (isOn) {
      registerLiveTimer({
        baseSeconds: Number(s.elapsed_seconds || 0),
        capturedAt,
        rate: Number(s.hourly_rate || 0),
        foodTotal: Number(s.food_total || 0),
        minMinutes: CZ.settings.minimum_play_minutes,
        timerElId: tId,
        billElId: bId
      });
    }
    const acts = isOn ? `
      <div class="cell-actions">
        <button class="btn btn-gold btn-xs" onclick="openCheckoutSessionModal(${s.id})">${ico('wallet')} Selesai &amp; Tagih</button>
        <button class="btn btn-soft-blue btn-xs" onclick="openFoodOrderModal(${s.table_id}, ${s.id})">${ico('food')}</button>
        <button class="btn btn-outline btn-xs" onclick="openTransferSessionModal(${s.id}, ${s.table_id})" title="Pindah Meja">${ico('arrowSwap')}</button>
        <button class="btn btn-danger btn-xs" onclick="cancelSession(${s.id}, '${esc(s.table_name)}')" title="Batalkan Sesi">${ico('x')}</button>
      </div>` : `<span class="muted">${s.status === 'completed' ? esc(durLabel(s.duration_minutes)) : '-'}</span>`;

    return `<tr>
      <td><span class="cell-main mono" style="font-size:12px">${esc(s.session_code)}</span><span class="cell-sub">${esc(s.booking_code ? 'Dari ' + s.booking_code : 'Walk-in')}</span></td>
      <td><span class="cell-main">${esc(s.table_name)}</span><span class="cell-sub">${esc(s.table_type)}</span></td>
      <td>${esc(s.customer_name || 'Walk-in')}</td>
      <td>${esc(dateTimeID(s.start_time))}</td>
      <td>${isOn ? `<span class="mono fw-700 text-gold" id="${tId}">${hms(s.elapsed_seconds || 0)}</span>` : esc(durLabel(s.duration_minutes))}</td>
      <td class="mono">${esc(money(s.hourly_rate))}/jam${Number(s.food_total) > 0 ? `<span class="cell-sub">+ F&B ${esc(money(s.food_total))}</span>` : ''}</td>
      <td class="mono fw-700">${isOn ? `<span id="${bId}">-</span>` : esc(money(Number(s.table_cost || 0) + Number(s.food_total || 0)))}</td>
      <td>${pill(s.status)}</td>
      <td>${acts}</td>
    </tr>`;
  });

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>Sesi Bermain &amp; Timer Meja</h2>
        <p>Pantau durasi bermain real-time, pindah meja, tambah F&amp;B, dan tutup sesi langsung ke halaman pembayaran QRIS / Kasir.</p>
      </div>
      <div class="bar-actions">
        <button class="btn btn-primary btn-sm" onclick="openStartSessionModal()">${ico('play')} Mulai Sesi Walk-in</button>
      </div>
    </div>

    <div class="toolbar">
      <div class="chip-tabs">
        ${[['all', 'Semua'], ['ongoing', 'Sedang Aktif'], ['completed', 'Selesai'], ['cancelled', 'Dibatalkan']].map(([k, lbl]) =>
          `<button class="chip-tab ${sessionFilter === k ? 'active' : ''}" onclick="setSessionFilter('${k}')">${lbl}</button>`
        ).join('')}
      </div>
    </div>

    <div class="panel panel-tight">
      ${dataTable(['Kode Sesi', 'Meja', 'Pelanggan', 'Waktu Mulai', 'Durasi', 'Tarif', 'Total / Est.', 'Status', 'Aksi'], rows, 'Belum ada data sesi permainan.')}
    </div>`;
};
function setSessionFilter(f) { sessionFilter = f; CZ.views.sessions(); }

function openStartSessionModal(preselectTableId = null) {
  CZ.startSessionTableId = preselectTableId ? Number(preselectTableId) : null;
  CZ.go('startSession');
}

CZ.views.startSession = async function () {
  const [tblRes, custRes] = await Promise.all([api('/api/tables'), api('/api/customers')]);
  const avail = (tblRes.data || []).filter(t => t.status === 'available');
  const customers = custRes.data || [];
  if (!avail.length) {
    $('#content').innerHTML = emptyState('table', 'Semua meja sedang terpakai', 'Belum ada meja tersedia saat ini. Selesaikan sesi aktif atau periksa meja maintenance.', `<button class="btn btn-outline btn-sm" onclick="CZ.go('tables')">Lihat Floor Map</button>`);
    return;
  }
  let selId = CZ.startSessionTableId && avail.some(t => t.id === Number(CZ.startSessionTableId)) ? Number(CZ.startSessionTableId) : avail[0].id;
  let custId = '';
  let notes = 'Open Bill';

  const paintSummary = () => {
    const t = avail.find(x => x.id === selId) || avail[0];
    const c = customers.find(x => String(x.id) === String(custId));
    const el = $('#ssSummaryBox');
    if (!el) return;
    el.innerHTML = `
      <div class="inv-lines">
        <div class="inv-line"><div><b>${esc(t.table_name)} · ${esc(t.table_type)}</b><small>${esc(t.table_code)} · Kapasitas ${esc(t.capacity)} orang</small></div><strong class="mono text-emerald">${esc(money(t.price_per_hour))}/j</strong></div>
        <div class="inv-line"><div><b>Pelanggan</b><small>${esc(c ? c.name : 'Walk-in Tanpa Akun')}</small></div><span class="pill available">Siap</span></div>
        <div class="inv-line"><div><b>Mode / Catatan</b><small>${esc(notes || '-')}</small></div></div>
      </div>
      <div class="calc-box" style="margin-top:12px">
        <div class="summary-row"><span>Minimum Billing</span><b class="mono">${esc(CZ.settings.minimum_play_minutes)} mnt</b></div>
        <div class="summary-row"><span>Estimasi 1 Jam</span><b class="mono">${esc(money(t.price_per_hour))}</b></div>
      </div>`;
  };

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('tables')">← Kembali ke Floor Map</button>
      <span class="pill confirmed">Timer Otomatis Real-time</span>
    </div>
    <div class="studio-grid">
      <div>
        <div class="panel">
          <div class="panel-head"><div><h3>1. Pilih Meja Tersedia</h3><p>${avail.length} meja siap dimainkan sekarang</p></div></div>
          <div class="table-picker-grid">
            ${avail.map(t => `
              <button type="button" class="tp-card ${t.id === selId ? 'selected' : ''}" data-sst="${t.id}">
                ${t.id === selId ? `<span class="tp-check-mark">${ico('check')}</span>` : ''}
                <div class="tp-card-mini">${billiardTableSvg(t)}</div>
                <b>${esc(t.table_name)}</b>
                <div class="tp-row"><span class="tier-badge ${esc(String(t.table_type).toLowerCase())}">${esc(t.table_type)}</span><strong class="mono text-emerald">${esc(money(t.price_per_hour))}/j</strong></div>
              </button>`).join('')}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><div><h3>2. Data Pemain &amp; Mode Bermain</h3></div></div>
          <div class="field">
            <label>Pelanggan (opsional — kosongkan untuk Walk-in)</label>
            <div style="display:flex;gap:8px">
              <select id="ssCust" style="flex:1">
                <option value="">— Walk-in Tanpa Akun —</option>
                ${customers.map(c => `<option value="${c.id}">${esc(c.name)} ${c.phone ? '(' + esc(c.phone) + ')' : ''}</option>`).join('')}
              </select>
              <button type="button" class="btn btn-outline btn-sm" id="ssAddCustBtn">${ico('plus')} Member Baru</button>
            </div>
            <div id="ssNewCustBox" class="calc-box hide" style="margin-top:8px">
              <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end">
                <input id="ssncName" placeholder="Nama lengkap" style="padding:8px 10px;font-size:12.5px">
                <input id="ssncPhone" placeholder="No. HP / WA" style="padding:8px 10px;font-size:12.5px">
                <button type="button" class="btn btn-soft-emerald btn-sm" id="ssncSave">Simpan</button>
              </div>
            </div>
          </div>
          <div class="field">
            <label>Preset Mode Permainan</label>
            <div class="dur-chips" id="ssModeChips">
              ${['Open Bill', '8-Ball Pool', '9-Ball Pool', 'Sparring / Latihan', 'Paket Malam'].map(m =>
                `<button type="button" class="dur-chip ${notes === m ? 'active' : ''}" data-mode="${esc(m)}">${esc(m)}</button>`
              ).join('')}
            </div>
          </div>
          <div class="field" style="margin-bottom:0">
            <label>Catatan Tambahan</label>
            <input id="ssNotes" value="${esc(notes)}" placeholder="Contoh: Request stick rumah 2 pcs">
          </div>
        </div>
      </div>

      <aside class="panel studio-preview-card">
        <div class="panel-head"><div><h3>Ringkasan Sesi</h3><p>Timer langsung berjalan setelah dimulai</p></div></div>
        <div id="ssSummaryBox"></div>
        <button class="btn btn-primary btn-lg btn-block" id="ssLaunchBtn" style="margin-top:16px">${ico('play')} Mulai Sesi Sekarang</button>
      </aside>
    </div>`;

  paintSummary();
  $$('[data-sst]').forEach(btn => {
    btn.onclick = () => {
      selId = Number(btn.dataset.sst);
      $$('[data-sst]').forEach(b => {
        const isSel = Number(b.dataset.sst) === selId;
        b.classList.toggle('selected', isSel);
        const mark = b.querySelector('.tp-check-mark');
        if (isSel && !mark) b.insertAdjacentHTML('afterbegin', `<span class="tp-check-mark">${ico('check')}</span>`);
        if (!isSel && mark) mark.remove();
      });
      paintSummary();
    };
  });
  $('#ssCust').onchange = e => { custId = e.target.value; paintSummary(); };
  $('#ssNotes').oninput = e => { notes = e.target.value; paintSummary(); };
  $$('#ssModeChips button').forEach(btn => {
    btn.onclick = () => {
      notes = btn.dataset.mode;
      $('#ssNotes').value = notes;
      $$('#ssModeChips button').forEach(b => b.classList.toggle('active', b === btn));
      paintSummary();
    };
  });
  $('#ssAddCustBtn').onclick = () => $('#ssNewCustBox').classList.toggle('hide');
  $('#ssncSave').onclick = async () => {
    const name = $('#ssncName').value.trim();
    const phone = $('#ssncPhone').value.trim();
    if (!name) return toast('Masukkan nama pelanggan.', 'warning');
    try {
      const r = await api('/api/customers', { method: 'POST', body: JSON.stringify({ name, phone }) });
      customers.push(r);
      const sel = $('#ssCust');
      const opt = document.createElement('option');
      opt.value = r.id; opt.textContent = `${r.name} ${r.phone ? '(' + r.phone + ')' : ''}`; opt.selected = true;
      sel.appendChild(opt);
      custId = String(r.id);
      $('#ssNewCustBox').classList.add('hide');
      paintSummary();
      toast('Pelanggan baru ditambahkan!');
    } catch (e) { toast(e.message, 'error'); }
  };
  $('#ssLaunchBtn').onclick = async () => {
    const btn = $('#ssLaunchBtn');
    btn.disabled = true;
    try {
      const res = await api('/api/sessions/start', { method: 'POST', body: JSON.stringify({ table_id: selId, customer_id: custId || null, notes }) });
      toast(res.message || 'Sesi berhasil dimulai!');
      CZ.go('tables');
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  };
};

async function openTransferSessionModal(sessionId, currentTableId) {
  const tblRes = await api('/api/tables');
  const all = tblRes.data || [];
  const cur = all.find(t => t.id === currentTableId);
  const avail = all.filter(t => t.status === 'available' && t.id !== currentTableId);
  if (!avail.length) return toast('Tidak ada meja kosong lain untuk perpindahan.', 'warning');
  let targetId = avail[0].id;

  openDrawer({
    title: 'Pindah Meja Sesi Aktif',
    subtitle: `Dari ${cur?.table_name || 'meja saat ini'} — timer & pesanan F&B ikut berpindah.`,
    size: 'wide',
    body: `
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 12px">Pilih meja tujuan yang tersedia:</p>
      <div class="table-picker-grid" id="trTableGrid">
        ${avail.map(t => `
          <button type="button" class="tp-card ${t.id === targetId ? 'selected' : ''}" data-tid="${t.id}">
            ${t.id === targetId ? `<span class="tp-check-mark">${ico('check')}</span>` : ''}
            <div class="tp-card-mini">${billiardTableSvg(t)}</div>
            <b>${esc(t.table_name)}</b>
            <div class="tp-row"><span class="tier-badge ${esc(String(t.table_type).toLowerCase())}">${esc(t.table_type)}</span><strong class="mono text-emerald">${esc(money(t.price_per_hour))}/j</strong></div>
          </button>`).join('')}
      </div>
      <div class="toggle-row" style="margin-top:16px">
        <div><b>Ikuti Tarif Meja Tujuan</b><small>Jika dimatikan, tarif per jam tetap mengikuti meja asal (${esc(money(cur?.price_per_hour || 0))}/jam).</small></div>
        <label class="switch"><input type="checkbox" id="trUseNewRate"><span></span></label>
      </div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Batal</button><button class="btn btn-primary btn-sm" id="doTransferBtn">${ico('arrowSwap')} Pindahkan Sekarang</button>`,
    onMount: bd => {
      $$('[data-tid]', bd).forEach(btn => {
        btn.onclick = () => {
          targetId = Number(btn.dataset.tid);
          $$('[data-tid]', bd).forEach(b => {
            const isSel = Number(b.dataset.tid) === targetId;
            b.classList.toggle('selected', isSel);
            const mark = b.querySelector('.tp-check-mark');
            if (isSel && !mark) b.insertAdjacentHTML('afterbegin', `<span class="tp-check-mark">${ico('check')}</span>`);
            if (!isSel && mark) mark.remove();
          });
        };
      });
      $('#doTransferBtn', bd).onclick = async () => {
        try {
          const res = await api(`/api/sessions/${sessionId}/transfer`, {
            method: 'POST',
            body: JSON.stringify({ to_table_id: targetId, use_new_rate: $('#trUseNewRate', bd).checked })
          });
          toast(res.message);
          closeModal();
          CZ.refresh();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

async function cancelSession(id, tableName) {
  const ok = await confirmDialog({
    title: 'Batalkan Sesi Aktif',
    message: `Batalkan sesi pada ${tableName}? Meja akan dikembalikan ke status Tersedia tanpa tagihan.`,
    confirmText: 'Ya, Batalkan',
    danger: true
  });
  if (!ok) return;
  try {
    await api(`/api/sessions/${id}/cancel`, { method: 'POST' });
    toast('Sesi dibatalkan dan meja kembali tersedia.');
    CZ.refresh();
  } catch (e) { toast(e.message, 'error'); }
}

// Redirect to Dedicated Full-Page Session Checkout
function openCheckoutSessionModal(sessionId) {
  CZ.pendingCheckoutSessionId = sessionId;
  CZ.checkoutApplyMin = true;
  CZ.checkoutDiscount = 0;
  CZ.go('checkoutSession');
}

CZ.views.checkoutSession = async function () {
  const sid = CZ.pendingCheckoutSessionId;
  if (!sid) return CZ.go('sessions');
  const applyMin = CZ.checkoutApplyMin !== false;
  const r = await api(`/api/sessions/${sid}?apply_minimum=${applyMin ? '1' : '0'}`);
  const snap = r.data;
  const disc = Math.min(snap.estimated_subtotal, Math.max(0, Number(CZ.checkoutDiscount || 0)));
  const taxable = Math.max(0, snap.estimated_subtotal - disc);
  const tax = Math.round(taxable * Number(snap.tax_percentage || 0) / 100);
  const grand = taxable + tax;

  $('#content').innerHTML = `
    <div class="page-back-bar">
      <button class="btn btn-ghost btn-sm" onclick="CZ.go('sessions')">← Kembali ke Sesi Bermain</button>
      <div class="bar-actions">
        <button class="btn btn-soft-gold btn-sm" onclick="CZ.posState.sessionId=${sid};CZ.posState.applyMin=${applyMin};CZ.go('pos')">${ico('pos')} Tambah Item via Kasir POS</button>
      </div>
    </div>

    <div class="checkout-page-grid">
      <div class="panel">
        <div class="panel-head">
          <div><h3>Tagihan ${esc(snap.table_name)}</h3><p>${esc(snap.session_code)} · ${esc(snap.customer_name || 'Walk-in')}</p></div>
          ${pill('ongoing')}
        </div>
        <div class="inv-lines">
          <div class="inv-line">
            <div>
              <b>Sewa ${esc(snap.table_name)} (${esc(snap.billed_minutes)} menit)</b>
              <small>Aktual: ${esc(durLabel(snap.actual_minutes))} (${esc(hms(snap.elapsed_seconds))}) · Tarif ${esc(money(snap.hourly_rate))}/jam</small>
            </div>
            <strong class="mono">${esc(money(snap.estimated_table_cost))}</strong>
          </div>
          ${(snap.food_items || []).map(f => `
            <div class="inv-line">
              <div><b>${esc(f.menu_name)}</b><small>${esc(f.quantity)} × ${esc(money(f.price))} · F&amp;B Meja</small></div>
              <strong class="mono">${esc(money(f.subtotal))}</strong>
            </div>`).join('')}
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;margin:14px 0 8px;cursor:pointer">
          <input type="checkbox" id="csApplyMin" ${applyMin ? 'checked' : ''} style="width:auto"> Terapkan durasi minimum (${esc(snap.minimum_play_minutes)} menit)
        </label>
        <div class="field" style="max-width:240px">
          <label>Diskon (Rp)</label>
          <input type="number" id="csDiscount" min="0" value="${esc(disc)}">
        </div>
        <div class="calc-box">
          <div class="summary-row"><span>Subtotal</span><span class="mono">${esc(money(snap.estimated_subtotal))}</span></div>
          ${disc > 0 ? `<div class="summary-row"><span>Diskon</span><span class="mono text-red">-${esc(money(disc))}</span></div>` : ''}
          ${tax > 0 ? `<div class="summary-row"><span>Pajak / PPN (${esc(snap.tax_percentage)}%)</span><span class="mono">${esc(money(tax))}</span></div>` : ''}
          <div class="summary-row total"><span>TOTAL TAGIHAN</span><span>${esc(money(grand))}</span></div>
        </div>
      </div>

      <div class="panel checkout-sticky">
        <div class="panel-head"><div><h3>Pembayaran</h3><p>QRIS barcode, Transfer Bank, EDC, atau Tunai</p></div></div>
        <div id="csPayWidget"></div>
        <button class="btn btn-primary btn-lg btn-block" id="csSubmitBtn" style="margin-top:16px">
          ${ico('check')} Selesaikan Sesi &amp; Terbitkan Struk
        </button>
      </div>
    </div>`;

  const widget = mountPaymentWidget($('#csPayWidget'), {
    amount: grand,
    refCode: snap.session_code,
    initialMethod: 'qris'
  });

  $('#csApplyMin').onchange = e => { CZ.checkoutApplyMin = e.target.checked; CZ.views.checkoutSession(); };
  $('#csDiscount').onchange = e => { CZ.checkoutDiscount = Math.max(0, Number(e.target.value || 0)); CZ.views.checkoutSession(); };
  $('#csSubmitBtn').onclick = async () => {
    const btn = $('#csSubmitBtn');
    btn.disabled = true;
    btn.innerHTML = '<span class="btn-spin"></span><span>Menyimpan tagihan...</span>';
    try {
      const p = widget.getState();
      const res = await api(`/api/sessions/${sid}/end`, {
        method: 'POST',
        body: JSON.stringify({
          apply_minimum: applyMin,
          discount: disc,
          payment: p.amount > 0 ? { method: p.method, amount: p.amount, reference_number: p.reference_number } : null
        })
      });
      widget.destroy();
      toast(res.message || 'Sesi selesai!');
      renderUnifiedReceiptPage(res.transaction, res.payment_status === 'paid' ? 'Sesi Selesai & Lunas!' : 'Tagihan Sesi Tersimpan');
    } catch (e) {
      toast(e.message, 'error');
      btn.disabled = false;
      btn.innerHTML = `${ico('check')} Selesaikan Sesi &amp; Terbitkan Struk`;
    }
  };
};
