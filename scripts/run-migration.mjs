import { DatabaseSync } from 'node:sqlite';

const sqlite = new DatabaseSync('./data/arms.db');

// Fixed week distribution: each month covers exactly 4 or 5 weeks, totaling 52 weeks per year
// Jan: 4, Feb: 4, Mar: 5, Apr: 4, May: 5, Jun: 4, Jul: 4, Aug: 5, Sep: 4, Oct: 4, Nov: 5, Dec: 4
const WEEKS_PER_MONTH = [4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5, 4];
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];
const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year, month) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

function getContinuousWeek(date, monthOverride) {
  const year = date.getFullYear();
  const month = monthOverride !== undefined ? monthOverride : (date.getMonth() + 1);
  const day = date.getDate();
  
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const daysInMonth = daysInMonthOf(year, month);
  const weeksInMonth = WEEKS_PER_MONTH[month - 1];
  const weeksBefore = weeksInMonth - 1;
  const weekOffset = Math.min(weeksBefore, Math.floor((day - 1) * weeksInMonth / daysInMonth));
  
  return startWeek + weekOffset;
}

// Ensure tables exist
sqlite.exec(`
CREATE TABLE IF NOT EXISTS unique_code_counters (
  code_year INTEGER NOT NULL, code_month INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99999),
  PRIMARY KEY(code_year, code_month, code_week)
);

CREATE TABLE IF NOT EXISTS log_code_counters (
  code_year INTEGER NOT NULL, code_month INTEGER NOT NULL, code_week INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0 CHECK(counter BETWEEN 0 AND 99999),
  PRIMARY KEY(code_year, code_month, code_week)
);
`);

function logCodeParts(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const week = getContinuousWeek(date, month);
  const prefix = String(year % 100).padStart(2, '0') + String(month).padStart(2, '0') + String(week).padStart(2, '0');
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

// Rewrite legacy LOG-YYYYMMDD-XXXX unique codes into sequential YYMMWWSSSSS (11 digits).
// Safe to run on every startup.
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
        if (String(code).length === 11 && String(code).startsWith(parts.prefix)) max = Math.max(max, Number(String(code).slice(6, 11)) || 0);
      }
      nextSeries.set(parts.prefix, max);
    }
    const series = nextSeries.get(parts.prefix) + 1;
    if (series > 99999) throw new Error('Year-month-week ' + parts.prefix + ' has reached the 99999 log-entry code limit.');
    nextSeries.set(parts.prefix, series);
    const code = parts.prefix + String(series).padStart(5, '0');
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
      updateActivityText.run(previous, nextCode, previous, nextCode, previous, nextCode, previous, previous);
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

console.log('Migration complete');

// Check results
const logs = sqlite.prepare("SELECT unique_code, gr_date, created_at FROM log_entries").all();
const records = sqlite.prepare("SELECT arms_ref, gr_date, created_at FROM records").all();
const counters = sqlite.prepare('SELECT * FROM unique_code_counters').all();
const legacyCounters = sqlite.prepare('SELECT * FROM log_code_counters').all();
console.log('All log_entries:', logs);
console.log('All records:', records);
console.log('unique_code_counters:', counters);
console.log('log_code_counters:', legacyCounters);