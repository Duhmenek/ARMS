const fs = require('fs');
const content = fs.readFileSync('server/db.js', 'utf8');

// 1. Update storage_locations table definition
let updated = content.replace(
\CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY, zone TEXT NOT NULL, shelf TEXT NOT NULL, folder TEXT NOT NULL,
  max_capacity INTEGER NOT NULL DEFAULT 1 CHECK(max_capacity > 0),
  UNIQUE(zone,shelf,folder)
);\,
\CREATE TABLE IF NOT EXISTS storage_locations (
  id TEXT PRIMARY KEY, zone TEXT NOT NULL, shelf TEXT NOT NULL, folder TEXT NOT NULL,
  transaction_type TEXT NOT NULL CHECK(transaction_type IN ('Inbound','Outbound')),
  bin_code TEXT NOT NULL UNIQUE,
  max_capacity INTEGER NOT NULL DEFAULT 140 CHECK(max_capacity > 0),
  UNIQUE(zone,shelf,folder,transaction_type)
);\
);

// 2. Update triggers - 7 -> 140, 28 -> 560
updated = updated.replace(
\    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week) >= 7
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 7 files')
    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month) >= 28
      THEN RAISE(ABORT, 'Month Year BIN is archived at 28/28 files')\,
\    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week) >= 140
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 140 files')
    WHEN (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month) >= 560
      THEN RAISE(ABORT, 'Month Year BIN is archived at 560/560 files')\
);

updated = updated.replace(
\    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week AND id <> OLD.id) >= 7
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 7 files')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND id <> OLD.id) >= 28
      THEN RAISE(ABORT, 'Month Year BIN is archived at 28/28 files')\,
\    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month OR OLD.archive_week IS NOT NEW.archive_week)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND archive_week = NEW.archive_week AND id <> OLD.id) >= 140
      THEN RAISE(ABORT, 'Week folder has reached the maximum capacity of 140 files')
    WHEN (OLD.location_id IS NOT NEW.location_id OR OLD.archive_year IS NOT NEW.archive_year OR OLD.archive_month IS NOT NEW.archive_month)
      AND (SELECT COUNT(*) FROM records WHERE location_id = NEW.location_id AND archive_year = NEW.archive_year AND archive_month = NEW.archive_month AND id <> OLD.id) >= 560
      THEN RAISE(ABORT, 'Month Year BIN is archived at 560/560 files')\
);

// 3. Update seed logic
updated = updated.replace(
\// Seed default storage BINs only on fresh/unconfigured databases so dropdowns work immediately.
if (sqlite.prepare('SELECT COUNT(*) AS count FROM storage_locations').get().count === 0) {
  const seedLocation = sqlite.prepare('INSERT INTO storage_locations(id,zone,shelf,folder,max_capacity) VALUES(?,?,?,?,28)');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 1', 'BIN-01');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 1', 'BIN-02');
  seedLocation.run(crypto.randomUUID(), 'Zone A', 'Shelf 2', 'BIN-01');
}\,
\// Seed default storage BINs only on fresh/unconfigured databases so dropdowns work immediately.
if (sqlite.prepare('SELECT COUNT(*) AS count FROM storage_locations').get().count === 0) {
  const seedLocation = sqlite.prepare('INSERT INTO storage_locations(id,zone,shelf,folder,transaction_type,bin_code,max_capacity) VALUES(?,?,?,?,?,?,140)');
  // Seed 2027 (year 27) - 12 months x 4 weeks = 48 weeks per transaction type = 96 total
  const year = 27;
  const zones = ['Zone A', 'Zone B'];
  const shelves = ['Shelf 1', 'Shelf 2'];
  const transactions = ['Inbound', 'Outbound'];
  const prefixes = { Inbound: 'INB', Outbound: 'OUT' };
  for (const txType of transactions) {
    const prefix = prefixes[txType];
    for (let month = 1; month <= 12; month++) {
      const monthStr = String(month).padStart(2, '0');
      for (let week = 1; week <= 4; week++) {
        const binCode = \\\\W\\;
        // Distribute across zones/shelves
        const zone = zones[(month - 1) % zones.length];
        const shelf = shelves[Math.floor((month - 1) / zones.length) % shelves.length];
        const folder = \Week \\;
        seedLocation.run(crypto.randomUUID(), zone, shelf, folder, txType, binCode);
      }
    }
  }
}\);

fs.writeFileSync('server/db.js', updated);
console.log('server/db.js updated successfully');
