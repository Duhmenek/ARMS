// Cross-check: every column referenced by the serverless API must exist in the PG DDL.
import fs from 'node:fs';

const ddl = fs.readFileSync('scripts/pg-schema-ddl.sql', 'utf8');
const tables = {};
for (const m of ddl.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\n\);/g)) {
  const cols = new Set();
  for (const line of m[2].split('\n')) {
    const col = line.trim().match(/^(\w+)\s+(text|integer|real|numeric|boolean|timestamp|jsonb)\b/i);
    if (col) cols.add(col[1]);
  }
  tables[m[1]] = cols;
}

const apiFiles = ['api/index.js', 'api/_lib/core.js'];
const writes = new Set();
for (const file of apiFiles) {
  const src = fs.readFileSync(file, 'utf8');
  // sb.from('t').insert({...}) / .update({...})
  for (const m of src.matchAll(/sb\.from\('(\w+)'\)\.(?:insert|update)\(([\s\S]*?)\)\)/g)) {
    const [table, cols] = [m[1], m[2]];
    for (const c of cols.matchAll(/(\w+):/g)) writes.add(`${table}.${c[1]}`);
  }
  // .upsert({...}, ...) — single object form only (skip arrays)
  for (const m of src.matchAll(/sb\.from\('(\w+)'\)\.upsert\(\s*\{([\s\S]*?)\}\s*,/g)) {
    for (const c of m[2].matchAll(/(\w+):/g)) writes.add(`${m[1]}.${c[1]}`);
  }
}

const knownExtras = new Set([
  // non-column builder args picked up by the regex
  'log_entries.onConflict', 'month_bin_archives.onConflict',
  'material_master.onConflict', 'dropdown_options.onConflict',
  'log_code_counters.onConflict', 'unique_code_counters.onConflict',
  'records.onConflict',
]);
let bad = 0;
for (const w of [...writes].sort()) {
  if (knownExtras.has(w)) continue;
  const [table, col] = w.split('.');
  if (!tables[table]) { console.log(`MISSING TABLE: ${w}`); bad++; continue; }
  if (!tables[table].has(col)) { console.log(`MISSING COLUMN: ${w}`); bad++; }
}
console.log(`Checked ${writes.size} column references across ${Object.keys(tables).length} tables -> ${bad ? bad + ' problem(s)' : 'ALL OK'}`);
console.log('Tables in DDL:', Object.keys(tables).join(', '));
