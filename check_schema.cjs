const { db } = require('./server/db.js');
const cols = db.prepare("PRAGMA table_info(log_entries)").all();
cols.forEach(c => console.log(c.name));