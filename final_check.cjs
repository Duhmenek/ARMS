const {db} = require('./server/db.js');
console.log('Storage locations count:', db.prepare("SELECT COUNT(*) AS count FROM storage_locations").get().count);
console.log('Inbound:', db.prepare("SELECT COUNT(*) AS count FROM storage_locations WHERE track_type='Inbound'").get().count);
console.log('Outbound:', db.prepare("SELECT COUNT(*) AS count FROM storage_locations WHERE track_type='Outbound'").get().count);
console.log('Sample 2027 Inbound:', JSON.stringify(db.prepare("SELECT shelf, folder FROM storage_locations WHERE track_type='Inbound' AND shelf LIKE 'Inbound Shelf%' LIMIT 3").all()));
console.log('Sample 2027 Outbound:', JSON.stringify(db.prepare("SELECT shelf, folder FROM storage_locations WHERE track_type='Outbound' AND shelf LIKE 'Outbound Shelf%' LIMIT 3").all()));