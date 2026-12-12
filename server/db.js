import xlsx from 'xlsx';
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

// Month-based week numbering: week folders belong to the calendar year
// (W01-W52), NOT ISO weeks. January always starts at W01 (never spills into
// the previous year's W53) and December always ends at W52. Each month covers
// 4 weeks (560 files) or 5 weeks (700 files); the 12 months total exactly 52.
// Fixed distribution: Jan:4, Feb:4, Mar:5, Apr:4, May:5, Jun:4, Jul:4, Aug:5, Sep:4, Oct:4, Nov:5, Dec:4
const WEEKS_PER_MONTH = [4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5, 4];
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];
const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year, month) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

/**
 * Returns the continuous week number (01-52) for the given date.
 * Uses strict month-based distribution guaranteeing W01-W52 within the same year.
 */
export function getContinuousWeek(date, year, month) {
  const y = year !== undefined ? year : date.getFullYear();
  const m = month !== undefined ? month : (date.getMonth() + 1);
  const day = date.getDate();
  
  const startWeek = START_WEEK_PER_MONTH[m - 1];
  const daysInMonth = daysInMonthOf(y, m);
  const weeksInMonth = WEEKS_PER_MONTH[m - 1];
  const weeksBefore = weeksInMonth - 1;
  const weekOffset = Math.min(weeksBefore, Math.floor((day - 1) * weeksInMonth / daysInMonth));
  
  return startWeek + weekOffset;
}

export function getMonthWeekRange(year, month) {
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const endWeek = startWeek + WEEKS_PER_MONTH[month - 1] - 1;
  return { startWeek, endWeek, weeksInMonth: WEEKS_PER_MONTH[month - 1] };
}

