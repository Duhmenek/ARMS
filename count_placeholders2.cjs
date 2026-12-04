const fs = require('fs');
const indexJs = fs.readFileSync('./server/index.js', 'utf8');

// Find the listStorageLocations function
const match = indexJs.match(/function listStorageLocations\([\s\S]*?ORDER BY l\.track_type, l\.zone, l\.shelf, l\.folder`/);

if (match) {
  // Count ? in the SQL part
  const sql = match[0];
  const count = (sql.match(/\?/g) || []).length;
  console.log('Number of placeholders in index.js SQL:', count);
  
  // Also show the trackParams line
  const trackParamsMatch = indexJs.match(/const trackParams = [^;]+;/);
  if (trackParamsMatch) {
    console.log('trackParams line:', trackParamsMatch[0]);
  }
} else {
  console.log('Function not found');
}