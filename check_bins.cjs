const {db} = require('./server/db.js');

// Check current storage_locations
const locations = db.prepare("SELECT id, zone, shelf, folder, max_capacity, track_type FROM storage_locations ORDER BY track_type, shelf, folder").all();
console.log('All storage locations:');
locations.forEach(l => console.log(`  ${l.track_type}: ${l.zone} / ${l.shelf} / ${l.folder} (max_capacity=${l.max_capacity})`));

// Check for 2026 entries
const old2026 = db.prepare("SELECT * FROM storage_locations WHERE shelf LIKE '%26%' OR folder LIKE '%26%'").all();
console.log('\n2026 entries found:', old2026.length);
old2026.forEach(l => console.log(`  ${l.track_type}: ${l.zone} / ${l.shelf} / ${l.folder}`));

// Check records table for 2026 references
const records2026 = db.prepare("SELECT DISTINCT archive_year, archive_month FROM records WHERE archive_year=2026").all();
console.log('\nRecords with 2026:', records2026);