// Dynamic capacity per month: weeks in month × 140 (always 560 or 700, never ≤ 0)
export function getMonthCapacity(year, month) {
  return getMonthWeekRange(year, month).weeksInMonth * 140; // 140 files per week folder
}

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
  track_type TEXT NOT NULL DEFAULT 'Inbound' CHECK(track_type IN ('Inbound','Outbound')),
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
  physical_borrow_notes TEXT NOT NULL DEFAULT '',
  assigned_custodian TEXT NOT NULL DEFAULT '', custodian TEXT NOT NULL DEFAULT '',
  record_status TEXT NOT NULL DEFAULT 'pending_posting', status_updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, status_updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS month_bin_archives (
  location_id TEXT NOT NULL REFERENCES storage_locations(id) ON DELETE CASCADE,
  archive_year INTEGER NOT NULL,
  archive_month INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Archived')),
  file_count INTEGER NOT NULL DEFAULT 0,
  archived_at TEXT,
  PRIMARY KEY(location_id, archive_year, archive_month)
);
CREATE TABLE IF NOT EXISTS arms_month_bins (
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  start_week INTEGER NOT NULL,
  end_week INTEGER NOT NULL,
  capacity INTEGER NOT NULL,
  PRIMARY KEY(year, month)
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
  record_status TEXT NOT NULL DEFAULT 'pending_posting', status_updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, status_updated_by TEXT,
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
CREATE TABLE IF NOT EXISTS material_master (
  material_number TEXT PRIMARY KEY,
  material_description TEXT NOT NULL
);
`);

export function importMaterialsFromXlsx() {
  const xlsxPath = path.resolve('./data/NPI SKUs.xlsx');
  if (!fs.existsSync(xlsxPath)) {
    console.warn(`[ARMS] Material seed file not found: ${xlsxPath}`);
    return 0;
  }
  console.log(`[ARMS] Reading materials from: ${xlsxPath}`);
  try {
    const workbook = xlsx.readFile(xlsxPath);
    const sheet = workbook.Sheets['SKUs'] || workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1 });
    let count = 0;
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      const upsert = sqlite.prepare('INSERT INTO material_master(material_number, material_description) VALUES(?,?) ON CONFLICT(material_number) DO UPDATE SET material_description=excluded.material_description');
      const upsertOption = sqlite.prepare('INSERT INTO dropdown_options(id,category,value,paired_value) VALUES(?,?,?,?) ON CONFLICT(category,value) DO UPDATE SET paired_value=excluded.paired_value');
      for (const row of rows) {
        const material = String(row[3] || '').trim();
        const description = String(row[4] || '').trim();
        if (!material || !description || material.toLowerCase() === 'material') continue;
        upsert.run(material, description);
        upsertOption.run(crypto.randomUUID(), 'material_number', material, description);
        upsertOption.run(crypto.randomUUID(), 'material_description', description, material);
        count++;
      }
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
    console.log(`[ARMS] Seeded ${count} material SKUs from NPI SKUs.xlsx`);
    const total = sqlite.prepare('SELECT COUNT(*) AS count FROM material_master').get().count;
    console.log(`[ARMS] Total materials in master: ${total}`);
    return count;
  } catch (error) {
    console.error('[ARMS] Material import failed:', error);
    return 0;
  }
}
importMaterialsFromXlsx();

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
  outbound_to: "TEXT NOT NULL DEFAULT \"\"",
  trucker: "TEXT NOT NULL DEFAULT \"\"",
  driver: "TEXT NOT NULL DEFAULT \"\"",
  helper: "TEXT NOT NULL DEFAULT \"\"",
  si_number: "TEXT NOT NULL DEFAULT \"\"",
  seal_number: "TEXT NOT NULL DEFAULT \"\"",
  outbound_number: "TEXT NOT NULL DEFAULT \"\"",
  type_of_movement: "TEXT NOT NULL DEFAULT \"OUTBOUND\"",
  starting_time: "TEXT NOT NULL DEFAULT \"\"",
  time_finished: "TEXT NOT NULL DEFAULT \"\"",
  cargo_type: "TEXT NOT NULL DEFAULT \"\"",
  checked_by: "TEXT NOT NULL DEFAULT \"\"",
  verified_by: "TEXT NOT NULL DEFAULT \"\"",
  received_by: "TEXT NOT NULL DEFAULT \"\"",
  item_rows: "TEXT NOT NULL DEFAULT '[]'",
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

ensureColumns('log_entries', {
  destination: "TEXT NOT NULL DEFAULT ''",
  shipping_line: "TEXT NOT NULL DEFAULT ''",
  van_plate_number: "TEXT NOT NULL DEFAULT ''",
  cy_location: "TEXT NOT NULL DEFAULT ''",
  van_type: "TEXT NOT NULL DEFAULT 'WV'",
  fo_number: "TEXT NOT NULL DEFAULT ''",
  activity_type: "TEXT NOT NULL DEFAULT 'STRIPPING/UNLOADING'",
  van_truck_before: "TEXT NOT NULL DEFAULT ''",
  van_truck_after: "TEXT NOT NULL DEFAULT ''",
  material_condition_check: "TEXT NOT NULL DEFAULT ''",
  pallet_truck_condition: "TEXT NOT NULL DEFAULT ''",
  corrective_action: "TEXT NOT NULL DEFAULT ''",
  // Columns written by the inbound/outbound create routes and archive route.
  checked_by: "TEXT NOT NULL DEFAULT ''",
  verified_by: "TEXT NOT NULL DEFAULT ''",
  received_by: "TEXT NOT NULL DEFAULT ''",
  approved_by: "TEXT NOT NULL DEFAULT ''",
  prepared_by: "TEXT NOT NULL DEFAULT ''",
  trucker: "TEXT NOT NULL DEFAULT ''",
  driver: "TEXT NOT NULL DEFAULT ''",
  helper: "TEXT NOT NULL DEFAULT ''",
  si_number: "TEXT NOT NULL DEFAULT ''",
  seal_number: "TEXT NOT NULL DEFAULT ''",
  outbound_number: "TEXT NOT NULL DEFAULT ''",
  type_of_movement: "TEXT NOT NULL DEFAULT 'OUTBOUND'",
  starting_time: "TEXT NOT NULL DEFAULT ''",
  time_finished: "TEXT NOT NULL DEFAULT ''",
  cargo_type: "TEXT NOT NULL DEFAULT ''",
  item_rows: "TEXT NOT NULL DEFAULT '[]'",
  loading_time_s: "TEXT NOT NULL DEFAULT ''",
  loading_time_f: "TEXT NOT NULL DEFAULT ''",
  trucker_rep: "TEXT NOT NULL DEFAULT ''",
  trucker_rep_date: "TEXT NOT NULL DEFAULT ''",
  trucker_rep_time: "TEXT NOT NULL DEFAULT ''",
  picked_by: "TEXT NOT NULL DEFAULT ''",
  counted_checked_by: "TEXT NOT NULL DEFAULT ''",
  loaded_by: "TEXT NOT NULL DEFAULT ''",
  validated_by: "TEXT NOT NULL DEFAULT ''",
});

ensureColumns('storage_locations', {
  track_type: "TEXT NOT NULL DEFAULT 'Inbound'",
});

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
  physical_borrow_notes: "TEXT NOT NULL DEFAULT ''",
});
// Record status workflow (mirrors supabase/migrations/20261212_record_status_workflow.sql):
//   pending_posting -> pending_archive -> archived <-> borrowed
ensureColumns('records', {
  record_status: "TEXT DEFAULT 'pending_posting'",
  status_updated_at: "TEXT DEFAULT '1970-01-01 00:00:00'",
  status_updated_by: 'TEXT',
});
ensureColumns('log_entries', {
  record_status: "TEXT DEFAULT 'pending_posting'",
  status_updated_at: "TEXT DEFAULT '1970-01-01 00:00:00'",
  status_updated_by: 'TEXT',
});
sqlite.exec(`
CREATE TABLE IF NOT EXISTS record_status_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id TEXT NOT NULL,
  unique_code TEXT NOT NULL DEFAULT '',
  old_status TEXT,
  new_status TEXT NOT NULL,
  bin_id TEXT,
  changed_by TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS record_status_logs_record_idx ON record_status_logs(record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS records_record_status_idx ON records(record_status, created_at DESC);
CREATE INDEX IF NOT EXISTS log_entries_record_status_idx ON log_entries(record_status, created_at DESC);
`);
// One-shot backfill of the lifecycle stage from the legacy text columns
// (re-run safe: only rows still sitting on the default are remapped).
sqlite.exec(`
UPDATE log_entries SET record_status='archived', status_updated_at=COALESCE(archived_at, CURRENT_TIMESTAMP)
  WHERE status='Archived' AND record_status='pending_posting';
UPDATE log_entries SET record_status='pending_archive', status_updated_at=COALESCE(created_at, CURRENT_TIMESTAMP)
  WHERE status='Posted' AND record_status='pending_posting';
UPDATE records SET record_status='borrowed', status_updated_at=updated_at
  WHERE (physical_status='Borrowed' OR status='Borrowed') AND record_status='pending_posting';
UPDATE records SET record_status='archived', status_updated_at=updated_at
  WHERE archive_status='Archived' AND physical_status<>'Borrowed' AND status<>'Borrowed' AND record_status='pending_posting';
UPDATE records SET record_status='pending_archive', status_updated_at=updated_at
  WHERE COALESCE(archive_status,'')<>'Archived' AND physical_status<>'Borrowed' AND status<>'Borrowed' AND record_status='pending_posting';
`);
sqlite.exec(`UPDATE records SET physical_status='Borrowed',
  physical_staff_name=COALESCE((SELECT given_name||' '||family_name FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_staff_name),
  physical_borrowed_at=COALESCE((SELECT COALESCE(approved_date,created_at) FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_borrowed_at,updated_at)
  WHERE status='Borrowed' AND physical_status<>'Borrowed'`);

// Sequential YYWWSSSSS global counters - continuous 5-digit sequence per year-week.
// Max 99999 files per year-week, never resets across weeks, months, or years.
// log_code_counters remains a mirror so either name stays in sync.
sqlite.exec(`
CREATE TABLE IF NOT EXISTS unique_code_counters (
  code_year INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99999),
  PRIMARY KEY(code_year, code_week)
);

CREATE TABLE IF NOT EXISTS log_code_counters (
  code_year INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99999),
  PRIMARY KEY(code_year, code_week)
);
`);

export function logCodeParts(date = new Date()) {
  // Format: YYWWSSSSS (year, continuous week 01-52, 5-digit global sequence)
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const week = getContinuousWeek(date, month);
  const prefix = `${String(year % 100).padStart(2, '0')}${String(week).padStart(2, '0')}`; // YYWW format (e.g., "2650" for year 2026, week 50)
  return { year, month, week, prefix };
}

/**
 * Generates next unique code for a specific entry date.
 * @param {string|Date} entryDate - The filing/entry date (YYYY-MM-DD, MM/DD/YYYY, or Date object)
 * @returns {Promise<string>} - The generated 9-digit unique code (YYWWSSSSS)
 */
export async function nextLogUniqueCode(entryDate) {
  // Parse entryDate string in Asia/Manila timezone
  let dateObj;
  if (entryDate) {
    const iso = String(entryDate).trim();
    const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      // YYYY-MM-DD format - interpret as local date
      dateObj = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    } else {
      const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (slash) {
        // MM/DD/YYYY format - interpret as local date
        dateObj = new Date(Number(slash[3]), Number(slash[1]) - 1, Number(slash[2]));
      } else {
        dateObj = new Date(iso);
      }
    }
  } else {
    dateObj = new Date();
  }
  
  const { year, week, prefix } = logCodeParts(dateObj);
  
  const seed = `INSERT OR IGNORE INTO unique_code_counters(code_year,code_week,counter)
    SELECT ?,?,?,COALESCE(MAX(cccc),0) FROM (
      SELECT CAST(substr(unique_code,5,5) AS INTEGER) AS cccc FROM log_entries WHERE substr(unique_code,1,4)=? AND length(unique_code)=9
      UNION ALL
      SELECT CAST(substr(arms_ref,5,5) AS INTEGER) AS cccc FROM records WHERE substr(arms_ref,1,4)=? AND length(arms_ref)=9
    )`;
  db.prepare(seed).run(year, week, prefix, prefix);
  db.prepare(seed.replaceAll('unique_code_counters', 'log_code_counters')).run(year, week, prefix, prefix);
  
  const advance = `INSERT INTO unique_code_counters(code_year,code_week,counter) VALUES(?,?,1)
    ON CONFLICT(code_year,code_week) DO UPDATE SET counter=counter+1 WHERE counter<99999 RETURNING counter`;
  const result = db.prepare(advance).get(year, week);
  db.prepare(advance.replaceAll('unique_code_counters', 'log_code_counters')).get(year, week);
  
  if (!result || result.counter > 99999) throw new Error('This year-week has reached the 99999 log-entry code limit.');
  return `${prefix}${String(result.counter).padStart(5,'0')}`;
}

function entryDate(grDate, uniqueCode, createdAt) {
  const iso = String(grDate || '').trim();
  const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  const embedded = String(uniqueCode || '').match(/^LOG-(\d{4})(\d{2})(\d{2})-/);
  if (embedded) return new Date(Number(embedded[1]), Number(embedded[2]) - 1, Number(embedded[3]));
  const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (slash) return new Date(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1]));
  const created = new Date(String(createdAt || '').replace(' ', 'T') + (String(createdAt || '').includes('Z') ? '' : 'Z'));
  return Number.isNaN(created.getTime()) ? new Date() : created;
}

function syncUniqueCodeCounters() {
  const upsert = sqlite.prepare(`INSERT INTO unique_code_counters(code_year,code_month,code_week,counter) VALUES(?,?,?,?)
    ON CONFLICT(code_year,code_month,code_week) DO UPDATE SET counter=MAX(unique_code_counters.counter, excluded.counter)`);
  const mirror = sqlite.prepare(`INSERT INTO log_code_counters(code_year,code_month,code_week,counter) VALUES(?,?,?,?)
    ON CONFLICT(code_year,code_month,code_week) DO UPDATE SET counter=MAX(log_code_counters.counter, excluded.counter)`);
  const codes = [
    // 11-digit format: YYMMWWSSSSS (6 chars prefix + 5-digit sequence = 11 total)
    ...sqlite.prepare(`SELECT unique_code AS code FROM log_entries WHERE unique_code GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'`).all(),
    ...sqlite.prepare(`SELECT arms_ref AS code FROM records WHERE arms_ref GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'`).all(),
  ];
  const maxByPrefix = new Map();
  for (const row of codes) {
    const prefix = row.code.slice(0, 6); // YYMMWW (6 chars)
    const series = Number(row.code.slice(6, 11)) || 0; // 5-digit sequence
    const current = maxByPrefix.get(prefix);
    if (!current || series > current.series) {
      maxByPrefix.set(prefix, {
        year: 2000 + Number(prefix.slice(0, 2)),
        month: Number(prefix.slice(2, 4)),
        week: Number(prefix.slice(4, 6)),
        series,
      });
    }
  }
  for (const bucket of maxByPrefix.values()) {
    if (bucket.month < 1 || bucket.month > 12 || bucket.week < 1 || bucket.week > 52 || bucket.series < 0 || bucket.series > 99999) continue;
    upsert.run(bucket.year, bucket.month, bucket.week, bucket.series);
    mirror.run(bucket.year, bucket.month, bucket.week, bucket.series);
  }
}

