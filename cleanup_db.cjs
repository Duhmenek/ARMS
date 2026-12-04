const {db} = require('./server/db.js');

// 1. Delete legacy 2026-era BINs (Shelf 1 BIN-01, BIN-02, Shelf 2 BIN-01)
const deleted = db.prepare("DELETE FROM storage_locations WHERE shelf IN ('Shelf 1', 'Shelf 2') AND folder LIKE 'BIN-%'").run();
console.log('Deleted legacy BINs:', deleted.changes);

// 2. Check records with 2026
const records2026 = db.prepare("SELECT id, archive_year, archive_month, archive_week, file_sequence FROM records WHERE archive_year=2026").all();
console.log('\nRecords with 2026:', records2026.length);
records2026.forEach(r => console.log(`  ${r.id}: ${r.archive_year}-${r.archive_month} W${r.archive_week} Slot ${r.file_sequence}`));

// 3. Update 2026 records to 2027 (November -> January 2027 as appropriate)
if (records2026.length > 0) {
  // For simplicity, map Nov 2026 -> Jan 2027
  const updated = db.prepare("UPDATE records SET archive_year=2027, archive_month=1 WHERE archive_year=2026").run();
  console.log('\nUpdated 2026 records to 2027:', updated.changes);
}

// 4. Show final state
const finalLocations = db.prepare("SELECT id, zone, shelf, folder, max_capacity, track_type FROM storage_locations ORDER BY track_type, shelf, folder").all();
console.log('\nFinal storage locations:');
let inbound = 0, outbound = 0;
finalLocations.forEach(l => {
  if (l.track_type === 'Inbound') inbound++;
  else outbound++;
  console.log(`  ${l.track_type}: ${l.zone} / ${l.shelf} / ${l.folder} (max_capacity=${l.max_capacity})`);
});
console.log(`\nTotal: Inbound=${inbound}, Outbound=${outbound}`);