import { createClient, SupabaseClient, User as SupabaseAuthUser } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';
import {
  FileRecord,
  LogEntry,
  StorageLocationOption,
  User,
  UserRole,
} from '../types';
import {
  getContinuousWeek,
  getMonthWeekRange,
  MAX_FILES_PER_WEEK,
  parseUniqueCode,
} from '../components/common/utils';
import {
  MISSING_BIN_MESSAGE,
  RECORD_STATUSES,
  RecordWorkflowStatus,
} from '../constants/recordStatus';

// ---------------------------------------------------------------------------
// Supabase client initialization (browser-safe, uses Vite env vars)
// ---------------------------------------------------------------------------
const SUPABASE_URL = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(
  SUPABASE_URL && /^https?:\/\//i.test(SUPABASE_URL) && SUPABASE_ANON_KEY
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

function getSupabase(): SupabaseClient {
  if (!supabase) {
    throw httpError(
      500,
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment variables and rebuild.'
    );
  }
  return supabase;
}

// ---------------------------------------------------------------------------
// Public error & request helpers
// ---------------------------------------------------------------------------
/**
 * Converts any thrown or returned error value into a human-readable string.
 * Guarantees "[object Object]" never reaches the UI.
 */
export function errorMessage(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.message || value.name;
  const record = value as { message?: unknown; error?: unknown };
  if (typeof record.message === 'string' && record.message) return record.message;
  if (typeof record.error === 'string' && record.error) return record.error;
  if (record.error && typeof record.error === 'object') return errorMessage(record.error);
  try {
    const text = JSON.stringify(value);
    if (text && text !== '{}' && text !== '[]' && text !== 'null') return text;
  } catch { /* not JSON-serializable */ }
  return typeof value === 'object' ? '' : String(value);
}

export const json = (method: string, body?: unknown): RequestInit => ({
  method,
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

// ---------------------------------------------------------------------------
// Internal helpers (browser-compatible ports of api/_lib/db.js & core.js)
// ---------------------------------------------------------------------------
const SESSION_TOKEN_KEY = 'arms_session_token';
const SESSION_DAYS = 30;
const DEFAULT_FOLDER_CAPACITY = 28;
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];

type HttpError = Error & { status?: number; code?: string };

function httpError(status: number, message: string): HttpError {
  const err = new Error(message) as HttpError;
  err.status = status;
  return err;
}

function nowStamp(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hashToken(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic 64-hex hash if crypto.subtle is unavailable (plain HTTP LAN)
  let h1 = 0xdeadbeef ^ value.length;
  let h2 = 0x41c6ce57 ^ value.length;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`.repeat(4);
}

function readStoredToken(): string | null {
  try {
    return window.localStorage.getItem(SESSION_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(SESSION_TOKEN_KEY, token);
    else window.localStorage.removeItem(SESSION_TOKEN_KEY);
  } catch {
    // storage unavailable
  }
}

async function run<T = any>(query: PromiseLike<{ data: any; error: any }>): Promise<T> {
  const { data, error } = await query;
  if (error) {
    const err = new Error(error.message || error.details || 'Database operation failed') as HttpError;
    err.code = error.code;
    throw err;
  }
  return data as T;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== 'string') return (value as T) ?? fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function parseTs(value: unknown): Date {
  const text = String(value ?? '');
  if (!text) return new Date(0);
  return new Date(text.includes(' ') && !text.includes('T') ? `${text.replace(' ', 'T')}Z` : text);
}

function parseBody(options: RequestInit): Record<string, any> {
  if (!options.body) return {};
  if (typeof options.body === 'string') {
    try {
      return JSON.parse(options.body);
    } catch {
      return {};
    }
  }
  return {};
}

// ---------------------------------------------------------------------------
// Week & BIN geometry helpers
// ---------------------------------------------------------------------------
function continuousToMonthWeek(continuousWeek: number, year: number, month: number): number {
  const { startWeek, weeksInMonth } = getMonthWeekRange(year, month);
  return Math.min(weeksInMonth, Math.max(1, continuousWeek - startWeek + 1));
}

function getMonthCapacity(year: number, month: number): number {
  return getMonthWeekRange(year, month).weeksInMonth * MAX_FILES_PER_WEEK;
}

const getTrackPrefix = (trackType?: string) => (trackType === 'Outbound' ? 'OUT' : 'INB');

function formatBinCodeInternal(trackType: string, year: number, month: number, week: number): string {
  const prefix = getTrackPrefix(trackType);
  const yearStr = String(year).slice(-2);
  const monthStr = String(month).padStart(2, '0');
  return `${prefix}${yearStr}${monthStr}W${week}`;
}

function formatSlotLabelInternal(
  location: { track_type?: string } | null | undefined,
  year: number | null | undefined,
  month: number | null | undefined,
  week: number | null | undefined,
  sequence: number | null | undefined
): string {
  if (!location || !year || !month || !week) return 'Unassigned BIN';
  const binCode = formatBinCodeInternal(location.track_type || 'Inbound', year, month, week);
  return `${binCode} -> Slot ${String(sequence || 1).padStart(3, '0')}`;
}

function monthLabel(year: number, month: number): string {
  return new Date(Number(year), Number(month) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

function monthForWeek(week: number): number {
  for (let month = 12; month >= 1; month--) {
    if (week >= START_WEEK_PER_MONTH[month - 1]) return month;
  }
  return 1;
}

function parseEntryDate(value: unknown): Date {
  const iso = String(value || '').trim();
  if (!iso) return new Date();
  const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (slash) return new Date(Number(slash[3]), Number(slash[1]) - 1, Number(slash[2]));
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function weekTrackForDate(value: unknown): { year: number; month: number; week: number } {
  const date = parseEntryDate(value);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  return { year, month, week: getContinuousWeek(date, year, month) };
}

function logCodeParts(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const week = getContinuousWeek(date, year, month);
  const prefix = `${String(year % 100).padStart(2, '0')}${String(week).padStart(2, '0')}`;
  return { year, month, week, prefix };
}

async function nextLogUniqueCode(entryDate?: unknown): Promise<string> {
  const sb = getSupabase();
  const dateObj = entryDate ? parseEntryDate(entryDate) : new Date();
  const { year, week, prefix } = logCodeParts(dateObj);
  try {
    const code = await run<string | null>(
      sb.rpc('next_log_unique_code', { p_year: year, p_week: week, p_prefix: prefix })
    );
    if (typeof code === 'string' && code.trim()) return code.trim();
  } catch {
    // Fall back to direct table counter if RPC is absent or restricted
  }
  const [logRows, recRows] = await Promise.all([
    run<any[]>(sb.from('log_entries').select('unique_code').like('unique_code', `${prefix}%`)),
    run<any[]>(sb.from('records').select('arms_ref').like('arms_ref', `${prefix}%`)),
  ]);
  let maxSeries = 0;
  for (const r of logRows || []) {
    if (String(r.unique_code).length === 9) maxSeries = Math.max(maxSeries, Number(String(r.unique_code).slice(4, 9)) || 0);
  }
  for (const r of recRows || []) {
    if (String(r.arms_ref).length === 9) maxSeries = Math.max(maxSeries, Number(String(r.arms_ref).slice(4, 9)) || 0);
  }
  const existingCounter = await run<any>(
    sb.from('unique_code_counters').select('counter').eq('code_year', year).eq('code_week', week).maybeSingle()
  );
  const next = Math.max(maxSeries, Number(existingCounter?.counter) || 0) + 1;
  if (next > 99999) throw httpError(400, 'This year-week has reached the 99999 log-entry code limit.');
  await run(sb.from('unique_code_counters').upsert({ code_year: year, code_week: week, counter: next }, { onConflict: 'code_year,code_week' }));
  await run(sb.from('log_code_counters').upsert({ code_year: year, code_week: week, counter: next }, { onConflict: 'code_year,code_week' }));
  return `${prefix}${String(next).padStart(5, '0')}`;
}

// ---------------------------------------------------------------------------
// Record status workflow helpers
// ---------------------------------------------------------------------------
const STATUS_TRANSITIONS: Record<RecordWorkflowStatus, RecordWorkflowStatus[]> = {
  pending_posting: ['pending_archive', 'archived'],
  pending_archive: ['archived'],
  archived: ['borrowed'],
  borrowed: ['archived'],
};

const BIN_UNSET_VALUES = new Set([
  '', 'none', 'null', 'undefined', 'unassigned', 'n/a', 'na', '-',
  'select bin', 'select a bin', 'assign bin', 'assign bin later', 'assign bin later (optional)',
]);

function normalizeBinId(value: unknown): string | null {
  const text = String(value ?? '').trim();
  if (!text || BIN_UNSET_VALUES.has(text.toLowerCase())) return null;
  return text;
}

const LEGACY_UNVALIDATED_STATUSES = new Set(['available', 'pre-print', 'pending']);

function normalizeStatus(status: unknown): RecordWorkflowStatus {
  const text = String(status ?? '').trim().toLowerCase() as RecordWorkflowStatus;
  if (RECORD_STATUSES.includes(text)) return text;
  if (LEGACY_UNVALIDATED_STATUSES.has(text)) return 'pending_posting';
  return 'pending_posting';
}

function normalizeLegacyRecordStatus(status: unknown): 'Available' | 'Borrowed' | 'Pending' {
  const text = String(status ?? '').trim();
  if (text === 'Available' || text === 'Borrowed' || text === 'Pending') return text;
  return 'Available';
}

function legacyStatusToRecordStatus(row: Record<string, any>): RecordWorkflowStatus {
  if (row.record_status && RECORD_STATUSES.includes(row.record_status)) return row.record_status;
  if ((row.physical_status || row.status) === 'Borrowed') return 'borrowed';
  const legacy = String(row.archive_status || row.status || '').trim().toLowerCase();
  if (legacy === 'archived') return 'archived';
  if (legacy === 'posted') return 'pending_archive';
  return 'pending_posting';
}

function assertRecordStatusTransition(fromStatus: RecordWorkflowStatus, toStatus: RecordWorkflowStatus, binAssigned: boolean): void {
  const from = RECORD_STATUSES.includes(fromStatus) ? fromStatus : legacyStatusToRecordStatus({ status: fromStatus });
  if (!RECORD_STATUSES.includes(toStatus)) throw httpError(400, `Invalid record status: ${toStatus}`);
  if (from === toStatus) return;
  const allowed = STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(toStatus)) throw httpError(400, `Invalid status transition: ${from} -> ${toStatus}`);
  if (toStatus === 'archived' && !binAssigned) throw httpError(400, MISSING_BIN_MESSAGE);
}

let recordStatusSupported: boolean | null = null;
async function supportsRecordStatus(): Promise<boolean> {
  if (recordStatusSupported !== null) return recordStatusSupported;
  try {
    const sb = getSupabase();
    const { error } = await sb.from('records').select('record_status').limit(1);
    recordStatusSupported = !error;
  } catch {
    recordStatusSupported = false;
  }
  return recordStatusSupported;
}

// ---------------------------------------------------------------------------
// Auth & session helpers (supports Supabase Auth + ARMS users/sessions table)
// ---------------------------------------------------------------------------
interface AuthContext {
  user: User;
  sessionId: string | null;
  expiresAt?: string;
  hasDbUser: boolean;
}

const VALID_ROLES: UserRole[] = ['management', 'custodian', 'encoder', 'admin'];

function normalizeRole(value: unknown): UserRole {
  const lower = String(value || '').trim().toLowerCase() as UserRole;
  return VALID_ROLES.includes(lower) ? lower : 'admin';
}

function userView(user: Record<string, any>): User {
  return {
    id: user.id,
    name: user.full_name,
    email: user.email,
    role: normalizeRole(user.role),
    roleTitle: user.role_title || 'Administrator',
    department: user.department || '',
    status: user.status || 'active',
  };
}

function authUserToUser(authUser: SupabaseAuthUser): User {
  const meta = (authUser.user_metadata || {}) as Record<string, any>;
  const appMeta = (authUser.app_metadata || {}) as Record<string, any>;
  const email = authUser.email || '';
  const fallbackName = email ? email.split('@')[0] : 'ARMS User';
  return {
    id: authUser.id,
    name: String(meta.full_name || meta.name || fallbackName),
    email,
    role: normalizeRole(meta.role || appMeta.role || 'admin'),
    roleTitle: String(meta.role_title || meta.roleTitle || 'Administrator'),
    department: String(meta.department || 'Archive Management'),
    status: 'active',
  };
}

const orQuote = (value: string) => `"${String(value).replace(/"/g, '""')}"`;

async function findDbUserByIdentifier(identifier: string): Promise<Record<string, any> | null> {
  const sb = getSupabase();
  const clean = identifier.trim().toLowerCase();
  if (!clean) return null;
  const { data, error } = await sb
    .from('users')
    .select('*')
    .or(`username.eq.${orQuote(clean)},email.eq.${orQuote(clean)}`)
    .maybeSingle();
  if (error) return null;
  return data;
}

async function resolveProfileForSupabaseAuthUser(authUser: SupabaseAuthUser): Promise<{ user: User; hasDbUser: boolean }> {
  const sb = getSupabase();
  const email = (authUser.email || '').trim().toLowerCase();
  let dbUser: Record<string, any> | null = null;

  const byId = await sb.from('users').select('*').eq('id', authUser.id).maybeSingle();
  if (!byId.error && byId.data) {
    dbUser = byId.data;
  } else if (email) {
    const byEmail = await sb.from('users').select('*').eq('email', email).maybeSingle();
    if (!byEmail.error && byEmail.data) dbUser = byEmail.data;
  }

  if (dbUser) {
    return { user: userView(dbUser), hasDbUser: true };
  }

  // Ensure a matching profile exists in public.users so FK references (log_entries.created_by, etc.) succeed
  const mapped = authUserToUser(authUser);
  const username = email || `user-${authUser.id.slice(0, 8)}`;
  const { error: insertErr } = await sb.from('users').insert({
    id: mapped.id,
    username,
    email: email || `${username}@local`,
    full_name: mapped.name,
    password_hash: '!supabase-auth!',
    role: mapped.role,
    status: 'active',
    role_title: mapped.roleTitle,
    department: mapped.department || '',
  });
  return { user: mapped, hasDbUser: !insertErr };
}

async function createDbSession(userId: string): Promise<{ sessionId: string; token: string; expires: string }> {
  const sb = getSupabase();
  const token = randomToken();
  const sessionId = uuid();
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  const tokenHash = await hashToken(token);
  await run(
    sb.from('sessions').insert({
      id: sessionId,
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expires,
      last_seen_at: nowStamp(),
    })
  );
  writeStoredToken(token);
  return { sessionId, token, expires };
}

async function getSessionAuth(): Promise<AuthContext> {
  const sb = getSupabase();

  // 1. Check active Supabase Auth session first
  const { data: authData } = await sb.auth.getSession();
  if (authData?.session?.user) {
    const { user, hasDbUser } = await resolveProfileForSupabaseAuthUser(authData.session.user);
    if (!['active', 'approved'].includes(user.status || 'active')) {
      await sb.auth.signOut().catch(() => {});
      throw httpError(401, 'Account is inactive');
    }
    let sessionId: string | null = null;
    const localToken = readStoredToken();
    if (localToken) {
      const tokenHash = await hashToken(localToken);
      const existing = await sb.from('sessions').select('id, expires_at').eq('token_hash', tokenHash).maybeSingle();
      if (!existing.error && existing.data) {
        sessionId = existing.data.id;
      }
    }
    if (!sessionId && hasDbUser) {
      try {
        const created = await createDbSession(user.id);
        sessionId = created.sessionId;
      } catch {
        // Presence session creation is best-effort for Supabase Auth users
      }
    }
    return { user, sessionId, hasDbUser };
  }

  // 2. Fallback to ARMS sessions table (for seeded/local users authenticated via public.users)
  const token = readStoredToken();
  if (!token) throw httpError(401, 'Authentication required');
  const tokenHash = await hashToken(token);
  const row = await run<any>(
    sb.from('sessions').select('*, users(*)').eq('token_hash', tokenHash).maybeSingle()
  );
  if (!row || !row.users || new Date(row.expires_at) <= new Date()) {
    if (row?.id) {
      await sb.from('sessions').delete().eq('id', row.id);
    }
    writeStoredToken(null);
    throw httpError(401, 'Session expired');
  }
  return {
    user: userView(row.users),
    sessionId: row.id,
    expiresAt: row.expires_at,
    hasDbUser: true,
  };
}

function requireManagement(user: User): void {
  if (!['management', 'admin'].includes(user.role)) {
    throw httpError(403, 'Management role required');
  }
}

function addActivity(
  user: User,
  type: string,
  title: string,
  description: string,
  armsRef: string | null = null,
  badge: string | null = null,
  hasDbUser = true
): void {
  const sb = getSupabase();
  Promise.resolve(
    sb.from('activity_logs').insert({
      id: uuid(),
      type,
      title,
      description,
      arms_ref: armsRef,
      user_name: user.name,
      user_email: user.email,
      user_id: hasDbUser ? user.id : null,
      status_badge: badge,
    })
  )
    .then(({ error }) => {
      if (error) console.error('[activity-log] insert failed:', error.message);
    })
    .catch((err: unknown) => {
      console.error('[activity-log] insert failed:', errorMessage(err));
    });
}

// ---------------------------------------------------------------------------
// Data mappers (identical shapes to api/_lib/core.js)
// ---------------------------------------------------------------------------
const blankBatchRow = () => ({ batchCode: '', mfgDate: '', sap: '', plCoi: '', sledExp: '' });
const blankBreakdown = () => ({ bagsPerPallet: '', palletsUsed: '', weightPerBag: '', totalQuantity: '' });
const blankBreakdownBox = () => ({ bagsPerPallet: '', palletsUsed: '', qtyPerBag: '', breakdownQty: '' });
const blankLineItem = () => ({
  materialNumber: '', description: '', batch: '', qty: '', uom: '',
  palletBag: '', sled: '', sscc: '', loc: '', pckr: '', chkr: '', stockCondition: '', remarks: '',
});

const OUTBOUND_LINE_ROWS = 44;

function normalizeOutboundLineItems(raw: unknown) {
  return Array.from({ length: OUTBOUND_LINE_ROWS }, (_, index) => {
    const row = Array.isArray(raw) ? raw[index] || {} : {};
    const out: Record<string, string> = blankLineItem();
    for (const key of Object.keys(out)) out[key] = String(row[key] ?? '').trim().slice(0, 200);
    return out;
  });
}

function normalizeOutboundChecklists(raw: unknown) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const group = (values: unknown, allowed: string[]) => {
    const out: Record<string, string> = {};
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      for (const [key, value] of Object.entries(values)) {
        out[key] = allowed.includes(String(value)) ? String(value) : '';
      }
    }
    return out;
  };
  return {
    vanBefore: group(src.vanBefore, ['Y', 'N']),
    palletTruck: group(src.palletTruck, ['Y', 'N']),
    material: group(src.material, ['OK', 'NOT OK']),
    vanAfter: group(src.vanAfter, ['Y', 'N']),
  };
}

