import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

try { process.loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }

const configuredPath = process.env.DATABASE_PATH || './data/arms.db';
const databasePath = path.resolve(configuredPath);
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const sqlite = new DatabaseSync(databasePath);
sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = DELETE;');
export const db = {
  exec: sql => sqlite.exec(sql),
  prepare: sql => sqlite.prepare(sql),
  close: () => sqlite.close(),
  transaction: fn => () => {
    sqlite.exec('BEGIN IMMEDIATE');
    try { const result=fn(); sqlite.exec('COMMIT'); return result; }
    catch(error) { sqlite.exec('ROLLBACK'); throw error; }
  },
};

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('management','custodian','encoder','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','approved','inactive','pending')),
  role_title TEXT NOT NULL, department TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY, zone TEXT NOT NULL, shelf TEXT NOT NULL, folder TEXT NOT NULL,
  max_capacity INTEGER NOT NULL DEFAULT 1 CHECK(max_capacity > 0),
  UNIQUE(zone,shelf,folder)
);
CREATE TABLE IF NOT EXISTS records (
  id TEXT PRIMARY KEY, arms_ref TEXT NOT NULL UNIQUE, transaction_type TEXT NOT NULL,
  material_doc TEXT NOT NULL DEFAULT '', delivery_po TEXT NOT NULL DEFAULT '', gr_date TEXT NOT NULL DEFAULT '',
  material_number TEXT NOT NULL DEFAULT '', material_description TEXT NOT NULL DEFAULT '', vendor_site_number TEXT NOT NULL DEFAULT '', vam_number TEXT NOT NULL DEFAULT '',
  freight_order TEXT NOT NULL DEFAULT '', num_packages INTEGER NOT NULL DEFAULT 0,
  operator TEXT NOT NULL DEFAULT '', encoder TEXT NOT NULL DEFAULT '', checker TEXT NOT NULL DEFAULT '', plate_number TEXT NOT NULL DEFAULT '',
  location_id TEXT REFERENCES storage_locations(id), location_code TEXT NOT NULL DEFAULT '',
  retention_date TEXT NOT NULL DEFAULT '', retention_status TEXT NOT NULL DEFAULT 'Active', remarks TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Available' CHECK(status IN ('Available','Borrowed','Pending')),
  archive_status TEXT NOT NULL DEFAULT '', vendor_site_no TEXT NOT NULL DEFAULT '',
  archive_year INTEGER, archive_month INTEGER, archive_week INTEGER, file_sequence INTEGER,
  month_bin_status TEXT NOT NULL DEFAULT 'Open',
  physical_status TEXT NOT NULL DEFAULT 'Stored', physical_staff_name TEXT,
  physical_borrowed_at TEXT, physical_returned_at TEXT,
  assigned_custodian TEXT NOT NULL DEFAULT '', custodian TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS records_search ON records(arms_ref,transaction_type,status,gr_date);
CREATE TABLE IF NOT EXISTS record_batches (
  id TEXT PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  batch_code TEXT NOT NULL DEFAULT '', prod_date TEXT NOT NULL DEFAULT '', exp_date TEXT NOT NULL DEFAULT '', quantity TEXT NOT NULL DEFAULT '',
  block_side TEXT NOT NULL DEFAULT '', row_number INTEGER, sap TEXT NOT NULL DEFAULT '', pl_coi TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS log_counts (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, inbound INTEGER NOT NULL DEFAULT 0, outbound INTEGER NOT NULL DEFAULT 0,
  scrap INTEGER NOT NULL DEFAULT 0, inventory INTEGER NOT NULL DEFAULT 0, rh_temp INTEGER NOT NULL DEFAULT 0,
  rack_inspections INTEGER NOT NULL DEFAULT 0, mhe_pre_ops INTEGER NOT NULL DEFAULT 0,
  submitted_by TEXT NOT NULL, user_id TEXT REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS log_entries (
  id TEXT PRIMARY KEY, unique_code TEXT NOT NULL UNIQUE,
  transaction_type TEXT NOT NULL, material_document TEXT NOT NULL DEFAULT '',
  po TEXT NOT NULL DEFAULT '', material_number TEXT NOT NULL DEFAULT '',
  operator TEXT NOT NULL DEFAULT '', gr_date TEXT NOT NULL DEFAULT '',
  vam_number TEXT NOT NULL DEFAULT '', plate_number TEXT NOT NULL DEFAULT '',
  material_description TEXT NOT NULL DEFAULT '', dr_inv_number TEXT NOT NULL DEFAULT '', pro_number TEXT NOT NULL DEFAULT '',
  storage_location_id TEXT REFERENCES storage_locations(id),
  inspection_material_condition TEXT, inspection_truck_cv_condition TEXT,
  inspection_no_infestation TEXT, inspection_truck_cv_odor TEXT, inspection_truck_cv_seal TEXT,
  delivery_truck_gate_in TEXT, delivery_truck_unloading_start TEXT, delivery_truck_unloading_end TEXT,
  delivery_truck_dwell_minutes INTEGER,
  batch_details TEXT NOT NULL DEFAULT '{"left":[],"right":[]}',
  breakdown_data TEXT NOT NULL DEFAULT '{"left":{},"right":{}}',
  remarks TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Pre-Print', archived_at TEXT,
  created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS borrow_requests (
  id TEXT PRIMARY KEY, transaction_series TEXT NOT NULL UNIQUE, arms_ref TEXT NOT NULL,
  record_id TEXT REFERENCES records(id) ON DELETE SET NULL, family_name TEXT NOT NULL, given_name TEXT NOT NULL,
  designation TEXT NOT NULL, purpose TEXT NOT NULL, request_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Returned')),
  approved_by TEXT, approved_by_id TEXT REFERENCES users(id), approved_date TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, message TEXT NOT NULL, transaction_series TEXT NOT NULL DEFAULT '',
  arms_ref TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Pending', is_read INTEGER NOT NULL DEFAULT 0,
  is_starred INTEGER NOT NULL DEFAULT 0, borrow_request_id TEXT REFERENCES borrow_requests(id) ON DELETE CASCADE,
  borrower_name TEXT, designation TEXT, purpose TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
  arms_ref TEXT, user_name TEXT NOT NULL, user_email TEXT, user_id TEXT REFERENCES users(id),
  status_badge TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS dropdown_options (
  id TEXT PRIMARY KEY, category TEXT NOT NULL, value TEXT NOT NULL COLLATE NOCASE,
  paired_value TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(category,value)
);
CREATE TABLE IF NOT EXISTS log_code_counters (
  code_year INTEGER NOT NULL, code_month INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99),
  PRIMARY KEY(code_year,code_month,code_week)
);
`);

// Migrate the original users role constraint while preserving existing IDs and
// all foreign-key references from the rest of the schema.
const usersSql = sqlite.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql || '';
if (!usersSql.includes("'admin'")) {
  sqlite.exec(`PRAGMA foreign_keys=OFF;
    BEGIN IMMEDIATE;
    CREATE TABLE users_new (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL, password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('management','custodian','encoder','admin')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','approved','inactive','pending')),
      role_title TEXT NOT NULL, department TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO users_new(id,username,email,full_name,password_hash,role,status,role_title,department,created_at)
      SELECT id,username,email,full_name,password_hash,role,'active',role_title,department,created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
    COMMIT;
    PRAGMA foreign_keys=ON;`);
} else {
  ensureColumns('users', { status: "TEXT NOT NULL DEFAULT 'active'" });
}

// Add missing log-entry fields to existing installations without changing saved entries or codes.
const logEntryColumnMigrations = {
  storage_location_id: 'TEXT REFERENCES storage_locations(id)',
  vendor_site_number: "TEXT NOT NULL DEFAULT ''",
  material_description: "TEXT NOT NULL DEFAULT ''",
  dr_inv_number: "TEXT NOT NULL DEFAULT ''",
  pro_number: "TEXT NOT NULL DEFAULT ''",
  inspection_material_condition: 'TEXT',
  inspection_truck_cv_condition: 'TEXT',
  inspection_no_infestation: 'TEXT',
  inspection_truck_cv_odor: 'TEXT',
  inspection_truck_cv_seal: 'TEXT',
  delivery_truck_gate_in: 'TEXT',
  delivery_truck_unloading_start: 'TEXT',
  delivery_truck_unloading_end: 'TEXT',
  delivery_truck_dwell_minutes: 'INTEGER',
  batch_details: `TEXT NOT NULL DEFAULT '{"left":[],"right":[]}'`,
  breakdown_data: `TEXT NOT NULL DEFAULT '{"left":{},"right":{}}'`,
  remarks: "TEXT NOT NULL DEFAULT ''",
  status: "TEXT NOT NULL DEFAULT 'Pre-Print'",
  archived_at: 'TEXT',
};
const existingLogEntryColumns = new Set(sqlite.prepare('PRAGMA table_info(log_entries)').all().map(column => column.name));
for (const [name, definition] of Object.entries(logEntryColumnMigrations)) {
  if (!existingLogEntryColumns.has(name)) sqlite.exec(`ALTER TABLE log_entries ADD COLUMN ${name} ${definition}`);
}

function ensureColumns(tableName, migrations) {
  const existing = new Set(sqlite.prepare(`PRAGMA table_info(${tableName})`).all().map(column => column.name));
  for (const [name, definition] of Object.entries(migrations)) {
    if (!existing.has(name)) sqlite.exec(`ALTER TABLE ${tableName} ADD COLUMN ${name} ${definition}`);
  }
}

ensureColumns('records', { material_description: "TEXT NOT NULL DEFAULT ''" });
ensureColumns('record_batches', {
  block_side: "TEXT NOT NULL DEFAULT ''",
  row_number: 'INTEGER',
  sap: "TEXT NOT NULL DEFAULT ''",
  pl_coi: "TEXT NOT NULL DEFAULT ''",
});

// Keep authentication inserts compatible with older databases that predate
// these timestamp columns or were created with a partial schema.
ensureColumns('sessions', {
  last_seen_at: "TEXT NOT NULL DEFAULT '1970-01-01 00:00:00'",
});
ensureColumns('activity_logs', {
  arms_ref: 'TEXT',
  user_email: 'TEXT',
  user_id: 'TEXT',
  status_badge: 'TEXT',
  created_at: "TEXT NOT NULL DEFAULT '1970-01-01 00:00:00'",
});
ensureColumns('records', { vendor_site_number: "TEXT NOT NULL DEFAULT ''", vendor_site_no: "TEXT NOT NULL DEFAULT ''", archive_status: "TEXT NOT NULL DEFAULT ''" });
ensureColumns('records', {
  archive_year: 'INTEGER', archive_month: 'INTEGER', archive_week: 'INTEGER', file_sequence: 'INTEGER',
  month_bin_status: "TEXT NOT NULL DEFAULT 'Open'",
  physical_status: "TEXT NOT NULL DEFAULT 'Stored'", physical_staff_name: 'TEXT',
  physical_borrowed_at: 'TEXT', physical_returned_at: 'TEXT',
});
sqlite.exec(`UPDATE records SET physical_status='Borrowed',
  physical_staff_name=COALESCE((SELECT given_name||' '||family_name FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_staff_name),
  physical_borrowed_at=COALESCE((SELECT COALESCE(approved_date,created_at) FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_borrowed_at,updated_at)
  WHERE status='Borrowed' AND physical_status<>'Borrowed'`);

// Place legacy records into the new month/week view without changing their BIN.
const legacyRecords = sqlite.prepare(`SELECT id,location_id,created_at FROM records
  WHERE archive_year IS NULL OR archive_month IS NULL OR archive_week IS NULL OR file_sequence IS NULL
  ORDER BY location_id,created_at,id`).all();
const legacySlotCounts = new Map();
const updateLegacySlot = sqlite.prepare(`UPDATE records SET archive_year=?,archive_month=?,archive_week=?,file_sequence=? WHERE id=?`);
for (const record of legacyRecords) {
  const stamp = new Date(String(record.created_at || '').replace(' ', 'T') + (String(record.created_at || '').includes('Z') ? '' : 'Z'));
  const valid = !Number.isNaN(stamp.getTime()) ? stamp : new Date();
  const year = valid.getUTCFullYear(), month = valid.getUTCMonth() + 1;
  const key = `${record.location_id || 'unassigned'}:${year}:${month}`;
  const sequence = (legacySlotCounts.get(key) || 0) + 1;
  legacySlotCounts.set(key, sequence);
  updateLegacySlot.run(year,month,Math.min(4,Math.ceil(sequence/7)),((sequence-1)%7)+1,record.id);
}
for (const bin of sqlite.prepare(`SELECT location_id,archive_year,archive_month,COUNT(*) AS n FROM records
  WHERE archive_year IS NOT NULL GROUP BY location_id,archive_year,archive_month`).all()) {
  if (bin.n >= 28) sqlite.prepare(`UPDATE records SET month_bin_status='Archived'
    WHERE location_id IS ? AND archive_year=? AND archive_month=?`).run(bin.location_id,bin.archive_year,bin.archive_month);
}

// Ensure the documented local administrator can authenticate. Preserve a
// working password hash and only replace missing/invalid credentials.
const admin = sqlite.prepare("SELECT * FROM users WHERE username='admin.adsiait.com'").get();
if (!admin || !bcrypt.compareSync('adsiait@2026', admin.password_hash) || admin.role !== 'admin' || !['active','approved'].includes(admin.status)) {
  const passwordHash = bcrypt.hashSync('adsiait@2026', 12);
  if (admin) {
    sqlite.prepare(`UPDATE users SET email=?,full_name=?,password_hash=?,role='admin',status='active',role_title=?,department=? WHERE id=?`)
      .run('admin.adsiait.com@local', 'ADSIAIT Administrator', passwordHash, 'Administrator', 'Archive Management', admin.id);
  } else {
    sqlite.prepare(`INSERT INTO users(id,username,email,full_name,password_hash,role,status,role_title,department)
      VALUES(?,?,?,?,?,'admin','active',?,?)`)
      .run(crypto.randomUUID(), 'admin.adsiait.com', 'admin.adsiait.com@local', 'ADSIAIT Administrator', passwordHash,
        'Administrator', 'Archive Management');
  }
}

const networkPath = /^\\\\|^\/\//.test(configuredPath);
if (networkPath) console.warn('DATABASE_PATH points to a network share. Verify SQLite locking support; host-local storage is recommended.');
console.log(`ARMS SQLite database: ${databasePath}`);
