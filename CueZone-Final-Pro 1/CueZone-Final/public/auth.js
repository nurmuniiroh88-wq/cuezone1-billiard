async function request(url, options = {}) {
  const r = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  let d = {};
  try { d = await r.json(); } catch {}
  if (!r.ok) throw new Error(d.error || 'Permintaan gagal diproses.');
  return d;
}

function showAlert(id, msg, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `alert-box ${type}`;
  el.textContent = msg;
}

function hideAlert(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'alert-box hide';
  el.textContent = '';
}

// Toggle password visibility
document.querySelectorAll('.pw-toggle').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    if (!input) return;
    const isPw = input.type === 'password';
    input.type = isPw ? 'text' : 'password';
    btn.classList.toggle('is-shown', isPw);
    btn.setAttribute('aria-label', isPw ? 'Sembunyikan password' : 'Tampilkan password');
  });
});

// Load public club branding
fetch('/api/public/settings')
  .then(r => r.ok ? r.json() : null)
  .then(s => {
    if (!s) return;
    const brand = document.getElementById('clubNameBrand');
    if (brand && s.business_name) brand.textContent = s.business_name.split(' ')[0] || 'CueZone';
    const hrs = document.getElementById('clubHours');
    if (hrs && s.business_hours) hrs.textContent = s.business_hours;
    const addr = document.getElementById('clubAddress');
    if (addr && s.business_address) addr.textContent = s.business_address;
  })
  .catch(() => {});

// Login submit
const loginForm = document.getElementById('loginForm');
if (loginForm) {
  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    hideAlert('loginAlert');
    const btn = document.getElementById('loginBtn');
    const emailEl = document.getElementById('email');
    const pwEl = document.getElementById('password');
    if (!emailEl.value.trim() || !pwEl.value) {
      return showAlert('loginAlert', 'Masukkan alamat email dan password Anda.');
    }
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.innerHTML = '<span class="btn-spin"></span><span>Memverifikasi...</span>';
    try {
      await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: emailEl.value.trim(), password: pwEl.value })
      });
      location.href = '/dashboard';
    } catch (err) {
      showAlert('loginAlert', err.message, 'error');
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });
}

// Register submit
const registerForm = document.getElementById('registerForm');
if (registerForm) {
  registerForm.addEventListener('submit', async e => {
    e.preventDefault();
    hideAlert('registerAlert');
    const btn = document.getElementById('registerBtn');
    const nameEl = document.getElementById('name');
    const emailEl = document.getElementById('email');
    const phoneEl = document.getElementById('phone');
    const addrEl = document.getElementById('address');
    const pwEl = document.getElementById('password');
    if (!nameEl.value.trim() || !emailEl.value.trim() || pwEl.value.length < 6) {
      return showAlert('registerAlert', 'Nama lengkap, email valid, dan password minimal 6 karakter wajib diisi.');
    }
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.innerHTML = '<span class="btn-spin"></span><span>Mendaftarkan...</span>';
    try {
      const res = await request('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          name: nameEl.value.trim(),
          email: emailEl.value.trim(),
          phone: phoneEl.value.trim(),
          address: addrEl.value.trim(),
          password: pwEl.value
        })
      });
      showAlert('registerAlert', res.message || 'Pendaftaran berhasil! Silakan login.', 'success');
      registerForm.reset();
      setTimeout(() => { location.href = '/'; }, 1600);
    } catch (err) {
      showAlert('registerAlert', err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });
}
