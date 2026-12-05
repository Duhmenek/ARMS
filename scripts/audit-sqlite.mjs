// Audit the live SQLite database: schema, row counts, indexes. Read-only.
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync('./data/arms.db', { readOnly: true });
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
for (const t of tables) {
  const cols = db.prepare(`PRAGMA table_info(${t.name})`).all();
  const count = db.prepare(`SELECT COUNT(*) AS c FROM ${t.name}`).get().c;
  console.log(`== ${t.name} (${count} rows)`);
  console.log('   ' + cols.map(c => `${c.name}:${c.type}${c.pk ? ':PK' : ''}${c.notnull ? ':NN' : ''}${c.dflt_value !== null ? `:DEF=${c.dflt_value}` : ''}`).join(', '));
}
const idx = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all();
console.log('== INDEXES');
for (const i of idx) console.log('   ' + i.sql.replace(/\s+/g, ' '));
const trigs = db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all();
console.log('== TRIGGERS: ' + trigs.map(t => t.name).join(', '));
db.close();