// Rewrite legacy LOG-YYYYMMDD-XXXX unique codes into sequential YYWWSSSSS (9 digits).
// Also migrates 8-digit YYMMWWNN codes to 9-digit YYWWSSSSS. Safe to run on every startup.
function migrateLegacyLogUniqueCodes() {
  const legacyLogs = sqlite.prepare(`SELECT id, unique_code, gr_date, created_at FROM log_entries WHERE unique_code LIKE 'LOG-%'`).all();
  const legacyRecords = sqlite.prepare(`SELECT id, arms_ref AS unique_code, gr_date, created_at FROM records
    WHERE arms_ref LIKE 'LOG-%' AND arms_ref NOT IN (SELECT unique_code FROM log_entries WHERE unique_code LIKE 'LOG-%')`).all();
  if (legacyLogs.length === 0 && legacyRecords.length === 0) {
    syncUniqueCodeCounters();
    return;
  }
  const items = [
    ...legacyLogs.map(row => ({ kind: 'log', ...row, sortDate: entryDate(row.gr_date, row.unique_code, row.created_at).getTime() })),
    ...legacyRecords.map(row => ({ kind: 'record', ...row, sortDate: entryDate(row.gr_date, row.unique_code, row.created_at).getTime() })),
  ].sort((a, b) => a.sortDate - b.sortDate || String(a.id).localeCompare(String(b.id)));

  const used = new Set([
    ...sqlite.prepare(`SELECT unique_code AS code FROM log_entries WHERE unique_code NOT LIKE 'LOG-%'`).all(),
    ...sqlite.prepare(`SELECT arms_ref AS code FROM records WHERE arms_ref NOT LIKE 'LOG-%'`).all(),
  ].map(row => row.code));
  const nextSeries = new Map();
  const takeCode = date => {
    const parts = logCodeParts(date);
    if (!nextSeries.has(parts.prefix)) {
      let max = 0;
      for (const code of used) {
        // Handle 11-digit (YYMMWWSSSSS) codes
        if (String(code).length === 11 && String(code).startsWith(parts.prefix)) {
          max = Math.max(max, Number(String(code).slice(6, 11)) || 0);
        }
        // Handle legacy 8-digit (YYMMWWNN) codes with matching YYMMWW prefix
        if (String(code).length === 8 && String(code).startsWith(parts.prefix)) {
          max = Math.max(max, Number(String(code).slice(6, 8)) || 0);
        }
      }
      nextSeries.set(parts.prefix, max);
    }
    const series = nextSeries.get(parts.prefix) + 1;
    if (series > 99999) throw new Error(`Year-week ${parts.prefix} has reached the 99999 file code limit.`);
    nextSeries.set(parts.prefix, series);
    const code = `${parts.prefix}${String(series).padStart(5, '0')}`;
    used.add(code);
    return code;
  };

  const updateLog = sqlite.prepare('UPDATE log_entries SET unique_code=? WHERE id=? AND unique_code=?');
  const updateRecord = sqlite.prepare('UPDATE records SET arms_ref=? WHERE arms_ref=?');
  const updateActivityRef = sqlite.prepare('UPDATE activity_logs SET arms_ref=? WHERE arms_ref=?');
  const updateActivityText = sqlite.prepare(`UPDATE activity_logs SET title=REPLACE(title, ?, ?), description=REPLACE(description, ?, ?) WHERE instr(title, ?)>0 OR instr(description, ?)>0`);
  const updateBorrow = sqlite.prepare('UPDATE borrow_requests SET arms_ref=? WHERE arms_ref=?');
  const updateNotification = sqlite.prepare(`UPDATE notifications SET arms_ref=CASE WHEN arms_ref=? THEN ? ELSE arms_ref END, message=REPLACE(message, ?, ?), title=REPLACE(title, ?, ?) WHERE arms_ref=? OR instr(message, ?)>0 OR instr(title, ?)>0`);

  sqlite.exec('BEGIN IMMEDIATE');
  try {
    for (const item of items) {
      const nextCode = takeCode(new Date(item.sortDate));
      const previous = item.unique_code;
      if (item.kind === 'log') {
        updateLog.run(nextCode, item.id, previous);
        updateRecord.run(nextCode, previous);
      } else {
        updateRecord.run(nextCode, previous);
      }
      updateActivityRef.run(nextCode, previous);
      updateActivityText.run(previous, nextCode, previous, nextCode, previous, previous);
      updateBorrow.run(nextCode, previous);
      updateNotification.run(previous, nextCode, previous, nextCode, previous, nextCode, previous, previous, previous);
    }
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
  syncUniqueCodeCounters();
}

migrateLegacyLogUniqueCodes();

// Seed 2027 storage BINs (12 month shelves per track, folder = month BIN code).
const existing2027Inbound = sqlite.prepare("SELECT COUNT(*) AS count FROM storage_locations WHERE track_type='Inbound' AND shelf LIKE 'Inbound Shelf %'").get().count;
const existing2027Outbound = sqlite.prepare("SELECT COUNT(*) AS count FROM storage_locations WHERE track_type='Outbound' AND shelf LIKE 'Outbound Shelf %'").get().count;

if (existing2027Inbound < 192 || existing2027Outbound < 192) {
  const seedLocation = sqlite.prepare('INSERT INTO storage_locations(id,zone,shelf,folder,max_capacity,track_type) VALUES(?,?,?,?,?,?)');
  // Re-label month BIN folders seeded under the old ISO-week scheme (e.g.
  // INB2701W53-04 for January) to the month-based numbering (INB2701W01-W04).
  const relabelFolder = sqlite.prepare('UPDATE storage_locations SET folder=? WHERE track_type=? AND shelf=? AND folder LIKE ? AND folder<>?');
  let added = 0;

  // 2027 month BINs: continuous year weeks W01-W52 (January = W01-W04, December = W48-W52)
  for (let month = 1; month <= 12; month++) {
    const { startWeek, endWeek } = getMonthWeekRange(2027, month);
    const monthStr = String(month).padStart(2, '0');
    const weekRange = `W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
    for (const [trackType, zone, shelfPrefix, prefix] of [
      ['Inbound', 'Zone A', 'Inbound Shelf', 'INB'],
      ['Outbound', 'Zone B', 'Outbound Shelf', 'OUT'],
    ]) {
      const shelfName = `${shelfPrefix} ${monthStr}`;
      const binCode = `${prefix}27${monthStr}${weekRange}`;
      relabelFolder.run(binCode, trackType, shelfName, `${prefix}27%`, binCode);
      const exists = sqlite.prepare('SELECT COUNT(*) AS count FROM storage_locations WHERE track_type=? AND shelf=? AND folder=?').get(trackType, shelfName, binCode).count;
      if (!exists) {
        seedLocation.run(
          crypto.randomUUID(),
          zone,
          shelfName,
          binCode,
          140, // max capacity per week folder (140 files per week)
          trackType
        );
        added++;
      }
    }
  }

  if (added > 0) {
    console.log(`[ARMS] Seeded ${added} continuous 2027 storage locations (Inbound + Outbound) using month-based week ranges W01-W52`);
  }
}

// Seed the month BIN lookup (start/end week + capacity) used by SQLite
// triggers. 2027 example: January W01-W04 (560), April W13-W17 (700).
const upsertMonthBin = sqlite.prepare(`INSERT INTO arms_month_bins(year,month,start_week,end_week,capacity)
  VALUES(?,?,?,?,?) ON CONFLICT(year,month) DO UPDATE SET
  start_week=excluded.start_week, end_week=excluded.end_week, capacity=excluded.capacity`);
for (let year = 2000; year <= 2100; year++) {
  for (let month = 1; month <= 12; month++) {
    const { startWeek, endWeek } = getMonthWeekRange(year, month);
    upsertMonthBin.run(year, month, startWeek, endWeek, (endWeek - startWeek + 1) * 140);
  }
}

sqlite.exec(`
DROP TRIGGER IF EXISTS records_enforce_week_capacity_insert;
DROP TRIGGER IF EXISTS records_enforce_month_capacity_insert;
DROP TRIGGER IF EXISTS records_enforce_week_capacity_update;
CREATE UNIQUE INDEX IF NOT EXISTS records_bin_slot_unique
  ON records(location_id, archive_year, archive_month, archive_week, file_sequence)
  WHERE location_id IS NOT NULL AND archive_year IS NOT NULL AND archive_month IS NOT NULL AND archive_week IS NOT NULL AND file_sequence IS NOT NULL;
CREATE TRIGGER records_enforce_week_capacity_insert
  BEFORE INSERT ON records
  WHEN NEW.location_id IS NOT NULL AND NEW.archive_year IS NOT NULL AND NEW.archive_month IS NOT NULL AND NEW.archive_week IS NOT NULL
BEGIN
  SELECT CASE
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) > 0
      AND (NEW.archive_week < (SELECT start_week FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month)
        OR NEW.archive_week > (SELECT end_week FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month))
      THEN RAISE(ABORT, 'Archive week is outside the month BIN week range (W01-W52)')
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) = 0
      AND (NEW.archive_week < 1 OR NEW.archive_week > 52)
      THEN RAISE(ABORT, 'Archive week must be between 1 and 52')
    WHEN NEW.file_sequence IS NOT NULL AND (NEW.file_sequence < 1 OR NEW.file_sequence > 140) THEN RAISE(ABORT, 'File slot must be between 1 and 140')
    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week) >= 140
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 140 files')
  END;
