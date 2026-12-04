const {db} = require('./server/db.js');

// Let's count placeholders in the actual SQL from index.js
const sql = `SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
  COALESCE(a.status,'Open') AS archive_table_status,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=1) AS week1_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=2) AS week2_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=3) AS week3_count,
  (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=? AND r.archive_week=4) AS week4_count
FROM storage_locations l
LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
 AND l.track_type = ?
ORDER BY l.track_type, l.zone, l.shelf, l.folder`;

const count = (sql.match(/\?/g) || []).length;
console.log('Number of placeholders:', count);