function mapLogEntry(row: Record<string, any>): LogEntry {
  const batches = parseJson<Record<string, any>>(row.batch_details, { left: [], right: [] });
  const breakdown = parseJson<Record<string, any>>(row.breakdown_data, { left: {}, right: {} });
  const normalizeRows = (side: 'left' | 'right') =>
    Array.from({ length: 3 }, (_, index) => ({
      ...blankBatchRow(),
      ...(Array.isArray(batches?.[side]) ? batches[side][index] : {}),
    }));
  const normalizeBreakdown = (side: 'left' | 'right') => {
    const raw = breakdown?.[side] || {};
    const base = { ...blankBreakdown(), ...raw };
    const rawBoxes =
      Array.isArray(raw.boxes) && raw.boxes.length
        ? raw.boxes
        : [{ bagsPerPallet: base.bagsPerPallet, palletsUsed: base.palletsUsed, qtyPerBag: base.weightPerBag, breakdownQty: base.totalQuantity }, {}];
    const boxes = Array.from({ length: 2 }, (_, index) => ({ ...blankBreakdownBox(), ...(rawBoxes[index] || {}) }));
    return { ...base, boxes, totalQty: base.totalQty || '' };
  };
  const meta = batches && typeof batches === 'object' && !Array.isArray(batches) ? (batches.meta || {}) : {};
  const outboundMeta = meta.outbound && typeof meta.outbound === 'object' && !Array.isArray(meta.outbound) ? meta.outbound : {};

  return {
    id: row.id,
    uniqueCode: row.unique_code,
    transactionType: row.transaction_type,
    materialNumber: row.material_number,
    locationId: row.storage_location_id || '',
    materialDescription: row.material_description,
    date: row.gr_date,
    po: row.po,
    drInvNumber: row.dr_inv_number,
    proNumber: row.pro_number,
    vamNumber: row.vam_number,
    plateNumber: row.plate_number,
    operator: row.operator,
    plant: meta.plant || '',
    vendorSiteNo: meta.vendorSiteNo || '',
    vamChecking: meta.vamChecking || '',
    trucking: meta.trucking || '',
    testWeight: meta.testWeight || '',
    materialDoc: meta.materialDoc || '',
    deliveryBy: meta.deliveryBy || '',
    postedBy: meta.postedBy || '',
    destination: row.destination || '',
    shippingLine: row.shipping_line || '',
    trucker: row.trucker || '',
    vanPlateNumber: row.van_plate_number || '',
    cyLocation: row.cy_location || '',
    vanType: row.van_type || 'WV',
    sealNumber: row.seal_number || '',
    foNumber: row.fo_number || '',
    activityType: row.activity_type || 'STRIPPING/UNLOADING',
    cargoType: row.cargo_type || '',
    checkedBy: row.checked_by || '',
    verifiedBy: row.verified_by || '',
    receivedBy: row.received_by || '',
    vanTruckBefore: row.van_truck_before || '',
    vanTruckAfter: row.van_truck_after || '',
    materialConditionCheck: row.material_condition_check || '',
    palletTruckCondition: row.pallet_truck_condition || '',
    correctiveAction: row.corrective_action || '',
    outboundTo: row.outbound_to || '',
    driver: row.driver || '',
    helper: row.helper || '',
    siNumber: row.si_number || '',
    outboundNumber: row.outbound_number || '',
    typeOfMovement: row.type_of_movement || 'OUTBOUND',
    startingTime: row.starting_time || '',
    timeFinished: row.time_finished || '',
    itemRows: parseJson<any[]>(row.item_rows, []),
    materialCondition: row.inspection_material_condition,
    truckCvCondition: row.inspection_truck_cv_condition,
    noInfestation: row.inspection_no_infestation,
    truckCvOdor: row.inspection_truck_cv_odor,
    truckCvSeal: row.inspection_truck_cv_seal,
    gateIn: row.delivery_truck_gate_in,
    unloadingStart: row.delivery_truck_unloading_start,
    unloadingEnd: row.delivery_truck_unloading_end,
    dwellMinutes: row.delivery_truck_dwell_minutes,
    batchDetails: { left: normalizeRows('left'), right: normalizeRows('right') },
    breakdown: { left: normalizeBreakdown('left'), right: normalizeBreakdown('right') },
    remarks: row.remarks || '',
    status: row.status || 'Pre-Print',
    recordStatus: row.record_status || undefined,
    statusUpdatedAt: row.status_updated_at || undefined,
    statusUpdatedBy: row.status_updated_by || undefined,
    createdBy: row.created_by_name || row.users?.full_name || '',
    createdAt: row.created_at,
    preparedBy: row.prepared_by || '',
    approvedBy: row.approved_by || '',
    loadingTimeS: row.loading_time_s || '',
    loadingTimeF: row.loading_time_f || '',
    truckerRep: row.trucker_rep || '',
    truckerRepDate: row.trucker_rep_date || '',
    truckerRepTime: row.trucker_rep_time || '',
    pickedBy: row.picked_by || '',
    countedCheckedBy: row.counted_checked_by || '',
    loadedBy: row.loaded_by || '',
    validatedBy: row.validated_by || '',
    lineItems: normalizeOutboundLineItems(outboundMeta.lineItems) as any,
    outboundChecklists: normalizeOutboundChecklists(outboundMeta.checklists) as any,
  };
}

const normalizeLogEntry = (row: Record<string, any>) =>
  mapLogEntry({ ...row, created_by_name: row.users?.full_name || '' });

const mapRequest = (r: Record<string, any>) => ({
  id: r.id,
  transactionSeries: r.transaction_series,
  armsRef: r.arms_ref,
  fileId: r.record_id || '',
  familyName: r.family_name,
  givenName: r.given_name,
  designation: r.designation,
  purpose: r.purpose,
  requestDate: r.request_date,
  status: r.status,
  approvedBy: r.approved_by,
  approvedDate: r.approved_date,
});

const mapNotification = (n: Record<string, any>) => ({
  id: n.id,
  title: n.title,
  message: n.message,
  transactionSeries: n.transaction_series || '',
  armsRef: n.arms_ref || '',
  status: n.status,
  isRead: Boolean(n.is_read),
  isStarred: Boolean(n.is_starred),
  createdAt: n.created_at,
  borrowRequestId: n.borrow_request_id,
  borrowerName: n.borrower_name,
  designation: n.designation,
  purpose: n.purpose,
});

const mapActivity = (a: Record<string, any>) => ({
  id: a.id,
  type: a.type,
  title: a.title,
  description: a.description,
  armsRef: a.arms_ref,
  user: a.user_name,
  timestamp: new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  statusBadge: a.status_badge,
  createdAt: a.created_at,
});

const sortLineItems = (items: any[] | undefined) =>
  [...(items || [])].sort(
    (a, b) =>
      (a.block_side || '').localeCompare(b.block_side || '') ||
      ((a.row_number ?? 0) - (b.row_number ?? 0)) ||
      (a.id || '').localeCompare(b.id || '')
  );

const recordSelect = '*, storage_locations(id,zone,shelf,folder,track_type), record_batches(*), borrow_requests(*)';