END;
CREATE TRIGGER records_enforce_month_capacity_insert
  BEFORE INSERT ON records
  WHEN NEW.location_id IS NOT NULL AND NEW.archive_year IS NOT NULL AND NEW.archive_month IS NOT NULL
BEGIN
  SELECT CASE
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) > 0
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month)
        >= (SELECT capacity FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month)
      THEN RAISE(ABORT, 'Month BIN has reached its maximum capacity (560 or 700 files)')
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) = 0
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month) >= 700
      THEN RAISE(ABORT, 'Month BIN has reached the maximum capacity of 700 files')
  END;
END;
CREATE TRIGGER records_enforce_week_capacity_update
  BEFORE UPDATE OF location_id, archive_year, archive_month, archive_week, file_sequence ON records
  WHEN NEW.location_id IS NOT NULL AND NEW.archive_year IS NOT NULL AND NEW.archive_month IS NOT NULL AND NEW.archive_week IS NOT NULL
    AND (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week OR OLD.file_sequence IS NOT NEW.file_sequence)
BEGIN
  SELECT CASE
    WHEN OLD.physical_status = 'Borrowed' THEN RAISE(ABORT, 'A borrowed file is locked to its physical BIN slot until returned')
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) > 0
      AND (NEW.archive_week < (SELECT start_week FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month)
        OR NEW.archive_week > (SELECT end_week FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month))
      THEN RAISE(ABORT, 'Archive week is outside the month BIN week range (W01-W52)')
    WHEN (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) = 0
      AND (NEW.archive_week < 1 OR NEW.archive_week > 52)
      THEN RAISE(ABORT, 'Archive week must be between 1 and 52')
    WHEN NEW.file_sequence IS NOT NULL AND (NEW.file_sequence < 1 OR NEW.file_sequence > 140) THEN RAISE(ABORT, 'File slot must be between 1 and 140')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week AND id <> OLD.id) >= 140
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 140 files')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month)
      AND (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) > 0
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND id <> OLD.id)
        >= (SELECT capacity FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month)
      THEN RAISE(ABORT, 'Month BIN has reached its maximum capacity (560 or 700 files)')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month)
      AND (SELECT COUNT(*) FROM arms_month_bins WHERE year=NEW.archive_year AND month=NEW.archive_month) = 0
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND id <> OLD.id) >= 700
      THEN RAISE(ABORT, 'Month BIN has reached the maximum capacity of 700 files')
  END;
