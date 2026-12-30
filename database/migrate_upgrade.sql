-- Skrip upgrade aman untuk database cuezone_billiard versi lama.
-- Jalankan satu kali di phpMyAdmin / MySQL agar seluruh fitur baru aktif.
USE cuezone_billiard;

-- 1. Izinkan transaksi produk walk-in tanpa akun pelanggan wajib
ALTER TABLE product_orders MODIFY customer_id INT NULL;

-- 2. Tambahkan status 'cancelled' pada delivery_logs & ubah default booking ke auto-confirmed
ALTER TABLE delivery_logs MODIFY delivery_status ENUM('waiting','picked_up','delivered','cancelled') DEFAULT 'waiting';
ALTER TABLE table_bookings MODIFY status ENUM('pending','confirmed','ongoing','completed','cancelled') DEFAULT 'confirmed';

-- 3. Sinkronkan pesanan F&B yang sudah dibatalkan namun log pengantarannya masih 'waiting'
UPDATE delivery_logs dl
JOIN food_orders fo ON fo.id = dl.food_order_id
SET dl.delivery_status = 'cancelled',
    dl.notes = COALESCE(NULLIF(dl.notes,''), 'Pesanan dibatalkan — tidak diantar')
WHERE fo.status = 'cancelled' AND dl.delivery_status != 'cancelled';

-- 4. Pastikan pengaturan QRIS, bank & struk tersedia
INSERT IGNORE INTO settings (setting_key, setting_value, description) VALUES
('business_hours', '10:00 - 02:00 WIB', 'Jam operasional'),
('receipt_footer', 'Terima kasih telah bermain di CueZone! Sampai jumpa kembali.', 'Catatan kaki struk'),
('qris_merchant_name', 'CUEZONE BILLIARD & LOUNGE', 'Nama merchant QRIS'),
('qris_nmid', 'ID1026000889900', 'NMID QRIS club'),
('qris_city', 'JAKARTA', 'Kota merchant QRIS'),
('bank_bca', '8830-4521-9901', 'Nomor rekening BCA'),
('bank_mandiri', '1240-0098-7712-3', 'Nomor rekening Mandiri'),
('bank_bni', '0982-3344-11', 'Nomor rekening BNI'),
('bank_account_name', 'PT CueZone Billiard Indonesia', 'Atas nama rekening transfer');

-- 5. Tambahkan kategori & produk Pro Shop baru dengan gambar
INSERT INTO product_categories (category_name, description)
SELECT 'Shaft & Tip', 'Tip layered, extension & komponen presisi'
WHERE NOT EXISTS (SELECT 1 FROM product_categories WHERE category_name = 'Shaft & Tip');

-- Perbarui gambar untuk produk lama yang cocok berdasarkan kode
UPDATE products SET image = '/images/catalog/cue-maple.jpg' WHERE product_code = 'PRD001' AND (image IS NULL OR image = '');
UPDATE products SET image = '/images/catalog/cue-carbon.svg' WHERE product_code = 'PRD002' AND (image IS NULL OR image = '');
UPDATE products SET image = '/images/catalog/glove.svg' WHERE product_code = 'PRD003' AND (image IS NULL OR image = '');
UPDATE products SET image = '/images/catalog/chalk.svg' WHERE product_code = 'PRD004' AND (image IS NULL OR image = '');
UPDATE products SET image = '/images/catalog/cue-case.svg' WHERE product_code = 'PRD005' AND (image IS NULL OR image = '');
UPDATE products SET image = '/images/catalog/tip-shaper.svg' WHERE product_code = 'PRD006' AND (image IS NULL OR image = '');

