import * as fs from 'fs';
const content = fs.readFileSync('server/db.js', 'utf8');
const newContent = content.replace(
  'received_by: "TEXT NOT NULL DEFAULT \\"\\"",\n  storage_location_id:',
  'received_by: "TEXT NOT NULL DEFAULT \\"\\"",\n  item_rows: "TEXT NOT NULL DEFAULT \'[]\'",\n  storage_location_id:'
);
fs.writeFileSync('server/db.js', newContent);
console.log('Done:', newContent.includes('item_rows'));
