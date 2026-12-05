// Supabase clients + small shared helpers for the ARMS serverless API.
// Server-side only: prefers the service role key (RLS is disabled and all
// authorization is enforced by these functions, mirroring server/index.js).
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

if (!url) throw new Error('SUPABASE_URL is not configured');
const key = serviceKey || anonKey;
if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY (or anon key) is not configured');

export const sb = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** SQLite-style 'YYYY-MM-DD HH:MM:SS' UTC timestamp (matches CURRENT_TIMESTAMP). */
export const nowStamp = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

/** SQLite-style date part of the current UTC timestamp. */
export const todayStamp = () => nowStamp().slice(0, 10);

export const uuid = () => crypto.randomUUID();

export const hashToken = value => crypto.createHash('sha256').update(value).digest('hex');

/** Throws a readable Error from a supabase-js error payload. */
export const dbError = (error, fallback = 'Database operation failed') => {
  if (!error) return null;
  const message = error.message || error.details || fallback;
  const err = new Error(message);
  err.code = error.code;
  throw err;
};

/** Executes a query builder, unwraps { data, error }, throws readable errors. */
export async function run(build) {
  const { data, error } = await build;
  dbError(error);
  return data;
}
