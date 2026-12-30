const mysql = require('mysql2/promise');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([\w]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
}

const accounts = [
  {
    name: 'Administrator CueZone',
    email: 'admin@cuezone.com',
    password: 'AdminCueZone123!',
    role: 'admin',
    phone: '0812-0000-0001',
    employee_code: 'EMP-ADMIN-01',
    position: 'Club Manager'
  },
  {
    name: 'Kasir CueZone',
    email: 'kasir@cuezone.com',
    password: 'KasirCueZone123!',
    role: 'staff',
    phone: '0812-0000-0002',
    employee_code: 'EMP-KASIR-01',
    position: 'Kasir & Floor Staff'
  }
];

function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key.toString('hex')));
  });
}

async function main() {
  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cuezone_billiard'
  });

  try {
    for (const account of accounts) {
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = `${salt}:${await hashPassword(account.password, salt)}`;
      await db.execute(
        `INSERT INTO users (name, email, password, role, phone, status)
         VALUES (?, ?, ?, ?, ?, 'active')
         ON DUPLICATE KEY UPDATE name=VALUES(name), password=VALUES(password), role=VALUES(role), phone=VALUES(phone), status='active'`,
        [account.name, account.email, passwordHash, account.role, account.phone]
      );
      const [[userRow]] = await db.execute('SELECT id FROM users WHERE email=? LIMIT 1', [account.email]);
      await db.execute(
        `INSERT INTO employees (user_id, employee_code, position, hire_date, salary)
         VALUES (?, ?, ?, CURDATE(), 0)
         ON DUPLICATE KEY UPDATE position=VALUES(position)`,
        [userRow.id, account.employee_code, account.position]
      );
      console.log(`Akun ${account.role} & profil pegawai siap: ${account.email}`);
    }
    console.log('\nSelesai. Silakan login menggunakan akun di README.md.');
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error('\nGagal menyiapkan akun:', error.message);
  console.error('Pastikan MySQL aktif, database cuezone_billiard sudah diimpor, dan konfigurasi .env benar.');
  process.exit(1);
});
