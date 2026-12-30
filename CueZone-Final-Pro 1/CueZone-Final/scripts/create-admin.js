const mysql = require('mysql2/promise');
const crypto = require('crypto');
const readline = require('readline');
const fs = require('fs');
const path = require('path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(r => rl.question(q, r));

(async () => {
  const name = (await ask('Nama admin: ')).trim();
  const email = (await ask('Email admin: ')).trim().toLowerCase();
  const phone = (await ask('Nomor HP (opsional): ')).trim() || null;
  const password = await ask('Password admin (min. 6 karakter): ');
  rl.close();

  if (!name || !email || !email.includes('@') || password.length < 6) {
    console.log('Data tidak valid.');
    process.exit(1);
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await new Promise((resolve, reject) =>
    crypto.scrypt(password, salt, 64, (e, k) => e ? reject(e) : resolve(k.toString('hex')))
  );

  const db = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'cuezone_billiard'
  });

  try {
    const [res] = await db.execute(
      "INSERT INTO users(name,email,password,role,phone,status) VALUES(?,?,?,'admin',?,'active')",
      [name, email, salt + ':' + hash, phone]
    );
    const empCode = 'EMP-ADM-' + String(res.insertId).padStart(3, '0');
    await db.execute(
      "INSERT IGNORE INTO employees(user_id,employee_code,position,hire_date,salary) VALUES(?,?,'Administrator',CURDATE(),0)",
      [res.insertId, empCode]
    );
    console.log('Akun admin berhasil dibuat:', email);
  } catch (e) {
    console.log('Gagal membuat admin:', e.code === 'ER_DUP_ENTRY' ? 'Email sudah digunakan.' : e.message);
  } finally {
    await db.end();
  }
})();
