import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { db } from '../server/db.js';

const username = 'admin.adsiait.com';
const email = 'admin@adsiait.com';
const fullName = 'System Administrator';
const password = 'adsiait@2026';
const role = 'admin';
const roleTitle = 'System Administrator';
const department = 'IT Administration';

const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
if (existing) {
  console.log(`Admin user "${username}" already exists.`);
  db.close();
  process.exit(0);
}

const passwordHash = bcrypt.hashSync(password, 12);
const id = crypto.randomUUID();

db.prepare(`
  INSERT INTO users (id, username, email, full_name, password_hash, role, role_title, department)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`).run(id, username, email, fullName, passwordHash, role, roleTitle, department);

console.log('Admin account created successfully:');
console.log(`  Username: ${username}`);
console.log(`  Password: ${password}`);
console.log(`  Role: ${role}`);

db.close();