function recordView(row: Record<string, any>, archivedMap = new Map<string, LogEntry>()): FileRecord {
  return {
    id: row.id,
    armsRef: row.arms_ref,
    transactionType: row.transaction_type,
    materialDoc: row.material_doc,
    deliveryPo: row.delivery_po,
    grDate: row.gr_date,
    materialNumber: row.material_number,
    materialDescription: row.material_description || '',
    vendorSiteNumber: row.vendor_site_number,
    vamNumber: row.vam_number,
    freightOrder: row.freight_order,
    numPackages: row.num_packages,
    operator: row.operator,
    encoder: row.encoder,
    checker: row.checker,
    plateNumber: row.plate_number,
    location: {
      id: row.location_id || row.storage_location_id || '',
      zone: row.storage_locations?.zone || '',
      shelf: row.storage_locations?.shelf || '',
      folder: row.storage_locations?.folder || '',
      code: row.location_code || '',
      ...(row.storage_locations?.track_type ? { trackType: row.storage_locations.track_type } : {}),
    },
    archiveYear: row.archive_year,
    archiveMonth: row.archive_month,
    archiveWeek: row.archive_week,
    fileSequence: row.file_sequence,
    monthBinStatus: row.month_bin_status || 'Open',
    physicalStatus: row.physical_status || 'Stored',
    physicalStaffName: row.physical_staff_name || '',
    physicalBorrowedAt: row.physical_borrowed_at || '',
    physicalReturnedAt: row.physical_returned_at || '',
    physicalBorrowNotes: row.physical_borrow_notes || '',
    retentionDate: row.retention_date,
    retentionStatus: row.retention_status,
    remarks: row.remarks,
    lineItems: sortLineItems(row.record_batches).map((b: any) => ({
      id: b.id,
      batchCode: b.batch_code,
      prodDate: b.prod_date,
      expDate: b.exp_date,
      quantity: b.quantity,
      blockSide: b.block_side,
      rowNumber: b.row_number,
      sap: b.sap,
      plCoi: b.pl_coi,
    })),
    archivedLogEntry: archivedMap.get(row.arms_ref),
    borrowInfo: (() => {
      const candidates = (row.borrow_requests || []).filter(
        (r: any) => r.status === 'Approved' || r.status === 'Returned'
      );
      const request = candidates.sort((a: any, b: any) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
      return request
        ? {
            borrowerName: `${request.given_name} ${request.family_name}`,
            familyName: request.family_name,
            givenName: request.given_name,
            designation: request.designation,
            purpose: request.purpose,
            requestDate: request.request_date,
            approvedDate: request.approved_date || undefined,
            transactionSeries: request.transaction_series,
            approvedBy: request.approved_by || undefined,
          }
        : undefined;
    })(),
    status: row.status,
    custodian: row.custodian,
    assignedCustodian: row.assigned_custodian,
    archiveStatus: row.archive_status || '',
    recordStatus: row.record_status || undefined,
    statusUpdatedAt: row.status_updated_at || undefined,
    statusUpdatedBy: row.status_updated_by || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function hydrateRecords(rows: Record<string, any>[]): Promise<FileRecord[]> {
  const sb = getSupabase();
  const validRows = (rows || []).filter(Boolean);
  const refs = [...new Set(validRows.map(r => r.arms_ref).filter(Boolean))];
  const archivedMap = new Map<string, LogEntry>();
  if (refs.length) {
    const archived = await run<any[]>(
      sb.from('log_entries').select('*, users(full_name)').in('unique_code', refs).eq('status', 'Archived')
    );
    for (const entry of archived || []) {
      if (!archivedMap.has(entry.unique_code)) {
        archivedMap.set(entry.unique_code, normalizeLogEntry(entry));
      }
    }
  }
  return validRows.map(row => recordView(row, archivedMap));
}

// ---------------------------------------------------------------------------
// Storage locations, BIN auto-routing & slot allocation
// ---------------------------------------------------------------------------
async function upsertLocation(
  location: { zone?: string; shelf?: string; folder?: string; track_type?: string },
  capacity = DEFAULT_FOLDER_CAPACITY,
  updateCapacity = false
): Promise<string> {
  const sb = getSupabase();
  const zone = String(location?.zone || '').trim();
  const shelf = String(location?.shelf || '').trim();
  const folder = String(location?.folder || '').trim();
  const track_type = String(location?.track_type || 'Inbound').trim();
  if (!zone || !shelf || !folder) throw httpError(400, 'Zone, shelf, and folder are required');
  if (!['Inbound', 'Outbound'].includes(track_type)) throw httpError(400, 'track_type must be Inbound or Outbound');
  const existing = await run<any>(
    sb.from('storage_locations').select('id').eq('zone', zone).eq('shelf', shelf).eq('folder', folder).maybeSingle()
  );
  if (existing) {
    if (updateCapacity) {
      await run(sb.from('storage_locations').update({ max_capacity: Math.max(1, Number(capacity) || 1) }).eq('id', existing.id));
    }
    return existing.id;
  }
  const id = uuid();
  await run(
    sb.from('storage_locations').insert({
      id,
      zone,
      shelf,
      folder,
      max_capacity: Math.max(1, Number(capacity) || DEFAULT_FOLDER_CAPACITY),
      track_type,
    })
  );
  return id;
}

async function resolveBinFromUniqueCode(
  uniqueCode: string,
  transactionType: string
): Promise<{ bin: any | null; binId: string | null; slot: { year: number; month: number; week: number; sequence: number } | null }> {
  const sb = getSupabase();
  const parsed = parseUniqueCode(uniqueCode);
  if (!parsed) return { bin: null, binId: null, slot: null };
  const trackType = transactionType === 'Outbound' ? 'Outbound' : 'Inbound';
  const { year, week, sequence } = parsed;
  const month = parsed.month ?? monthForWeek(week);
  const { startWeek, endWeek } = getMonthWeekRange(year, month);
  const binCode = `${getTrackPrefix(trackType)}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
  const slot = { year, month, week, sequence };

  const candidates = await run<any[]>(
    sb.from('storage_locations').select('*').eq('track_type', trackType).eq('folder', binCode).order('shelf')
  );
  let bin = candidates?.[0] || null;
  if (!bin) {
    const zone = trackType === 'Outbound' ? 'Zone B' : 'Zone A';
    const shelfPrefix = trackType === 'Outbound' ? 'Outbound Shelf' : 'Inbound Shelf';
    const id = await upsertLocation(
      { zone, shelf: `${shelfPrefix} ${String(month).padStart(2, '0')}`, folder: binCode, track_type: trackType },
      MAX_FILES_PER_WEEK
    );
    bin = await run<any>(sb.from('storage_locations').select('*').eq('id', id).maybeSingle());
  }
  if (!bin) return { bin: null, binId: null, slot: null };
  return { bin, binId: bin.id, slot };
}

async function listStorageLocations(
  yearInput?: string | number | null,
  monthInput?: string | number | null,
  trackType?: string | null
): Promise<StorageLocationOption[]> {
  const sb = getSupabase();
  const now = new Date();
  const year = Number(yearInput) || now.getFullYear();
  const month = Number(monthInput) || now.getMonth() + 1;

  let query = sb.from('storage_locations').select('*');
  if (trackType) query = query.eq('track_type', trackType);
  const [locations, archives, recs] = await Promise.all([
    run<any[]>(query.order('track_type').order('zone').order('shelf').order('folder')),
    run<any[]>(sb.from('month_bin_archives').select('location_id,status,file_count').eq('archive_year', year).eq('archive_month', month)),
    run<any[]>(sb.from('records').select('location_id,archive_week').eq('archive_year', year).eq('archive_month', month)),
  ]);

  const archiveMap = new Map((archives || []).map(a => [a.location_id, a]));
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const counts = new Map<string, { month: number; weekCounts: Record<number, number> }>();
  for (const r of recs || []) {
    if (!r.location_id) continue;
    const entry = counts.get(r.location_id) || { month: 0, weekCounts: {} };
    entry.month += 1;
    if (Number.isInteger(r.archive_week) && r.archive_week >= 1 && r.archive_week <= weeksInMonth) {
      entry.weekCounts[r.archive_week] = (entry.weekCounts[r.archive_week] || 0) + 1;
    }
    counts.set(r.location_id, entry);
  }

  const weekOptions = Array.from({ length: endWeek - startWeek + 1 }, (_, i) => startWeek + i).map(w => ({
    value: w,
    label: `W${String(w).padStart(2, '0')}`,
  }));
  const maxFilesThisMonth = getMonthCapacity(year, month);

  return (locations || []).map(location => {
    const monthCount = counts.get(location.id)?.month || 0;
    const archive = archiveMap.get(location.id);
    const isArchived =
      monthCount >= maxFilesThisMonth ||
      (archive?.status === 'Archived' && Number(archive.file_count || 0) >= maxFilesThisMonth);
    return {
      id: location.id,
      zone: location.zone,
      shelf: location.shelf,
      folder: location.folder,
      track_type: (location.track_type || 'Inbound') as 'Inbound' | 'Outbound',
      max_capacity: location.max_capacity,
      year,
      month,
      monthCount,
      monthStatus: isArchived ? 'Archived' : 'Open',
      available: !isArchived,
      weekOptions,
      weekCounts: counts.get(location.id)?.weekCounts || {},
      maxFilesPerWeek: MAX_FILES_PER_WEEK,
      maxFilesPerMonth: maxFilesThisMonth,
      maxFilesPerYear: MAX_FILES_PER_WEEK * 52,
      startWeek,
      endWeek,
      binCode: formatBinCodeInternal(location.track_type || 'Inbound', year, month, startWeek).replace(
        /W\d+$/,
        `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`
      ),
    } as StorageLocationOption;
  });
}

async function allocateMonthSlot(
  locationId: string,
  excludeId = '',
  options: { year?: number; month?: number; week?: number; sequence?: number | null } = {}
): Promise<{ year: number; month: number; week: number; sequence: number }> {
  const sb = getSupabase();
  if (!locationId) throw httpError(400, 'Select a BIN before archiving this file');
  const location = await run<any>(sb.from('storage_locations').select('id, track_type, folder').eq('id', locationId).maybeSingle());
  if (!location) throw httpError(400, 'Selected BIN no longer exists');

  const now = new Date();
  const year = options.year ? Number(options.year) : now.getFullYear();
  const month = options.month ? Number(options.month) : now.getMonth() + 1;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw httpError(400, 'Invalid archive year');
  if (!Number.isInteger(month) || month < 1 || month > 12) throw httpError(400, 'Invalid archive month');

  const rows = await run<any[]>(
    sb
      .from('records')
      .select('id,archive_week,file_sequence,physical_status,arms_ref')
      .eq('location_id', locationId)
      .eq('archive_year', year)
      .eq('archive_month', month)
      .neq('id', excludeId)
  );
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const archiveRow = await run<any>(
    sb
      .from('month_bin_archives')
      .select('status,file_count')
      .eq('location_id', locationId)
      .eq('archive_year', year)
      .eq('archive_month', month)
      .maybeSingle()
  );
  const maxFilesThisMonth = getMonthCapacity(year, month);
  const sealedByArchiveRow = archiveRow?.status === 'Archived' && Number(archiveRow.file_count || 0) >= maxFilesThisMonth;
  if ((rows || []).length >= maxFilesThisMonth || sealedByArchiveRow) {
    const binCode = formatBinCodeInternal(location.track_type || 'Inbound', year, month, startWeek).replace(
      /W\d+$/,
      `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`
    );
    throw httpError(400, `${binCode} is Archived (${maxFilesThisMonth} / ${maxFilesThisMonth} files) and sealed against new insertions.`);
  }

  let folderStartWeek = startWeek;
  const folderMatch = String(location.folder || '').match(/W(\d+)/i);
  if (folderMatch) folderStartWeek = Number(folderMatch[1]) || startWeek;

  const hasWeek = options.week !== undefined && options.week !== null && (options.week as any) !== '';
  if (hasWeek) {
    const rawWeek = Number(options.week);
    if (!Number.isInteger(rawWeek)) throw httpError(400, 'Invalid week number');
    const monthWeek =
      rawWeek >= 5
        ? Math.min(weeksInMonth || 4, Math.max(1, rawWeek - folderStartWeek + 1))
        : Math.min(weeksInMonth || 4, Math.max(1, rawWeek));
    if (monthWeek < 1 || monthWeek > (weeksInMonth || 4)) {
      throw httpError(400, `Week folder must be between Week 1 and Week ${weeksInMonth || 4} for ${monthLabel(year, month)}`);
    }
    const weekRows = (rows || []).filter(row => Number(row.archive_week) === monthWeek);
    if (weekRows.length >= MAX_FILES_PER_WEEK) {
      const displayWeek = folderStartWeek + monthWeek - 1;
      const binCode = formatBinCodeInternal(location.track_type || 'Inbound', year, month, displayWeek);
      throw httpError(400, `${binCode} is full (${MAX_FILES_PER_WEEK} / ${MAX_FILES_PER_WEEK} files). Maximum ${MAX_FILES_PER_WEEK} files allowed per Week folder.`);
    }
    const used = new Set(weekRows.map(row => row.file_sequence));
    const hasSeq = options.sequence !== undefined && options.sequence !== null && (options.sequence as any) !== '';
    if (hasSeq) {
      const sequence = Number(options.sequence);
      if (!Number.isInteger(sequence) || sequence < 1 || sequence > MAX_FILES_PER_WEEK) {
        throw httpError(400, `File slot must be between 1 and ${MAX_FILES_PER_WEEK}`);
      }
      if (used.has(sequence)) {
        const occupant = weekRows.find(row => row.file_sequence === sequence);
        const displayWeek = folderStartWeek + monthWeek - 1;
        throw httpError(
          400,
          occupant?.physical_status === 'Borrowed'
            ? `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCodeInternal(location.track_type || 'Inbound', year, month, displayWeek)} is locked by borrowed file ${occupant.arms_ref} and cannot be overwritten.`
            : `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCodeInternal(location.track_type || 'Inbound', year, month, displayWeek)} is already occupied by ${occupant?.arms_ref || 'another file'}.`
        );
      }
      return { year, month, week: monthWeek, sequence };
    }
    for (let sequence = 1; sequence <= MAX_FILES_PER_WEEK; sequence++) {
      if (!used.has(sequence)) return { year, month, week: monthWeek, sequence };
    }
    throw httpError(400, `Week ${monthWeek} in ${monthLabel(year, month)} is full (${MAX_FILES_PER_WEEK} / ${MAX_FILES_PER_WEEK} files).`);
  }

  for (let monthWeek = 1; monthWeek <= (weeksInMonth || 4); monthWeek++) {
    const weekRows = (rows || []).filter(row => Number(row.archive_week) === monthWeek);
    if (weekRows.length >= MAX_FILES_PER_WEEK) continue;
    const used = new Set(weekRows.map(row => row.file_sequence));
    for (let sequence = 1; sequence <= MAX_FILES_PER_WEEK; sequence++) {
      if (!used.has(sequence)) return { year, month, week: monthWeek, sequence };
    }
  }
  throw httpError(400, `All weeks in ${monthLabel(year, month)} BIN are full (${maxFilesThisMonth} / ${maxFilesThisMonth} files).`);
}

async function refreshMonthBinStatus(
  locationId: string | null | undefined,
  year: number | null | undefined,
  month: number | null | undefined,
  user: User | null = null,
  hasDbUser = true
): Promise<void> {
  const sb = getSupabase();
  if (!locationId || !year || !month) return;
  const rows = await run<any[]>(
    sb.from('records').select('archive_week').eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month)
  );
  const weekCounts = new Map<number, number>();
  for (const r of rows || []) weekCounts.set(r.archive_week, (weekCounts.get(r.archive_week) || 0) + 1);
  const total = (rows || []).length;
  const { weeksInMonth, startWeek, endWeek } = getMonthWeekRange(year, month);
  const maxFilesThisMonth = getMonthCapacity(year, month);
  const allWeeksFull =
    weeksInMonth > 0 &&
    Array.from({ length: weeksInMonth }, (_, i) => i + 1).every(w => (weekCounts.get(w) || 0) >= MAX_FILES_PER_WEEK);
  const isArchived = (maxFilesThisMonth > 0 && total >= maxFilesThisMonth) || allWeeksFull;
  const nextStatus = isArchived ? 'Archived' : 'Open';
  const prev = await run<any>(
    sb
      .from('month_bin_archives')
      .select('status,archived_at')
      .eq('location_id', locationId)
      .eq('archive_year', year)
      .eq('archive_month', month)
      .maybeSingle()
  );
  await run(
    sb.from('records').update({ month_bin_status: nextStatus }).eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month)
  );
  await run(
    sb.from('month_bin_archives').upsert(
      {
        location_id: locationId,
        archive_year: year,
        archive_month: month,
        status: nextStatus,
        file_count: total,
        archived_at: isArchived ? prev?.archived_at || nowStamp() : null,
      },
      { onConflict: 'location_id,archive_year,archive_month' }
    )
  );
  if (isArchived && prev?.status !== 'Archived' && user) {
    const loc = await run<any>(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', locationId).maybeSingle());
    const binCode = formatBinCodeInternal(loc?.track_type || 'Inbound', year, month, startWeek).replace(
      /W\d+$/,
      `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`
    );
    addActivity(
      user,
      'log_entry',
      'Month BIN Auto-Archived',
      `${binCode} reached ${maxFilesThisMonth}/${maxFilesThisMonth} files and was automatically marked Archived.`,
      null,
      'Archived',
      hasDbUser
    );
  }
}

async function generateArmsRef(transactionType: string): Promise<string> {
  const sb = getSupabase();
  const categories: [RegExp, string, string][] = [
    [/IFT/i, 'IB', 'IFT'],
    [/local.*(delivery|resupply)/i, 'IB', 'LOC'],
    [/outbound|dispatch/i, 'OB', 'DIS'],
    [/scrap/i, 'SC', 'SCR'],
    [/inventory|cycle/i, 'INV', 'CYC'],
  ];
  const category = categories.find(([pattern]) => pattern.test(String(transactionType)));
  const prefix = category ? category[1] : 'OT';
  const code = category ? category[2] : 'OTH';
  const year = new Date().getFullYear();
  const start = `${prefix}${year}-${code}`;
  const existing = await run<any>(
    sb.from('records').select('arms_ref').like('arms_ref', `${start}%`).order('arms_ref', { ascending: false }).limit(1).maybeSingle()
  );
  const next = existing ? (Number(String(existing.arms_ref).slice(start.length)) || 0) + 1 : 1;
  return `${start}${String(next).padStart(3, '0')}`;
}

async function saveRecord(input: Record<string, any>, user: User, id = uuid(), hasDbUser = true): Promise<string> {
  const sb = getSupabase();
  if (!['Inbound', 'Outbound'].includes(input.transactionType)) {
    throw httpError(400, 'Transaction must be Inbound or Outbound');
  }
  const armsRef = input.armsRef || (await generateArmsRef(input.transactionType));
  const prior = await run<any>(sb.from('records').select('*').eq('id', id).maybeSingle());

  const requestedBin = input.locationId === undefined ? undefined : normalizeBinId(input.locationId);
  let locationId =
    requestedBin !== undefined
      ? requestedBin || ''
      : prior?.location_id && !input.location?.zone
        ? prior.location_id
        : input.location?.zone && input.location?.shelf && input.location?.folder
          ? await upsertLocation(input.location, input.folderCapacity || DEFAULT_FOLDER_CAPACITY)
          : '';
  let location: any = null;
  if (locationId) {
    location = await run<any>(sb.from('storage_locations').select('*').eq('id', locationId).maybeSingle());
    if (!location) locationId = '';
  }

  const reqYear = input.archiveYear !== undefined && input.archiveYear !== '' ? Number(input.archiveYear) : undefined;
  const reqMonth = input.archiveMonth !== undefined && input.archiveMonth !== '' ? Number(input.archiveMonth) : undefined;
  const reqWeek = input.archiveWeek !== undefined && input.archiveWeek !== '' ? Number(input.archiveWeek) : undefined;
  const reqSeq = input.fileSequence !== undefined && input.fileSequence !== '' ? Number(input.fileSequence) : undefined;

  if (prior?.physical_status === 'Borrowed') {
    const slotChanged =
      prior.location_id !== locationId ||
      (reqYear !== undefined && reqYear !== prior.archive_year) ||
      (reqMonth !== undefined && reqMonth !== prior.archive_month) ||
      (reqWeek !== undefined && reqWeek !== prior.archive_week) ||
      (reqSeq !== undefined && reqSeq !== prior.file_sequence);
    if (slotChanged) throw httpError(400, 'A borrowed file must be returned before its BIN or slot can be changed');
  }

  const sameSlot =
    locationId &&
    prior &&
    prior.location_id === locationId &&
    prior.archive_year &&
    prior.archive_month &&
    prior.archive_week &&
    prior.file_sequence &&
    (reqYear === undefined || reqYear === prior.archive_year) &&
    (reqMonth === undefined || reqMonth === prior.archive_month) &&
    (reqWeek === undefined || reqWeek === prior.archive_week) &&
    (reqSeq === undefined || reqSeq === prior.file_sequence);

  const slot = !locationId
    ? { year: null, month: null, week: null, sequence: null }
    : sameSlot
      ? { year: prior.archive_year, month: prior.archive_month, week: prior.archive_week, sequence: prior.file_sequence }
      : await allocateMonthSlot(locationId, id, { year: reqYear, month: reqMonth, week: reqWeek, sequence: reqSeq });

  const locationCode = location ? `${location.zone}-${location.shelf}-${location.folder}` : '';
  const priorStage = prior ? legacyStatusToRecordStatus(prior) : null;
  const settledStage = priorStage === 'borrowed' || priorStage === 'archived' ? priorStage : null;
  const recordStatus: RecordWorkflowStatus = settledStage || (locationId ? 'archived' : 'pending_archive');
  const workflowColumns = (await supportsRecordStatus())
    ? { record_status: recordStatus, status_updated_by: user.name }
    : {};

  const payload = {
    arms_ref: armsRef,
    transaction_type: input.transactionType,
    material_doc: input.materialDoc || '',
    delivery_po: input.deliveryPo || '',
    gr_date: input.grDate || '',
    material_number: input.materialNumber || '',
    material_description: input.materialDescription || '',
    vendor_site_number: input.vendorSiteNumber || '',
    vendor_site_no: input.vendorSiteNumber || '',
    vam_number: input.vamNumber || '',
    freight_order: input.freightOrder || '',
    num_packages: Number(input.numPackages) || 0,
    operator: input.operator || '',
    encoder: input.encoder || user.name,
    checker: input.checker || '',
    plate_number: input.plateNumber || '',
    location_id: locationId || null,
    location_code: locationCode,
    retention_date: input.retentionDate || '',
    retention_status: input.retentionStatus || 'Active',
    remarks: input.remarks || '',
    status: normalizeLegacyRecordStatus(input.status),
    assigned_custodian: input.assignedCustodian || user.name,
    custodian: input.custodian || input.assignedCustodian || user.name,
    archive_year: slot.year,
    archive_month: slot.month,
    archive_week: slot.week,
    file_sequence: slot.sequence,
    ...workflowColumns,
    updated_at: nowStamp(),
  };

  if (prior) {
    await run(sb.from('records').update(payload).eq('id', id));
    await run(sb.from('record_batches').delete().eq('record_id', id));
  } else {
    await run(sb.from('records').insert({ id, ...payload }));
  }

  for (const batch of input.lineItems || []) {
    await run(
      sb.from('record_batches').insert({
        id: uuid(),
        record_id: id,
        batch_code: batch.batchCode || '',
        prod_date: batch.prodDate || '',
        exp_date: batch.expDate || '',
        quantity: batch.quantity || '',
      })
    );
  }

  if (prior?.location_id && prior.archive_year && prior.archive_month) {
    await refreshMonthBinStatus(prior.location_id, prior.archive_year, prior.archive_month, user, hasDbUser);
  }
  if (locationId && slot.year && slot.month) {
    await refreshMonthBinStatus(locationId, slot.year, slot.month, user, hasDbUser);
  }
  return id;
}

async function fetchActiveUsers(): Promise<any[]> {
  const sb = getSupabase();
  const sessions = await run<any[]>(sb.from('sessions').select('last_seen_at,expires_at,users(id,full_name,email,role)'));
  const cutoff = Date.now() - 120000;
  const seen = new Set<string>();
  const activeUsers: any[] = [];
  for (const s of sessions || []) {
    if (!s.users || seen.has(s.users.id)) continue;
    if (new Date(s.expires_at) <= new Date()) continue;
    if (parseTs(s.last_seen_at).getTime() < cutoff) continue;
    seen.add(s.users.id);
    activeUsers.push({
      userId: s.users.id,
      name: s.users.full_name,
      email: s.users.email,
      role: s.users.role,
      onlineAt: s.last_seen_at,
    });
  }
  return activeUsers;
}

// ---------------------------------------------------------------------------
// Login handler (Supabase Auth first, bcrypt public.users fallback)
// ---------------------------------------------------------------------------
async function handleLogin(body: Record<string, any>): Promise<{ user: User }> {
  const sb = getSupabase();
  const identifier = String(body?.username || body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  if (!identifier) throw httpError(400, 'Username or email is required');

  const dbUser = await findDbUserByIdentifier(identifier);
  const candidateEmail = identifier.includes('@')
    ? identifier
    : dbUser?.email && String(dbUser.email).includes('@')
      ? String(dbUser.email).trim().toLowerCase()
      : '';

  // 1. Try Supabase Auth signInWithPassword when an email is available
  if (candidateEmail) {
    const { data: authData, error: authErr } = await sb.auth.signInWithPassword({
      email: candidateEmail,
      password,
    });
    if (!authErr && authData?.user) {
      const { user, hasDbUser } = await resolveProfileForSupabaseAuthUser(authData.user);
      if (!['active', 'approved'].includes(user.status || 'active')) {
        await sb.auth.signOut().catch(() => {});
        throw httpError(401, 'Invalid username or password');
      }
      if (hasDbUser) {
        try {
          await createDbSession(user.id);
        } catch {
          // Presence session is best-effort
        }
      }
      addActivity(user, 'login', 'User signed in', `${user.name} signed in to the archive portal`, null, null, hasDbUser);
      return { user };
    }
  }

  // 2. Fallback to ARMS public.users bcrypt authentication (supports seeded usernames like admin.adsiait.com)
  if (!dbUser || !['active', 'approved'].includes(dbUser.status || 'active')) {
    throw httpError(401, 'Invalid username or password');
  }
  const passwordOk =
    typeof dbUser.password_hash === 'string' &&
    dbUser.password_hash.startsWith('$2') &&
    (await bcrypt.compare(password, dbUser.password_hash));

  if (!passwordOk) {
    throw httpError(401, 'Invalid username or password');
  }

  await createDbSession(dbUser.id);
  const user = userView(dbUser);
  addActivity(user, 'login', 'User signed in', `${user.name} signed in to the archive portal`, null, null, true);
  return { user };
}

// ---------------------------------------------------------------------------
// Main Supabase-backed API router (replaces local Express /api/* fetch)
// ---------------------------------------------------------------------------
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(normalizedPath, 'https://arms.local');
  const parts = url.pathname
    .replace(/^\/api\/?/, '')
    .split('/')
    .filter(Boolean)
    .map(p => decodeURIComponent(p));
  const q = url.searchParams;
  const body = parseBody(options);

  // === Health (public) ===
  if (method === 'GET' && parts[0] === 'health' && parts.length === 1) {
    if (!isSupabaseConfigured) {
      return {
        ok: false,
        setupRequired: false,
        database: 'Supabase environment variables (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) are not configured.',
      } as unknown as T;
    }
    const sb = getSupabase();
    const { count, error } = await sb.from('users').select('id', { count: 'exact', head: true });
    return {
      ok: !error,
      setupRequired: !error && (count || 0) === 0,
      database: error ? error.message : 'ok',
    } as unknown as T;
  }

  // === Login (public) ===
  if (
    method === 'POST' &&
    ((parts[0] === 'login' && parts.length === 1) || (parts[0] === 'auth' && parts[1] === 'login' && parts.length === 2))
  ) {
    return (await handleLogin(body)) as unknown as T;
  }

  // === Logout ===
  if (method === 'POST' && parts[0] === 'logout' && parts.length === 1) {
    const sb = getSupabase();
    try {
      const auth = await getSessionAuth();
      addActivity(auth.user, 'logout', 'User signed out', `${auth.user.name} signed out of the archive portal`, null, null, auth.hasDbUser);
    } catch {
      // Already signed out
    }
    const token = readStoredToken();
    if (token) {
      try {
        await sb.from('sessions').delete().eq('token_hash', await hashToken(token));
      } catch {
        // Ignore cleanup failure
      }
      writeStoredToken(null);
    }
    await sb.auth.signOut().catch(() => {});
    return { ok: true } as unknown as T;
  }

  // === Session ===
  if (method === 'GET' && parts[0] === 'session' && parts.length === 1) {
    const sb = getSupabase();
    const auth = await getSessionAuth();
    if (auth.sessionId) {
      await sb.from('sessions').update({ last_seen_at: nowStamp() }).eq('id', auth.sessionId);
      const renewWindow = (SESSION_DAYS * 86400000) / 2;
      if (auth.expiresAt && new Date(auth.expiresAt).getTime() < Date.now() + renewWindow) {
        const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
        await sb.from('sessions').update({ expires_at: expires }).eq('id', auth.sessionId);
      }
    }
    return { user: auth.user } as unknown as T;
  }

  // All remaining routes require an authenticated session
  const sb = getSupabase();
  const auth = await getSessionAuth();

  // === Storage locations ===
  if (method === 'GET' && parts[0] === 'storage-locations' && parts.length === 1) {
    return (await listStorageLocations(q.get('year'), q.get('month'), q.get('trackType'))) as unknown as T;
  }

  // === Master materials ===
  if (method === 'GET' && parts[0] === 'master-materials' && parts.length === 1) {
    const rows = await run<any[]>(sb.from('material_master').select('material_number,material_description').order('material_number'));
    return (rows || []).map(r => ({ value: r.material_number, pairedValue: r.material_description })) as unknown as T;
  }

  // === Master options ===
  if (method === 'GET' && parts[0] === 'master-options' && parts.length === 1) {
    const category = String(q.get('category') || '').trim();
    const rows = await run<any[]>(
      category
        ? sb.from('dropdown_options').select('value,paired_value').eq('category', category).order('value')
        : sb.from('dropdown_options').select('value,paired_value').order('category').order('value')
    );
    return (rows || []).map(r => ({ value: r.value, pairedValue: r.paired_value })) as unknown as T;
  }
  if (method === 'POST' && parts[0] === 'master-options' && parts.length === 1) {
    const category = String(body?.category || '').trim();
    const value = String(body?.value || '').trim();
    const pairedValue = String(body?.pairedValue ?? '').trim();
    const allowed = ['material_number', 'material_description', 'vam_number', 'vendor_site_number', 'plate_number', 'pallet_count'];
    if (!allowed.includes(category) || !value) throw httpError(400, 'A valid category and value are required');
    await run(
      sb.from('dropdown_options').upsert(
        { id: uuid(), category, value, paired_value: pairedValue },
        { onConflict: 'category,value' }
      )
    );
    if (category === 'material_number' && pairedValue) {
      await run(sb.from('material_master').upsert({ material_number: value, material_description: pairedValue }, { onConflict: 'material_number' }));
    }
    if (category === 'material_description' && pairedValue) {
      await run(sb.from('material_master').upsert({ material_number: pairedValue, material_description: value }, { onConflict: 'material_number' }));
    }
    const rows = await run<any[]>(sb.from('dropdown_options').select('value,paired_value').eq('category', category).order('value'));
    return (rows || []).map(r => ({ value: r.value, pairedValue: r.paired_value })) as unknown as T;
  }

  // === Private: dashboard aggregate ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'data' && parts.length === 2) {
    const recordRows = await run<any[]>(sb.from('records').select(recordSelect).order('created_at', { ascending: false }));
    const [records, requests, notifications, dailyLogs, logEntries, activities, activeUsers, storageLocations] = await Promise.all([
      hydrateRecords(recordRows || []),
      run<any[]>(sb.from('borrow_requests').select('*').order('created_at', { ascending: false })),
      run<any[]>(sb.from('notifications').select('*').order('created_at', { ascending: false })),
      run<any[]>(sb.from('log_counts').select('*').order('created_at', { ascending: false })),
      run<any[]>(sb.from('log_entries').select('*, users(full_name)').order('created_at', { ascending: false })),
      run<any[]>(sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100)),
      fetchActiveUsers(),
      listStorageLocations(),
    ]);
    return {
      user: auth.user,
      records,
      requests: (requests || []).map(mapRequest),
      notifications: (notifications || []).map(mapNotification),
      dailyLogs: (dailyLogs || []).map(r => ({
        id: r.id, date: r.date, inbound: r.inbound, outbound: r.outbound, scrap: r.scrap,
        inventory: r.inventory, rhTemp: r.rh_temp, rackInspections: r.rack_inspections,
        mhePreOps: r.mhe_pre_ops, submittedBy: r.submitted_by, submittedAt: r.created_at,
      })),
      logEntries: (logEntries || []).map(mapLogEntry),
      activities: (activities || []).map(mapActivity),
      activeUsers,
      storageLocations,
    } as unknown as T;
  }

  // === Private: individual list endpoints ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('records').select(recordSelect).order('created_at', { ascending: false }));
    return (await hydrateRecords(rows || [])) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('log_entries').select('*, users(full_name)').order('created_at', { ascending: false }));
    return (rows || []).map(mapLogEntry) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('notifications').select('*').order('created_at', { ascending: false }));
    return (rows || []).map(mapNotification) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'borrow-requests' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('borrow_requests').select('*').order('created_at', { ascending: false }));
    return (rows || []).map(mapRequest) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'activities' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100));
    return (rows || []).map(mapActivity) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'active-users' && parts.length === 2) {
    return (await fetchActiveUsers()) as unknown as T;
  }
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'log-counts' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('log_counts').select('*').order('created_at', { ascending: false }));
    return (rows || []).map(r => ({
      id: r.id, date: r.date, inbound: r.inbound, outbound: r.outbound, scrap: r.scrap,
      inventory: r.inventory, rhTemp: r.rh_temp, rackInspections: r.rack_inspections,
      mhePreOps: r.mhe_pre_ops, submittedBy: r.submitted_by, submittedAt: r.created_at,
    })) as unknown as T;
  }

  // === Private: heartbeat ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'heartbeat' && parts.length === 2) {
    if (auth.sessionId) {
      await run(sb.from('sessions').update({ last_seen_at: nowStamp() }).eq('id', auth.sessionId));
    }
    return { ok: true } as unknown as T;
  }

  // === Private: records CRUD ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 2) {
    const id = await saveRecord(body, auth.user, uuid(), auth.hasDbUser);
    const row = await run<any>(sb.from('records').select(recordSelect).eq('id', id).maybeSingle());
    const [saved] = await hydrateRecords([row]);
    addActivity(auth.user, 'upload', 'Record registered', `Registered ${saved.armsRef}`, saved.armsRef, 'Available', auth.hasDbUser);
    return saved as unknown as T;
  }
  if (method === 'PUT' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 3) {
    await saveRecord(body, auth.user, parts[2], auth.hasDbUser);
    const row = await run<any>(sb.from('records').select(recordSelect).eq('id', parts[2]).maybeSingle());
    const [saved] = await hydrateRecords([row]);
    return saved as unknown as T;
  }
  if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 3) {
    requireManagement(auth.user);
    const row = await run<any>(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
    if (row?.physical_status === 'Borrowed') throw httpError(409, 'Return the physical file before deleting it');
    await run(sb.from('records').delete().eq('id', parts[2]));
    if (row) await refreshMonthBinStatus(row.location_id, row.archive_year, row.archive_month, auth.user, auth.hasDbUser);
    return { ok: true } as unknown as T;
  }

  // === Private: record-status workflow transition for a file record ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'status' && parts.length === 4) {
    const row = await run<any>(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
    if (!row) throw httpError(404, 'Record not found');
    const toStatus = normalizeStatus(body?.status);
    const fromStatus = legacyStatusToRecordStatus(row);
    let binId = normalizeBinId(body?.binId ?? body?.locationId) || row.location_id || null;
    let bin: any = null;
    let autoSlot: { year: number; month: number; week: number; sequence: number } | null = null;
    if (binId) {
      bin = await run<any>(sb.from('storage_locations').select('*').eq('id', binId).maybeSingle());
      if (!bin) binId = null;
    }
    if (!binId && toStatus === 'archived') {
      const resolved = await resolveBinFromUniqueCode(row.arms_ref, row.transaction_type);
      if (resolved.binId) {
        binId = resolved.binId;
        bin = resolved.bin;
        autoSlot = resolved.slot;
      }
    }
    if (!RECORD_STATUSES.includes(toStatus)) throw httpError(400, `Invalid record status: ${toStatus || '(missing)'}`);
    if (toStatus === 'borrowed' && row.physical_status === 'Borrowed') throw httpError(400, 'File is already borrowed');
    if (!(await supportsRecordStatus())) {
      throw httpError(503, 'Record status workflow is not installed yet — run the 20261212_record_status_workflow migration.');
    }
    assertRecordStatusTransition(fromStatus, toStatus, Boolean(binId));
    const stamp = nowStamp();
    const statusPatch = { record_status: toStatus, status_updated_by: auth.user.name };
    if (toStatus === 'archived') {
      const slot = !binId
        ? { year: null, month: null, week: null, sequence: null }
        : autoSlot
          ? await allocateMonthSlot(binId, row.id, { year: autoSlot.year, month: autoSlot.month, week: autoSlot.week, sequence: null })
          : await allocateMonthSlot(binId, row.id, weekTrackForDate(row.gr_date));
      const locationCode = bin ? `${bin.zone}-${bin.shelf}-${bin.folder}` : '';
      await run(
        sb.from('records').update({
          ...statusPatch,
          status: 'Available',
          archive_status: 'Archived',
          location_id: binId,
          location_code: locationCode,
          archive_year: slot.year,
          archive_month: slot.month,
          archive_week: slot.week,
          file_sequence: slot.sequence,
          updated_at: stamp,
        }).eq('id', row.id)
      );
      if (slot.year && slot.month) await refreshMonthBinStatus(binId, slot.year, slot.month, auth.user, auth.hasDbUser);
      if (row.location_id && row.location_id !== binId) {
        await refreshMonthBinStatus(row.location_id, row.archive_year, row.archive_month, auth.user, auth.hasDbUser);
      }
      const binLabel = binId && bin ? ` to ${formatSlotLabelInternal(bin, slot.year, slot.month, slot.week, slot.sequence)}` : '';
      addActivity(auth.user, 'archive', 'File Archived', `Archived ${row.arms_ref}${binLabel}`, row.arms_ref, 'Archived', auth.hasDbUser);
    } else {
      const legacyPatch = toStatus === 'borrowed' ? { status: 'Borrowed' } : {};
      await run(sb.from('records').update({ ...statusPatch, ...legacyPatch, updated_at: stamp }).eq('id', row.id));
      addActivity(auth.user, 'status', 'File Status Updated', `${row.arms_ref} status set to ${toStatus}`, row.arms_ref, toStatus, auth.hasDbUser);
    }
    const fresh = await run<any>(sb.from('records').select(recordSelect).eq('id', row.id).maybeSingle());
    const [saved] = await hydrateRecords([fresh]);
    return saved as unknown as T;
  }

  // === Private: borrow requests ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'borrow-requests' && parts.length === 2) {
    const record = await run<any>(sb.from('records').select('*').eq('arms_ref', body.armsRef).maybeSingle());
    if (!record || record.status !== 'Available' || record.physical_status === 'Borrowed') {
      throw httpError(400, 'File is missing, borrowed, or unavailable');
    }
    const year = new Date().getFullYear();
    const seriesRows = await run<any[]>(sb.from('borrow_requests').select('transaction_series').like('transaction_series', `${year}-%`));
    const next = (seriesRows || []).reduce((max, r) => Math.max(max, Number(String(r.transaction_series).slice(5)) || 0), 0) + 1;
    const series = `${year}-${String(next).padStart(3, '0')}`;
    const id = uuid();
    await run(
      sb.from('borrow_requests').insert({
        id,
        transaction_series: series,
        arms_ref: body.armsRef,
        record_id: record.id,
        family_name: body.familyName,
        given_name: body.givenName,
        designation: body.designation,
        purpose: body.purpose,
        request_date: body.date,
      })
    );
    await run(sb.from('records').update({ status: 'Pending', updated_at: nowStamp() }).eq('id', record.id));
    await run(
      sb.from('notifications').insert({
        id: uuid(),
        title: 'Pending Approval',
        message: `Requisition to borrow ARMS Ref. ${body.armsRef} is pending approval.`,
        transaction_series: series,
        arms_ref: body.armsRef,
        status: 'Pending',
        is_starred: 1,
        borrow_request_id: id,
        borrower_name: `${body.givenName} ${body.familyName}`,
        designation: body.designation,
        purpose: body.purpose,
      })
    );
    addActivity(auth.user, 'borrow', 'Pull-Out Request Submitted', `Requested ${body.armsRef} for ${body.purpose} (${series})`, body.armsRef, 'Pending', auth.hasDbUser);
    return { transactionSeries: series, armsRef: body.armsRef } as unknown as T;
  }

  // === Private: requisition decision ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'notifications' && parts[3] === 'decision' && parts.length === 4) {
    requireManagement(auth.user);
    const decision = body?.decision;
    const n = await run<any>(sb.from('notifications').select('*').eq('id', parts[2]).maybeSingle());
    if (!n?.borrow_request_id || !['approve', 'reject'].includes(decision)) {
      throw httpError(400, 'Invalid requisition decision');
    }
    const approved = decision === 'approve';
    const title = approved ? 'Request Approved' : 'Request Rejected';
    const status = approved ? 'Approved' : 'Rejected';
    await run(
      sb.from('borrow_requests').update({
        status,
        approved_by: approved ? auth.user.name : null,
        approved_by_id: approved && auth.hasDbUser ? auth.user.id : null,
        approved_date: approved ? new Date().toISOString().slice(0, 10) : null,
        updated_at: nowStamp(),
      }).eq('id', n.borrow_request_id)
    );
    const recordRow = await run<any>(sb.from('records').select('*').eq('arms_ref', n.arms_ref).maybeSingle());
    const workflowOn = await supportsRecordStatus();
    const recordPayload = approved
      ? {
          status: 'Borrowed',
          physical_status: 'Borrowed',
          physical_staff_name: n.borrower_name,
          physical_borrowed_at: nowStamp(),
          updated_at: nowStamp(),
          ...(workflowOn && recordRow && legacyStatusToRecordStatus(recordRow) === 'archived'
            ? { record_status: 'borrowed', status_updated_by: auth.user.name }
            : {}),
        }
      : {
          status: 'Available',
          physical_status: 'Stored',
          physical_returned_at: nowStamp(),
          updated_at: nowStamp(),
          ...(workflowOn && recordRow && legacyStatusToRecordStatus(recordRow) === 'borrowed' && recordRow.location_id
            ? { record_status: 'archived', status_updated_by: auth.user.name }
            : {}),
        };
    await run(sb.from('records').update(recordPayload).eq('arms_ref', n.arms_ref));
    await run(
      sb.from('notifications').update({
        status,
        title,
        message: `${n.arms_ref} was ${status.toLowerCase()} by ${auth.user.name}.`,
        is_read: 1,
      }).eq('id', n.id)
    );
    addActivity(auth.user, approved ? 'approval' : 'reject', title, `${auth.user.name} ${status.toLowerCase()} request for ${n.arms_ref}`, n.arms_ref, status, auth.hasDbUser);
    return { ok: true } as unknown as T;
  }

  // === Private: return a borrowed file ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'return' && parts.length === 4) {
    const record = await run<any>(sb.from('records').select('*').eq('arms_ref', parts[2]).maybeSingle());
    if (!record || record.status !== 'Borrowed') throw httpError(400, 'File is not currently borrowed');
    const location = record.location_id
      ? await run<any>(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
      : null;
    const slotPos = formatSlotLabelInternal(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
    const returnedAt = new Date().toISOString();
    const workflowOn = await supportsRecordStatus();
    await run(
      sb.from('records').update({
        status: 'Available',
        physical_status: 'Stored',
        physical_returned_at: returnedAt,
        updated_at: nowStamp(),
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'borrowed' && record.location_id
          ? { record_status: 'archived', status_updated_by: auth.user.name }
          : {}),
      }).eq('id', record.id)
    );
    await run(sb.from('borrow_requests').update({ status: 'Returned', updated_at: nowStamp() }).eq('arms_ref', record.arms_ref).eq('status', 'Approved'));
    await run(
      sb.from('notifications').insert({
        id: uuid(),
        title: 'File Check-In Completed',
        message: `${record.arms_ref} was returned to ${slotPos}.`,
        arms_ref: record.arms_ref,
        status: 'System',
      })
    );
    addActivity(auth.user, 'return', 'File Returned to Archive', `${record.arms_ref} checked back into ${slotPos}`, record.arms_ref, 'Stored', auth.hasDbUser);
    return { ok: true } as unknown as T;
  }

  // === Private: physical borrow / return ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'physical-borrow' && parts.length === 4) {
    const record = await run<any>(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
    const staffName = String(body?.staffName || '').trim().slice(0, 160);
    const notes = String(body?.notes || '').trim().slice(0, 1000);
    const rawTimestamp = String(body?.borrowedAt || '').trim();
    let borrowedAt = new Date().toISOString();
    if (rawTimestamp) {
      const parsed = new Date(rawTimestamp);
      if (Number.isNaN(parsed.getTime())) throw httpError(400, 'Invalid borrow timestamp');
      borrowedAt = parsed.toISOString();
    }
    if (!record) throw httpError(404, 'Archived file not found');
    if (record.status === 'Pending') throw httpError(409, 'This file has a pending pull-out requisition');
    if (record.physical_status === 'Borrowed' || record.status === 'Borrowed') {
      throw httpError(409, 'This physical file is already borrowed and its BIN slot is locked');
    }
    if (!staffName) throw httpError(400, 'Borrower staff name is required');
    const location = record.location_id
      ? await run<any>(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
      : null;
    const slotPos = formatSlotLabelInternal(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
    const workflowOn = await supportsRecordStatus();
    await run(
      sb.from('records').update({
        physical_status: 'Borrowed',
        physical_staff_name: staffName,
        physical_borrowed_at: borrowedAt,
        physical_returned_at: null,
        physical_borrow_notes: notes,
        updated_at: nowStamp(),
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'archived'
          ? { record_status: 'borrowed', status_updated_by: auth.user.name }
          : {}),
      }).eq('id', record.id)
    );
    addActivity(
      auth.user,
      'borrow',
      'Physical File Marked Borrowed',
      `${record.arms_ref} marked borrowed by ${staffName} (${slotPos} locked)${notes ? ` · Notes: ${notes}` : ''}`,
      record.arms_ref,
      'Borrowed',
      auth.hasDbUser
    );
    const row = await run<any>(sb.from('records').select(recordSelect).eq('id', record.id).maybeSingle());
    const [saved] = await hydrateRecords([row]);
    return saved as unknown as T;
  }

  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'physical-return' && parts.length === 4) {
    const record = await run<any>(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
    if (!record) throw httpError(404, 'Archived file not found');
    if (record.physical_status !== 'Borrowed' && record.status !== 'Borrowed') {
      throw httpError(409, 'This physical file is already stored');
    }
    const location = record.location_id
      ? await run<any>(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
      : null;
    const slotPos = formatSlotLabelInternal(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
    const returnedAt = new Date().toISOString();
    const workflowOn = await supportsRecordStatus();
    await run(
      sb.from('records').update({
        status: 'Available',
        physical_status: 'Stored',
        physical_returned_at: returnedAt,
        updated_at: nowStamp(),
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'borrowed' && record.location_id
          ? { record_status: 'archived', status_updated_by: auth.user.name }
          : {}),
      }).eq('id', record.id)
    );
    await run(sb.from('borrow_requests').update({ status: 'Returned', updated_at: nowStamp() }).eq('arms_ref', record.arms_ref).eq('status', 'Approved'));
    addActivity(
      auth.user,
      'return',
      'Physical File Marked Returned',
      `${record.arms_ref} returned to ${slotPos} (was borrowed by ${record.physical_staff_name || 'staff'})`,
      record.arms_ref,
      'Stored',
      auth.hasDbUser
    );
    const row = await run<any>(sb.from('records').select(recordSelect).eq('id', record.id).maybeSingle());
    const [saved] = await hydrateRecords([row]);
    return saved as unknown as T;
  }

  // === Private: daily log counts ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-counts' && parts.length === 2) {
    const id = uuid();
    await run(
      sb.from('log_counts').insert({
        id,
        date: body.date,
        inbound: Number(body.inbound) || 0,
        outbound: Number(body.outbound) || 0,
        scrap: Number(body.scrap) || 0,
        inventory: Number(body.inventory) || 0,
        rh_temp: Number(body.rhTemp) || 0,
        rack_inspections: Number(body.rackInspections) || 0,
        mhe_pre_ops: Number(body.mhePreOps) || 0,
        submitted_by: auth.user.name,
        user_id: auth.hasDbUser ? auth.user.id : null,
      })
    );
    addActivity(
      auth.user,
      'log_count',
      'Daily Log Count Recorded',
      `Shift counts logged: ${body.inbound} Inbound, ${body.outbound} Outbound, ${body.scrap} Scrap, ${body.inventory} Inventory`,
      null,
      'Shift Log',
      auth.hasDbUser
    );
    return { id } as unknown as T;
  }

  // === Private: create Pre-Print log entry ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 2) {
    const transactionType = String(body.transactionType || '').trim();
    if (!['Inbound', 'Outbound'].includes(transactionType)) {
      throw httpError(400, 'Transaction must be Inbound or Outbound');
    }
    if (transactionType === 'Inbound') {
      const required: [string, unknown][] = [
        ['Select Transaction', transactionType], ['MATERIAL No.', body.materialNumber],
        ['MATERIAL DESCRIPTION', body.materialDescription], ['DATE', body.date],
        ['DR/INV No.', body.drInvNumber], ['VAM No.', body.vamNumber],
        ['PO / OBD No.', body.po], ['PRO No. (PRD No.)', body.proNumber], ['PL/CV No.', body.plateNumber],
      ];
      const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
      if (missing.length) throw httpError(400, `Complete all required fields: ${missing.join(', ')}`);
    } else {
      const required: [string, unknown][] = [
        ['Select Transaction', transactionType], ['DATE', body.date], ['DESTINATION', body.destination],
        ['SHIPPING LINE', body.shippingLine], ['TRUCKER', body.trucker], ['VAN/PLATE NUMBER', body.vanPlateNumber],
        ['CY LOCATION', body.cyLocation], ['TYPE (WV/CV)', body.vanType], ['SEAL NUMBER', body.sealNumber],
        ['FO NUMBER', body.foNumber], ['ACTIVITY TYPE', body.activityType], ['CARGO TYPE', body.cargoType],
      ];
      const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
      if (missing.length) throw httpError(400, `Complete all required fields: ${missing.join(', ')}`);
    }

    let locationId = normalizeBinId(body.locationId);
    if (locationId && !(await run<any>(sb.from('storage_locations').select('id').eq('id', locationId).maybeSingle()))) {
      locationId = null;
    }

    const uniqueCode = await nextLogUniqueCode(body.date);
    const id = uuid();

    const initialMeta: Record<string, string> = {};
    for (const key of ['plant', 'vendorSiteNo', 'vamChecking', 'trucking']) {
      if (body[key] !== undefined && String(body[key]).trim()) {
        initialMeta[key] = String(body[key]).trim().slice(0, 200);
      }
    }
    const initialBatchDetails = Object.keys(initialMeta).length
      ? JSON.stringify({ left: [], right: [], meta: initialMeta })
      : '{"left":[],"right":[]}';

    if (transactionType === 'Inbound') {
      await run(
        sb.from('log_entries').insert({
          id,
          unique_code: uniqueCode,
          storage_location_id: locationId,
          transaction_type: transactionType,
          material_number: String(body.materialNumber || '').trim(),
          material_description: String(body.materialDescription || '').trim(),
          gr_date: String(body.date || '').trim(),
          po: String(body.po || '').trim(),
          dr_inv_number: String(body.drInvNumber || '').trim(),
          pro_number: String(body.proNumber || '').trim(),
          vam_number: String(body.vamNumber || '').trim(),
          plate_number: String(body.plateNumber || '').trim(),
          operator: '',
          checked_by: String(body.checkedBy || '').trim(),
          verified_by: String(body.verifiedBy || '').trim(),
          received_by: String(body.receivedBy || '').trim(),
          approved_by: String(body.approvedBy || '').trim(),
          prepared_by: String(body.preparedBy || '').trim(),
          batch_details: initialBatchDetails,
          created_by: auth.user.id,
        })
      );
    } else {
      await run(
        sb.from('log_entries').insert({
          id,
          unique_code: uniqueCode,
          storage_location_id: locationId,
          transaction_type: transactionType,
          material_number: String(body.materialNumber || '').trim(),
          material_description: String(body.materialDescription || '').trim(),
          gr_date: String(body.date || '').trim(),
          po: String(body.po || '').trim(),
          dr_inv_number: String(body.drInvNumber || '').trim(),
          pro_number: String(body.proNumber || '').trim(),
          vam_number: String(body.vamNumber || '').trim(),
          plate_number: String(body.plateNumber || '').trim(),
          operator: String(body.operator || '').trim(),
          destination: String(body.destination || '').trim(),
          shipping_line: String(body.shippingLine || '').trim(),
          van_plate_number: String(body.vanPlateNumber || '').trim(),
          cy_location: String(body.cyLocation || '').trim(),
          van_type: String(body.vanType || 'WV').trim(),
          fo_number: String(body.foNumber || '').trim(),
          activity_type: String(body.activityType || 'STRIPPING/UNLOADING').trim(),
          trucker: String(body.trucker || '').trim(),
          driver: String(body.driver || '').trim(),
          helper: String(body.helper || '').trim(),
          si_number: String(body.siNumber || '').trim(),
          seal_number: String(body.sealNumber || '').trim(),
          outbound_number: String(body.outboundNumber || '').trim(),
          type_of_movement: String(body.typeOfMovement || 'OUTBOUND').trim(),
          starting_time: String(body.startingTime || '').trim(),
          time_finished: String(body.timeFinished || '').trim(),
          cargo_type: String(body.cargoType || '').trim(),
          checked_by: String(body.checkedBy || '').trim(),
          verified_by: String(body.verifiedBy || '').trim(),
          received_by: String(body.receivedBy || '').trim(),
          item_rows: JSON.stringify(body.itemRows || []),
          loading_time_s: String(body.loadingTimeS || '').trim(),
          loading_time_f: String(body.loadingTimeF || '').trim(),
          trucker_rep: String(body.truckerRep || '').trim(),
          trucker_rep_date: String(body.truckerRepDate || '').trim(),
          trucker_rep_time: String(body.truckerRepTime || '').trim(),
          picked_by: String(body.pickedBy || '').trim(),
          counted_checked_by: String(body.countedCheckedBy || '').trim(),
          loaded_by: String(body.loadedBy || '').trim(),
          validated_by: String(body.validatedBy || '').trim(),
          prepared_by: String(body.preparedBy || '').trim(),
          approved_by: String(body.approvedBy || '').trim(),
          created_by: auth.user.id,
        })
      );
    }
    addActivity(auth.user, 'log_entry', 'Pre-Print Log Entry Created', `Created ${transactionType} for ${uniqueCode}`, uniqueCode, 'Pre-Print', auth.hasDbUser);
    const row = await run<any>(sb.from('log_entries').select('*, users(full_name)').eq('id', id).maybeSingle());
    return mapLogEntry({ ...row, created_by_name: row?.users?.full_name || auth.user.name }) as unknown as T;
  }

  // === Private: delete a log entry ===
  if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 3) {
    await run(sb.from('log_entries').delete().eq('id', parts[2]));
    return { ok: true } as unknown as T;
  }

  // === Private: record-status workflow transition for a log entry ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts[3] === 'status' && parts.length === 4) {
    const prior = await run<any>(sb.from('log_entries').select('*').eq('id', parts[2]).maybeSingle());
    if (!prior) throw httpError(404, 'Log entry not found');
    const toStatus = normalizeStatus(body?.status);
    const fromStatus = legacyStatusToRecordStatus(prior);
    let binId = normalizeBinId(body?.binId ?? body?.locationId) || prior.storage_location_id || null;
    let bin: any = null;
    let autoSlot: { year: number; month: number; week: number; sequence: number } | null = null;
    if (binId) {
      bin = await run<any>(sb.from('storage_locations').select('*').eq('id', binId).maybeSingle());
      if (!bin) binId = null;
    }
    if (!binId && toStatus === 'archived') {
      const resolved = await resolveBinFromUniqueCode(prior.unique_code, prior.transaction_type);
      if (resolved.binId) {
        binId = resolved.binId;
        bin = resolved.bin;
        autoSlot = resolved.slot;
      }
    }
    if (!RECORD_STATUSES.includes(toStatus)) throw httpError(400, `Invalid record status: ${toStatus || '(missing)'}`);
    if (!(await supportsRecordStatus())) {
      throw httpError(503, 'Record status workflow is not installed yet — run the 20261212_record_status_workflow migration.');
    }
    assertRecordStatusTransition(fromStatus, toStatus, Boolean(binId));
    const stamp = nowStamp();
    const statusPatch = { record_status: toStatus, status_updated_at: stamp, status_updated_by: auth.user.name };

    if (toStatus === 'pending_archive') {
      const legacyPatch = prior.status === 'Pre-Print' ? { status: 'Posted' } : {};
      await run(sb.from('log_entries').update({ ...statusPatch, ...legacyPatch }).eq('id', prior.id));
      addActivity(auth.user, 'log_entry', 'Log Entry Posted', `${prior.unique_code} posted — pending for archive`, prior.unique_code, 'Posted', auth.hasDbUser);
    } else if (toStatus === 'archived') {
      const existingRecord = await run<any>(sb.from('records').select('*').eq('arms_ref', prior.unique_code).maybeSingle());
      const recordId = existingRecord?.id || uuid();
      if (existingRecord?.physical_status === 'Borrowed') {
        throw httpError(400, 'Return the borrowed file before archiving it');
      }
      const slotYear = autoSlot ? autoSlot.year : weekTrackForDate(prior.gr_date).year;
      const slotMonth = autoSlot ? autoSlot.month : weekTrackForDate(prior.gr_date).month;
      const slotWeekContinuous = autoSlot ? autoSlot.week : weekTrackForDate(prior.gr_date).week;
      const slotWeekMonthRelative = continuousToMonthWeek(slotWeekContinuous, slotYear, slotMonth);
      const sameSlot =
        existingRecord &&
        existingRecord.location_id === binId &&
        existingRecord.archive_year &&
        existingRecord.archive_month &&
        existingRecord.archive_week &&
        existingRecord.file_sequence &&
        existingRecord.archive_year === slotYear &&
        existingRecord.archive_month === slotMonth &&
        Number(existingRecord.archive_week) === slotWeekMonthRelative;
      const slot = sameSlot
        ? { year: existingRecord.archive_year, month: existingRecord.archive_month, week: existingRecord.archive_week, sequence: existingRecord.file_sequence }
        : autoSlot
          ? await allocateMonthSlot(binId!, recordId, { year: autoSlot.year, month: autoSlot.month, week: autoSlot.week, sequence: null })
          : await allocateMonthSlot(binId!, recordId, weekTrackForDate(prior.gr_date));
      await run(
        sb.from('log_entries').update({
          ...statusPatch,
          status: 'Archived',
          archived_at: stamp,
          storage_location_id: binId,
        }).eq('id', prior.id)
      );
      const recordPayload = {
        transaction_type: prior.transaction_type,
        material_doc: prior.material_document || prior.dr_inv_number,
        delivery_po: prior.po,
        gr_date: prior.gr_date,
        material_number: prior.material_number,
        material_description: prior.material_description,
        vam_number: prior.vam_number,
        num_packages: 0,
        operator: prior.operator,
        encoder: auth.user.name,
        plate_number: prior.plate_number,
        physical_status: existingRecord?.physical_status === 'Borrowed' ? 'Borrowed' : 'Stored',
        remarks: prior.remarks || '',
        status: 'Available',
        archive_status: 'Archived',
        assigned_custodian: auth.user.name,
        custodian: auth.user.name,
        location_id: binId,
        location_code: bin ? `${bin.zone}-${bin.shelf}-${bin.folder}` : '',
        archive_year: slot.year,
        archive_month: slot.month,
        archive_week: slot.week,
        file_sequence: slot.sequence,
        record_status: 'archived',
        status_updated_by: auth.user.name,
      };
      if (existingRecord) {
        await run(sb.from('records').update({ ...recordPayload, updated_at: stamp }).eq('id', recordId));
      } else {
        await run(sb.from('records').insert({ id: recordId, arms_ref: prior.unique_code, ...recordPayload }));
      }
      if (slot.year && slot.month) await refreshMonthBinStatus(binId, slot.year, slot.month, auth.user, auth.hasDbUser);
      if (
        existingRecord?.location_id &&
        (existingRecord.location_id !== binId || existingRecord.archive_year !== slot.year || existingRecord.archive_month !== slot.month)
      ) {
        await refreshMonthBinStatus(existingRecord.location_id, existingRecord.archive_year, existingRecord.archive_month, auth.user, auth.hasDbUser);
      }
      addActivity(
        auth.user,
        'log_entry',
        'Log Entry Archived',
        `Archived ${prior.unique_code} to ${formatSlotLabelInternal(bin, slot.year, slot.month, slot.week, slot.sequence)}`,
        prior.unique_code,
        'Archived',
        auth.hasDbUser
      );
    } else {
      await run(sb.from('log_entries').update(statusPatch).eq('id', prior.id));
      addActivity(auth.user, 'log_entry', 'Log Entry Status Updated', `${prior.unique_code} status set to ${toStatus}`, prior.unique_code, toStatus, auth.hasDbUser);
    }

    const row = await run<any>(sb.from('log_entries').select('*, users(full_name)').eq('id', prior.id).maybeSingle());
    return mapLogEntry({ ...row, created_by_name: row?.users?.full_name || '' }) as unknown as T;
  }

  // === Private: archive a log entry (Authority to Receive / Activity Report) ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts[3] === 'archive' && parts.length === 4) {
    const prior = await run<any>(sb.from('log_entries').select('*').eq('id', parts[2]).maybeSingle());
    if (!prior) throw httpError(404, 'Log entry not found');
    const choice = (value: unknown) => (['OK', 'NOT OK', ''].includes(String(value)) ? String(value) : '');
    const conditions = {
      materialCondition: choice(body.materialCondition),
      truckCvCondition: choice(body.truckCvCondition),
      noInfestation: choice(body.noInfestation),
      truckCvOdor: choice(body.truckCvOdor),
      truckCvSeal: choice(body.truckCvSeal),
    };
    const times = {
      gateIn: String(body.gateIn || '').trim(),
      unloadingStart: String(body.unloadingStart || '').trim(),
      unloadingEnd: String(body.unloadingEnd || '').trim(),
    };
    const validTime = (value: string) => value === '' || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
    if (!Object.values(times).every(validTime)) throw httpError(400, 'Enter valid delivery truck times');
    const toMinutes = (value: string) => (value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null);
    let dwellMinutes: number | null = null;
    if (times.gateIn && times.unloadingEnd) {
      dwellMinutes = (toMinutes(times.unloadingEnd) || 0) - (toMinutes(times.gateIn) || 0);
      if (dwellMinutes < 0) dwellMinutes += 1440;
    }

    const sourceBatches = body.batchDetails || {};
    const batchDetails: Record<string, any> = { left: [], right: [] };
    for (const side of ['left', 'right'] as const) {
      batchDetails[side] = Array.from({ length: 3 }, (_, index) => {
        const row = Array.isArray(sourceBatches[side]) ? sourceBatches[side][index] || {} : {};
        return {
          batchCode: String(row.batchCode || '').trim().slice(0, 10),
          mfgDate: String(row.mfgDate || '').trim().slice(0, 6),
          sap: String(row.sap || '').trim().slice(0, 6),
          plCoi: String(row.plCoi || '').trim().slice(0, 6),
          sledExp: String(row.sledExp || '').trim().slice(0, 6),
        };
      });
    }

    const priorBatches = parseJson<Record<string, any>>(prior.batch_details, {});
    const priorMeta = priorBatches && typeof priorBatches === 'object' && !Array.isArray(priorBatches) ? priorBatches.meta || {} : {};
    const meta: Record<string, any> = { ...priorMeta };
    for (const key of ['plant', 'vendorSiteNo', 'vamChecking', 'trucking', 'testWeight', 'materialDoc', 'deliveryBy', 'postedBy']) {
      if (body[key] !== undefined) meta[key] = String(body[key] || '').trim().slice(0, 200);
    }
    if (body.lineItems !== undefined || body.outboundChecklists !== undefined) {
      const priorOutbound =
        priorMeta.outbound && typeof priorMeta.outbound === 'object' && !Array.isArray(priorMeta.outbound)
          ? priorMeta.outbound
          : {};
      meta.outbound = {
        lineItems: body.lineItems !== undefined ? normalizeOutboundLineItems(body.lineItems) : normalizeOutboundLineItems(priorOutbound.lineItems),
        checklists: body.outboundChecklists !== undefined ? normalizeOutboundChecklists(body.outboundChecklists) : normalizeOutboundChecklists(priorOutbound.checklists),
      };
    }
    batchDetails.meta = meta;

    const outboundColumnMap: [string, string][] = [
      ['destination', 'destination'], ['shippingLine', 'shipping_line'], ['trucker', 'trucker'],
      ['vanPlateNumber', 'van_plate_number'], ['cyLocation', 'cy_location'], ['vanType', 'van_type'],
      ['sealNumber', 'seal_number'], ['foNumber', 'fo_number'], ['activityType', 'activity_type'],
      ['cargoType', 'cargo_type'], ['correctiveAction', 'corrective_action'],
      ['loadingTimeS', 'loading_time_s'], ['loadingTimeF', 'loading_time_f'],
      ['truckerRep', 'trucker_rep'], ['truckerRepDate', 'trucker_rep_date'], ['truckerRepTime', 'trucker_rep_time'],
      ['pickedBy', 'picked_by'], ['countedCheckedBy', 'counted_checked_by'],
      ['loadedBy', 'loaded_by'], ['validatedBy', 'validated_by'],
    ];
    const outboundColumns: Record<string, string> = {};
    for (const [key, column] of outboundColumnMap) {
      if (body[key] !== undefined) outboundColumns[column] = String(body[key] || '').trim().slice(0, 200);
    }

    const normalizeNumber = (value: unknown, label: string) => {
      const text = String(value ?? '').trim();
      if (!text) return '';
      const number = Number(text);
      if (!Number.isFinite(number) || number < 0) throw httpError(400, `${label} must be a non-negative number`);
      return text;
    };

    const breakdown: Record<string, any> = {};
    for (const side of ['left', 'right'] as const) {
      const raw = body.breakdown?.[side] || {};
      const rawBoxes = Array.isArray(raw.boxes) ? raw.boxes : [];
      const boxes = Array.from({ length: 2 }, (_, index) => {
        const box = rawBoxes[index] || {};
        const boxBags = normalizeNumber(box.bagsPerPallet, 'No. of Bags / Pallet');
        const boxPallets = normalizeNumber(box.palletsUsed, 'No. of Pallets Used');
        const boxQtyPerBag = normalizeNumber(box.qtyPerBag, 'Qty / Bag');
        const autoQty =
          boxBags !== '' && boxPallets !== '' && boxQtyPerBag !== ''
            ? String(Number(boxBags) * Number(boxPallets) * Number(boxQtyPerBag))
            : '';
        return {
          bagsPerPallet: boxBags,
          palletsUsed: boxPallets,
          qtyPerBag: boxQtyPerBag,
          breakdownQty: normalizeNumber(box.breakdownQty, 'Breakdown Qty') || autoQty,
        };
      });
      const firstBox = boxes[0];
      const legacyBags = normalizeNumber(raw.bagsPerPallet, 'No. of Bags / Pallet') || firstBox.bagsPerPallet;
      const legacyPallets = normalizeNumber(raw.palletsUsed, 'No. of Pallets Used') || firstBox.palletsUsed;
      const legacyWeight = normalizeNumber(raw.weightPerBag, 'Weight / Bag') || firstBox.qtyPerBag;
      const legacyAuto =
        legacyBags !== '' && legacyPallets !== '' && legacyWeight !== ''
          ? String(Number(legacyBags) * Number(legacyPallets) * Number(legacyWeight))
          : '';
      const boxesSum = boxes.reduce((sum, box) => sum + (Number(box.breakdownQty) || 0), 0);
      breakdown[side] = {
        bagsPerPallet: legacyBags,
        palletsUsed: legacyPallets,
        weightPerBag: legacyWeight,
        totalQuantity: normalizeNumber(raw.totalQuantity, 'Total Quantity') || legacyAuto || firstBox.breakdownQty,
        boxes,
        totalQty: normalizeNumber(raw.totalQty, 'Total Qty') || (boxesSum ? String(boxesSum) : ''),
      };
    }

    const remarks = String(body.remarks || '').trim().slice(0, 4000);
    await run(
      sb.from('log_entries').update({
        inspection_material_condition: conditions.materialCondition || null,
        inspection_truck_cv_condition: conditions.truckCvCondition || null,
        inspection_no_infestation: conditions.noInfestation || null,
        inspection_truck_cv_odor: conditions.truckCvOdor || null,
        inspection_truck_cv_seal: conditions.truckCvSeal || null,
        delivery_truck_gate_in: times.gateIn || null,
        delivery_truck_unloading_start: times.unloadingStart || null,
        delivery_truck_unloading_end: times.unloadingEnd || null,
        delivery_truck_dwell_minutes: dwellMinutes,
        ...outboundColumns,
        batch_details: JSON.stringify(batchDetails),
        breakdown_data: JSON.stringify(breakdown),
        remarks,
        status: 'Archived',
        archived_at: nowStamp(),
      }).eq('id', prior.id)
    );

    const totalPallets = (['left', 'right'] as const).reduce((sum, side) => {
      const boxesPallets = breakdown[side].boxes.reduce((acc: number, box: any) => acc + (Number(box.palletsUsed) || 0), 0);
      return sum + (boxesPallets || Number(breakdown[side].palletsUsed) || 0);
    }, 0);

    const existingRecord = await run<any>(sb.from('records').select('*').eq('arms_ref', prior.unique_code).maybeSingle());
    const recordId = existingRecord?.id || uuid();
    let archiveLocationId = normalizeBinId(body.locationId) || existingRecord?.location_id || null;
    let location: any = null;
    if (archiveLocationId) {
      location = await run<any>(sb.from('storage_locations').select('*').eq('id', archiveLocationId).maybeSingle());
      if (!location) archiveLocationId = null;
    }

    const reqYear = body.archiveYear !== undefined && body.archiveYear !== '' ? Number(body.archiveYear) : undefined;
    const reqMonth = body.archiveMonth !== undefined && body.archiveMonth !== '' ? Number(body.archiveMonth) : undefined;
    const reqWeek = body.archiveWeek !== undefined && body.archiveWeek !== '' ? Number(body.archiveWeek) : undefined;
    const reqWeekMonthRelative =
      reqYear !== undefined && reqMonth !== undefined && reqWeek !== undefined
        ? continuousToMonthWeek(reqWeek, reqYear, reqMonth)
        : undefined;

    if (existingRecord?.physical_status === 'Borrowed') {
      const slotChanged =
        existingRecord.location_id !== archiveLocationId ||
        (reqYear !== undefined && reqYear !== existingRecord.archive_year) ||
        (reqMonth !== undefined && reqMonth !== existingRecord.archive_month) ||
        (reqWeek !== undefined && reqWeekMonthRelative !== existingRecord.archive_week);
      if (slotChanged) throw httpError(400, 'Return the borrowed file before changing its BIN or week slot');
    }

    const sameSlot =
      archiveLocationId &&
      existingRecord &&
      existingRecord.location_id === archiveLocationId &&
      existingRecord.archive_year &&
      existingRecord.archive_month &&
      existingRecord.archive_week &&
      existingRecord.file_sequence &&
      (reqYear === undefined || reqYear === existingRecord.archive_year) &&
      (reqMonth === undefined || reqMonth === existingRecord.archive_month) &&
      (reqWeek === undefined || reqWeekMonthRelative === existingRecord.archive_week);

    const slot = !archiveLocationId
      ? { year: null, month: null, week: null, sequence: null }
      : sameSlot
        ? { year: existingRecord.archive_year, month: existingRecord.archive_month, week: existingRecord.archive_week, sequence: existingRecord.file_sequence }
        : await allocateMonthSlot(archiveLocationId, recordId, { year: reqYear, month: reqMonth, week: reqWeek });

    const workflowOn = await supportsRecordStatus();
    const workflowColumns = workflowOn
      ? {
          record_status:
            existingRecord?.physical_status === 'Borrowed'
              ? RECORD_STATUSES.includes(existingRecord.record_status)
                ? existingRecord.record_status
                : 'borrowed'
              : archiveLocationId
                ? 'archived'
                : existingRecord
                  ? legacyStatusToRecordStatus(existingRecord)
                  : 'pending_archive',
          status_updated_by: auth.user.name,
        }
      : {};

    const recordPayload = {
      transaction_type: prior.transaction_type,
      material_doc: prior.material_document || prior.dr_inv_number,
      delivery_po: prior.po,
      gr_date: prior.gr_date,
      material_number: prior.material_number,
      material_description: prior.material_description,
      vam_number: prior.vam_number,
      num_packages: Math.round(totalPallets),
      operator: prior.operator,
      encoder: auth.user.name,
      plate_number: prior.plate_number,
      remarks,
      status: 'Available',
      archive_status: 'Archived',
      assigned_custodian: auth.user.name,
      custodian: auth.user.name,
      location_id: archiveLocationId,
      location_code: location ? `${location.zone}-${location.shelf}-${location.folder}` : '',
      archive_year: slot.year,
      archive_month: slot.month,
      archive_week: slot.week,
      file_sequence: slot.sequence,
      ...workflowColumns,
    };

    if (existingRecord) {
      await run(sb.from('records').update({ ...recordPayload, updated_at: nowStamp() }).eq('id', recordId));
      await run(sb.from('record_batches').delete().eq('record_id', recordId));
    } else {
      await run(sb.from('records').insert({ id: recordId, arms_ref: prior.unique_code, ...recordPayload }));
    }

    await run(sb.from('log_entries').update({ storage_location_id: archiveLocationId }).eq('id', prior.id));
    if (workflowOn && archiveLocationId) {
      await run(sb.from('log_entries').update({ record_status: 'archived', status_updated_by: auth.user.name }).eq('id', prior.id));
    }
    if (archiveLocationId && slot.year && slot.month) {
      await refreshMonthBinStatus(archiveLocationId, slot.year, slot.month, auth.user, auth.hasDbUser);
    }
    if (
      existingRecord?.location_id &&
      (existingRecord.location_id !== archiveLocationId || existingRecord.archive_year !== slot.year || existingRecord.archive_month !== slot.month)
    ) {
      await refreshMonthBinStatus(existingRecord.location_id, existingRecord.archive_year, existingRecord.archive_month, auth.user, auth.hasDbUser);
    }

    for (const side of ['left', 'right'] as const) {
      for (let index = 0; index < batchDetails[side].length; index++) {
        const batch = batchDetails[side][index];
        if (!batch.batchCode && !batch.mfgDate && !batch.sap && !batch.plCoi && !batch.sledExp) continue;
        await run(
          sb.from('record_batches').insert({
            id: uuid(),
            record_id: recordId,
            batch_code: batch.batchCode,
            prod_date: batch.mfgDate,
            exp_date: batch.sledExp,
            quantity: '',
            block_side: side,
            row_number: index + 1,
            sap: batch.sap,
            pl_coi: batch.plCoi,
          })
        );
      }
    }

    addActivity(
      auth.user,
      'log_entry',
      'Authority to Receive Archived',
      `Completed and archived ${prior.unique_code} to ${formatSlotLabelInternal(location, slot.year, slot.month, slot.week, slot.sequence)}`,
      prior.unique_code,
      'Archived',
      auth.hasDbUser
    );
    const row = await run<any>(sb.from('log_entries').select('*, users(full_name)').eq('id', prior.id).maybeSingle());
    return mapLogEntry({ ...row, created_by_name: row?.users?.full_name || '' }) as unknown as T;
  }

  // === Private: notifications ===
  if (method === 'PATCH' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 3) {
    const n = await run<any>(sb.from('notifications').select('*').eq('id', parts[2]).maybeSingle());
    if (!n) throw httpError(404, 'Notification not found');
    await run(
      sb.from('notifications').update({
        is_read: body.isRead === undefined ? n.is_read : Number(Boolean(body.isRead)),
        is_starred: body.isStarred === undefined ? n.is_starred : Number(Boolean(body.isStarred)),
      }).eq('id', n.id)
    );
    return { ok: true } as unknown as T;
  }
  if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 3) {
    await run(sb.from('notifications').delete().eq('id', parts[2]));
    return { ok: true } as unknown as T;
  }

  // === Private: storage utilization report ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'storage-utilization' && parts.length === 2) {
    const now = new Date();
    const year = Number(q.get('year')) || now.getFullYear();
    const month = Number(q.get('month')) || now.getMonth() + 1;
    const trackType = q.get('trackType') || '';
    const transactionType = q.get('transactionType') || '';

    const { startWeek, endWeek } = getMonthWeekRange(year, month);
    const monthCapacity = getMonthCapacity(year, month);

    let locQuery = sb.from('storage_locations').select('*').order('track_type').order('zone').order('shelf').order('folder');
    if (trackType) locQuery = locQuery.eq('track_type', trackType);
    const [locRows, archives, monthRecs] = await Promise.all([
      run<any[]>(locQuery),
      run<any[]>(sb.from('month_bin_archives').select('location_id,status,file_count').eq('archive_year', year).eq('archive_month', month)),
      run<any[]>(sb.from('records').select('location_id,archive_week').eq('archive_year', year).eq('archive_month', month)),
    ]);

    const archiveMap = new Map((archives || []).map(a => [a.location_id, a]));
    const counts = new Map<string, { month: number; weeks: Record<number, number> }>();
    for (const r of monthRecs || []) {
      if (!r.location_id) continue;
      const entry = counts.get(r.location_id) || { month: 0, weeks: {} };
      entry.month += 1;
      if (r.archive_week >= 1) entry.weeks[r.archive_week] = (entry.weeks[r.archive_week] || 0) + 1;
      counts.set(r.location_id, entry);
    }

    const locationIds = (locRows || []).map(l => l.id);
    const occupiedMap = new Map<string, number>();
    if (locationIds.length) {
      const occupiedRows = await run<any[]>(
        sb.from('records').select('location_id').in('location_id', locationIds).or('physical_status.is.null,physical_status.eq.Stored')
      );
      for (const row of occupiedRows || []) {
        occupiedMap.set(row.location_id, (occupiedMap.get(row.location_id) || 0) + 1);
      }
    }

    const monthNum = String(month).padStart(2, '0');
    const locations = (locRows || []).map(location => {
      const monthCount = counts.get(location.id)?.month || 0;
      const archive = archiveMap.get(location.id);
      const isArchived =
        monthCount >= monthCapacity ||
        (archive?.status === 'Archived' && Number(archive.file_count || 0) >= monthCapacity);
      const track_type = location.track_type || 'Inbound';
      const occupied = occupiedMap.get(location.id) || 0;
      const locationWeekCounts = counts.get(location.id)?.weeks || {};
      return {
        id: location.id,
        zone: location.zone,
        shelf: location.shelf,
        folder: location.folder,
        track_type,
        max_capacity: location.max_capacity,
        year,
        month,
        monthCount,
        monthStatus: isArchived ? 'Archived' : 'Open',
        available: !isArchived,
        weekCounts: locationWeekCounts,
        maxFilesPerWeek: MAX_FILES_PER_WEEK,
        maxFilesPerMonth: monthCapacity,
        binCode: `${track_type === 'Outbound' ? 'OUT' : 'INB'}27${monthNum}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`,
        occupied,
        remaining: Math.max(0, location.max_capacity - occupied),
        occupancyPercent: location.max_capacity > 0 ? Math.round((occupied / location.max_capacity) * 100) : 0,
        status: occupied >= location.max_capacity ? 'Full' : occupied > 0 ? 'Partial' : 'Empty',
      };
    });

    const shelfMap = new Map<string, { track_type: string; zone: string; shelf: string; capacity: number; occupied: number }>();
    for (const location of locations) {
      const key = `${location.track_type}\u0000${location.zone}\u0000${location.shelf}`;
      const shelf = shelfMap.get(key) || { track_type: location.track_type, zone: location.zone, shelf: location.shelf, capacity: 0, occupied: 0 };
      shelf.capacity += location.max_capacity;
      shelf.occupied += location.occupied;
      shelfMap.set(key, shelf);
    }
    const shelves = [...shelfMap.values()].map(shelf => ({
      ...shelf,
      occupancy: shelf.capacity ? Math.round((shelf.occupied / shelf.capacity) * 100) : 0,
      expansionAlert: shelf.capacity > 0 && shelf.occupied / shelf.capacity > 0.85,
    }));

    const totalCapacity = locations.reduce((sum, l) => sum + l.max_capacity, 0);
    const totalOccupied = locations.reduce((sum, l) => sum + l.occupied, 0);
    const totalOccupancy = totalCapacity ? Math.round((totalOccupied / totalCapacity) * 100) : 0;
    const expansionAlert = totalCapacity > 0 && totalOccupied / totalCapacity > 0.85;

    const trackSummary = ['Inbound', 'Outbound'].map(t => {
      const trackLocations = locations.filter(l => l.track_type === t);
      const trackCapacity = trackLocations.reduce((sum, l) => sum + l.max_capacity, 0);
      const trackOccupied = trackLocations.reduce((sum, l) => sum + l.occupied, 0);
      return {
        trackType: t,
        capacity: trackCapacity,
        occupied: trackOccupied,
        remaining: trackCapacity - trackOccupied,
        occupancyPercent: trackCapacity ? Math.round((trackOccupied / trackCapacity) * 100) : 0,
        maxPerWeek: MAX_FILES_PER_WEEK,
        maxPerMonth: MAX_FILES_PER_WEEK * 52,
        maxPerYear: MAX_FILES_PER_WEEK * 52,
        binsConfigured: trackLocations.length,
        binFormat: t === 'Outbound' ? 'OUT27MMWW-WW' : 'INB27MMWW-WW',
      };
    });

    const reviewCutoff = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
    const [flagged, oldest] = await Promise.all([
      run<any[]>(sb.from('records').select('id,retention_status,retention_date')),
      run<any[]>(sb.from('records').select('id').order('gr_date', { ascending: true }).limit(10)),
    ]);
    const candidateIds = new Set<string>((oldest || []).map(r => r.id));
    for (const r of flagged || []) {
      if (['Near Expiry', 'Disposal Due', 'Semi-Active'].includes(r.retention_status)) candidateIds.add(r.id);
      else if (r.retention_date && r.retention_date <= reviewCutoff) candidateIds.add(r.id);
    }

    let recRows: any[] = [];
    const idList = [...candidateIds];
    for (let i = 0; i < idList.length; i += 100) {
      const chunk = await run<any[]>(sb.from('records').select(recordSelect).in('id', idList.slice(i, i + 100)));
      recRows.push(...(chunk || []));
    }
    if (transactionType) recRows = recRows.filter(r => r.transaction_type === transactionType);
    recRows.sort(
      (a, b) =>
        String(a.retention_date || '').localeCompare(String(b.retention_date || '')) ||
        String(a.gr_date || '').localeCompare(String(b.gr_date || ''))
    );
    const recViews = await hydrateRecords(recRows);
    const recommendations = recViews.map((view, index) => {
      const row = recRows[index];
      if (row.storage_locations?.track_type) view.location = { ...view.location, trackType: row.storage_locations.track_type };
      const locationDisplay = view.location?.code
        ? view.location.code
        : view.location?.zone && view.location?.shelf && view.location?.folder
          ? `${view.location.zone} / ${view.location.shelf} / ${view.location.folder}`
          : 'UNASSIGNED BIN';
      return {
        ...view,
        locationDisplay,
        recommendationReason: ['Near Expiry', 'Disposal Due', 'Semi-Active'].includes(row.retention_status)
          ? row.retention_status
          : row.retention_date && row.retention_date <= reviewCutoff
            ? `Retention due by ${row.retention_date}`
            : 'Oldest records for review',
      };
    });

    return {
      locations,
      shelves,
      trackSummary,
      totalCapacity,
      occupied: totalOccupied,
      occupancy: totalOccupancy,
      expansionAlert,
      recommendations,
      maxFilesPerWeek: MAX_FILES_PER_WEEK,
      maxFilesPerMonth: monthCapacity,
      maxFilesPerYear: MAX_FILES_PER_WEEK * 52,
      currentYear: year,
      currentMonth: month,
    } as unknown as T;
  }

  // === Private: create a BIN (management only) ===
  if (method === 'POST' && parts[0] === 'private' && parts[1] === 'storage-locations' && parts.length === 2) {
    requireManagement(auth.user);
    const { zone, shelf, folder, maxCapacity } = body || {};
    const track_type = body?.track_type || body?.trackType || 'Inbound';
    const id = await upsertLocation({ zone, shelf, folder, track_type }, maxCapacity, true);
    return {
      id,
      zone,
      shelf,
      folder,
      track_type,
      max_capacity: Math.max(1, Number(maxCapacity) || DEFAULT_FOLDER_CAPACITY),
    } as unknown as T;
  }

  // === Private: encoding compliance ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'encoding-compliance' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('records').select('encoder,created_at'));
    const agg = new Map<string, number>();
    for (const r of rows || []) {
      const day = String(r.created_at || '').slice(0, 10);
      const key = `${r.encoder ?? ''}\u0000${day}`;
      agg.set(key, (agg.get(key) || 0) + 1);
    }
    const result = [...agg.entries()]
      .map(([key, entries]) => {
        const [encoder, day] = key.split('\u0000');
        return { encoder: encoder === '' ? null : encoder, day, entries };
      })
      .sort((a, b) => b.day.localeCompare(a.day) || String(a.encoder ?? '').localeCompare(String(b.encoder ?? '')));
    return result as unknown as T;
  }

  // === Private: distinct transaction types ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'transaction-types' && parts.length === 2) {
    const rows = await run<any[]>(sb.from('records').select('transaction_type').neq('transaction_type', ''));
    const types = [...new Set((rows || []).map(r => r.transaction_type).filter(Boolean))].sort();
    return types as unknown as T;
  }

  // === Private: user list (management only) ===
  if (method === 'GET' && parts[0] === 'private' && parts[1] === 'users' && parts.length === 2) {
    requireManagement(auth.user);
    const rows = await run<any[]>(
      sb.from('users').select('id,username,email,full_name,role,role_title,department').order('role').order('username')
    );
    return (rows || []).map(r => ({
      id: r.id,
      username: r.username,
      email: r.email,
      name: r.full_name,
      role: r.role,
      roleTitle: r.role_title,
      department: r.department,
    })) as unknown as T;
  }

  throw httpError(404, `API route not found: ${method} ${path}`);
}
