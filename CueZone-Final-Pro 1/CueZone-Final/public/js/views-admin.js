// Admin & Finance Views: Transactions, Receipts, Payments, Reports & Export, Users/Staff, Settings, Profile

// ============================================================
// 1. TRANSACTIONS & RECEIPTS
// ============================================================
let txFilter = { status: '', from: '', to: '', q: '' };

CZ.views.transactions = async function () {
  const params = new URLSearchParams();
  if (txFilter.status) params.set('status', txFilter.status);
  if (txFilter.from) params.set('from', txFilter.from);
  if (txFilter.to) params.set('to', txFilter.to);
  if (txFilter.q) params.set('q', txFilter.q);
  const d = await api('/api/transactions?' + params.toString());
  const list = d.data || [];

  const totalNominal = list.filter(x => x.payment_status !== 'refunded').reduce((s, x) => s + Number(x.total_amount || 0), 0);
  const totalPaid = list.filter(x => x.payment_status !== 'refunded').reduce((s, x) => s + Number(x.paid_amount || 0), 0);
  const totalUnpaid = Math.max(0, totalNominal - totalPaid);

  const rows = list.map(t => {
    const rem = Math.max(0, Number(t.total_amount || 0) - Number(t.paid_amount || 0));
    const canPay = ['unpaid', 'partial'].includes(t.payment_status) && rem > 0;
    const canRefund = CZ.me.role === 'admin' && ['paid', 'partial'].includes(t.payment_status);
    return `<tr>
      <td><span class="cell-main mono" style="font-size:12px">${esc(t.transaction_code)}</span><span class="cell-sub">${esc(dateTimeID(t.transaction_date))}</span></td>
      <td><span class="cell-main">${esc(t.customer_name || 'Walk-in')}</span>${t.table_name ? `<span class="cell-sub">${esc(t.table_name)}</span>` : ''}</td>
      <td>${esc(t.item_count || 0)} item<span class="cell-sub">${esc(t.payment_methods ? t.payment_methods.split(',').map(x => payLabel(x.trim())).join(', ') : 'Belum bayar')}</span></td>
      <td class="mono fw-700">${esc(money(t.total_amount))}${rem > 0 && t.payment_status !== 'refunded' ? `<span class="cell-sub text-red">Sisa ${esc(money(rem))}</span>` : ''}</td>
      <td>${pill(t.payment_status)}</td>
      <td><div class="cell-actions">
        <button class="btn btn-outline btn-xs" onclick="viewTransactionReceipt(${t.id})">${ico('receipt')} Struk</button>
        ${canPay ? `<button class="btn btn-gold btn-xs" onclick="openPayPage(${t.id})">${ico('wallet')} Bayar</button>` : ''}
        ${canRefund ? `<button class="btn btn-danger btn-xs" onclick="refundTransaction(${t.id}, '${esc(t.transaction_code)}')">Refund</button>` : ''}
      </div></td>
    </tr>`;
  });

  $('#content').innerHTML = `
    <div class="section-bar">
      <div>
        <h2>${CZ.me.role === 'customer' ? 'Riwayat Transaksi Saya' : 'Transaksi & Pembayaran'}</h2>
        <p>${CZ.me.role === 'customer' ? 'Lihat detail dan cetak struk transaksi Anda.' : 'Pantau seluruh pembayaran, selesaikan tagihan belum lunas, cetak struk, atau lakukan refund.'}</p>
      </div>
      ${CZ.me.role !== 'customer' ? `<div class="bar-actions"><button class="btn btn-primary btn-sm" onclick="CZ.go('pos')">${ico('pos')} Transaksi Kasir Baru</button></div>` : ''}
    </div>

    ${CZ.me.role !== 'customer' ? `
      <div class="kpi-grid kpi-grid-3">
        ${kpiCard('Total Transaksi', money(totalNominal), `${list.length} transaksi sesuai filter`, 'receipt', 'blue')}
        ${kpiCard('Sudah Terbayar', money(totalPaid), 'Kas / non-tunai diterima', 'check', '')}
        ${kpiCard('Belum Lunas / Piutang', money(totalUnpaid), totalUnpaid > 0 ? 'Perlu pelunasan di kasir' : 'Semua transaksi lunas', 'alert', totalUnpaid > 0 ? 'red' : 'gold')}
      </div>` : ''}

    <div class="panel panel-tight">
      <div style="padding:16px 20px;border-bottom:1px solid var(--line)">
        <div class="toolbar" style="margin:0">
          <div class="search-box">${ico('search')}<input id="txSearch" placeholder="Cari kode transaksi, pelanggan, meja..." value="${esc(txFilter.q)}"></div>
          <select id="txStatus">
            <option value="">Semua Status</option>
            ${['paid', 'partial', 'unpaid', 'refunded'].map(st => `<option value="${st}" ${txFilter.status === st ? 'selected' : ''}>${esc(STATUS_LABELS[st])}</option>`).join('')}
          </select>
          <input type="date" id="txFrom" value="${esc(txFilter.from)}" title="Dari tanggal">
          <input type="date" id="txTo" value="${esc(txFilter.to)}" title="Sampai tanggal">
          ${(txFilter.status || txFilter.from || txFilter.to || txFilter.q) ? `<button class="btn btn-ghost btn-sm" id="txReset">Reset</button>` : ''}
        </div>
      </div>
      ${dataTable(['Kode & Waktu', 'Pelanggan / Meja', 'Rincian & Metode', 'Total', 'Status', 'Aksi'], rows, 'Belum ada transaksi.')}
    </div>`;

  $('#txSearch').onkeydown = e => { if (e.key === 'Enter') { txFilter.q = e.target.value.trim(); CZ.views.transactions(); } };
  $('#txStatus').onchange = e => { txFilter.status = e.target.value; CZ.views.transactions(); };
  $('#txFrom').onchange = e => { txFilter.from = e.target.value; CZ.views.transactions(); };
  $('#txTo').onchange = e => { txFilter.to = e.target.value; CZ.views.transactions(); };
  const rs = $('#txReset');
  if (rs) rs.onclick = () => { txFilter = { status: '', from: '', to: '', q: '' }; CZ.views.transactions(); };
};

