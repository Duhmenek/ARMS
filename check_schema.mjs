import { db } from './server/db.js';

console.log('log_entries table schema:');
const schema = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='log_entries'").get();
console.log(schema?.sql);

console.log('\n\nTable columns:');
const cols = db.prepare("PRAGMA table_info(log_entries)").all();
cols.forEach(c => console.log(c.name, c.type, c.notnull ? 'NOT NULL' : '', c.dflt_value ? 'DEFAULT ' + c.dflt_value : ''));