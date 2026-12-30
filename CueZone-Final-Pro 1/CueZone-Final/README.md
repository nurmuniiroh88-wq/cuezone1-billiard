# CueZone Billiard & Lounge Management System

Aplikasi manajemen club billiard profesional berbasis **HTML, CSS, JavaScript (Vanilla Modular), Node.js Native HTTP, dan MySQL** (tanpa Express). Dirancang dengan antarmuka modern bertema *Emerald Obsidian & Brushed Brass* lengkap untuk **Admin**, **Kasir/Staf**, dan **Pelanggan**.

## Fitur Lengkap

### Operasional Billiard & Floor Map
- **Floor Map Interaktif**: Tampilan visual top-down meja billiard (Standard, Premium, VIP) dengan indikator status real-time, timer live, dan estimasi tagihan berjalan.
- **CRUD Meja & Tarif**: Tambah, edit, hapus meja, ubah kelas meja, kapasitas, tarif per jam, serta toggle status *Available / Maintenance* (admin).
- **Wizard Booking 3 Langkah (Full-Page, Auto-Confirm + F&B + Bayar 1 Struk)**:
  1. Pilih meja visual & **timeline slot jam** interaktif (`Kosong` vs `Terisi`, anti-bentrok) — **slot tersedia langsung terkonfirmasi otomatis tanpa menunggu admin/kasir**.
  2. Tambah **bundling makanan & minuman** bergambar (opsional).
  3. **Bayar langsung** via QRIS barcode, Transfer Bank, EDC, atau Tunai (atau bayar di kasir) dalam **1 struk & E-Tiket Check-in QR**.
- **Sesi Bermain Real-time**: Mulai sesi walk-in, timer berjalan otomatis per detik, **pindah meja**, batal sesi, serta **halaman penuh Tutup Sesi & Pembayaran**.

### Kasir POS, F&B & Pro Shop
- **Pembayaran Digital Proper (Halaman Penuh)**:
  - **QRIS Dinamis**: QR Code standar EMVCo/QRIS (`CRC16-CCITT`) sesuai nominal tagihan, NMID, countdown 15 menit, tombol **Unduh QR PNG** & **Salin Nominal**.
  - **Transfer Bank**: Pilihan rekening **BCA / Mandiri / BNI** dengan tombol salin nomor rekening & nominal exact.
  - **Debit / Kredit (EDC)** dan **Tunai** dengan tombol pecahan pintar sesuai nominal tagihan & kalkulator kembalian live.
- **Kasir / Point of Sale (POS) Terpadu**: Katalog bergambar thumbnail, pratinjau QRIS inline & tombol **Perbesar QR**, diskon, pajak/PPN, dan cetak struk thermal/PDF.
- **Pesanan Makanan & Minuman (Dapur/Bar)**: Halaman penuh pemesanan F&B bergambar, **Slide-over Detail Drawer** dengan **timeline pengantaran vertikal**, dan **pembatalan otomatis menghentikan pengantaran (`Tidak Diantar`)** serta mengembalikan stok menu.
- **Pro Shop & Menu F&B Bergambar Lengkap**: **12 produk Pro Shop** & **12 menu F&B** dengan gambar di `public/images/catalog/` (foto studio + ilustrasi studio serasi), filter kategori, keranjang full-page dengan pembayaran langsung, serta penggantian dropdown status dengan tombol aksi cepat.
- **Transaksi & Refund**: Filter transaksi berdasarkan status/tanggal/pencarian, pelunasan tagihan belum bayar/sebagian, serta fitur **Refund** dengan alasan (admin).

