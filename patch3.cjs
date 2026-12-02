const fs = require('fs');
const content = fs.readFileSync('server/db.js', 'utf8');
const old =   received_by: \"TEXT NOT NULL DEFAULT \\\"\\\"\",\n  storage_location_id:;
const newS =   received_by: \"TEXT NOT NULL DEFAULT \\\"\\\"\",\n  item_rows: \"TEXT NOT NULL DEFAULT '[]'\",\n  storage_location_id:;
const newContent = content.replace(old, newS);
fs.writeFileSync('server/db.js', newContent);
console.log('Done:', newContent.includes('item_rows'));
