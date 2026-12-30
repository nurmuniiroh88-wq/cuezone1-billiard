CREATE DATABASE IF NOT EXISTS cuezone_billiard CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE cuezone_billiard;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL UNIQUE,
  password VARCHAR(255) NOT NULL,
  role ENUM('admin','staff','customer') NOT NULL DEFAULT 'customer',
  phone VARCHAR(20),
  status ENUM('active','inactive') DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS customers (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  address TEXT,
  birth_date DATE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS employees (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  employee_code VARCHAR(30) NOT NULL UNIQUE,
  position VARCHAR(50) DEFAULT 'Staff',
  hire_date DATE,
  salary DECIMAL(12,2) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS billiard_tables (
  id INT AUTO_INCREMENT PRIMARY KEY,
  table_code VARCHAR(20) NOT NULL UNIQUE,
  table_name VARCHAR(100) NOT NULL,
  table_type VARCHAR(50) DEFAULT 'Standard',
  capacity INT DEFAULT 4,
  status ENUM('available','occupied','maintenance') DEFAULT 'available',
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS table_rates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  table_id INT NOT NULL,
  rate_name VARCHAR(100) NOT NULL,
  price_per_hour DECIMAL(12,2) NOT NULL,
  start_time TIME,
  end_time TIME,
  is_active TINYINT(1) DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (table_id) REFERENCES billiard_tables(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS table_bookings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  booking_code VARCHAR(30) NOT NULL UNIQUE,
  customer_id INT NOT NULL,
  table_id INT NOT NULL,
  booking_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_hours DECIMAL(5,2) DEFAULT 1,
  total_price DECIMAL(12,2) DEFAULT 0,
  booking_type ENUM('online','walk_in') DEFAULT 'online',
  status ENUM('pending','confirmed','ongoing','completed','cancelled') DEFAULT 'confirmed',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (table_id) REFERENCES billiard_tables(id),
  INDEX idx_bookings_lookup (table_id, booking_date, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS play_sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  session_code VARCHAR(30) NOT NULL UNIQUE,
  booking_id INT NULL,
  customer_id INT NULL,
  table_id INT NOT NULL,
  staff_id INT NULL,
  start_time DATETIME NOT NULL,
  end_time DATETIME NULL,
  duration_minutes INT DEFAULT 0,
  hourly_rate DECIMAL(12,2) DEFAULT 0,
  table_cost DECIMAL(12,2) DEFAULT 0,
  status ENUM('ongoing','completed','cancelled') DEFAULT 'ongoing',
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES table_bookings(id),
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (table_id) REFERENCES billiard_tables(id),
  FOREIGN KEY (staff_id) REFERENCES employees(id),
  INDEX idx_sessions_status (status, start_time)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(100) NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NULL,
  product_code VARCHAR(30) NOT NULL UNIQUE,
  product_name VARCHAR(150) NOT NULL,
  description TEXT,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock INT NOT NULL DEFAULT 0,
  minimum_stock INT DEFAULT 5,
  image VARCHAR(255),
  status ENUM('active','inactive') DEFAULT 'active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES product_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(30) NOT NULL UNIQUE,
  customer_id INT NULL,
  order_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  total_amount DECIMAL(12,2) DEFAULT 0,
  status ENUM('pending','paid','processing','completed','cancelled') DEFAULT 'pending',
  notes TEXT,
  FOREIGN KEY (customer_id) REFERENCES customers(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS product_order_details (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (order_id) REFERENCES product_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (product_id) REFERENCES products(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS menu_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_name VARCHAR(100) NOT NULL,
  description TEXT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS menus (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NULL,
  menu_code VARCHAR(30) NOT NULL UNIQUE,
  menu_name VARCHAR(150) NOT NULL,
  description TEXT,
  price DECIMAL(12,2) NOT NULL DEFAULT 0,
  stock INT DEFAULT 0,
  image VARCHAR(255),
  status ENUM('available','unavailable') DEFAULT 'available',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES menu_categories(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS food_orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(30) NOT NULL UNIQUE,
  customer_id INT NULL,
  session_id INT NULL,
  table_id INT NOT NULL,
  staff_id INT NULL,
  order_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  total_amount DECIMAL(12,2) DEFAULT 0,
  status ENUM('pending','preparing','delivering','completed','cancelled') DEFAULT 'pending',
  notes TEXT,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (session_id) REFERENCES play_sessions(id),
  FOREIGN KEY (table_id) REFERENCES billiard_tables(id),
  FOREIGN KEY (staff_id) REFERENCES employees(id),
  INDEX idx_food_orders_session (session_id, status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS food_order_details (
  id INT AUTO_INCREMENT PRIMARY KEY,
  food_order_id INT NOT NULL,
  menu_id INT NOT NULL,
  quantity INT NOT NULL,
  price DECIMAL(12,2) NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  notes VARCHAR(255),
  FOREIGN KEY (food_order_id) REFERENCES food_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (menu_id) REFERENCES menus(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transactions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transaction_code VARCHAR(30) NOT NULL UNIQUE,
  customer_id INT NULL,
  session_id INT NULL,
  booking_id INT NULL,
  staff_id INT NULL,
  transaction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  subtotal DECIMAL(12,2) DEFAULT 0,
  discount DECIMAL(12,2) DEFAULT 0,
  tax DECIMAL(12,2) DEFAULT 0,
  total_amount DECIMAL(12,2) DEFAULT 0,
  payment_status ENUM('unpaid','partial','paid','refunded') DEFAULT 'unpaid',
  notes TEXT,
  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (session_id) REFERENCES play_sessions(id),
  FOREIGN KEY (booking_id) REFERENCES table_bookings(id),
  FOREIGN KEY (staff_id) REFERENCES employees(id),
  INDEX idx_transactions_date (transaction_date, payment_status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS transaction_details (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transaction_id INT NOT NULL,
  item_type ENUM('table_rental','product','food','other') NOT NULL,
  item_id INT NULL,
  item_name VARCHAR(150) NOT NULL,
  quantity INT DEFAULT 1,
  price DECIMAL(12,2) NOT NULL,
  subtotal DECIMAL(12,2) NOT NULL,
  FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  transaction_id INT NOT NULL,
  payment_code VARCHAR(30) NOT NULL UNIQUE,
  payment_date DATETIME DEFAULT CURRENT_TIMESTAMP,
  amount DECIMAL(12,2) NOT NULL,
  payment_method ENUM('cash','transfer','qris','debit','credit') NOT NULL,
  payment_status ENUM('pending','success','failed','refunded') DEFAULT 'success',
  reference_number VARCHAR(100),
  received_by INT NULL,
  notes TEXT,
  FOREIGN KEY (transaction_id) REFERENCES transactions(id),
  FOREIGN KEY (received_by) REFERENCES employees(id),
  INDEX idx_payments_date (payment_date, payment_status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS inventory_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  staff_id INT NULL,
  movement_type ENUM('in','out','adjustment') NOT NULL,
  quantity INT NOT NULL,
  stock_before INT NOT NULL,
  stock_after INT NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (staff_id) REFERENCES employees(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS delivery_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  food_order_id INT NOT NULL,
  staff_id INT NULL,
  delivery_status ENUM('waiting','picked_up','delivered','cancelled') DEFAULT 'waiting',
  delivery_time DATETIME NULL,
  notes TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (food_order_id) REFERENCES food_orders(id),
  FOREIGN KEY (staff_id) REFERENCES employees(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS settings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  setting_key VARCHAR(100) NOT NULL UNIQUE,
  setting_value TEXT,
  description VARCHAR(255),
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS auth_sessions (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  session_token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Seed Tables & Rates
INSERT INTO billiard_tables(table_code,table_name,table_type,capacity,status,description) VALUES
('M001','Meja 01','Standard',4,'available','Meja 9-ft laken Simonis reguler'),
('M002','Meja 02','Standard',4,'available','Meja 9-ft laken Simonis reguler'),
('M003','Meja 03','Standard',4,'available','Meja 9-ft laken Simonis reguler'),
('M004','Meja 04','Standard',4,'available','Meja 9-ft laken Simonis reguler'),
('M005','Meja 05','Premium',6,'available','Meja turnamen 9-ft area semi-private'),
('M006','Meja 06','VIP',6,'available','Ruang VIP ber-AC dengan sofa lounge');

INSERT INTO table_rates(table_id,rate_name,price_per_hour,start_time,end_time) VALUES
(1,'Tarif Reguler',35000,'08:00:00','23:59:59'),
(2,'Tarif Reguler',35000,'08:00:00','23:59:59'),
(3,'Tarif Reguler',35000,'08:00:00','23:59:59'),
(4,'Tarif Reguler',35000,'08:00:00','23:59:59'),
(5,'Tarif Premium',50000,'08:00:00','23:59:59'),
(6,'Tarif VIP Lounge',75000,'08:00:00','23:59:59');

-- Seed Pro Shop Categories & 12 Products with Photos
INSERT INTO product_categories(category_name,description) VALUES
('Stick Billiard','Stick utama & break/jump cue'),
('Shaft & Tip','Tip layered, extension & komponen presisi'),
('Aksesoris','Sarung tangan, kapur & bola turnamen'),
('Perawatan & Tas','Tas hardcase, handuk & sikat laken');

INSERT INTO products(category_id,product_code,product_name,description,price,stock,minimum_stock,image) VALUES
(1,'PRD001','Stick Billiard Maple Pro','Stick hardwood maple 58 inci dengan linen wrap presisi',285000,10,2,'/images/catalog/cue-maple.jpg'),
(1,'PRD002','Stick Billiard Carbon Elite','Shaft carbon fiber low-deflection standar turnamen',850000,5,1,'/images/catalog/cue-carbon.svg'),
(1,'PRD003','Break & Jump Cue Heavy','Stick khusus break bertenaga & jump akurat 20 oz',620000,6,2,'/images/catalog/cue-break.svg'),
(3,'PRD004','Sarung Tangan Billiard Pro','Lycra breathable anti-keringat untuk stroke halus',55000,20,5,'/images/catalog/glove.svg'),
(3,'PRD005','Chalk Master Premium (Box)','Kapur tip stick daya rekat tinggi minim miscue',25000,35,6,'/images/catalog/chalk.svg'),
(4,'PRD006','Tas Stick Hardcase 2x2','Pelindung kulit sintetis keras muat 2 butt & 2 shaft',245000,8,2,'/images/catalog/cue-case.svg'),
(2,'PRD007','Tip Shaper & Scuffer 3-in-1','Alat pembentuk, scuffing & aerator tip aluminium',68000,14,3,'/images/catalog/tip-shaper.svg'),
(3,'PRD008','Set Bola Turnamen Resin Pro','Satu set 16 bola phenolic resin mengilap standar 2¼ inci',485000,4,1,'/images/catalog/balls-set.svg'),
(2,'PRD009','Cue Extension Aluminum 8"','Sambungan belakang ringan untuk jangkauan shot jauh',195000,9,2,'/images/catalog/extension.svg'),
(2,'PRD010','Tip Layered Pro (Soft/Med)','Tip kulit babi 8-layer presisi grip & spin maksimal',145000,18,4,'/images/catalog/cue-tip.svg'),
(4,'PRD011','Microfiber Cue & Ball Towel','Handuk microfiber lembut lengkap dengan carabiner tas',38000,24,5,'/images/catalog/towel.svg'),
(4,'PRD012','Rail & Felt Brush Set','Sikat bulu kuda khusus pembersih laken & bantalan',95000,11,3,'/images/catalog/brush-set.svg');

-- Seed F&B Categories & 12 Menu Items with Photos
INSERT INTO menu_categories(category_name,description) VALUES
('Makanan','Hidangan utama hangat siap saji'),
('Minuman','Kopi spesial, teh & mocktail segar'),
('Snack','Camilan renyah pendamping bermain');

INSERT INTO menus(category_id,menu_code,menu_name,description,price,stock,image) VALUES
(1,'MNU001','Mie Goreng Spesial','Mie goreng gurih dengan telur mata sapi, ayam & daun bawang',18000,30,'/images/catalog/mie-goreng.jpg'),
(1,'MNU002','Nasi Goreng CueZone','Nasi goreng signature bumbu spesial, sosis, telur & kerupuk',24000,25,'/images/catalog/nasi-goreng.jpg'),
(1,'MNU003','Chicken Katsu Rice Bowl','Nasi hangat dengan ayam katsu renyah & saus tonkatsu gurih',28000,20,'/images/catalog/rice-bowl.jpg'),
(1,'MNU004','Club Sandwich Toast','Roti panggang lapis ayam asap, keju cheddar, telur & selada',25000,18,'/images/catalog/club-sandwich.jpg'),
(2,'MNU005','Es Teh Manis','Teh hitam racikan house blend segar dengan irisan lemon',8000,50,'/images/catalog/es-teh.jpg'),
(2,'MNU006','Kopi Susu Gula Aren','Espresso arabika dingin dengan susu creamy & gula aren',18000,30,'/images/catalog/kopi-aren.svg'),
(2,'MNU007','Iced Americano','Double shot espresso arabika bold panas atau dingin',16000,30,'/images/catalog/americano.svg'),
(2,'MNU008','Matcha Latte Ice','Matcha uji premium lembut berpadu susu segar dingin',22000,22,'/images/catalog/matcha-latte.svg'),
(2,'MNU009','Lime Mint Mojito','Mocktail soda segar dengan jeruk nipis & daun mint',19000,25,'/images/catalog/mojito-lime.jpg'),
(3,'MNU010','Kentang Goreng','French fries renyah dengan saus sambal & mayo garlic',16000,25,'/images/catalog/kentang-goreng.jpg'),
(3,'MNU011','Chicken Wings BBQ','Sayap ayam goreng saus BBQ smoky tabur wijen (6 pcs)',28000,20,'/images/catalog/chicken-wings.jpg'),
(3,'MNU012','Loaded Nachos Cheese','Tortilla renyah siram saus keju hangat, salsa & jalapeno',24000,18,'/images/catalog/nachos.svg');

-- Seed Settings (termasuk QRIS & Rekening Bank)
INSERT INTO settings(setting_key,setting_value,description) VALUES
('business_name','CueZone Billiard & Lounge','Nama usaha'),
('business_address','Jl. Championship Boulevard No. 8, Jakarta','Alamat usaha'),
('business_phone','0812-8800-9900','Telepon usaha'),
('business_hours','10:00 - 02:00 WIB','Jam operasional'),
('currency','IDR','Mata uang'),
('minimum_play_minutes','60','Durasi minimum bermain (menit)'),
('tax_percentage','0','Pajak / PPN persen'),
('booking_enabled','1','Booking online aktif (1=ya, 0=tidak)'),
('receipt_footer','Terima kasih telah bermain di CueZone! Sampai jumpa kembali.','Catatan kaki struk'),
('qris_merchant_name','CUEZONE BILLIARD & LOUNGE','Nama merchant QRIS'),
('qris_nmid','ID1026000889900','NMID QRIS club'),
('qris_city','JAKARTA','Kota merchant QRIS'),
('bank_bca','8830-4521-9901','Nomor rekening BCA'),
('bank_mandiri','1240-0098-7712-3','Nomor rekening Mandiri'),
('bank_bni','0982-3344-11','Nomor rekening BNI'),
('bank_account_name','PT CueZone Billiard Indonesia','Atas nama rekening transfer');
