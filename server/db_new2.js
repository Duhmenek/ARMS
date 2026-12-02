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
  physical_borrow_notes: "TEXT NOT NULL DEFAULT ''",
});
sqlite.exec(`UPDATE records SET physical_status='Borrowed',
  physical_staff_name=COALESCE((SELECT given_name||' '||family_name FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_staff_name),
  physical_borrowed_at=COALESCE((SELECT COALESCE(approved_date,created_at) FROM borrow_requests WHERE record_id=records.id AND status='Approved' ORDER BY created_at DESC LIMIT 1),physical_borrowed_at,updated_at)
  WHERE status='Borrowed' AND physical_status<>'Borrowed'`);

// Sequential YYMMWWNN counters. log_code_counters remains a mirror so either name stays in sync.
sqlite.exec(`
CREATE TABLE IF NOT EXISTS unique_code_counters (
  code_year INTEGER NOT NULL, code_month INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99),
  PRIMARY KEY(code_year, code_month, code_week)
);
`);

export function logCodeParts(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const utcDate = new Date(Date.UTC(year, month - 1, date.getDate()));
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - (utcDate.getUTCDay() || 7));
  const weekYearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utcDate.getTime() - weekYearStart.getTime()) / 86400000) + 1) / 7);
  const prefix = `${String(year % 100).padStart(2, '0')}${String(month).padStart(2, '0')}${String(week).padStart(2, '0')}`;
  return { year, month, week, prefix };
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
    ...sqlite.prepare(`SELECT unique_code AS code FROM log_entries WHERE unique_code GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'`).all(),
    ...sqlite.prepare(`SELECT arms_ref AS code FROM records WHERE arms_ref GLOB '[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'`).all(),
  ];
  const maxByPrefix = new Map();
  for (const row of codes) {
    const prefix = row.code.slice(0, 6);
    const series = Number(row.code.slice(6, 8)) || 0;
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
    if (bucket.month < 1 || bucket.month > 12 || bucket.week < 1 || bucket.week > 53 || bucket.series < 1 || bucket.series > 99) continue;
    upsert.run(bucket.year, bucket.month, bucket.week, bucket.series);
    mirror.run(bucket.year, bucket.month, bucket.week, bucket.series);
  }
}

// Rewrite legacy LOG-YYYYMMDD-XXXX unique codes into sequential YYMMWWNN codes. Safe to run on every startup.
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
        if (String(code).length === 8 && String(code).startsWith(parts.prefix)) max = Math.max(max, Number(String(code).slice(6, 8)) || 0);
      }
      nextSeries.set(parts.prefix, max);
    }
    const series = nextSeries.get(parts.prefix) + 1;
    if (series > 99) throw new Error(`Week ${parts.prefix} has reached the 99 log-entry code limit.`);
    nextSeries.set(parts.prefix, series);
    const code = `${parts.prefix}${String(series).padStart(2, '0')}`;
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

// Seed default storage BINs only on fresh/unconfigured databases so dropdowns work immediately.
if (sqlite.prepare('SELECT COUNT(*) AS count FROM storage_locations').get().count === 0) {
  const seedLocation = sqlite.prepare('INSERT INTO storage_locations(id,zone,shelf,folder,max_capacity) VALUES(?,?,?,?,28)');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 1', 'BIN-01');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 1', 'BIN-02');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 2', 'BIN-01');
}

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
  const isArchived = bin.n >= 28;
  sqlite.prepare(`UPDATE records SET month_bin_status=?
    WHERE location_id IS ? AND archive_year=? AND archive_month=?`).run(isArchived ? 'Archived' : 'Open',bin.location_id,bin.archive_year,bin.archive_month);
  if (bin.location_id) {
    sqlite.prepare(`INSERT INTO month_bin_archives(location_id,archive_year,archive_month,status,file_count,archived_at)
      VALUES(?,?,?,?,?,CASE WHEN ?='Archived' THEN CURRENT_TIMESTAMP ELSE NULL END)
      ON CONFLICT(location_id,archive_year,archive_month) DO UPDATE SET
        status=excluded.status,
        file_count=excluded.file_count,
        archived_at=COALESCE(month_bin_archives.archived_at, excluded.archived_at)`).run(
      bin.location_id, bin.archive_year, bin.archive_month, isArchived ? 'Archived' : 'Open', bin.n, isArchived ? 'Archived' : 'Open'
    );
  }
}

sqlite.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS records_bin_slot_unique
  ON records(location_id, archive_year, archive_month, archive_week, file_sequence)
  WHERE location_id IS NOT NULL AND archive_year IS NOT NULL AND archive_month IS NOT NULL AND archive_week IS NOT NULL AND file_sequence IS NOT NULL;
CREATE TRIGGER IF NOT EXISTS records_enforce_week_capacity_insert
  BEFORE INSERT ON records
  WHEN NEW.location_id IS NOT NULL AND NEW.archive_year IS NOT NULL AND NEW.archive_month IS NOT NULL AND NEW.archive_week IS NOT NULL
BEGIN
  SELECT CASE
    WHEN NEW.archive_week < 1 OR NEW.archive_week > 4 THEN RAISE(ABORT, 'Archive week must be between 1 and 4')
    WHEN NEW.file_sequence IS NOT NULL AND (NEW.file_sequence < 1 OR NEW.file_sequence > 7) THEN RAISE(ABORT, 'File slot must be between 1 and 7')
    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week) >= 7
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 7 files')
    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month) >= 28
      THEN RAISE(ABORT, 'Month Year BIN is archived at 28/28 files')
  END;
END;
CREATE TRIGGER IF NOT EXISTS records_enforce_week_capacity_update
  BEFORE UPDATE OF location_id, archive_year, archive_month, archive_week, file_sequence ON records
  WHEN NEW.location_id IS NOT NULL AND NEW.archive_year IS NOT NULL AND NEW.archive_month IS NOT NULL AND NEW.archive_week IS NOT NULL
    AND (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week OR OLD.file_sequence IS NOT NEW.file_sequence)
BEGIN
  SELECT CASE
    WHEN OLD.physical_status = 'Borrowed' THEN RAISE(ABORT, 'A borrowed file is locked to its physical BIN slot until returned')
    WHEN NEW.archive_week < 1 OR NEW.archive_week > 4 THEN RAISE(ABORT, 'Archive week must be between 1 and 4')
    WHEN NEW.file_sequence IS NOT NULL AND (NEW.file_sequence < 1 OR NEW.file_sequence > 7) THEN RAISE(ABORT, 'File slot must be between 1 and 7')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week AND id <> OLD.id) >= 7
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 7 files')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND id <> OLD.id) >= 28
      THEN RAISE(ABORT, 'Month Year BIN is archived at 28/28 files')
  END;
END;
`);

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
