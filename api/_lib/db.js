// Supabase clients + small shared helpers for the ARMS serverless API.
// Server-side only: prefers the service role key (RLS is disabled and all
// authorization is enforced by these functions, mirroring server/index.js).
// NOTE: this module must NEVER throw at import time — a throw during a Vercel
// cold start bypasses every route handler and surfaces as Vercel's generic
// "A server error has occurred". Configuration problems are instead raised as
// readable Errors on first query, which the route handlers return as JSON.
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

let client = null;

/** Which Supabase env vars are configured (booleans only, never values). */
export function supabaseEnvStatus() {
  return {
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
    SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    SUPABASE_ANON_KEY: Boolean(process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY),
  };
}

function missingEnvError() {
  const missing = Object.entries(supabaseEnvStatus()).filter(([, ok]) => !ok).map(([name]) => name);
  if (missing.length) {
    return new Error(`Supabase is not configured: missing environment variable(s) ${missing.join(', ')}. Set them in Vercel under Project -> Settings -> Environment Variables, then redeploy.`);
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  return new Error(`Supabase is misconfigured: SUPABASE_URL "${url.slice(0, 30)}" is not a valid https:// URL.`);
}

function getClient() {
  if (client) return client;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !/^https:\/\//i.test(url) || !(serviceKey || anonKey)) throw missingEnvError();
  client = createClient(url, serviceKey || anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

/** Lazily-initialized Supabase client. Property access resolves the real
 *  client on first use, so a missing/malformed configuration throws a
 *  readable Error inside a route handler (returned as { error } JSON)
 *  instead of crashing the function at module load. */
export const sb = new Proxy({}, {
  get(_target, prop) {
    const real = getClient();
    const value = Reflect.get(real, prop, real);
    return typeof value === 'function' ? value.bind(real) : value;
  },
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