END;
`);

// Place legacy records into the new month/week view without changing their BIN.
// Uses month-based week numbering (140 slots per week folder) consistent with
// the W01-W52 scheme.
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
  const { startWeek, endWeek } = getMonthWeekRange(year, month);
  const week = Math.min(endWeek, startWeek + Math.floor((sequence - 1) / 140));
  updateLegacySlot.run(year,month,week,((sequence - 1) % 140) + 1,record.id);
}

for (const bin of sqlite.prepare(`SELECT location_id,archive_year,archive_month,COUNT(*) AS n FROM records
  WHERE archive_year IS NOT NULL GROUP BY location_id,archive_year,archive_month`).all()) {
  // Capacity-based status: Archived only when the month BIN actually holds
  // its full capacity (560/700 files). Stale seals below capacity flip back
  // to Open; archived_at is preserved for genuine seals.
  const capacity = getMonthCapacity(bin.archive_year, bin.archive_month);
  const isArchived = capacity > 0 && bin.n >= capacity;
  sqlite.prepare(`UPDATE records SET month_bin_status=?
    WHERE location_id IS ? AND archive_year=? AND archive_month=?`).run(isArchived ? 'Archived' : 'Open',bin.location_id,bin.archive_year,bin.archive_month);
  if (bin.location_id) {
    sqlite.prepare(`INSERT INTO month_bin_archives(location_id,archive_year,archive_month,status,file_count,archived_at)
      VALUES(?,?,?,?,?,CASE WHEN ?='Archived' THEN CURRENT_TIMESTAMP ELSE NULL END)
      ON CONFLICT(location_id,archive_year,archive_month) DO UPDATE SET
        status=excluded.status,
        file_count=excluded.file_count,
        archived_at=CASE WHEN excluded.status='Archived' THEN COALESCE(month_bin_archives.archived_at, excluded.archived_at) ELSE NULL END`).run(
      bin.location_id, bin.archive_year, bin.archive_month, isArchived ? 'Archived' : 'Open', bin.n, isArchived ? 'Archived' : 'Open'
    );
  }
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
