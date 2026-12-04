const {db} = require('./server/db.js');

// Test the query that listStorageLocations uses
const trackType = 'Inbound';
const year = 2027;
const month = 1;
const trackFilter = trackType ? ' AND l.track_type = ?' : '';
const trackParams = trackType ? [year, month, year, month, year, month, year, month, year, month, year, month, trackType] : [year, month, year, month, year, month, year, month, year, month, year, month];

const sql = `SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
  COALESCE(a.status,'Open') AS archive_table_status,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=1) AS week1_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=2) AS week2_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=3) AS week3_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=4) AS week4_count
FROM storage_locations l
LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
${trackFilter}
ORDER BY l.track_type, l.zone, l.shelf, l.folder`;

const rows = db.prepare(sql).all(...trackParams);

console.log('Inbound for 2027-01:', rows.length);
rows.slice(0,5).forEach(r => console.log(r.shelf, r.folder, r.track_type));

// Test Outbound
const trackType2 = 'Outbound';
const trackFilter2 = trackType2 ? ' AND l.track_type = ?' : '';
const trackParams2 = trackType2 ? [year, month, year, month, year, month, year, month, year, month, year, month, trackType2] : [year, month, year, month, year, month, year, month, year, month, year, month];

const sql2 = `SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
  COALESCE(a.status,'Open') AS archive_table_status,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=1) AS week1_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=2) AS week2_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=3) AS week3_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=4) AS week4_count
FROM storage_locations l
LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
${trackFilter2}
ORDER BY l.track_type, l.zone, l.shelf, l.folder`;

const rows2 = db.prepare(sql2).all(...trackParams2);

console.log('Outbound for 2027-01:', rows2.length);
rows2.slice(0,5).forEach(r => console.log(r.shelf, r.folder, r.track_type));