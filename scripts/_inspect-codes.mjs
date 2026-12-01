import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('./data/arms.db');
const codes = db.prepare('SELECT unique_code, gr_date, created_at, id FROM log_entries ORDER BY created_at').all();
console.log('entries', codes.length);
console.log(JSON.stringify(codes, null, 2));
const rec = db.prepare("SELECT arms_ref FROM records WHERE arms_ref LIKE 'LOG-%' OR length(arms_ref)=8").all();
console.log('records sample', JSON.stringify(rec.slice(0, 40), null, 2));
console.log('counters', db.prepare('SELECT * FROM log_code_counters').all());
console.log('tables', db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name));