### Analitik, Pengguna & Pengaturan
- **Laporan & Analitik (Admin)**: Preset rentang waktu (`Hari Ini`, `7 Hari`, `30 Hari`, `Bulan Ini`, kustom), grafik batang SVG interaktif dengan tooltip, ringkasan sumber pendapatan, distribusi metode bayar, performa/utilisasi tiap meja, produk & menu terlaris.
- **Export Laporan**: Export transaksi ke **CSV (Excel-ready)** dengan proteksi formula injection dan cetak laporan **PDF** ramah print.
- **Manajemen Pengguna & Staf (Admin)**: Tambah/edit akun admin, kasir/staff, dan pelanggan; profil pegawai otomatis; aktivasi/nonaktif akun; reset password; serta modal **Profil & Ganti Password** untuk semua role.
- **Pengaturan Club (Admin)**: Nama usaha, alamat, telepon, jam operasional, catatan kaki struk, durasi minimum bermain, pajak/PPN %, serta toggle aktif/nonaktif booking online pelanggan.

### Keamanan Dasar
- Hash password menggunakan `crypto.scrypt` dengan salt acak dan perbandingan `timingSafeEqual`.
- Sesi autentikasi menggunakan token SHA-256 pada cookie `HttpOnly; SameSite=Lax`.
- Pembatasan percobaan login (rate limiting in-memory) & validasi `Origin` pada mutasi data.
- Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) serta escape HTML di seluruh render frontend.

## Struktur Folder
```text
CueZone-Final/
├── database/
│   ├── cuezone_billiard.sql   # Skema lengkap + seed data awal
│   └── migrate_upgrade.sql    # Skrip upgrade aman untuk database versi lama
├── public/
│   ├── images/                # Aset visual lounge billiard
│   │   └── catalog/           # 24 gambar katalog F&B & Pro Shop (foto + studio SVG)
│   ├── js/
│   │   ├── qr.js              # Generator QR Code & payload QRIS dinamis (EMVCo/CRC16)
│   │   ├── core.js            # Helper, ikon SVG, tabel SVG, chart, modal, drawer, struk
│   │   ├── payments.js        # Widget QRIS/VA/EDC/Cash + halaman bayar & E-Tiket penuh
│   │   ├── views-ops.js       # Dashboard, Floor Map, Wizard Booking 3 Langkah, Sesi
│   │   ├── views-commerce.js  # Kasir POS, F&B, Produk/Inventaris, Pro Shop, Menu
│   │   └── views-admin.js     # Transaksi, Laporan, Pengguna, Pengaturan, Profil
│   ├── app.html / app.js      # Shell aplikasi & router
│   ├── index.html / register.html / auth.js
│   └── style.css              # Design system responsif & print stylesheet
├── scripts/
│   ├── setup-accounts.js      # Buat/reset akun admin & kasir + profil pegawai
│   └── create-admin.js        # Tambah akun admin interaktif
├── .env.example
└── server.js                  # Backend API Native HTTP + static server
```

## Persyaratan & Instalasi Baru
1. Node.js versi 18 atau lebih baru.
2. XAMPP / MySQL aktif.
3. Impor `database/cuezone_billiard.sql` melalui phpMyAdmin atau CLI MySQL.
4. Salin `.env.example` menjadi `.env`, lalu sesuaikan `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, dan `DB_NAME`.
5. Buka terminal di folder `CueZone-Final` dan jalankan:
   ```bash
   npm install
   npm run setup-accounts
   npm start
   ```
6. Buka `http://localhost:3000`.

### Upgrade dari Database Versi Lama
Jika Anda sudah mengimpor `cuezone_billiard.sql` versi sebelumnya:
1. Jalankan `database/migrate_upgrade.sql` satu kali di phpMyAdmin / MySQL.
2. Jalankan `npm run setup-accounts` agar akun admin & kasir memiliki profil pegawai di tabel `employees`.

## Akun Login Bawaan (`npm run setup-accounts`)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@cuezone.com` | `AdminCueZone123!` |
| Kasir/Staff | `kasir@cuezone.com` | `KasirCueZone123!` |

> Segera ganti password bawaan melalui menu **Profil** (klik kartu akun di kiri bawah sidebar) sebelum digunakan di lingkungan produksi.

## Catatan Produksi
Untuk penggunaan internet/produksi, tambahkan HTTPS (`COOKIE_SECURE=1`), reverse proxy (Nginx/Cloudflare), backup database berkala, dan audit log sesuai kebutuhan operasional.