INSERT IGNORE INTO products(category_id,product_code,product_name,description,price,stock,minimum_stock,image) VALUES
((SELECT id FROM product_categories WHERE category_name='Stick Billiard' LIMIT 1),'PRD007','Break & Jump Cue Heavy','Stick khusus break bertenaga & jump akurat 20 oz',620000,6,2,'/images/catalog/cue-break.svg'),
((SELECT id FROM product_categories WHERE category_name='Aksesoris' LIMIT 1),'PRD008','Set Bola Turnamen Resin Pro','Satu set 16 bola phenolic resin mengilap standar 2¼ inci',485000,4,1,'/images/catalog/balls-set.svg'),
((SELECT id FROM product_categories WHERE category_name='Shaft & Tip' LIMIT 1),'PRD009','Cue Extension Aluminum 8"','Sambungan belakang ringan untuk jangkauan shot jauh',195000,9,2,'/images/catalog/extension.svg'),
((SELECT id FROM product_categories WHERE category_name='Shaft & Tip' LIMIT 1),'PRD010','Tip Layered Pro (Soft/Med)','Tip kulit babi 8-layer presisi grip & spin maksimal',145000,18,4,'/images/catalog/cue-tip.svg'),
((SELECT id FROM product_categories WHERE category_name='Perawatan' LIMIT 1),'PRD011','Microfiber Cue & Ball Towel','Handuk microfiber lembut lengkap dengan carabiner tas',38000,24,5,'/images/catalog/towel.svg'),
((SELECT id FROM product_categories WHERE category_name='Perawatan' LIMIT 1),'PRD012','Rail & Felt Brush Set','Sikat bulu kuda khusus pembersih laken & bantalan',95000,11,3,'/images/catalog/brush-set.svg');

-- 6. Perbarui gambar untuk menu F&B lama & tambahkan menu baru
UPDATE menus SET image = '/images/catalog/mie-goreng.jpg' WHERE menu_code = 'MNU001' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/nasi-goreng.jpg' WHERE menu_code = 'MNU002' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/es-teh.jpg' WHERE menu_code = 'MNU003' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/kopi-aren.svg' WHERE menu_code = 'MNU004' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/americano.svg' WHERE menu_code = 'MNU005' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/kentang-goreng.jpg' WHERE menu_code = 'MNU006' AND (image IS NULL OR image = '');
UPDATE menus SET image = '/images/catalog/chicken-wings.jpg' WHERE menu_code = 'MNU007' AND (image IS NULL OR image = '');

INSERT IGNORE INTO menus(category_id,menu_code,menu_name,description,price,stock,image) VALUES
((SELECT id FROM menu_categories WHERE category_name='Makanan' LIMIT 1),'MNU008','Chicken Katsu Rice Bowl','Nasi hangat dengan ayam katsu renyah & saus tonkatsu gurih',28000,20,'/images/catalog/rice-bowl.jpg'),
((SELECT id FROM menu_categories WHERE category_name='Makanan' LIMIT 1),'MNU009','Club Sandwich Toast','Roti panggang lapis ayam asap, keju cheddar, telur & selada',25000,18,'/images/catalog/club-sandwich.jpg'),
((SELECT id FROM menu_categories WHERE category_name='Minuman' LIMIT 1),'MNU010','Matcha Latte Ice','Matcha uji premium lembut berpadu susu segar dingin',22000,22,'/images/catalog/matcha-latte.svg'),
((SELECT id FROM menu_categories WHERE category_name='Minuman' LIMIT 1),'MNU011','Lime Mint Mojito','Mocktail soda segar dengan jeruk nipis & daun mint',19000,25,'/images/catalog/mojito-lime.jpg'),
((SELECT id FROM menu_categories WHERE category_name='Snack' LIMIT 1),'MNU012','Loaded Nachos Cheese','Tortilla renyah siram saus keju hangat, salsa & jalapeno',24000,18,'/images/catalog/nachos.svg');

-- 7. Buat profil pegawai otomatis untuk admin/staff yang belum punya baris employees
INSERT IGNORE INTO employees (user_id, employee_code, position, hire_date, salary)
SELECT u.id,
       CONCAT('EMP-', UPPER(u.role), '-', LPAD(u.id, 3, '0')),
       IF(u.role = 'admin', 'Manager / Admin', 'Kasir / Staff'),
       CURDATE(),
       0
FROM users u
WHERE u.role IN ('admin', 'staff')
  AND NOT EXISTS (SELECT 1 FROM employees e WHERE e.user_id = u.id);
