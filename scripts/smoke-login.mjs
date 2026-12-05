// Live smoke test for the Supabase login path (read-only; no data written).
//  1. Without env vars: importing api/_lib/db.js must NOT crash at import;
//     the first query must raise a readable "Supabase is not configured..." error.
//  2. With .env credentials: the exact /api/login query must find
//     admin.adsiait.com (username) and admin.adsiait.com@local (email),
//     and the stored bcrypt hash must verify the known password.
import fs from 'node:fs';

const results = [];
const report = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

// --- Part 1: no env vars -> no import crash, readable error on first query ---
const envBackup = { ...process.env };
for (const k of Object.keys(process.env)) {
  if (/SUPABASE|VITE_SUPABASE/i.test(k)) delete process.env[k];
}
try {
  const { sb, run } = await import('../api/_lib/db.js');
  report('import without env vars does not throw', true);
  try {
    await run(sb.from('users').select('id').limit(1));
    report('query without env vars surfaces readable error', false, 'query unexpectedly succeeded');
  } catch (error) {
    report('query without env vars surfaces readable error', /Supabase is not configured/.test(error.message), error.message);
  }
} catch (error) {
  report('import without env vars does not throw', false, error.message);
}
process.env = envBackup;

// --- Part 2: with real credentials from .env ---
const envFile = fs.readFileSync(new URL('../.env', import.meta.url), 'utf8');
for (const line of envFile.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && !m[1].startsWith('VITE_')) process.env[m[1]] ||= m[2].replace(/^["']|["']$/g, '');
}
const { sb, run, supabaseEnvStatus } = await import('../api/_lib/db.js');
const { default: bcrypt } = await import('bcryptjs');

console.log('Env status:', JSON.stringify(supabaseEnvStatus()));

const orValue = value => `"${String(value).replace(/"/g, '""')}"`;
const findUser = identifier => run(
  sb.from('users').select('*').or(`username.eq.${orValue(identifier)},email.eq.${orValue(identifier)}`).maybeSingle()
);

let byUsername = null;
let byEmail = null;
let queryOk = true;
try {
  byUsername = await findUser('admin.adsiait.com');
  byEmail = await findUser('admin.adsiait.com@local');
} catch (error) {
  queryOk = false;
  report('login query against Supabase', false, error.message);
}
if (queryOk) {
  report("typing 'admin.adsiait.com' finds the admin user", Boolean(byUsername), byUsername ? `${byUsername.full_name} / role=${byUsername.role} / status=${byUsername.status}` : 'no row');
  report("typing 'admin.adsiait.com@local' finds the admin user", Boolean(byEmail), byEmail ? 'matched via email column' : 'no row');
  if (byUsername) {
    report('stored hash verifies known password', bcrypt.compareSync('adsiait@2026', byUsername.password_hash));
    report('wrong password is rejected', !bcrypt.compareSync('wrong-password', byUsername.password_hash));
  }
  const { count, error } = await sb.from('users').select('id', { count: 'exact', head: true });
  report('users table reachable (health check)', !error, error ? error.message : `${count} user(s)`);
}

const failed = results.filter(r => !r.ok).length;
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
