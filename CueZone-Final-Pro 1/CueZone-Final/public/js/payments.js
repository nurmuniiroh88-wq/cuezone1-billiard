// CueZone Upgraded Payment Experience (QRIS with real QR Code, Bank Transfer VA, EDC, Smart Cash)
// + Full-Page Invoice Checkout (CZ.views.pay) & Unified Receipt/E-Ticket View

(function () {
  'use strict';

  function copyText(text, label = 'Teks') {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text)).then(() => toast(`${label} disalin!`, 'success')).catch(() => fallbackCopy(text, label));
    } else {
      fallbackCopy(text, label);
    }
  }
  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = String(text);
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(`${label} disalin!`, 'success'); }
    catch { toast(`Gagal menyalin ${label}.`, 'warning'); }
    ta.remove();
  }
  window.copyText = copyText;

  function smartCashChips(amount) {
    const amt = Math.max(0, Math.round(Number(amount || 0)));
    if (amt <= 0) return [];
    const candidates = new Set([amt]);
    const steps = [10000, 20000, 50000, 100000, 150000, 200000, 300000, 500000, 1000000];
    for (const s of steps) {
      if (s > amt && candidates.size < 4) candidates.add(s);
    }
    const ceil50 = Math.ceil(amt / 50000) * 50000;
    const ceil100 = Math.ceil(amt / 100000) * 100000;
    if (ceil50 > amt && candidates.size < 4) candidates.add(ceil50);
    if (ceil100 > amt && candidates.size < 4) candidates.add(ceil100);
    return Array.from(candidates).sort((a, b) => a - b).slice(0, 4);
  }
  window.smartCashChips = smartCashChips;

  function chipLabel(val, exact) {
    if (val === exact) return 'Pas';
    if (val >= 1000000) return (val / 1000000) + 'jt';
    return (val / 1000) + 'rb';
  }

  function downloadQrisPng(svgEl, filename = 'cuezone-qris.png') {
    if (!svgEl) return toast('QR Code tidak tersedia.', 'warning');
    const xml = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 640;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 640, 640);
      ctx.drawImage(img, 40, 40, 560, 560);
      URL.revokeObjectURL(url);
      const a = document.createElement('a');
      a.download = filename;
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('QRIS berhasil diunduh sebagai PNG.');
    };
    img.src = url;
  }

  const METHOD_META = {
    qris: { label: 'QRIS', sub: 'GoPay, OVO, DANA, BCA, dll' },
    transfer: { label: 'Transfer Bank', sub: 'BCA · Mandiri · BNI' },
    debit: { label: 'Debit / EDC', sub: 'Kartu ATM / Debit' },
    credit: { label: 'Kartu Kredit', sub: 'Visa / Mastercard' },
    cash: { label: 'Tunai', sub: 'Bayar di kasir' }
  };

  function getBankAccounts() {
    const s = CZ.settings || {};
    return [
      { key: 'bca', name: 'BCA', color: '#005baa', number: s.bank_bca || '8830-4521-9901', holder: s.bank_account_name || 'PT CueZone Billiard Indonesia' },
      { key: 'mandiri', name: 'Mandiri', color: '#003d79', number: s.bank_mandiri || '1240-0098-7712-3', holder: s.bank_account_name || 'PT CueZone Billiard Indonesia' },
      { key: 'bni', name: 'BNI', color: '#f15a24', number: s.bank_bni || '0982-3344-11', holder: s.bank_account_name || 'PT CueZone Billiard Indonesia' }
    ];
  }

  let activeTimers = [];
  function clearPayTimers() {
    activeTimers.forEach(t => clearInterval(t));
    activeTimers = [];
  }

  // Mount a rich interactive payment widget inside any container element
  function mountPaymentWidget(container, opts = {}) {
    clearPayTimers();
    const isCustomer = CZ.me?.role === 'customer';
    const methods = opts.methods || (isCustomer ? ['qris', 'transfer', 'debit', 'credit'] : ['qris', 'cash', 'transfer', 'debit', 'credit']);
    const state = {
      method: methods.includes(opts.initialMethod) ? opts.initialMethod : methods[0],
      amount: Math.max(0, Math.round(Number(opts.amount || 0))),
      paidInput: opts.paidInput !== undefined ? String(opts.paidInput) : String(Math.max(0, Math.round(Number(opts.amount || 0)))),
      bankKey: opts.bankKey || 'bca',
      edcBank: 'BCA / Visa / Mastercard',
      refNo: opts.refNo || '',
      refCode: opts.refCode || ('CZ' + Date.now().toString().slice(-8)),
      expiresAt: Date.now() + 15 * 60 * 1000
    };

    const banks = getBankAccounts();

    function render() {
      const m = state.method;
      const amt = state.amount;
      const s = CZ.settings || {};
      const qrisMerchant = s.qris_merchant_name || (s.business_name || 'CUEZONE BILLIARD').toUpperCase();
      const qrisNmid = s.qris_nmid || 'ID1026000889900';
      const qrisCity = s.qris_city || 'JAKARTA';

      let detailHtml = '';
      if (m === 'qris') {
        const payload = window.CZQR
          ? CZQR.buildQrisPayload({ merchantName: qrisMerchant, city: qrisCity, nmid: qrisNmid, amount: amt, refCode: state.refCode })
          : `QRIS|${qrisNmid}|${amt}|${state.refCode}`;
        const svgCode = window.CZQR
          ? CZQR.qrSvg(payload, { size: 224, quiet: 2, fg: '#0a1914', bg: '#ffffff' })
          : '';
        detailHtml = `
          <div class="qris-card">
            <div class="qris-card-head">
              <div class="qris-logo-mark">
                <span class="qris-badge-red">QRIS</span>
                <span class="qris-std-txt">Standar Pembayaran<br>Nasional</span>
              </div>
              <div class="qris-timer-pill" id="pwQrisTimer">15:00</div>
            </div>
            <div class="qris-merchant">
              <b>${esc(qrisMerchant)}</b>
              <small class="mono">NMID: ${esc(qrisNmid)}</small>
            </div>
            <div class="qris-code-frame">
              <div class="qris-qr-svg" id="pwQrisSvgWrap">${svgCode}</div>
              <div class="qris-center-dot" aria-hidden="true">8</div>
            </div>
            <div class="qris-amount-bar">
              <span>Nominal Tepat</span>
              <div>
                <strong class="mono">${esc(money(amt))}</strong>
                <button type="button" class="btn btn-ghost btn-xs" id="pwCopyAmt">Salin</button>
              </div>
            </div>
            <div class="qris-ewallets">
              <span>GoPay</span><span>OVO</span><span>DANA</span><span>ShopeePay</span><span>m-BCA</span><span>Livin'</span>
            </div>
            <div class="qris-actions">
              <button type="button" class="btn btn-outline btn-xs" id="pwDownloadQr">${ico('download')} Unduh QR PNG</button>
              <button type="button" class="btn btn-outline btn-xs" id="pwCopyPayload">${ico('check')} Salin Kode QRIS</button>
            </div>
            <p class="qris-hint">Buka aplikasi e-wallet atau mobile banking Anda, pindai kode di atas, lalu pastikan nama merchant &amp; nominal sesuai.</p>
          </div>
          <div class="field" style="margin-top:12px;margin-bottom:0">
            <label>No. Referensi / RRN QRIS (opsional)</label>
            <input id="pwRefNo" value="${esc(state.refNo)}" placeholder="Contoh: 428199301294">
          </div>`;
      } else if (m === 'transfer') {
        const activeBank = banks.find(b => b.key === state.bankKey) || banks[0];
        detailHtml = `
          <div class="bank-selector">
            ${banks.map(b => `
              <button type="button" class="bank-opt ${b.key === state.bankKey ? 'active' : ''}" data-bank="${b.key}">
                <span class="bank-dot" style="background:${b.color}">${esc(b.name.slice(0, 1))}</span>
                <b>${esc(b.name)}</b>
              </button>`).join('')}
          </div>
          <div class="bank-va-card">
            <div class="bank-va-top">
              <span class="bank-va-name" style="background:${activeBank.color}">${esc(activeBank.name)}</span>
              <small>${esc(activeBank.holder)}</small>
            </div>
            <div class="bank-va-row">
              <div>
                <small>Nomor Rekening</small>
                <strong class="mono">${esc(activeBank.number)}</strong>
              </div>
              <button type="button" class="btn btn-soft-emerald btn-xs" id="pwCopyRek">Salin No. Rek</button>
            </div>
            <div class="bank-va-row" style="border-top:1px dashed var(--line);padding-top:10px;margin-top:10px">
              <div>
                <small>Transfer Nominal Tepat</small>
                <strong class="mono text-emerald">${esc(money(amt))}</strong>
              </div>
              <button type="button" class="btn btn-outline btn-xs" id="pwCopyAmt">Salin Nominal</button>
            </div>
          </div>
          <div class="field" style="margin-top:12px;margin-bottom:0">
            <label>Nama Pengirim / No. Referensi Transfer (opsional)</label>
            <input id="pwRefNo" value="${esc(state.refNo)}" placeholder="Contoh: Budi / TRF-99881">
          </div>`;
      } else if (m === 'debit' || m === 'credit') {
        detailHtml = `
          <div class="edc-card">
            <div class="edc-card-chip"></div>
            <div class="edc-card-type">${m === 'credit' ? 'KARTU KREDIT · EDC' : 'DEBIT / ATM · EDC'}</div>
            <div class="edc-card-amount mono">${esc(money(amt))}</div>
            <div class="edc-card-foot">
              <span>${esc(qrisMerchant)}</span>
              <span>TAP / INSERT CHIP</span>
            </div>
          </div>
          <div class="form-grid-2" style="margin-top:12px">
            <div class="field" style="margin:0">
              <label>Bank / Jaringan Kartu</label>
              <select id="pwEdcBank">
                ${['BCA / Visa / Mastercard', 'Mandiri', 'BRI', 'BNI', 'CIMB Niaga', 'JCB / Amex'].map(x => `<option value="${esc(x)}" ${state.edcBank === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}
              </select>
            </div>
            <div class="field" style="margin:0">
              <label>Approval Code / 4 Digit Akhir</label>
              <input id="pwRefNo" value="${esc(state.refNo)}" placeholder="Contoh: 4821 / APPR92">
            </div>
          </div>`;
      } else {
        const chips = smartCashChips(amt);
        const paidNum = state.paidInput === '' ? amt : Math.max(0, Number(state.paidInput || 0));
        const change = Math.max(0, paidNum - amt);
        const short = Math.max(0, amt - paidNum);
        detailHtml = `
          <div class="cash-panel">
            <label style="display:block;font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:6px">Uang Tunai Diterima (Rp)</label>
            <input type="number" id="pwPaidInput" class="cash-big-input mono" min="0" value="${esc(state.paidInput)}" placeholder="${amt}">
            <div class="smart-cash-row">
              ${chips.map(c => `<button type="button" class="cash-chip ${paidNum === c ? 'active' : ''}" data-cash="${c}">${esc(chipLabel(c, amt))}${c !== amt ? '' : ` (${moneyShort(c)})`}</button>`).join('')}
            </div>
            <div class="cash-result-box ${short > 0 ? 'is-short' : 'is-ok'}" id="pwCashResult">
              ${short > 0
                ? `<span>Kurang Bayar (Status: Sebagian)</span><strong class="mono">${esc(money(short))}</strong>`
                : `<span>Kembalian</span><strong class="mono">${esc(money(change))}</strong>`}
            </div>
          </div>`;
      }

      container.innerHTML = `
        <div class="pay-widget">
          <div class="pay-method-grid" style="grid-template-columns:repeat(${Math.min(5, methods.length)},minmax(0,1fr))">
            ${methods.map(mk => {
              const iconName = mk === 'qris' ? 'pos' : mk === 'transfer' ? 'receipt' : mk === 'cash' ? 'wallet' : 'layers';
              return `<button type="button" class="pm-tile ${mk === state.method ? 'active' : ''}" data-pm="${mk}">
                ${ico(iconName)}
                <b>${esc(METHOD_META[mk]?.label || mk)}</b>
              </button>`;
            }).join('')}
          </div>
          <div class="pay-method-detail">${detailHtml}</div>
        </div>`;

      // Bind method tabs
      $$('[data-pm]', container).forEach(btn => {
        btn.onclick = () => {
          state.method = btn.dataset.pm;
          state.paidInput = String(state.amount);
          render();
          if (opts.onChange) opts.onChange(getState());
        };
      });

      // QRIS bindings
      if (m === 'qris') {
        const payload = window.CZQR
          ? CZQR.buildQrisPayload({ merchantName: qrisMerchant, city: qrisCity, nmid: qrisNmid, amount: amt, refCode: state.refCode })
          : '';
        const copyAmtBtn = $('#pwCopyAmt', container);
        if (copyAmtBtn) copyAmtBtn.onclick = () => copyText(amt, 'Nominal pembayaran');
        const copyPayBtn = $('#pwCopyPayload', container);
        if (copyPayBtn) copyPayBtn.onclick = () => copyText(payload, 'Payload QRIS');
        const dlBtn = $('#pwDownloadQr', container);
        if (dlBtn) dlBtn.onclick = () => downloadQrisPng($('#pwQrisSvgWrap svg', container), `QRIS-${state.refCode}.png`);
        const timerEl = $('#pwQrisTimer', container);
        const tick = () => {
          if (!timerEl || !document.body.contains(timerEl)) return;
          const rem = Math.max(0, Math.floor((state.expiresAt - Date.now()) / 1000));
          timerEl.textContent = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
          if (rem === 0) timerEl.classList.add('expired');
        };
        tick();
        activeTimers.push(setInterval(tick, 1000));
      }

      // Bank Transfer bindings
      if (m === 'transfer') {
        $$('[data-bank]', container).forEach(btn => {
          btn.onclick = () => { state.bankKey = btn.dataset.bank; render(); };
        });
        const activeBank = banks.find(b => b.key === state.bankKey) || banks[0];
        const copyRek = $('#pwCopyRek', container);
        if (copyRek) copyRek.onclick = () => copyText(activeBank.number.replace(/[^0-9]/g, ''), `No. rekening ${activeBank.name}`);
        const copyAmtBtn = $('#pwCopyAmt', container);
        if (copyAmtBtn) copyAmtBtn.onclick = () => copyText(amt, 'Nominal transfer');
      }

      // EDC binding
      const edcSel = $('#pwEdcBank', container);
      if (edcSel) edcSel.onchange = e => { state.edcBank = e.target.value; };

      // Cash bindings
      const paidInp = $('#pwPaidInput', container);
      const refreshCashBox = () => {
        const paidNum = state.paidInput === '' ? amt : Math.max(0, Number(state.paidInput || 0));
        const ch = Math.max(0, paidNum - amt);
        const sh = Math.max(0, amt - paidNum);
        const box = $('#pwCashResult', container);
        if (box) {
          box.className = `cash-result-box ${sh > 0 ? 'is-short' : 'is-ok'}`;
          box.innerHTML = sh > 0
            ? `<span>Kurang Bayar (Status: Sebagian)</span><strong class="mono">${esc(money(sh))}</strong>`
            : `<span>Kembalian</span><strong class="mono">${esc(money(ch))}</strong>`;
        }
        $$('.cash-chip', container).forEach(c => c.classList.toggle('active', Number(c.dataset.cash) === paidNum));
        if (opts.onChange) opts.onChange(getState());
      };
      if (paidInp) {
        paidInp.oninput = e => { state.paidInput = e.target.value; refreshCashBox(); };
        $$('.cash-chip', container).forEach(btn => {
          btn.onclick = () => {
            state.paidInput = btn.dataset.cash;
            paidInp.value = state.paidInput;
            refreshCashBox();
          };
        });
      }

      const refInp = $('#pwRefNo', container);
      if (refInp) refInp.oninput = e => { state.refNo = e.target.value; };
    }

    function getState() {
      const paidNum = state.method === 'cash'
        ? (state.paidInput === '' ? state.amount : Math.max(0, Number(state.paidInput || 0)))
        : state.amount;
      const bank = state.method === 'transfer' ? (banks.find(b => b.key === state.bankKey)?.name || '') : '';
      const refStr = [
        bank ? `BANK-${bank}` : '',
        (state.method === 'debit' || state.method === 'credit') ? state.edcBank : '',
        state.refNo.trim()
      ].filter(Boolean).join(' / ');
      return {
        method: state.method,
        amount: paidNum,
        reference_number: refStr || `${state.method.toUpperCase()}-${state.refCode}`
      };
    }

    render();
    return {
      getState,
      setAmount(newAmt) {
        state.amount = Math.max(0, Math.round(Number(newAmt || 0)));
        state.paidInput = String(state.amount);
        render();
      },
      destroy: clearPayTimers
    };
  }

  window.mountPaymentWidget = mountPaymentWidget;

  // Sleek Slide-Over QRIS Display Drawer for Kasir POS
  function openQrisQuickModal(amount, refCode) {
    const s = CZ.settings || {};
    const qrisMerchant = s.qris_merchant_name || (s.business_name || 'CUEZONE BILLIARD').toUpperCase();
    const qrisNmid = s.qris_nmid || 'ID1026000889900';
    const qrisCity = s.qris_city || 'JAKARTA';
    const payload = window.CZQR
      ? CZQR.buildQrisPayload({ merchantName: qrisMerchant, city: qrisCity, nmid: qrisNmid, amount, refCode })
      : '';
    openDrawer({
      title: 'Pindai QRIS untuk Membayar',
      subtitle: `${qrisMerchant} · ${money(amount)}`,
      body: `
        <div class="qris-card">
          <div class="qris-card-head">
            <div class="qris-logo-mark">
              <span class="qris-badge-red">QRIS</span>
              <span class="qris-std-txt">Standar Pembayaran<br>Nasional</span>
            </div>
            <span class="pill confirmed">Aktif</span>
          </div>
          <div class="qris-merchant"><b>${esc(qrisMerchant)}</b><small class="mono">NMID: ${esc(qrisNmid)}</small></div>
          <div class="qris-code-frame">
            <div class="qris-qr-svg" id="quickQrWrap">${window.CZQR ? CZQR.qrSvg(payload, { size: 250, quiet: 2 }) : ''}</div>
            <div class="qris-center-dot">8</div>
          </div>
          <div class="qris-amount-bar"><span>Total Tagihan</span><strong class="mono">${esc(money(amount))}</strong></div>
          <div class="qris-ewallets"><span>GoPay</span><span>OVO</span><span>DANA</span><span>ShopeePay</span><span>m-BCA</span><span>Livin'</span></div>
          <div class="qris-actions">
            <button type="button" class="btn btn-outline btn-xs" onclick="copyText(${amount}, 'Nominal')">Salin Nominal</button>
            <button type="button" class="btn btn-outline btn-xs" id="qdDownloadBtn">${ico('download')} Unduh PNG</button>
          </div>
        </div>`,
      footer: `<button class="btn btn-primary btn-sm" onclick="closeModal()">Selesai</button>`,
      onMount: bd => {
        const dl = $('#qdDownloadBtn', bd);
        if (dl) dl.onclick = () => downloadQrisPng($('#quickQrWrap svg', bd), `QRIS-${refCode}.png`);
      }
    });
  }
  window.openQrisQuickModal = openQrisQuickModal;

  // ============================================================
  // FULL-PAGE DEDICATED PAYMENT VIEW (Replaces cramped popup!)
  // ============================================================
  CZ.views.pay = async function () {
    const txId = CZ.pendingPayTxId;
    if (!txId) return CZ.go('transactions');
    const r = await api(`/api/transactions/${txId}`);
    const tx = r.data;
    const rem = Math.max(0, Number(tx.remaining_amount || 0));

    if (rem <= 0) {
      return renderUnifiedReceiptPage(tx, 'Transaksi Sudah Lunas');
    }

    const itemRows = (tx.details || []).map(d => `
      <div class="inv-line">
        <div>
          <b>${esc(d.item_name)}</b>
          <small>${esc(d.quantity)} × ${esc(money(d.price))} · <span style="text-transform:uppercase">${esc(d.item_type.replace('_', ' '))}</span></small>
        </div>
        <strong class="mono">${esc(money(d.subtotal))}</strong>
      </div>`).join('');

    const paidHistory = (tx.payments || []).filter(p => p.payment_status === 'success').map(p => `
      <div class="mini-row" style="padding:8px 0">
        <div>
          <b style="font-size:12.5px">${esc(payLabel(p.payment_method))}</b>
          <small>${esc(dateTimeID(p.payment_date))} ${p.reference_number ? '· ' + esc(p.reference_number) : ''}</small>
        </div>
        <strong class="mono text-emerald">${esc(money(p.amount))}</strong>
      </div>`).join('');

    $('#content').innerHTML = `
      <div class="page-back-bar">
        <button class="btn btn-ghost btn-sm" onclick="CZ.go('transactions')">← Kembali ke Transaksi</button>
        <span class="mono muted" style="font-size:12px">Invoice #${esc(tx.transaction_code)}</span>
      </div>

      <div class="checkout-page-grid">
        <div class="panel">
          <div class="panel-head">
            <div>
              <h3>Rincian Tagihan</h3>
              <p>${esc(tx.customer_name || 'Walk-in')} ${tx.table_name ? '· ' + esc(tx.table_name) : ''} · ${esc(dateTimeID(tx.transaction_date))}</p>
            </div>
            ${pill(tx.payment_status)}
          </div>
          <div class="inv-lines">${itemRows || '<p class="muted">Tidak ada detail item.</p>'}</div>
          <div class="calc-box" style="margin-top:16px">
            <div class="summary-row"><span>Subtotal</span><span class="mono">${esc(money(tx.subtotal))}</span></div>
            ${Number(tx.discount) > 0 ? `<div class="summary-row"><span>Diskon</span><span class="mono text-red">-${esc(money(tx.discount))}</span></div>` : ''}
            ${Number(tx.tax) > 0 ? `<div class="summary-row"><span>Pajak / PPN</span><span class="mono">${esc(money(tx.tax))}</span></div>` : ''}
            <div class="summary-row"><span>Total Invoice</span><b class="mono">${esc(money(tx.total_amount))}</b></div>
            ${Number(tx.paid_amount) > 0 ? `<div class="summary-row text-emerald"><span>Sudah Dibayar</span><b class="mono">-${esc(money(tx.paid_amount))}</b></div>` : ''}
            <div class="summary-row total"><span>SISA HARUS DIBAYAR</span><span>${esc(money(rem))}</span></div>
          </div>
          ${paidHistory ? `<div style="margin-top:18px"><h4 style="font-size:13px;margin-bottom:6px;color:var(--muted)">Riwayat Pembayaran Sebelumnya</h4><div class="mini-list">${paidHistory}</div></div>` : ''}
        </div>

        <div class="panel checkout-pay-card">
          <div class="panel-head">
            <div><h3>Pilih Metode Pembayaran</h3><p>QRIS barcode aktif, rekening bank, EDC, atau tunai</p></div>
          </div>
          <div id="fullPayWidget"></div>
          <button type="button" class="btn btn-primary btn-lg btn-block" id="confirmFullPayBtn" style="margin-top:16px">
            ${ico('check')} Konfirmasi Pembayaran (${esc(money(rem))})
          </button>
        </div>
      </div>`;

    const widget = mountPaymentWidget($('#fullPayWidget'), {
      amount: rem,
      refCode: tx.transaction_code,
      initialMethod: 'qris',
      onChange: st => {
        const btn = $('#confirmFullPayBtn');
        if (!btn) return;
        if (st.method === 'cash' && st.amount < rem) {
          btn.innerHTML = `${ico('check')} Catat Pembayaran Sebagian (${esc(money(st.amount))})`;
        } else {
          btn.innerHTML = `${ico('check')} Konfirmasi Pembayaran (${esc(money(rem))})`;
        }
      }
    });

    $('#confirmFullPayBtn').onclick = async () => {
      const p = widget.getState();
      if (!p.amount || p.amount <= 0) return toast('Nominal pembayaran harus lebih dari Rp 0.', 'warning');
      const btn = $('#confirmFullPayBtn');
      btn.disabled = true;
      btn.innerHTML = '<span class="btn-spin"></span><span>Memproses...</span>';
      try {
        const res = await api('/api/payments', {
          method: 'POST',
          body: JSON.stringify({
            transaction_id: tx.id,
            payment_method: p.method,
            amount: p.amount,
            reference_number: p.reference_number
          })
        });
        widget.destroy();
        toast(res.message || 'Pembayaran berhasil!');
        const refreshed = await api(`/api/transactions/${tx.id}`);
        renderUnifiedReceiptPage(refreshed.data, res.payment_status === 'paid' ? 'Pembayaran Lunas!' : 'Pembayaran Sebagian Dicatat');
      } catch (e) {
        toast(e.message, 'error');
        btn.disabled = false;
        btn.innerHTML = `${ico('check')} Konfirmasi Pembayaran (${esc(money(rem))})`;
      }
    };
  };

  function openPayPage(txId) {
    CZ.pendingPayTxId = txId;
    CZ.go('pay');
  }
  window.openPayPage = openPayPage;

  // Full-Page Unified Receipt / E-Ticket Confirmation Screen
  function renderUnifiedReceiptPage(tx, headline = 'Transaksi Berhasil!') {
    window._lastReceiptTx = tx;
    const isBooking = Boolean(tx.booking_code);
    const qrCheckin = window.CZQR && isBooking
      ? CZQR.qrSvg(`CUEZONE-CHECKIN:${tx.booking_code}:${tx.transaction_code}`, { size: 132, quiet: 2 })
      : '';
    $('#content').innerHTML = `
      <div class="success-stage">
        <div class="success-hero">
          <div class="success-check">${ico('check')}</div>
          <h2>${esc(headline)}</h2>
          <p>${tx.payment_status === 'paid' ? 'Pembayaran sudah tercatat lunas. Tunjukkan struk / E-Tiket ini di kasir CueZone.' : 'Tagihan tersimpan dalam 1 struk terpadu. Anda dapat melunasi kapan saja.'}</p>
          <div class="bar-actions" style="justify-content:center;margin-top:16px">
            <button class="btn btn-primary" onclick="printReceipt(window._lastReceiptTx)">${ico('printer')} Cetak Struk / Simpan PDF</button>
            ${tx.payment_status !== 'paid' ? `<button class="btn btn-gold" onclick="openPayPage(${tx.id})">${ico('wallet')} Bayar Sekarang</button>` : ''}
            <button class="btn btn-outline" onclick="CZ.go('${isBooking ? 'bookings' : 'transactions'}')">Lihat Daftar ${isBooking ? 'Booking' : 'Transaksi'}</button>
          </div>
        </div>
        <div class="success-receipt-col">
          ${buildReceiptMarkup(tx)}
          ${qrCheckin ? `
            <div class="eticket-strip">
              <div class="eticket-qr">${qrCheckin}</div>
              <div>
                <span class="eyebrow">E-TIKET CHECK-IN MEJA</span>
                <b class="mono" style="font-size:15px">${esc(tx.booking_code)}</b>
                <small class="muted">Pindai / tunjukkan ke kasir saat tiba untuk langsung mulai bermain tanpa menunggu konfirmasi.</small>
              </div>
            </div>` : ''}
        </div>
      </div>`;
  }
  window.renderUnifiedReceiptPage = renderUnifiedReceiptPage;
})();