async function viewTransactionReceipt(id) {
  try {
    const r = await api(`/api/transactions/${id}`);
    openReceiptModal(r.data);
  } catch (e) { toast(e.message, 'error'); }
}

function openReceiptModal(tx) {
  window._lastReceiptTx = tx;
  openDrawer({
    title: `Struk · ${tx.transaction_code}`,
    subtitle: 'Siap dicetak untuk printer thermal maupun A4 / PDF.',
    body: buildReceiptMarkup(tx),
    footer: `
      <button class="btn btn-outline btn-sm" onclick="closeModal()">Tutup</button>
      <button class="btn btn-primary btn-sm" onclick="printReceipt(window._lastReceiptTx)">${ico('printer')} Cetak Struk / PDF</button>`
  });
}

function openPaymentModal(txId) {
  openPayPage(txId);
}

function refundTransaction(id, codeStr) {
  openDrawer({
    title: `Refund Transaksi`,
    subtitle: `Kode: ${codeStr}`,
    body: `
      <div class="cancelled-banner" style="margin-bottom:16px">
        ${ico('alert')}
        <div>
          <b style="display:block">Perhatian — Aksi Keuangan</b>
          <small style="font-weight:500">Seluruh pembayaran sukses terkait akan ditandai REFUND dan dikeluarkan dari laporan pendapatan.</small>
        </div>
      </div>
      <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:6px">Pilih Alasan Cepat</label>
      <div class="reason-chips">
        ${['Salah input item', 'Pembatalan pelanggan', 'Kendala meja / fasilitas', 'Double payment'].map(rs =>
          `<button type="button" class="reason-chip" data-rf="${esc(rs)}">${esc(rs)}</button>`
        ).join('')}
      </div>
      <div class="field">
        <label>Detail Alasan Refund *</label>
        <textarea id="refundReason" rows="4" placeholder="Jelaskan alasan refund transaksi ini..."></textarea>
      </div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Batal</button><button class="btn btn-danger-solid btn-sm" id="doRefundBtn">${ico('check')} Konfirmasi Refund</button>`,
    onMount: bd => {
      $$('[data-rf]', bd).forEach(b => { b.onclick = () => { $('#refundReason', bd).value = b.dataset.rf; }; });
      $('#doRefundBtn', bd).onclick = async () => {
        const reason = $('#refundReason', bd).value.trim();
        if (!reason) return toast('Masukkan alasan refund terlebih dahulu.', 'warning');
        try {
          await api(`/api/transactions/${id}/refund`, { method: 'POST', body: JSON.stringify({ reason }) });
          toast('Transaksi berhasil di-refund.');
          closeModal();
          CZ.refresh();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

// ============================================================
// 2. REPORTS & ANALYTICS (Admin)
// ============================================================
let reportRange = { from: addDaysStr(todayStr(), -6), to: todayStr(), preset: '7d' };

CZ.views.reports = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('dashboard');
  $('#content').innerHTML = `
    <div class="print-report-header">
      <h2 style="margin:0">${esc(CZ.settings.business_name)} — Laporan Operasional &amp; Keuangan</h2>
      <p style="margin:4px 0 0;font-size:12px">Periode: ${esc(dateID(reportRange.from))} s.d. ${esc(dateID(reportRange.to))} • Dicetak: ${esc(dateTimeID(new Date().toISOString()))}</p>
    </div>

    <div class="section-bar no-print">
      <div>
        <h2>Laporan &amp; Analitik Keuangan</h2>
        <p>Ringkasan pendapatan riil, utilisasi meja, kanal pembayaran, dan export laporan ke Excel/PDF.</p>
      </div>
      <div class="bar-actions">
        <button class="btn btn-outline btn-sm" id="exportCsvBtn">${ico('download')} Export CSV (Excel)</button>
        <button class="btn btn-primary btn-sm" id="printRepBtn">${ico('printer')} Cetak / PDF</button>
      </div>
    </div>

    <div class="panel no-print" style="padding:14px 18px">
      <div class="toolbar" style="margin:0;justify-content:space-between">
        <div class="chip-tabs">
          ${[['today', 'Hari Ini'], ['7d', '7 Hari'], ['30d', '30 Hari'], ['month', 'Bulan Ini']].map(([k, l]) =>
            `<button type="button" class="chip-tab ${reportRange.preset === k ? 'active' : ''}" onclick="setReportPreset('${k}')">${l}</button>`
          ).join('')}
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input type="date" id="repFrom" value="${esc(reportRange.from)}">
          <span class="muted">s.d.</span>
          <input type="date" id="repTo" value="${esc(reportRange.to)}">
          <button class="btn btn-soft-emerald btn-sm" id="repApplyBtn">Terapkan</button>
        </div>
      </div>
    </div>

    <div id="reportContainer"><div class="page-loader"><div class="spinner"></div><p>Menghitung analitik...</p></div></div>`;

  $('#repApplyBtn').onclick = () => {
    reportRange.from = $('#repFrom').value;
    reportRange.to = $('#repTo').value;
    reportRange.preset = 'custom';
    loadReportBody();
  };
  $('#printRepBtn').onclick = () => window.print();
  $('#exportCsvBtn').onclick = () => {
    window.location.href = `/api/reports/export?from=${encodeURIComponent(reportRange.from)}&to=${encodeURIComponent(reportRange.to)}`;
  };
  await loadReportBody();
};

function setReportPreset(p) {
  const t = todayStr();
  reportRange.preset = p;
  if (p === 'today') { reportRange.from = t; reportRange.to = t; }
  else if (p === '7d') { reportRange.from = addDaysStr(t, -6); reportRange.to = t; }
  else if (p === '30d') { reportRange.from = addDaysStr(t, -29); reportRange.to = t; }
  else if (p === 'month') { reportRange.from = firstOfMonthStr(); reportRange.to = t; }
  CZ.views.reports();
}

async function loadReportBody() {
  const el = $('#reportContainer');
  try {
    const d = await api(`/api/reports?from=${encodeURIComponent(reportRange.from)}&to=${encodeURIComponent(reportRange.to)}`);
    const catLabels = { table_rental: 'Sewa Meja Billiard', food: 'Makanan & Minuman', product: 'Produk Pro Shop', other: 'Lainnya' };
    const catTones = { table_rental: '', food: 'gold', product: 'blue', other: 'slate' };
    const maxCat = Math.max(...(d.byCategory || []).map(x => Number(x.revenue || 0)), 1);
    const maxMethod = Math.max(...(d.byMethod || []).map(x => Number(x.revenue || 0)), 1);

    el.innerHTML = `
      <div class="kpi-grid">
        ${kpiCard('Pendapatan Masuk', money(d.sales.revenue), `${d.sales.payments} pembayaran sukses`, 'wallet', '', 'is-highlight')}
        ${kpiCard('Rata-rata Transaksi', money(d.txStats.avg_ticket), `${d.txStats.count} total transaksi`, 'receipt', 'blue')}
        ${kpiCard('Sesi Selesai', num(d.rentals.count), `${durLabel(d.rentals.minutes)} total main · ${money(d.rentals.revenue)}`, 'clock', 'gold')}
        ${kpiCard('Total Booking', num(d.booking.count), `${d.booking.online_count || 0} online · ${d.booking.walkin_count || 0} walk-in`, 'calendar', d.txStats.unpaid_amount > 0 ? 'red' : 'amber')}
      </div>

      <div class="panel">
        <div class="panel-head">
          <div><h3>Grafik Pendapatan Harian</h3><p>Periode ${esc(dateID(d.from))} s.d. ${esc(dateID(d.to))}</p></div>
        </div>
        <div id="repDailyChart"></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><div><h3>Sumber Pendapatan</h3><p>Kontribusi per kategori item</p></div></div>
          ${(d.byCategory || []).length ? `<div class="progress-list">${d.byCategory.map(c => `
            <div>
              <div class="progress-item-top"><b>${esc(catLabels[c.item_type] || c.item_type)}</b><span>${esc(money(c.revenue))}</span></div>
              <div class="progress-track"><div class="progress-fill ${catTones[c.item_type] || ''}" style="width:${Math.max(4, Math.round(Number(c.revenue) / maxCat * 100))}%"></div></div>
            </div>`).join('')}</div>` : emptyState('chart', 'Belum ada data', 'Belum ada penjualan pada periode ini.')}
        </div>
        <div class="panel">
          <div class="panel-head"><div><h3>Metode Pembayaran</h3><p>Distribusi pembayaran sukses</p></div></div>
          ${(d.byMethod || []).length ? `<div class="progress-list">${d.byMethod.map(m => `
            <div>
              <div class="progress-item-top"><b>${esc(payLabel(m.payment_method))} (${esc(m.count)}x)</b><span>${esc(money(m.revenue))}</span></div>
              <div class="progress-track"><div class="progress-fill gold" style="width:${Math.max(4, Math.round(Number(m.revenue) / maxMethod * 100))}%"></div></div>
            </div>`).join('')}</div>` : emptyState('wallet', 'Belum ada pembayaran', 'Belum ada pembayaran sukses pada periode ini.')}
        </div>
      </div>

      <div class="panel panel-tight">
        <div class="panel-head"><div><h3>Performa &amp; Utilisasi Meja</h3><p>Total sesi, durasi bermain, dan pendapatan per meja</p></div></div>
        ${dataTable(['Kode', 'Meja', 'Kelas', 'Jumlah Sesi', 'Total Durasi', 'Pendapatan'], (d.tableUtilization || []).map(t => `
          <tr>
            <td class="mono">${esc(t.table_code)}</td>
            <td><b>${esc(t.table_name)}</b></td>
            <td><span class="tier-badge ${esc(String(t.table_type).toLowerCase())}">${esc(t.table_type)}</span></td>
            <td class="mono">${esc(t.sessions)}</td>
            <td class="mono">${esc(durLabel(t.total_minutes))}</td>
            <td class="mono fw-700">${esc(money(t.revenue))}</td>
          </tr>`))}
      </div>

      <div class="grid-2">
        <div class="panel panel-tight">
          <div class="panel-head"><div><h3>Produk Pro Shop Terlaris</h3></div></div>
          ${dataTable(['Produk', 'Terjual', 'Pendapatan'], (d.topProducts || []).map(x => `<tr><td><b>${esc(x.product_name)}</b></td><td class="mono">${esc(x.quantity)}</td><td class="mono fw-700">${esc(money(x.revenue))}</td></tr>`), 'Belum ada penjualan produk.')}
        </div>
        <div class="panel panel-tight">
          <div class="panel-head"><div><h3>Menu F&amp;B Terlaris</h3></div></div>
          ${dataTable(['Menu', 'Terjual', 'Pendapatan'], (d.topMenus || []).map(x => `<tr><td><b>${esc(x.menu_name)}</b></td><td class="mono">${esc(x.quantity)}</td><td class="mono fw-700">${esc(money(x.revenue))}</td></tr>`), 'Belum ada penjualan F&B.')}
        </div>
      </div>`;

    renderBarChart($('#repDailyChart'), d.daily || [], { height: 245 });
  } catch (e) {
    el.innerHTML = `<div class="alert-box error">${esc(e.message)}</div>`;
  }
}

// ============================================================
// 3. USERS & STAFF MANAGEMENT (Admin)
// ============================================================
let userRoleFilter = '';

CZ.views.users = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('dashboard');
  const params = userRoleFilter ? `?role=${userRoleFilter}` : '';
  const d = await api('/api/users' + params);
  const list = d.data || [];
  window._usersCache = list;

  const rows = list.map(u => `<tr>
    <td><span class="cell-main">${esc(u.name)}</span><span class="cell-sub">${esc(u.email)}</span></td>
    <td>${esc(u.phone || '-')}</td>
    <td>${pill(u.role)}${u.employee_code ? `<span class="cell-sub mono">${esc(u.employee_code)}</span>` : ''}</td>
    <td>${esc(u.role === 'customer' ? (u.address || '-') : (u.position || 'Staff'))}</td>
    <td>${pill(u.status)}</td>
    <td>${esc(dateID(u.created_at))}</td>
    <td><div class="cell-actions">
      <button class="btn btn-ghost btn-xs" onclick="openUserModal(${u.id})">${ico('edit')} Edit</button>
      <button class="btn btn-soft-gold btn-xs" onclick="openResetPwModal(${u.id}, '${esc(u.name)}')">${ico('key')}</button>
    </div></td>
  </tr>`);

  $('#content').innerHTML = `
    <div class="section-bar">
      <div><h2>Manajemen Pengguna &amp; Staf</h2><p>Tambah akun admin/kasir baru, atur jabatan pegawai, status aktif, dan reset password.</p></div>
      <div class="bar-actions"><button class="btn btn-primary btn-sm" onclick="openUserModal()">${ico('plus')} Tambah Akun</button></div>
    </div>
    <div class="toolbar">
      <div class="chip-tabs">
        ${[['', 'Semua'], ['admin', 'Admin'], ['staff', 'Kasir / Staff'], ['customer', 'Pelanggan']].map(([k, l]) =>
          `<button class="chip-tab ${userRoleFilter === k ? 'active' : ''}" onclick="userRoleFilter='${k}';CZ.views.users()">${l}</button>`
        ).join('')}
      </div>
    </div>
    <div class="panel panel-tight">${dataTable(['Pengguna', 'Telepon', 'Role', 'Jabatan / Alamat', 'Status', 'Terdaftar', 'Aksi'], rows)}</div>`;
};

function calcPwStrength(pw) {
  let score = 0;
  if (pw.length >= 6) score += 25;
  if (pw.length >= 10) score += 25;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 25;
  if (/[0-9]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score += 25;
  const col = score <= 25 ? '#d64855' : score <= 50 ? '#e6a234' : score <= 75 ? '#1e7fc2' : '#18966b';
  const lbl = score <= 25 ? 'Lemah' : score <= 50 ? 'Cukup' : score <= 75 ? 'Kuat' : 'Sangat Kuat';
  return { score, col, lbl };
}

function openUserModal(id = null) {
  const ex = id ? (window._usersCache || []).find(x => x.id === id) : null;
  let role = ex?.role || 'staff';
  openDrawer({
    title: ex ? `Edit Akun Pengguna` : 'Tambah Akun Pengguna Baru',
    subtitle: 'Akun admin/staff otomatis terhubung dengan profil pegawai (employees).',
    size: 'wide',
    body: `
      <div class="stock-preview-hero">
        <div class="avatar" id="usrAvPrev">${esc((ex?.name || 'U')[0].toUpperCase())}</div>
        <div style="min-width:0;flex:1">
          <b id="usrNmPrev" style="display:block;font-size:15px">${esc(ex?.name || 'Pengguna Baru')}</b>
          <small id="usrEmPrev" class="muted">${esc(ex?.email || 'Masukkan alamat email')}</small>
        </div>
        <span id="usrRlPrev">${pill(role)}</span>
      </div>

      <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:6px">Pilih Hak Akses / Role *</label>
      <div class="role-card-grid" id="usrRoleCards">
        <button type="button" class="role-card ${role === 'staff' ? 'active' : ''}" data-r="staff">${ico('pos')}<b>Kasir / Staff</b><small>POS, Meja, F&amp;B</small></button>
        <button type="button" class="role-card ${role === 'admin' ? 'active' : ''}" data-r="admin">${ico('shield')}<b>Admin</b><small>Akses penuh</small></button>
        <button type="button" class="role-card ${role === 'customer' ? 'active' : ''}" data-r="customer">${ico('user')}<b>Pelanggan</b><small>Booking &amp; Shop</small></button>
      </div>

      <form id="usrForm" class="form-grid-2">
        <input type="hidden" name="role" id="usrRoleInput" value="${esc(role)}">
        <div class="field"><label>Nama Lengkap *</label><input name="name" id="usrNameInp" value="${esc(ex?.name || '')}" required></div>
        <div class="field"><label>Email *</label><input type="email" name="email" id="usrEmailInp" value="${esc(ex?.email || '')}" ${ex ? 'readonly' : 'required'}></div>
        <div class="field"><label>Nomor HP / WhatsApp</label><input name="phone" value="${esc(ex?.phone || '')}"></div>
        ${!ex
          ? `<div class="field"><label>Password Awal (min. 6) *</label><input type="password" name="password" id="usrPwInp" minlength="6" required><div class="pw-strength-track"><div class="pw-strength-fill" id="usrPwBar"></div></div></div>`
          : `<div class="field"><label>Status Akun</label><select name="status"><option value="active" ${ex.status === 'active' ? 'selected' : ''}>Aktif</option><option value="inactive" ${ex.status === 'inactive' ? 'selected' : ''}>Nonaktif</option></select></div>`}
        <div class="field" id="usrPosWrap"><label>Jabatan Pegawai</label><input name="position" value="${esc(ex?.position || 'Kasir & Floor Staff')}"></div>
        <div class="field" id="usrSalWrap"><label>Gaji Pokok (opsional)</label><input type="number" name="salary" min="0" value="${esc(ex?.salary || 0)}"></div>
        <div class="field full hide" id="usrAddrWrap"><label>Alamat Pelanggan</label><input name="address" value="${esc(ex?.address || '')}"></div>
      </form>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Batal</button><button class="btn btn-primary btn-sm" id="saveUsrBtn">${ico('check')} ${ex ? 'Simpan Perubahan' : 'Buat Akun'}</button>`,
    onMount: bd => {
      const syncRole = () => {
        const isCust = role === 'customer';
        $('#usrRoleInput', bd).value = role;
        $('#usrPosWrap', bd).classList.toggle('hide', isCust);
        $('#usrSalWrap', bd).classList.toggle('hide', isCust);
        $('#usrAddrWrap', bd).classList.toggle('hide', !isCust);
        $('#usrRlPrev', bd).innerHTML = pill(role);
      };
      syncRole();
      $$('#usrRoleCards .role-card', bd).forEach(btn => {
        btn.onclick = () => {
          role = btn.dataset.r;
          $$('#usrRoleCards .role-card', bd).forEach(b => b.classList.toggle('active', b === btn));
          syncRole();
        };
      });
      $('#usrNameInp', bd).oninput = e => {
        const v = e.target.value.trim() || 'Pengguna Baru';
        $('#usrNmPrev', bd).textContent = v;
        $('#usrAvPrev', bd).textContent = v[0].toUpperCase();
      };
      $('#usrEmailInp', bd).oninput = e => { $('#usrEmPrev', bd).textContent = e.target.value || 'Masukkan alamat email'; };
      const pw = $('#usrPwInp', bd);
      if (pw) pw.oninput = e => {
        const s = calcPwStrength(e.target.value);
        const bar = $('#usrPwBar', bd);
        bar.style.width = s.score + '%'; bar.style.background = s.col;
      };
      $('#saveUsrBtn', bd).onclick = async () => {
        const body = Object.fromEntries(new FormData($('#usrForm', bd)));
        try {
          if (ex) await api(`/api/users/${ex.id}`, { method: 'PUT', body: JSON.stringify(body) });
          else await api('/api/users', { method: 'POST', body: JSON.stringify(body) });
          toast(ex ? 'Akun diperbarui.' : 'Akun baru berhasil dibuat.');
          closeModal();
          CZ.views.users();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

function openResetPwModal(id, name) {
  openDrawer({
    title: 'Reset Password Pengguna',
    subtitle: `Akun: ${name}`,
    body: `
      <div class="notice-banner">${ico('shield')}<span>Pastikan password baru minimal 6 karakter dan segera berikan kepada pemilik akun.</span></div>
      <div class="field">
        <label>Password Baru *</label>
        <div style="display:flex;gap:8px">
          <input type="text" id="rstPw" minlength="6" placeholder="Ketik atau klik Acak..." style="flex:1">
          <button type="button" class="btn btn-soft-gold btn-sm" id="rstGenBtn">${ico('zap')} Acak</button>
        </div>
        <div class="pw-strength-track"><div class="pw-strength-fill" id="rstPwBar"></div></div>
        <small class="field-hint" id="rstPwLbl">Kekuatan password akan tampil di sini</small>
      </div>`,
    footer: `<button class="btn btn-outline btn-sm" onclick="closeModal()">Batal</button><button class="btn btn-primary btn-sm" id="doRstPw">${ico('key')} Simpan Password Baru</button>`,
    onMount: bd => {
      const upd = val => {
        const s = calcPwStrength(val);
        const bar = $('#rstPwBar', bd);
        bar.style.width = (val ? s.score : 0) + '%'; bar.style.background = s.col;
        $('#rstPwLbl', bd).textContent = val ? `Kekuatan: ${s.lbl}` : 'Kekuatan password akan tampil di sini';
      };
      $('#rstPw', bd).oninput = e => upd(e.target.value);
      $('#rstGenBtn', bd).onclick = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
        let gen = '';
        for (let i = 0; i < 12; i++) gen += chars[Math.floor(Math.random() * chars.length)];
        $('#rstPw', bd).value = gen;
        upd(gen);
      };
      $('#doRstPw', bd).onclick = async () => {
        try {
          await api(`/api/users/${id}/password`, { method: 'PATCH', body: JSON.stringify({ password: $('#rstPw', bd).value }) });
          toast('Password berhasil direset.');
          closeModal();
        } catch (e) { toast(e.message, 'error'); }
      };
    }
  });
}

// ============================================================
// 4. SETTINGS (Admin)
// ============================================================
CZ.views.settings = async function () {
  if (CZ.me.role !== 'admin') return CZ.go('dashboard');
  const r = await api('/api/settings');
  const s = r.data || {};
  $('#content').innerHTML = `
    <div class="section-bar">
      <div><h2>Pengaturan Club &amp; Kasir</h2><p>Konfigurasi profil usaha, aturan billing minimum, pajak, dan struk pembayaran.</p></div>
    </div>
    <div class="grid-asymmetric">
      <form id="settingsForm" class="panel">
        <h3 style="margin-bottom:14px">Profil Usaha &amp; Struk</h3>
        <div class="form-grid-2">
          <div class="field"><label>Nama Usaha / Club *</label><input name="business_name" value="${esc(s.business_name || '')}" required></div>
          <div class="field"><label>Telepon / WhatsApp</label><input name="business_phone" value="${esc(s.business_phone || '')}"></div>
          <div class="field"><label>Jam Operasional</label><input name="business_hours" value="${esc(s.business_hours || '')}" placeholder="10:00 - 02:00 WIB"></div>
          <div class="field"><label>Mata Uang</label><input name="currency" value="${esc(s.currency || 'IDR')}" readonly style="background:var(--surface-2)"></div>
          <div class="field full"><label>Alamat Lengkap</label><textarea name="business_address" rows="2">${esc(s.business_address || '')}</textarea></div>
          <div class="field full"><label>Catatan Kaki Struk Pembayaran</label><input name="receipt_footer" value="${esc(s.receipt_footer || '')}"></div>
        </div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0 18px">
        <h3 style="margin-bottom:14px">Aturan Operasional &amp; Billing</h3>
        <div class="form-grid-2">
          <div class="field">
            <label>Durasi Minimum Bermain (menit)</label>
            <input type="number" name="minimum_play_minutes" min="0" max="720" value="${esc(s.minimum_play_minutes ?? 60)}">
            <span class="field-hint">Dipakai otomatis saat menghitung tagihan meja. Isi 0 untuk per-menit murni.</span>
          </div>
          <div class="field">
            <label>Pajak / PPN (%)</label>
            <input type="number" name="tax_percentage" min="0" max="100" step="0.5" value="${esc(s.tax_percentage ?? 0)}">
            <span class="field-hint">Otomatis ditambahkan di Kasir POS &amp; checkout sesi.</span>
          </div>
        </div>
        <hr style="border:0;border-top:1px solid var(--line);margin:14px 0 18px">
        <h3 style="margin-bottom:14px">Pembayaran Digital (QRIS &amp; Rekening Transfer)</h3>
        <div class="form-grid-2">
          <div class="field"><label>Nama Merchant QRIS</label><input name="qris_merchant_name" value="${esc(s.qris_merchant_name || '')}" placeholder="CUEZONE BILLIARD & LOUNGE"></div>
          <div class="field"><label>NMID QRIS</label><input name="qris_nmid" value="${esc(s.qris_nmid || '')}" placeholder="ID1026000889900"></div>
          <div class="field"><label>Kota Merchant QRIS</label><input name="qris_city" value="${esc(s.qris_city || '')}" placeholder="JAKARTA"></div>
          <div class="field"><label>Atas Nama Rekening Transfer</label><input name="bank_account_name" value="${esc(s.bank_account_name || '')}"></div>
          <div class="field"><label>No. Rekening BCA</label><input name="bank_bca" value="${esc(s.bank_bca || '')}"></div>
          <div class="field"><label>No. Rekening Mandiri</label><input name="bank_mandiri" value="${esc(s.bank_mandiri || '')}"></div>
          <div class="field full"><label>No. Rekening BNI</label><input name="bank_bni" value="${esc(s.bank_bni || '')}"></div>
        </div>
        <div class="toggle-row">
          <div><b>Aktifkan Booking Online Pelanggan</b><small>Jika dinonaktifkan, pelanggan tidak dapat membuat reservasi baru dari akun mereka.</small></div>
          <label class="switch"><input type="checkbox" name="booking_enabled" ${s.booking_enabled === '1' ? 'checked' : ''}><span></span></label>
        </div>
        <button class="btn btn-primary" type="submit">${ico('check')} Simpan Pengaturan</button>
      </form>
      <div class="panel">
        <h3 style="margin-bottom:10px">Informasi Sistem</h3>
        <div class="mini-list">
          <div class="mini-row"><span>Platform</span><b>CueZone Billiard &amp; POS</b></div>
          <div class="mini-row"><span>Backend</span><b class="mono">Node.js Native HTTP</b></div>
          <div class="mini-row"><span>Database</span><b class="mono">MySQL / InnoDB</b></div>
          <div class="mini-row"><span>Keamanan</span><b>scrypt + HttpOnly Cookie</b></div>
          <div class="mini-row"><span>Export Laporan</span><b>CSV (Excel) &amp; Print PDF</b></div>
        </div>
        <div class="notice-banner" style="margin-top:16px;margin-bottom:0">${ico('info')}<span>Perubahan nama usaha, pajak, dan minimum main langsung berlaku pada seluruh struk dan checkout berikutnya.</span></div>
      </div>
    </div>`;

  $('#settingsForm').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd);
    body.booking_enabled = fd.has('booking_enabled') ? '1' : '0';
    try {
      const res = await api('/api/settings', { method: 'PUT', body: JSON.stringify(body) });
      CZ.settings = {
        ...CZ.settings,
        ...res.data,
        minimum_play_minutes: Number(res.data.minimum_play_minutes || 60),
        tax_percentage: Number(res.data.tax_percentage || 0),
        booking_enabled: res.data.booking_enabled === '1',
        qris_merchant_name: res.data.qris_merchant_name,
        qris_nmid: res.data.qris_nmid,
        qris_city: res.data.qris_city,
        bank_bca: res.data.bank_bca,
        bank_mandiri: res.data.bank_mandiri,
        bank_bni: res.data.bank_bni,
        bank_account_name: res.data.bank_account_name
      };
      CZ.applyBranding();
      toast('Pengaturan berhasil disimpan.');
    } catch (err) { toast(err.message, 'error'); }
  };
};

// ============================================================
// 5. PROFILE & SECURITY — Dedicated Full-Page View
// ============================================================
function openProfileModal() {
  CZ.go('profile');
}

CZ.views.profile = async function () {
  const u = CZ.me;
  const init = (u.name || 'C')[0].toUpperCase();
  const roleLbl = STATUS_LABELS[u.role] || u.role;

  $('#content').innerHTML = `
    <div class="profile-hero-card">
      <div class="avatar xl">${esc(init)}</div>
      <div style="flex:1;min-width:0">
        <h2>${esc(u.name)}</h2>
        <p>${esc(u.email)} · ${esc(roleLbl)}</p>
        ${u.employee_code ? `<span class="tier-badge vip" style="margin-top:8px;display:inline-block">${esc(u.employee_code)} · ${esc(u.position || 'Staff')}</span>` : ''}
      </div>
      <button class="btn btn-glass btn-sm" onclick="logout()">Keluar Akun</button>
    </div>

    <div class="grid-2">
      <form id="profForm" class="panel">
        <div class="panel-head"><div><h3>Informasi Profil</h3><p>Perbarui nama tampilan &amp; kontak Anda</p></div></div>
        <div class="field"><label>Nama Lengkap *</label><input name="name" value="${esc(u.name || '')}" required></div>
        <div class="field"><label>Email Akun</label><input value="${esc(u.email || '')}" readonly></div>
        <div class="field"><label>Nomor HP / WhatsApp</label><input name="phone" value="${esc(u.phone || '')}" placeholder="0812xxxxxxxx"></div>
        ${u.role === 'customer' ? `<div class="field"><label>Alamat</label><textarea name="address" rows="2">${esc(u.customer_address || '')}</textarea></div>` : ''}
        <button class="btn btn-primary" type="submit">${ico('check')} Simpan Profil</button>
      </form>

      <form id="pwForm" class="panel">
        <div class="panel-head"><div><h3>Keamanan &amp; Password</h3><p>Ganti password secara berkala agar akun tetap aman</p></div></div>
        <div class="field"><label>Password Saat Ini *</label><input type="password" name="current_password" required></div>
        <div class="field">
          <label>Password Baru (min. 6 karakter) *</label>
          <input type="password" name="new_password" id="profNewPw" minlength="6" required>
          <div class="pw-strength-track"><div class="pw-strength-fill" id="profPwBar"></div></div>
          <small class="field-hint" id="profPwLbl">Gunakan kombinasi huruf besar, kecil, angka &amp; simbol.</small>
        </div>
        <button class="btn btn-outline" type="submit">${ico('key')} Perbarui Password</button>

        <hr style="border:0;border-top:1px solid var(--line);margin:20px 0 16px">
        <div class="toggle-row" style="margin-bottom:0">
          <div><b>Mode Tampilan Gelap (Malam)</b><small>Nyaman untuk operasional club billiard di malam hari</small></div>
          <label class="switch"><input type="checkbox" id="profDarkSwitch" ${getTheme() === 'dark' ? 'checked' : ''}><span></span></label>
        </div>
      </form>
    </div>`;

  $('#profForm').onsubmit = async e => {
    e.preventDefault();
    try {
      const r = await api('/api/profile', { method: 'PATCH', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      CZ.me = r.user;
      CZ.renderProfileHeader();
      toast('Profil berhasil diperbarui.');
      CZ.views.profile();
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#profNewPw').oninput = e => {
    const s = calcPwStrength(e.target.value);
    const bar = $('#profPwBar');
    bar.style.width = (e.target.value ? s.score : 0) + '%'; bar.style.background = s.col;
    $('#profPwLbl').textContent = e.target.value ? `Kekuatan: ${s.lbl}` : 'Gunakan kombinasi huruf besar, kecil, angka & simbol.';
  };
  $('#pwForm').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/api/profile/password', { method: 'PATCH', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      toast('Password berhasil diganti.');
      e.target.reset();
      $('#profPwBar').style.width = '0%';
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#profDarkSwitch').onchange = e => applyTheme(e.target.checked ? 'dark' : 'light');
};
