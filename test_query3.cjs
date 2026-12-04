const {db} = require('./server/db.js');

// Test the query that listStorageLocations uses - exact copy from index.js
function listStorageLocations(yearInput, monthInput, trackType) {
  const now = new Date();
  const year = Number(yearInput) || now.getFullYear();
  const month = Number(monthInput) || (now.getMonth() + 1);
  
  const maxFilesPerMonth = 560;
  const maxFilesPerWeek = 140;
  
  // Filter by track_type if provided - COPY FROM INDEX.JS
  const trackFilter = trackType ? ' AND l.track_type = ?' : '';
  // 6 subqueries * 2 params = 12, LEFT JOIN * 2 params = 2, trackFilter * 1 = 1, total = 13 (or 12 without trackFilter)
  const trackParams = trackType 
    ? [year, month, year, month, year, month, year, month, year, month, year, month, trackType] 
    : [year, month, year, month, year, month, year, month, year, month, year, month];
  
  console.log('trackFilter:', trackFilter);
  console.log('trackParams length:', trackParams.length);
  console.log('trackParams:', trackParams);
  
  const rows = db.prepare(`SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
    COALESCE(a.status,'Open') AS archive_table_status,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=1) AS week1_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=2) AS week2_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=3) AS week3_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=4) AS week4_count
  FROM storage_locations l
  LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
  ${trackFilter}
  ORDER BY l.track_type, l.zone, l.shelf, l.folder`).all(...trackParams);
  
  return rows;
}

console.log('=== Inbound ===');
const inbound = listStorageLocations(2027, 1, 'Inbound');
console.log('Count:', inbound.length);
inbound.slice(0,5).forEach(r => console.log(r.shelf, r.folder, r.track_type));

console.log('\n=== Outbound ===');
const outbound = listStorageLocations(2027, 1, 'Outbound');
console.log('Count:', outbound.length);
outbound.slice(0,5).forEach(r => console.log(r.shelf, r.folder, r.track_type));

console.log('\n=== All (no filter) ===');
const all = listStorageLocations(2027, 1, undefined);
console.log('Count:', all.length);
all.slice(0,5).forEach(r => console.log(r.shelf, r.folder, r.track_type));