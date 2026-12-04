import { db } from './server/db.js';

const newColumns = [
  "ALTER TABLE log_entries ADD COLUMN loading_time_s TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN loading_time_f TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN trucker_rep TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN trucker_rep_date TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN trucker_rep_time TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN picked_by TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN counted_checked_by TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN loaded_by TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE log_entries ADD COLUMN validated_by TEXT NOT NULL DEFAULT ''",
];

for (const sql of newColumns) {
  try {
    db.prepare(sql).run();
    console.log('✅ Added:', sql);
  } catch (error) {
    if (error.message.includes('duplicate column name')) {
      console.log('⚠️  Already exists:', sql);
    } else {
      console.error('❌ Error:', error.message);
    }
  }
}

console.log('\nVerifying new columns:');
const cols = db.prepare("PRAGMA table_info(log_entries)").all();
const newCols = cols.filter(c => [
  'loading_time_s', 'loading_time_f', 'trucker_rep', 'trucker_rep_date', 
  'trucker_rep_time', 'picked_by', 'counted_checked_by', 'loaded_by', 'validated_by'
].includes(c.name));
newCols.forEach(c => console.log(c.name, c.type, c.notnull ? 'NOT NULL' : '', c.dflt_value ? 'DEFAULT ' + c.dflt_value : ''));