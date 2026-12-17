// ARMS Vercel Serverless API — catch-all function replacing server/index.js.
// All routes, response shapes, validation messages and auth semantics mirror
// the Express implementation. Mounted via vercel.json rewrite /api/(.*) -> /api/index.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import {
  sb, run, nowStamp, todayStamp, uuid, hashToken, supabaseEnvStatus,
  COOKIE, SESSION_DAYS, DEFAULT_FOLDER_CAPACITY,
  MAX_FILES_PER_WEEK,
  getMonthWeekRange, getMonthCapacity,
  sessionUser, readCookie, addActivity, httpError, parseJson,
  normalizeOutboundLineItems, normalizeOutboundChecklists,
  userView, mapLogEntry, mapRequest, mapNotification, mapActivity,
  recordSelect, hydrateRecords, recordView,
  listStorageLocations, upsertLocation, saveRecord, refreshMonthBinStatus,
  formatSlotLabel, nextLogUniqueCode, importMaterialsFromXlsx, normalizeBinId, normalizeStatus,
  resolveBinFromUniqueCode, weekTrackForDate, allocateMonthSlot,
  continuousToMonthWeek,
  RECORD_STATUSES, legacyStatusToRecordStatus, assertRecordStatusTransition,
  supportsRecordStatus,
  applyNoStoreHeaders,
} from './_lib/core.js';

// Every /api/* response — including errors and 404s — is explicitly marked
// uncacheable so Vercel's CDN and the browser can never serve a stale or
// empty cached GET snapshot (e.g. a cold-start snapshot of /api/log-entries
// taken before Supabase answered). Supabase stays the single source of truth.
const json = (res, status, payload) => {
  applyNoStoreHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
};

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
};

// Login rate limiting (best-effort per lambda instance: 10 failures / 15 min).
const loginAttempts = new Map();

const requestSource = req => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return 'unknown';
};

const isSecureRequest = req => String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';

/** CSRF protection for mutating requests (mutatingRequest in server/index.js). */
function csrfCheck(req) {
  const origin = req.headers.origin;
  if (origin) {
    const host = req.headers['x-forwarded-host'] || req.headers.host || '';
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'https';
    let originUrl;
    try { originUrl = new URL(origin); } catch { return 'Cross-origin request rejected'; }
    if (originUrl.origin !== `${proto}://${host}`) return 'Cross-origin request rejected';
  }
  if (req.headers['x-arms-request'] !== '1') return 'Request validation failed';
  return null;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (!req.body && req.readable && !req.readableEnded) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    if (!text) return {};
    try { return JSON.parse(text); } catch { return {}; }
  }
  return {};
}

const requireManagement = user => {
  if (!['management', 'admin'].includes(user.role)) throw httpError(403, 'Management role required');
};

const parseTs = value => {
  const text = String(value ?? '');
  if (!text) return new Date(0);
  return new Date(text.includes(' ') && !text.includes('T') ? text.replace(' ', 'T') + 'Z' : text);
};

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------
async function handleLogin(req, res) {
  try {
    const body = await readBody(req);
    const username = String(body?.username || body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const source = requestSource(req);
    const prior = loginAttempts.get(source) || { count: 0, until: 0 };
    if (prior.until > Date.now() && prior.count >= 10) return json(res, 429, { error: 'Too many sign-in attempts. Try again later.' });
    if (!username) return json(res, 400, { error: 'Username is required' });
    // Match the typed identifier against either column in one query:
    // 'admin.adsiait.com' hits username, 'admin.adsiait.com@local' hits email.
    const orValue = value => `"${String(value).replace(/"/g, '""')}"`;
    const user = await run(
      sb.from('users').select('*')
        .or(`username.eq.${orValue(username)},email.eq.${orValue(username)}`)
        .maybeSingle()
    );
    if (!user || !['active', 'approved'].includes(user.status || 'active') || !bcrypt.compareSync(password, user.password_hash)) {
      const count = prior.until > Date.now() ? prior.count + 1 : 1;
      loginAttempts.set(source, { count, until: Date.now() + 15 * 60 * 1000 });
      return json(res, 401, { error: 'Invalid username or password' });
    }
    loginAttempts.delete(source);
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
    await run(sb.from('sessions').insert({
      id: uuid(), user_id: user.id, token_hash: hashToken(token), expires_at: expires, last_seen_at: nowStamp(),
    }));
    res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${isSecureRequest(req) ? '; Secure' : ''}`);
    addActivity(userView(user), 'login', 'User signed in', `${user.full_name} signed in to the local archive portal`);
    json(res, 200, { user: userView(user) });
  } catch (error) {
    console.error('Login failed:', error?.stack || error);
    // Surface the real cause (missing env vars, unreachable database, missing
    // table, ...) so the UI never shows a generic "server error" again.
    json(res, 500, { error: error?.message || 'Login failed due to a server error. Please try again.' });
  }
}

export default async function handler(req, res) {
  for (const [name, value] of Object.entries(securityHeaders)) res.setHeader(name, value);
  try {
    const url = new URL(req.url, 'http://internal');
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(p => decodeURIComponent(p));
    const method = (req.method || 'GET').toUpperCase();
    const q = url.searchParams;

    // --- Session / auth middleware order (same as server/index.js) ---
    const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    if (mutating) {
      const csrfError = csrfCheck(req);
      if (csrfError) return json(res, 403, { error: csrfError });
    }
    const publicPaths = [['health'], ['session'], ['login'], ['auth', 'login']];
    const isPublic = publicPaths.some(p => p.length === parts.length && p.every((seg, i) => seg === parts[i]));
    let auth = null;
    if (!isPublic) {
      auth = await sessionUser(req);
    }

    // === Health ===
    if (method === 'GET' && parts[0] === 'health' && parts.length === 1) {
      const { count, error } = await sb.from('users').select('id', { count: 'exact', head: true });
      return json(res, 200, {
        ok: !error,
        setupRequired: !error && (count || 0) === 0,
        env: supabaseEnvStatus(),
        database: error ? error.message : 'ok',
      });
    }

    // === Session ===
    if (method === 'GET' && parts[0] === 'session' && parts.length === 1) {
      await run(sb.from('sessions').update({ last_seen_at: nowStamp() }).eq('id', auth.sessionId));
      // Sliding expiry: while the session is still valid, extend it once less
      // than half of SESSION_DAYS remains, and re-issue the cookie with a fresh
      // Max-Age so active users are never logged out mid-usage.
      const renewWindow = SESSION_DAYS * 86400000 / 2;
      if (!auth.expiresAt || new Date(auth.expiresAt).getTime() < Date.now() + renewWindow) {
        const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
        await run(sb.from('sessions').update({ expires_at: expires }).eq('id', auth.sessionId));
        const token = readCookie(req);
        if (token) res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${isSecureRequest(req) ? '; Secure' : ''}`);
      }
      return json(res, 200, { user: auth.user });
    }

    // === Login ===
    if (method === 'POST' && ((parts[0] === 'login' && parts.length === 1) || (parts[0] === 'auth' && parts[1] === 'login' && parts.length === 2))) {
      return handleLogin(req, res);
    }

    // === Storage locations (list) ===
    if (method === 'GET' && parts[0] === 'storage-locations' && parts.length === 1) {
      return json(res, 200, await listStorageLocations(q.get('year'), q.get('month'), q.get('trackType')));
    }

    // === Master materials ===
    if (method === 'GET' && parts[0] === 'master-materials' && parts.length === 1) {
      const rows = await run(sb.from('material_master').select('material_number,material_description').order('material_number'));
      return json(res, 200, rows.map(r => ({ value: r.material_number, pairedValue: r.material_description })));
    }
    if (method === 'POST' && parts[0] === 'master-materials' && parts[1] === 'import-xlsx' && parts.length === 2) {
      try {
        requireManagement(auth.user);
        const count = await importMaterialsFromXlsx();
        return json(res, 200, { message: `Successfully seeded ${count} SKUs` });
      } catch (error) {
        return json(res, error.status || 500, { error: error.message });
      }
    }

    // === Master options (dropdown categories) ===
    if (method === 'GET' && parts[0] === 'master-options' && parts.length === 1) {
      const category = String(q.get('category') || '').trim();
      const rows = await run(
        category
          ? sb.from('dropdown_options').select('value,paired_value').eq('category', category).order('value')
          : sb.from('dropdown_options').select('value,paired_value').order('category').order('value')
      );
      return json(res, 200, rows.map(r => ({ value: r.value, pairedValue: r.paired_value })));
    }
    if (method === 'POST' && parts[0] === 'master-options' && parts.length === 1) {
      const body = await readBody(req);
      const category = String(body?.category || '').trim();
      const value = String(body?.value || '').trim();
      const pairedValue = String(body?.pairedValue ?? '').trim();
      const allowed = ['material_number', 'material_description', 'vam_number', 'vendor_site_number', 'plate_number', 'pallet_count'];
      if (!allowed.includes(category) || !value) return json(res, 400, { error: 'A valid category and value are required' });
      await run(sb.from('dropdown_options').upsert(
        { id: uuid(), category, value, paired_value: pairedValue },
        { onConflict: 'category,value' }
      ));
      if (category === 'material_number' && pairedValue) {
        await run(sb.from('material_master').upsert({ material_number: value, material_description: pairedValue }, { onConflict: 'material_number' }));
      }
      if (category === 'material_description' && pairedValue) {
        await run(sb.from('material_master').upsert({ material_number: pairedValue, material_description: value }, { onConflict: 'material_number' }));
      }
      const rows = await run(sb.from('dropdown_options').select('value,paired_value').eq('category', category).order('value'));
      return json(res, 200, rows.map(r => ({ value: r.value, pairedValue: r.paired_value })));
    }

    // === Logout ===
    if (method === 'POST' && parts[0] === 'logout' && parts.length === 1) {
      if (auth?.user) addActivity(auth.user, 'logout', 'User signed out', `${auth.user.name} signed out of the local archive portal`);
      const token = readCookie(req);
      if (token) await run(sb.from('sessions').delete().eq('token_hash', hashToken(decodeURIComponent(token))));
      res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
      return json(res, 200, { ok: true });
    }

    // === Private: dashboard aggregate ===
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'data' && parts.length === 2) {
      const recordRows = await run(sb.from('records').select(recordSelect).order('created_at', { ascending: false }));
      const [records, requests, notifications, dailyLogs, logEntries, activities, sessions] = await Promise.all([
        hydrateRecords(recordRows),
        run(sb.from('borrow_requests').select('*').order('created_at', { ascending: false })),
        run(sb.from('notifications').select('*').order('created_at', { ascending: false })),
        run(sb.from('log_counts').select('*').order('created_at', { ascending: false })),
        run(sb.from('log_entries').select('*, users(full_name)').order('created_at', { ascending: false })),
        run(sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100)),
        run(sb.from('sessions').select('last_seen_at,expires_at,users(id,full_name,email,role)')),
      ]);
      const cutoff = Date.now() - 120000;
      const seen = new Set();
      const activeUsers = [];
      for (const s of sessions) {
        if (!s.users || seen.has(s.users.id)) continue;
        if (new Date(s.expires_at) <= new Date()) continue;
        if (parseTs(s.last_seen_at).getTime() < cutoff) continue;
        seen.add(s.users.id);
        activeUsers.push({ userId: s.users.id, name: s.users.full_name, email: s.users.email, role: s.users.role, onlineAt: s.last_seen_at });
      }
      const storageLocations = await listStorageLocations(undefined, undefined, undefined);
      return json(res, 200, {
        user: auth.user,
        records,
        requests: requests.map(mapRequest),
        notifications: notifications.map(mapNotification),
        dailyLogs: dailyLogs.map(r => ({ id: r.id, date: r.date, inbound: r.inbound, outbound: r.outbound, scrap: r.scrap, inventory: r.inventory, rhTemp: r.rh_temp, rackInspections: r.rack_inspections, mhePreOps: r.mhe_pre_ops, submittedBy: r.submitted_by, submittedAt: r.created_at })),
        logEntries: logEntries.map(mapLogEntry),
        activities: activities.map(mapActivity),
        activeUsers,
        storageLocations,
      });
    }

    // === Private: individual list endpoints (Live Sync polls) ===
    // The frontend polls each list independently; they previously 404'd, which
    // forced the UI to live off the localStorage cache and made freshly saved
    // rows "disappear" until a full bootstrap. Every handler goes through
    // run(): a transient Supabase failure THROWS and is returned as an HTTP
    // 500 by the outer handler — never as a silent empty array that would
    // wipe the client's visible list.
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 2) {
      const rows = await run(sb.from('records').select(recordSelect).order('created_at', { ascending: false }));
      return json(res, 200, await hydrateRecords(rows));
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 2) {
      const rows = await run(sb.from('log_entries').select('*, users(full_name)').order('created_at', { ascending: false }));
      return json(res, 200, rows.map(mapLogEntry));
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 2) {
      const rows = await run(sb.from('notifications').select('*').order('created_at', { ascending: false }));
      return json(res, 200, rows.map(mapNotification));
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'borrow-requests' && parts.length === 2) {
      const rows = await run(sb.from('borrow_requests').select('*').order('created_at', { ascending: false }));
      return json(res, 200, rows.map(mapRequest));
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'activities' && parts.length === 2) {
      const rows = await run(sb.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100));
      return json(res, 200, rows.map(mapActivity));
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'active-users' && parts.length === 2) {
      const sessions = await run(sb.from('sessions').select('last_seen_at,expires_at,users(id,full_name,email,role)'));
      const cutoff = Date.now() - 120000;
      const seen = new Set();
      const activeUsers = [];
      for (const s of sessions) {
        if (!s.users || seen.has(s.users.id)) continue;
        if (new Date(s.expires_at) <= new Date()) continue;
        if (parseTs(s.last_seen_at).getTime() < cutoff) continue;
        seen.add(s.users.id);
        activeUsers.push({ userId: s.users.id, name: s.users.full_name, email: s.users.email, role: s.users.role, onlineAt: s.last_seen_at });
      }
      return json(res, 200, activeUsers);
    }
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'log-counts' && parts.length === 2) {
      const rows = await run(sb.from('log_counts').select('*').order('created_at', { ascending: false }));
      return json(res, 200, rows.map(r => ({ id: r.id, date: r.date, inbound: r.inbound, outbound: r.outbound, scrap: r.scrap, inventory: r.inventory, rhTemp: r.rh_temp, rackInspections: r.rack_inspections, mhePreOps: r.mhe_pre_ops, submittedBy: r.submitted_by, submittedAt: r.created_at })));
    }

    // === Private: heartbeat ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'heartbeat' && parts.length === 2) {
      await run(sb.from('sessions').update({ last_seen_at: nowStamp() }).eq('id', auth.sessionId));
      return json(res, 200, { ok: true });
    }

    // === Private: records CRUD ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 2) {
      try {
        const body = await readBody(req);
        const id = await saveRecord(body, auth.user);
        const row = await run(sb.from('records').select(recordSelect).eq('id', id).maybeSingle());
        const [saved] = await hydrateRecords([row]);
        addActivity(auth.user, 'upload', 'Record registered', `Registered ${saved.armsRef}`, saved.armsRef, 'Available');
        return json(res, 201, saved);
      } catch (e) { return json(res, e.status || 400, { error: e.message }); }
    }
    if (method === 'PUT' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 3) {
      try {
        const body = await readBody(req);
        await saveRecord(body, auth.user, parts[2]);
        const row = await run(sb.from('records').select(recordSelect).eq('id', parts[2]).maybeSingle());
        const [saved] = await hydrateRecords([row]);
        return json(res, 200, saved);
      } catch (e) { return json(res, e.status || 400, { error: e.message }); }
    }
    if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'records' && parts.length === 3) {
      requireManagement(auth.user);
      const row = await run(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
      if (row?.physical_status === 'Borrowed') return json(res, 409, { error: 'Return the physical file before deleting it' });
      await run(sb.from('records').delete().eq('id', parts[2]));
      if (row) await refreshMonthBinStatus(row.location_id, row.archive_year, row.archive_month, auth.user);
      return json(res, 200, { ok: true });
    }

    // === Private: record-status workflow transition for a file record ===
    // Body: { status: 'pending_archive'|'archived'|'borrowed', binId?, reason? }
    // 'archived' allows optional BIN: when a BIN is posted the record is routed
    // into its YY+WW week track; when absent, the record is marked archived but
    // awaits physical archiving (location_id null, slot empty).
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'status' && parts.length === 4) {
      const row = await run(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
      if (!row) return json(res, 404, { error: 'Record not found' });
      const input = await readBody(req);
      const toStatus = normalizeStatus(input?.status);
      const fromStatus = legacyStatusToRecordStatus(row);
      let binId = normalizeBinId(input?.binId ?? input?.locationId) || row.location_id || null;
      let bin = null;
      let autoSlot = null;
      if (binId) {
        bin = await run(sb.from('storage_locations').select('*').eq('id', binId).maybeSingle());
        if (!bin) binId = null;
      }
      if (!binId && toStatus === 'archived') {
        // Auto-routing: the system, never the user, picks the designated BIN
        // from the 9-digit unique code (YYWWSSSSS) and transaction type.
        const resolved = await resolveBinFromUniqueCode(row.arms_ref, row.transaction_type);
        if (resolved.binId) { binId = resolved.binId; bin = resolved.bin; autoSlot = resolved.slot; }
      }
      if (!RECORD_STATUSES.includes(toStatus)) {
        return json(res, 400, { error: `Invalid record status: ${toStatus || '(missing)'}` });
      }
      if (toStatus === 'borrowed' && row.physical_status === 'Borrowed') {
        // Physical borrow already owns this state — nothing to transition.
        return json(res, 400, { error: 'File is already borrowed' });
      }
      if (!await supportsRecordStatus()) {
        return json(res, 503, { error: 'Record status workflow is not installed yet — run the 20261212_record_status_workflow migration.' });
      }
      try {
        assertRecordStatusTransition(fromStatus, toStatus, Boolean(binId));
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
      const stamp = nowStamp();
      const statusPatch = { record_status: toStatus, status_updated_by: auth.user.name };
      try {
        if (toStatus === 'archived') {
          // Optional BIN: archive with location_id null when no BIN assigned
          // Normalize incoming continuous week to month-relative for comparison with stored archive_week
          const slotYear = autoSlot ? autoSlot.year : weekTrackForDate(row.gr_date).year;
          const slotMonth = autoSlot ? autoSlot.month : weekTrackForDate(row.gr_date).month;
          const slotWeekContinuous = autoSlot ? autoSlot.week : weekTrackForDate(row.gr_date).week;
          const slotWeekMonthRelative = continuousToMonthWeek(slotWeekContinuous, slotYear, slotMonth);
          const sameSlot = binId && row.location_id === binId && row.archive_year && row.archive_month && row.archive_week && row.file_sequence &&
            row.archive_year === slotYear && row.archive_month === slotMonth && Number(row.archive_week) === slotWeekMonthRelative;
          const slot = !binId
            ? { year: null, month: null, week: null, sequence: null }
            : autoSlot
              ? await allocateMonthSlot(binId, row.id, { year: autoSlot.year, month: autoSlot.month, week: autoSlot.week, sequence: null })
              : await allocateMonthSlot(binId, row.id, weekTrackForDate(row.gr_date));
          const locationCode = bin ? `${bin.zone}-${bin.shelf}-${bin.folder}` : '';
          await run(sb.from('records').update({
            ...statusPatch,
            status: 'Available', archive_status: 'Archived',
            location_id: binId, location_code: locationCode,
            archive_year: slot.year, archive_month: slot.month, archive_week: slot.week, file_sequence: slot.sequence,
            updated_at: stamp,
          }).eq('id', row.id));
          if (slot.year && slot.month) await refreshMonthBinStatus(binId, slot.year, slot.month, auth.user);
          if (row.location_id && row.location_id !== binId) {
            await refreshMonthBinStatus(row.location_id, row.archive_year, row.archive_month, auth.user);
          }
          const binLabel = binId && bin ? ` to ${formatSlotLabel(bin, slot.year, slot.month, slot.week, slot.sequence)}` : '';
          addActivity(auth.user, 'archive', 'File Archived', `Archived ${row.arms_ref}${binLabel}`, row.arms_ref, 'Archived');
        } else {
          // pending_archive (post) / borrowed (pull-out) — legacy mirror keeps
          // the existing consumers (FIND FILE badges, borrow checks) consistent.
          const legacyPatch = toStatus === 'borrowed' ? { status: 'Borrowed' } : {};
          await run(sb.from('records').update({ ...statusPatch, ...legacyPatch, updated_at: stamp }).eq('id', row.id));
          addActivity(auth.user, 'status', 'File Status Updated', `${row.arms_ref} status set to ${toStatus}`, row.arms_ref, toStatus);
        }
        const fresh = await run(sb.from('records').select(recordSelect).eq('id', row.id).maybeSingle());
        const [saved] = await hydrateRecords([fresh]);
        return json(res, 200, saved);
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
    }

    // === Private: borrow requests ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'borrow-requests' && parts.length === 2) {
      const body = await readBody(req);
      const input = body || {};
      const record = await run(sb.from('records').select('*').eq('arms_ref', input.armsRef).maybeSingle());
      if (!record || record.status !== 'Available' || record.physical_status === 'Borrowed') return json(res, 400, { error: 'File is missing, borrowed, or unavailable' });
      const year = new Date().getFullYear();
      const seriesRows = await run(sb.from('borrow_requests').select('transaction_series').like('transaction_series', `${year}-%`));
      const next = seriesRows.reduce((max, r) => Math.max(max, Number(String(r.transaction_series).slice(5)) || 0), 0) + 1;
      const series = `${year}-${String(next).padStart(3, '0')}`;
      const id = uuid();
      await run(sb.from('borrow_requests').insert({
        id, transaction_series: series, arms_ref: input.armsRef, record_id: record.id,
        family_name: input.familyName, given_name: input.givenName, designation: input.designation,
        purpose: input.purpose, request_date: input.date,
      }));
      await run(sb.from('records').update({ status: 'Pending', updated_at: nowStamp() }).eq('id', record.id));
      await run(sb.from('notifications').insert({
        id: uuid(), title: 'Pending Approval',
        message: `Requisition to borrow ARMS Ref. ${input.armsRef} is pending approval.`,
        transaction_series: series, arms_ref: input.armsRef, status: 'Pending', is_starred: 1,
        borrow_request_id: id, borrower_name: `${input.givenName} ${input.familyName}`,
        designation: input.designation, purpose: input.purpose,
      }));
      addActivity(auth.user, 'borrow', 'Pull-Out Request Submitted', `Requested ${input.armsRef} for ${input.purpose} (${series})`, input.armsRef, 'Pending');
      return json(res, 201, { transactionSeries: series, armsRef: input.armsRef });
    }

    // === Private: requisition decision ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'notifications' && parts[3] === 'decision' && parts.length === 4) {
      requireManagement(auth.user);
      const body = await readBody(req);
      const { decision } = body || {};
      const n = await run(sb.from('notifications').select('*').eq('id', parts[2]).maybeSingle());
      if (!n?.borrow_request_id || !['approve', 'reject'].includes(decision)) return json(res, 400, { error: 'Invalid requisition decision' });
      const approved = decision === 'approve';
      const title = approved ? 'Request Approved' : 'Request Rejected';
      const status = approved ? 'Approved' : 'Rejected';
      await run(sb.from('borrow_requests').update({
        status,
        approved_by: approved ? auth.user.name : null,
        approved_by_id: approved ? auth.user.id : null,
        approved_date: approved ? new Date().toISOString().slice(0, 10) : null,
        updated_at: nowStamp(),
      }).eq('id', n.borrow_request_id));
      const recordRow = await run(sb.from('records').select('*').eq('arms_ref', n.arms_ref).maybeSingle());
      const workflowOn = await supportsRecordStatus();
      const recordPayload = approved
        ? {
            status: 'Borrowed', physical_status: 'Borrowed', physical_staff_name: n.borrower_name, physical_borrowed_at: nowStamp(), updated_at: nowStamp(),
            // Workflow: archived -> borrowed when the file sits in the archived stage.
            ...(workflowOn && recordRow && legacyStatusToRecordStatus(recordRow) === 'archived' ? { record_status: 'borrowed', status_updated_by: auth.user.name } : {}),
          }
        : {
            status: 'Available', physical_status: 'Stored', physical_returned_at: nowStamp(), updated_at: nowStamp(),
            ...(workflowOn && recordRow && legacyStatusToRecordStatus(recordRow) === 'borrowed' && recordRow.location_id ? { record_status: 'archived', status_updated_by: auth.user.name } : {}),
          };
      await run(sb.from('records').update(recordPayload).eq('arms_ref', n.arms_ref));
      await run(sb.from('notifications').update({
        status, title, message: `${n.arms_ref} was ${status.toLowerCase()} by ${auth.user.name}.`, is_read: 1,
      }).eq('id', n.id));
      addActivity(auth.user, approved ? 'approval' : 'reject', title, `${auth.user.name} ${status.toLowerCase()} request for ${n.arms_ref}`, n.arms_ref, status);
      return json(res, 200, { ok: true });
    }

    // === Private: return a borrowed file ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'return' && parts.length === 4) {
      const record = await run(sb.from('records').select('*').eq('arms_ref', parts[2]).maybeSingle());
      if (!record || record.status !== 'Borrowed') return json(res, 400, { error: 'File is not currently borrowed' });
      const location = record.location_id
        ? await run(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
        : null;
      const slotPos = formatSlotLabel(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
      const returnedAt = new Date().toISOString();
      const workflowOn = await supportsRecordStatus();
      await run(sb.from('records').update({
        status: 'Available', physical_status: 'Stored', physical_returned_at: returnedAt, updated_at: nowStamp(),
        // Workflow: borrowed -> archived (BIN retained on the row satisfies the trigger).
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'borrowed' && record.location_id ? { record_status: 'archived', status_updated_by: auth.user.name } : {}),
      }).eq('id', record.id));
      await run(sb.from('borrow_requests').update({ status: 'Returned', updated_at: nowStamp() }).eq('arms_ref', record.arms_ref).eq('status', 'Approved'));
      await run(sb.from('notifications').insert({
        id: uuid(), title: 'File Check-In Completed',
        message: `${record.arms_ref} was returned to ${slotPos}.`,
        arms_ref: record.arms_ref, status: 'System',
      }));
      addActivity(auth.user, 'return', 'File Returned to Archive', `${record.arms_ref} checked back into ${slotPos}`, record.arms_ref, 'Stored');
      return json(res, 200, { ok: true });
    }

    // === Private: physical borrow / return ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'physical-borrow' && parts.length === 4) {
      const record = await run(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
      const body = await readBody(req);
      const staffName = String(body?.staffName || '').trim().slice(0, 160);
      const notes = String(body?.notes || '').trim().slice(0, 1000);
      const rawTimestamp = String(body?.borrowedAt || '').trim();
      let borrowedAt = new Date().toISOString();
      if (rawTimestamp) {
        const parsed = new Date(rawTimestamp);
        if (Number.isNaN(parsed.getTime())) return json(res, 400, { error: 'Invalid borrow timestamp' });
        borrowedAt = parsed.toISOString();
      }
      if (!record) return json(res, 404, { error: 'Archived file not found' });
      if (record.status === 'Pending') return json(res, 409, { error: 'This file has a pending pull-out requisition' });
      if (record.physical_status === 'Borrowed' || record.status === 'Borrowed') return json(res, 409, { error: 'This physical file is already borrowed and its BIN slot is locked' });
      if (!staffName) return json(res, 400, { error: 'Borrower staff name is required' });
      const location = record.location_id
        ? await run(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
        : null;
      const slotPos = formatSlotLabel(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
      const workflowOn = await supportsRecordStatus();
      await run(sb.from('records').update({
        physical_status: 'Borrowed', physical_staff_name: staffName, physical_borrowed_at: borrowedAt,
        physical_returned_at: null, physical_borrow_notes: notes, updated_at: nowStamp(),
        // Workflow: archived -> borrowed when the file sits in the archived stage.
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'archived' ? { record_status: 'borrowed', status_updated_by: auth.user.name } : {}),
      }).eq('id', record.id));
      addActivity(auth.user, 'borrow', 'Physical File Marked Borrowed', `${record.arms_ref} marked borrowed by ${staffName} (${slotPos} locked)${notes ? ` · Notes: ${notes}` : ''}`, record.arms_ref, 'Borrowed');
      const row = await run(sb.from('records').select(recordSelect).eq('id', record.id).maybeSingle());
      const [saved] = await hydrateRecords([row]);
      return json(res, 200, saved);
    }
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'records' && parts[3] === 'physical-return' && parts.length === 4) {
      const record = await run(sb.from('records').select('*').eq('id', parts[2]).maybeSingle());
      if (!record) return json(res, 404, { error: 'Archived file not found' });
      if (record.physical_status !== 'Borrowed' && record.status !== 'Borrowed') return json(res, 409, { error: 'This physical file is already stored' });
      const location = record.location_id
        ? await run(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', record.location_id).maybeSingle())
        : null;
      const slotPos = formatSlotLabel(location, record.archive_year, record.archive_month, record.archive_week, record.file_sequence);
      const returnedAt = new Date().toISOString();
      const workflowOn = await supportsRecordStatus();
      await run(sb.from('records').update({
        status: 'Available', physical_status: 'Stored', physical_returned_at: returnedAt, updated_at: nowStamp(),
        // Workflow: borrowed -> archived (BIN retained on the row satisfies the trigger).
        ...(workflowOn && legacyStatusToRecordStatus(record) === 'borrowed' && record.location_id ? { record_status: 'archived', status_updated_by: auth.user.name } : {}),
      }).eq('id', record.id));
      await run(sb.from('borrow_requests').update({ status: 'Returned', updated_at: nowStamp() }).eq('arms_ref', record.arms_ref).eq('status', 'Approved'));
      addActivity(auth.user, 'return', 'Physical File Marked Returned', `${record.arms_ref} returned to ${slotPos} (was borrowed by ${record.physical_staff_name || 'staff'})`, record.arms_ref, 'Stored');
      const row = await run(sb.from('records').select(recordSelect).eq('id', record.id).maybeSingle());
      const [saved] = await hydrateRecords([row]);
      return json(res, 200, saved);
    }

    // === Private: daily log counts ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-counts' && parts.length === 2) {
      const d = await readBody(req);
      const id = uuid();
      await run(sb.from('log_counts').insert({
        id, date: d.date, inbound: Number(d.inbound) || 0, outbound: Number(d.outbound) || 0,
        scrap: Number(d.scrap) || 0, inventory: Number(d.inventory) || 0, rh_temp: Number(d.rhTemp) || 0,
        rack_inspections: Number(d.rackInspections) || 0, mhe_pre_ops: Number(d.mhePreOps) || 0,
        submitted_by: auth.user.name, user_id: auth.user.id,
      }));
      addActivity(auth.user, 'log_count', 'Daily Log Count Recorded', `Shift counts logged: ${d.inbound} Inbound, ${d.outbound} Outbound, ${d.scrap} Scrap, ${d.inventory} Inventory`, null, 'Shift Log');
      return json(res, 201, { id });
    }

    // === Private: create Pre-Print log entry (Inbound / Outbound) ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 2) {
      const input = await readBody(req);
      const transactionType = String(input.transactionType || '').trim();
      if (!['Inbound', 'Outbound'].includes(transactionType)) return json(res, 400, { error: 'Transaction must be Inbound or Outbound' });
      if (transactionType === 'Inbound') {
        const required = [
          ['Select Transaction', transactionType], ['MATERIAL No.', input.materialNumber],
          ['MATERIAL DESCRIPTION', input.materialDescription], ['DATE', input.date],
          ['DR/INV No.', input.drInvNumber], ['VAM No.', input.vamNumber],
          ['PO / OBD No.', input.po], ['PRO No. (PRD No.)', input.proNumber], ['PL/CV No.', input.plateNumber],
        ];
        const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
        if (missing.length) return json(res, 400, { error: 'Complete all required fields: ' + missing.join(', ') });
      } else {
        const required = [
          ['Select Transaction', transactionType], ['DATE', input.date], ['DESTINATION', input.destination],
          ['SHIPPING LINE', input.shippingLine], ['TRUCKER', input.trucker], ['VAN/PLATE NUMBER', input.vanPlateNumber],
          ['CY LOCATION', input.cyLocation], ['TYPE (WV/CV)', input.vanType], ['SEAL NUMBER', input.sealNumber],
          ['FO NUMBER', input.foNumber], ['ACTIVITY TYPE', input.activityType], ['CARGO TYPE', input.cargoType],
        ];
        const missing = required.filter(([, value]) => !String(value ?? '').trim()).map(([label]) => label);
        if (missing.length) return json(res, 400, { error: 'Complete all required fields: ' + missing.join(', ') });
      }
      // BIN is optional: empty/placeholder values normalize to null and skip the
      // storage_locations lookup; a stale BIN id is cleared to null, not an error.
      let locationId = normalizeBinId(input.locationId);
      if (locationId && !await run(sb.from('storage_locations').select('id').eq('id', locationId).maybeSingle())) {
        locationId = null;
      }
      try {
        const uniqueCode = await nextLogUniqueCode(input.date);
        const id = uuid();
        if (transactionType === 'Inbound') {
          await run(sb.from('log_entries').insert({
            id, unique_code: uniqueCode, storage_location_id: locationId, transaction_type: transactionType,
            material_number: String(input.materialNumber || '').trim(),
            material_description: String(input.materialDescription || '').trim(),
            gr_date: String(input.date || '').trim(), po: String(input.po || '').trim(),
            dr_inv_number: String(input.drInvNumber || '').trim(), pro_number: String(input.proNumber || '').trim(),
            vam_number: String(input.vamNumber || '').trim(), plate_number: String(input.plateNumber || '').trim(),
            operator: '',
            checked_by: String(input.checkedBy || '').trim(),
            verified_by: String(input.verifiedBy || '').trim(),
            received_by: String(input.receivedBy || '').trim(),
            approved_by: String(input.approvedBy || '').trim(),
            prepared_by: String(input.preparedBy || '').trim(),
            created_by: auth.user.id,
          }));
        } else {
          await run(sb.from('log_entries').insert({
            id, unique_code: uniqueCode, storage_location_id: locationId, transaction_type: transactionType,
            material_number: String(input.materialNumber || '').trim(),
            material_description: String(input.materialDescription || '').trim(),
            gr_date: String(input.date || '').trim(), po: String(input.po || '').trim(),
            dr_inv_number: String(input.drInvNumber || '').trim(), pro_number: String(input.proNumber || '').trim(),
            vam_number: String(input.vamNumber || '').trim(), plate_number: String(input.plateNumber || '').trim(),
            operator: String(input.operator || '').trim(),
            destination: String(input.destination || '').trim(),
            shipping_line: String(input.shippingLine || '').trim(),
            van_plate_number: String(input.vanPlateNumber || '').trim(),
            cy_location: String(input.cyLocation || '').trim(),
            van_type: String(input.vanType || 'WV').trim(),
            fo_number: String(input.foNumber || '').trim(),
            activity_type: String(input.activityType || 'STRIPPING/UNLOADING').trim(),
            trucker: String(input.trucker || '').trim(),
            driver: String(input.driver || '').trim(),
            helper: String(input.helper || '').trim(),
            si_number: String(input.siNumber || '').trim(),
            seal_number: String(input.sealNumber || '').trim(),
            outbound_number: String(input.outboundNumber || '').trim(),
            type_of_movement: String(input.typeOfMovement || 'OUTBOUND').trim(),
            starting_time: String(input.startingTime || '').trim(),
            time_finished: String(input.timeFinished || '').trim(),
            cargo_type: String(input.cargoType || '').trim(),
            checked_by: String(input.checkedBy || '').trim(),
            verified_by: String(input.verifiedBy || '').trim(),
            received_by: String(input.receivedBy || '').trim(),
            item_rows: JSON.stringify(input.itemRows || []),
            loading_time_s: String(input.loadingTimeS || '').trim(),
            loading_time_f: String(input.loadingTimeF || '').trim(),
            trucker_rep: String(input.truckerRep || '').trim(),
            trucker_rep_date: String(input.truckerRepDate || '').trim(),
            trucker_rep_time: String(input.truckerRepTime || '').trim(),
            picked_by: String(input.pickedBy || '').trim(),
            counted_checked_by: String(input.countedCheckedBy || '').trim(),
            loaded_by: String(input.loadedBy || '').trim(),
            validated_by: String(input.validatedBy || '').trim(),
            prepared_by: String(input.preparedBy || '').trim(),
            approved_by: String(input.approvedBy || '').trim(),
            created_by: auth.user.id,
          }));
        }
        addActivity(auth.user, 'log_entry', 'Pre-Print Log Entry Created', `Created ${transactionType} for ${uniqueCode}`, uniqueCode, 'Pre-Print');
        const row = await run(sb.from('log_entries').select('*, users(full_name)').eq('id', id).maybeSingle());
        return json(res, 201, mapLogEntry({ ...row, created_by_name: row.users?.full_name || '' }));
      } catch (error) {
        return json(res, 500, { error: error.message });
      }
    }

    // === Private: delete a log entry ===
    if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'log-entries' && parts.length === 3) {
      await run(sb.from('log_entries').delete().eq('id', parts[2]));
      return json(res, 200, { ok: true });
    }

    // === Private: record-status workflow transition for a log entry ===
    // Body: { status: 'pending_archive'|'archived'|'borrowed', binId?, reason? }
    // pending_archive posts the Pre-Print; archived performs the full archive
    // (slot allocation + record upsert) — the compact path of the ATR endpoint
    // below, which remains available for detailed completion forms.
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts[3] === 'status' && parts.length === 4) {
      const prior = await run(sb.from('log_entries').select('*').eq('id', parts[2]).maybeSingle());
      if (!prior) return json(res, 404, { error: 'Log entry not found' });
      const input = await readBody(req);
      const toStatus = normalizeStatus(input?.status);
      const fromStatus = legacyStatusToRecordStatus(prior);
      // Designated BIN: an explicitly posted BIN wins, otherwise keep the
      // entry's existing assignment. A stale BIN id degrades to unassigned.
      let binId = normalizeBinId(input?.binId ?? input?.locationId) || prior.storage_location_id || null;
      let bin = null;
      let autoSlot = null;
      if (binId) {
        bin = await run(sb.from('storage_locations').select('*').eq('id', binId).maybeSingle());
        if (!bin) binId = null;
      }
      if (!binId && toStatus === 'archived') {
        // Auto-routing: the system, never the user, picks the designated BIN
        // from the 9-digit unique code (YYWWSSSSS) and transaction type.
        const resolved = await resolveBinFromUniqueCode(prior.unique_code, prior.transaction_type);
        if (resolved.binId) { binId = resolved.binId; bin = resolved.bin; autoSlot = resolved.slot; }
      }
      if (!RECORD_STATUSES.includes(toStatus)) {
        return json(res, 400, { error: `Invalid record status: ${toStatus || '(missing)'}` });
      }
      if (!await supportsRecordStatus()) {
        return json(res, 503, { error: 'Record status workflow is not installed yet — run the 20261212_record_status_workflow migration.' });
      }
      try {
        assertRecordStatusTransition(fromStatus, toStatus, Boolean(binId));
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
      const stamp = nowStamp();
      const statusPatch = { record_status: toStatus, status_updated_at: stamp, status_updated_by: auth.user.name };
      try {
        if (toStatus === 'pending_archive') {
          // Post — keep the legacy status mirror in sync ('Pre-Print' → 'Posted').
          const legacyPatch = prior.status === 'Pre-Print' ? { status: 'Posted' } : {};
          await run(sb.from('log_entries').update({ ...statusPatch, ...legacyPatch }).eq('id', prior.id));
          addActivity(auth.user, 'log_entry', 'Log Entry Posted', `${prior.unique_code} posted — pending for archive`, prior.unique_code, 'Posted');
        } else if (toStatus === 'archived') {
          const existingRecord = await run(sb.from('records').select('*').eq('arms_ref', prior.unique_code).maybeSingle());
          const recordId = existingRecord?.id || uuid();
          if (existingRecord?.physical_status === 'Borrowed') {
            throw httpError(400, 'Return the borrowed file before archiving it');
          }
          // Normalize incoming continuous week to month-relative for comparison with stored archive_week
          const slotYear = autoSlot ? autoSlot.year : weekTrackForDate(prior.gr_date).year;
          const slotMonth = autoSlot ? autoSlot.month : weekTrackForDate(prior.gr_date).month;
          const slotWeekContinuous = autoSlot ? autoSlot.week : weekTrackForDate(prior.gr_date).week;
          const slotWeekMonthRelative = continuousToMonthWeek(slotWeekContinuous, slotYear, slotMonth);
          const sameSlot = existingRecord && existingRecord.location_id === binId &&
            existingRecord.archive_year && existingRecord.archive_month && existingRecord.archive_week && existingRecord.file_sequence &&
            existingRecord.archive_year === slotYear && existingRecord.archive_month === slotMonth && Number(existingRecord.archive_week) === slotWeekMonthRelative;
          const slot = sameSlot
            ? { year: existingRecord.archive_year, month: existingRecord.archive_month, week: existingRecord.archive_week, sequence: existingRecord.file_sequence }
            : autoSlot
              ? await allocateMonthSlot(binId, recordId, { year: autoSlot.year, month: autoSlot.month, week: autoSlot.week, sequence: null })
              : await allocateMonthSlot(binId, recordId, weekTrackForDate(prior.gr_date));
          await run(sb.from('log_entries').update({
            ...statusPatch,
            status: 'Archived', archived_at: stamp,
            storage_location_id: binId,
          }).eq('id', prior.id));
          const recordPayload = {
            transaction_type: prior.transaction_type,
            material_doc: prior.material_document || prior.dr_inv_number,
            delivery_po: prior.po, gr_date: prior.gr_date,
            material_number: prior.material_number, material_description: prior.material_description,
            vam_number: prior.vam_number, num_packages: 0,
            operator: prior.operator, encoder: auth.user.name, plate_number: prior.plate_number,
            physical_status: existingRecord?.physical_status === 'Borrowed' ? 'Borrowed' : 'Stored',
            remarks: prior.remarks || '', status: 'Available', archive_status: 'Archived',
            assigned_custodian: auth.user.name, custodian: auth.user.name,
            location_id: binId, location_code: bin ? `${bin.zone}-${bin.shelf}-${bin.folder}` : '',
            archive_year: slot.year, archive_month: slot.month, archive_week: slot.week, file_sequence: slot.sequence,
            record_status: 'archived', status_updated_by: auth.user.name,
          };
          if (existingRecord) {
            await run(sb.from('records').update({ ...recordPayload, updated_at: stamp }).eq('id', recordId));
          } else {
            await run(sb.from('records').insert({ id: recordId, arms_ref: prior.unique_code, ...recordPayload }));
          }
          if (slot.year && slot.month) await refreshMonthBinStatus(binId, slot.year, slot.month, auth.user);
          if (existingRecord?.location_id && (existingRecord.location_id !== binId || existingRecord.archive_year !== slot.year || existingRecord.archive_month !== slot.month)) {
            await refreshMonthBinStatus(existingRecord.location_id, existingRecord.archive_year, existingRecord.archive_month, auth.user);
          }
          addActivity(auth.user, 'log_entry', 'Log Entry Archived', `Archived ${prior.unique_code} to ${formatSlotLabel(bin, slot.year, slot.month, slot.week, slot.sequence)}`, prior.unique_code, 'Archived');
        } else {
          // Generic transitions (e.g. archived -> borrowed) — legacy columns untouched.
          await run(sb.from('log_entries').update(statusPatch).eq('id', prior.id));
          addActivity(auth.user, 'log_entry', 'Log Entry Status Updated', `${prior.unique_code} status set to ${toStatus}`, prior.unique_code, toStatus);
        }
        const row = await run(sb.from('log_entries').select('*, users(full_name)').eq('id', prior.id).maybeSingle());
        return json(res, 200, mapLogEntry({ ...row, created_by_name: row.users?.full_name || '' }));
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
    }

    // === Private: archive a log entry (Authority to Receive) ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'log-entries' && parts[3] === 'archive' && parts.length === 4) {
      const prior = await run(sb.from('log_entries').select('*').eq('id', parts[2]).maybeSingle());
      if (!prior) return json(res, 404, { error: 'Log entry not found' });
      const input = await readBody(req);
      const choice = value => ['OK', 'NOT OK', ''].includes(value) ? value : '';
      const conditions = {
        materialCondition: choice(input.materialCondition), truckCvCondition: choice(input.truckCvCondition),
        noInfestation: choice(input.noInfestation), truckCvOdor: choice(input.truckCvOdor), truckCvSeal: choice(input.truckCvSeal),
      };
      const times = { gateIn: String(input.gateIn || '').trim(), unloadingStart: String(input.unloadingStart || '').trim(), unloadingEnd: String(input.unloadingEnd || '').trim() };
      const validTime = value => value === '' || /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
      if (!Object.values(times).every(validTime)) return json(res, 400, { error: 'Enter valid delivery truck times' });
      const toMinutes = value => value ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null;
      let dwellMinutes = null;
      if (times.gateIn && times.unloadingEnd) {
        dwellMinutes = toMinutes(times.unloadingEnd) - toMinutes(times.gateIn);
        if (dwellMinutes < 0) dwellMinutes += 1440;
      }
      const sourceBatches = input.batchDetails || {};
      const batchDetails = { left: [], right: [] };
      for (const side of ['left', 'right']) {
        batchDetails[side] = Array.from({ length: 3 }, (_, index) => {
          const row = Array.isArray(sourceBatches[side]) ? sourceBatches[side][index] || {} : {};
          return {
            batchCode: String(row.batchCode || '').trim().slice(0, 10), mfgDate: String(row.mfgDate || '').trim().slice(0, 6),
            sap: String(row.sap || '').trim().slice(0, 6), plCoi: String(row.plCoi || '').trim().slice(0, 6), sledExp: String(row.sledExp || '').trim().slice(0, 6),
          };
        });
      }
      // ATR header/signatory fields (plant, test weight, material doc, delivery
      // by, posted by) ride inside batch_details.meta - no dedicated columns.
      // Merge with the stored meta so re-archiving never wipes existing values.
      const priorBatches = parseJson(prior.batch_details, {});
      const priorMeta = priorBatches && typeof priorBatches === 'object' && !Array.isArray(priorBatches) ? (priorBatches.meta || {}) : {};
      const meta = { ...priorMeta };
      for (const key of ['plant', 'vendorSiteNo', 'vamChecking', 'trucking', 'testWeight', 'materialDoc', 'deliveryBy', 'postedBy']) {
        if (input[key] !== undefined) meta[key] = String(input[key] || '').trim().slice(0, 200);
      }
      // Outbound Activity Report (ALI-LFS-OPS-25-008): line items + checklists
      // ride inside batch_details.meta.outbound. Merged non-destructively so
      // archiving one form never wipes the other's stored data.
      if (input.lineItems !== undefined || input.outboundChecklists !== undefined) {
        const priorOutbound = priorMeta.outbound && typeof priorMeta.outbound === 'object' && !Array.isArray(priorMeta.outbound) ? priorMeta.outbound : {};
        meta.outbound = {
          lineItems: input.lineItems !== undefined ? normalizeOutboundLineItems(input.lineItems) : normalizeOutboundLineItems(priorOutbound.lineItems),
          checklists: input.outboundChecklists !== undefined ? normalizeOutboundChecklists(input.outboundChecklists) : normalizeOutboundChecklists(priorOutbound.checklists),
        };
      }
      batchDetails.meta = meta;
      // Outbound header/signatory edits persist to their existing columns (only
      // the fields the client actually sent, so re-archiving stays non-destructive).
      const outboundColumnMap = [
        ['destination', 'destination'], ['shippingLine', 'shipping_line'], ['trucker', 'trucker'],
        ['vanPlateNumber', 'van_plate_number'], ['cyLocation', 'cy_location'], ['vanType', 'van_type'],
        ['sealNumber', 'seal_number'], ['foNumber', 'fo_number'], ['activityType', 'activity_type'],
        ['cargoType', 'cargo_type'], ['correctiveAction', 'corrective_action'],
        ['loadingTimeS', 'loading_time_s'], ['loadingTimeF', 'loading_time_f'],
        ['truckerRep', 'trucker_rep'], ['truckerRepDate', 'trucker_rep_date'], ['truckerRepTime', 'trucker_rep_time'],
        ['pickedBy', 'picked_by'], ['countedCheckedBy', 'counted_checked_by'],
        ['loadedBy', 'loaded_by'], ['validatedBy', 'validated_by'],
      ];
      const outboundColumns = {};
      for (const [key, column] of outboundColumnMap) {
        if (input[key] !== undefined) outboundColumns[column] = String(input[key] || '').trim().slice(0, 200);
      }
      const normalizeNumber = (value, label) => {
        const text = String(value ?? '').trim();
        if (!text) return '';
        const number = Number(text);
        if (!Number.isFinite(number) || number < 0) throw httpError(400, `${label} must be a non-negative number`);
        return text;
      };
      let breakdown;
      try {
        breakdown = {};
        for (const side of ['left', 'right']) {
          const raw = input.breakdown?.[side] || {};
          // ATR 4-box layout: each box multiplies bags/pallet × pallets × qty/bag.
          const rawBoxes = Array.isArray(raw.boxes) ? raw.boxes : [];
          const boxes = Array.from({ length: 2 }, (_, index) => {
            const box = rawBoxes[index] || {};
            const boxBags = normalizeNumber(box.bagsPerPallet, 'No. of Bags / Pallet');
            const boxPallets = normalizeNumber(box.palletsUsed, 'No. of Pallets Used');
            const boxQtyPerBag = normalizeNumber(box.qtyPerBag, 'Qty / Bag');
            const autoQty = boxBags !== '' && boxPallets !== '' && boxQtyPerBag !== ''
              ? String(Number(boxBags) * Number(boxPallets) * Number(boxQtyPerBag)) : '';
            return { bagsPerPallet: boxBags, palletsUsed: boxPallets, qtyPerBag: boxQtyPerBag, breakdownQty: normalizeNumber(box.breakdownQty, 'Breakdown Qty') || autoQty };
          });
          // Legacy single-box shape stays in sync for old clients/reports;
          // when the legacy inputs are absent, mirror box 1 of the ATR layout.
          const firstBox = boxes[0];
          const legacyBags = normalizeNumber(raw.bagsPerPallet, 'No. of Bags / Pallet') || firstBox.bagsPerPallet;
          const legacyPallets = normalizeNumber(raw.palletsUsed, 'No. of Pallets Used') || firstBox.palletsUsed;
          const legacyWeight = normalizeNumber(raw.weightPerBag, 'Weight / Bag') || firstBox.qtyPerBag;
          const legacyAuto = legacyBags !== '' && legacyPallets !== '' && legacyWeight !== ''
            ? String(Number(legacyBags) * Number(legacyPallets) * Number(legacyWeight)) : '';
          const boxesSum = boxes.reduce((sum, box) => sum + (Number(box.breakdownQty) || 0), 0);
          breakdown[side] = {
            bagsPerPallet: legacyBags, palletsUsed: legacyPallets, weightPerBag: legacyWeight,
            totalQuantity: normalizeNumber(raw.totalQuantity, 'Total Quantity') || legacyAuto || firstBox.breakdownQty,
            boxes,
            totalQty: normalizeNumber(raw.totalQty, 'Total Qty') || (boxesSum ? String(boxesSum) : ''),
          };
        }
      } catch (error) { return json(res, 400, { error: error.message }); }
      const remarks = String(input.remarks || '').trim().slice(0, 4000);
      try {
        await run(sb.from('log_entries').update({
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
          remarks, status: 'Archived', archived_at: nowStamp(),
        }).eq('id', prior.id));

        const totalPallets = ['left', 'right'].reduce((sum, side) => {
          const boxesPallets = breakdown[side].boxes.reduce((acc, box) => acc + (Number(box.palletsUsed) || 0), 0);
          return sum + (boxesPallets || Number(breakdown[side].palletsUsed) || 0);
        }, 0);
        const existingRecord = await run(sb.from('records').select('*').eq('arms_ref', prior.unique_code).maybeSingle());
        const recordId = existingRecord?.id || uuid();
        // BIN is optional when archiving a log entry: keep an existing valid BIN
        // when the user leaves it unselected, clear a stale one to null, and never
        // block the save. The physical file stays "awaiting physical archiving"
        // (location_id null) until a BIN is assigned later.
        let archiveLocationId = normalizeBinId(input.locationId) || existingRecord?.location_id || null;
        let location = null;
        if (archiveLocationId) {
          location = await run(sb.from('storage_locations').select('*').eq('id', archiveLocationId).maybeSingle());
          if (!location) archiveLocationId = null; // stale BIN → clear instead of throwing
        }
        const reqYear = input.archiveYear !== undefined && input.archiveYear !== '' ? Number(input.archiveYear) : undefined;
        const reqMonth = input.archiveMonth !== undefined && input.archiveMonth !== '' ? Number(input.archiveMonth) : undefined;
        const reqWeek = input.archiveWeek !== undefined && input.archiveWeek !== '' ? Number(input.archiveWeek) : undefined;
        // Normalize incoming continuous week to month-relative for comparison with stored archive_week
        const reqWeekMonthRelative = (reqYear !== undefined && reqMonth !== undefined && reqWeek !== undefined)
          ? continuousToMonthWeek(reqWeek, reqYear, reqMonth)
          : undefined;
        if (existingRecord?.physical_status === 'Borrowed') {
          const slotChanged = existingRecord.location_id !== archiveLocationId ||
            (reqYear !== undefined && reqYear !== existingRecord.archive_year) ||
            (reqMonth !== undefined && reqMonth !== existingRecord.archive_month) ||
            (reqWeek !== undefined && reqWeekMonthRelative !== existingRecord.archive_week);
          if (slotChanged) throw httpError(400, 'Return the borrowed file before changing its BIN or week slot');
        }
        const sameSlot = archiveLocationId && existingRecord && existingRecord.location_id === archiveLocationId && existingRecord.archive_year && existingRecord.archive_month && existingRecord.archive_week && existingRecord.file_sequence &&
          (reqYear === undefined || reqYear === existingRecord.archive_year) &&
          (reqMonth === undefined || reqMonth === existingRecord.archive_month) &&
          (reqWeek === undefined || reqWeekMonthRelative === existingRecord.archive_week);
        const slot = !archiveLocationId
          ? { year: null, month: null, week: null, sequence: null }
          : sameSlot
            ? { year: existingRecord.archive_year, month: existingRecord.archive_month, week: existingRecord.archive_week, sequence: existingRecord.file_sequence }
            : await allocateMonthSlot(archiveLocationId, recordId, { year: reqYear, month: reqMonth, week: reqWeek });
        // Workflow mirror: an archived file with a designated BIN moves to the
        // archived stage; a physically borrowed file keeps its current stage;
        // an archive without a BIN stays pending (awaiting physical archiving).
        const workflowOn = await supportsRecordStatus();
        const workflowColumns = workflowOn
          ? {
              record_status: existingRecord?.physical_status === 'Borrowed'
                ? (RECORD_STATUSES.includes(existingRecord.record_status) ? existingRecord.record_status : 'borrowed')
                : archiveLocationId
                  ? 'archived'
                  : (existingRecord ? legacyStatusToRecordStatus(existingRecord) : 'pending_archive'),
              status_updated_by: auth.user.name,
            }
          : {};
        const recordPayload = {
          transaction_type: prior.transaction_type,
          material_doc: prior.material_document || prior.dr_inv_number,
          delivery_po: prior.po, gr_date: prior.gr_date,
          material_number: prior.material_number, material_description: prior.material_description,
          vam_number: prior.vam_number, num_packages: Math.round(totalPallets),
          operator: prior.operator, encoder: auth.user.name, plate_number: prior.plate_number,
          remarks, status: 'Available', archive_status: 'Archived',
          assigned_custodian: auth.user.name, custodian: auth.user.name,
          location_id: archiveLocationId, location_code: location ? `${location.zone}-${location.shelf}-${location.folder}` : '',
          archive_year: slot.year, archive_month: slot.month, archive_week: slot.week, file_sequence: slot.sequence,
          ...workflowColumns,
        };
        if (existingRecord) {
          await run(sb.from('records').update({ ...recordPayload, updated_at: nowStamp() }).eq('id', recordId));
          await run(sb.from('record_batches').delete().eq('record_id', recordId));
        } else {
          await run(sb.from('records').insert({ id: recordId, arms_ref: prior.unique_code, ...recordPayload }));
        }
        await run(sb.from('log_entries').update({ storage_location_id: archiveLocationId }).eq('id', prior.id));
        // Workflow mirror: with a designated BIN the log entry's lifecycle stage
        // becomes archived (the trigger validates the transition + BIN rule).
        if (workflowOn && archiveLocationId) {
          await run(sb.from('log_entries').update({ record_status: 'archived', status_updated_by: auth.user.name }).eq('id', prior.id));
        }
        if (archiveLocationId && slot.year && slot.month) {
          await refreshMonthBinStatus(archiveLocationId, slot.year, slot.month, auth.user);
        }
        if (existingRecord?.location_id && (existingRecord.location_id !== archiveLocationId || existingRecord.archive_year !== slot.year || existingRecord.archive_month !== slot.month)) {
          await refreshMonthBinStatus(existingRecord.location_id, existingRecord.archive_year, existingRecord.archive_month, auth.user);
        }
        for (const side of ['left', 'right']) {
          for (let index = 0; index < batchDetails[side].length; index++) {
            const batch = batchDetails[side][index];
            if (!batch.batchCode && !batch.mfgDate && !batch.sap && !batch.plCoi && !batch.sledExp) continue;
            await run(sb.from('record_batches').insert({
              id: uuid(), record_id: recordId, batch_code: batch.batchCode, prod_date: batch.mfgDate,
              exp_date: batch.sledExp, quantity: '', block_side: side, row_number: index + 1,
              sap: batch.sap, pl_coi: batch.plCoi,
            }));
          }
        }
        addActivity(auth.user, 'log_entry', 'Authority to Receive Archived', `Completed and archived ${prior.unique_code} to ${formatSlotLabel(location, slot.year, slot.month, slot.week, slot.sequence)}`, prior.unique_code, 'Archived');
        const row = await run(sb.from('log_entries').select('*, users(full_name)').eq('id', prior.id).maybeSingle());
        return json(res, 200, mapLogEntry({ ...row, created_by_name: row.users?.full_name || '' }));
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
    }

    // === Private: notifications ===
    if (method === 'PATCH' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 3) {
      const n = await run(sb.from('notifications').select('*').eq('id', parts[2]).maybeSingle());
      if (!n) return json(res, 404, { error: 'Notification not found' });
      const body = await readBody(req);
      await run(sb.from('notifications').update({
        is_read: body.isRead === undefined ? n.is_read : Number(Boolean(body.isRead)),
        is_starred: body.isStarred === undefined ? n.is_starred : Number(Boolean(body.isStarred)),
      }).eq('id', n.id));
      return json(res, 200, { ok: true });
    }
    if (method === 'DELETE' && parts[0] === 'private' && parts[1] === 'notifications' && parts.length === 3) {
      await run(sb.from('notifications').delete().eq('id', parts[2]));
      return json(res, 200, { ok: true });
    }

    // === Private: storage utilization report ===
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'storage-utilization' && parts.length === 2) {
      const now = new Date();
      const year = Number(q.get('year')) || now.getFullYear();
      const month = Number(q.get('month')) || (now.getMonth() + 1);
      const trackType = q.get('trackType') || '';
      const transactionType = q.get('transactionType') || '';

      const { startWeek, endWeek } = getMonthWeekRange(year, month);
      const monthCapacity = getMonthCapacity(year, month);

      const locQuery = sb.from('storage_locations').select('*').order('track_type').order('zone').order('shelf').order('folder');
      if (trackType) locQuery.eq('track_type', trackType);
      const [locRows, archives, monthRecs] = await Promise.all([
        run(locQuery),
        run(sb.from('month_bin_archives').select('location_id,status,file_count').eq('archive_year', year).eq('archive_month', month)),
        run(sb.from('records').select('location_id,archive_week').eq('archive_year', year).eq('archive_month', month)),
      ]);
      const archiveMap = new Map(archives.map(a => [a.location_id, a]));
      const counts = new Map();
      for (const r of monthRecs) {
        if (!r.location_id) continue;
        const entry = counts.get(r.location_id) || { month: 0, weeks: {} };
        entry.month += 1;
        if (r.archive_week >= 1) {
          entry.weeks[r.archive_week] = (entry.weeks[r.archive_week] || 0) + 1;
        }
        counts.set(r.location_id, entry);
      }

      const locationIds = locRows.map(l => l.id);
      const occupiedMap = new Map();
      if (locationIds.length) {
        const occupiedRows = await run(
          sb.from('records').select('location_id').in('location_id', locationIds).or('physical_status.is.null,physical_status.eq.Stored')
        );
        for (const row of occupiedRows) occupiedMap.set(row.location_id, (occupiedMap.get(row.location_id) || 0) + 1);
      }

      const monthNum = String(month).padStart(2, '0');
      const locations = locRows.map(location => {
        const monthCount = counts.get(location.id)?.month || 0;
        // Archived only at true capacity (560/700 files); stale archive rows
        // with a below-capacity file_count never block the month.
        const archive = archiveMap.get(location.id);
        const isArchived = monthCount >= monthCapacity ||
          (archive?.status === 'Archived' && Number(archive.file_count || 0) >= monthCapacity);
        const track_type = location.track_type || 'Inbound';
        const occupied = occupiedMap.get(location.id) || 0;
        const locationWeekCounts = counts.get(location.id)?.weeks || {};
        return {
          id: location.id, zone: location.zone, shelf: location.shelf, folder: location.folder,
          track_type, max_capacity: location.max_capacity, year, month,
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

      const shelfMap = new Map();
      for (const location of locations) {
        const key = `${location.track_type}\u0000${location.zone}\u0000${location.shelf}`;
        const shelf = shelfMap.get(key) || { track_type: location.track_type, zone: location.zone, shelf: location.shelf, capacity: 0, occupied: 0 };
        shelf.capacity += location.max_capacity;
        shelf.occupied += location.occupied;
        shelfMap.set(key, shelf);
      }
      const shelves = [...shelfMap.values()].map(shelf => ({
        ...shelf,
        occupancy: shelf.capacity ? Math.round(shelf.occupied / shelf.capacity * 100) : 0,
        expansionAlert: shelf.capacity > 0 && shelf.occupied / shelf.capacity > 0.85,
      }));

      const totalCapacity = locations.reduce((sum, l) => sum + l.max_capacity, 0);
      const totalOccupied = locations.reduce((sum, l) => sum + l.occupied, 0);
      const totalOccupancy = totalCapacity ? Math.round(totalOccupied / totalCapacity * 100) : 0;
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
          occupancyPercent: trackCapacity ? Math.round(trackOccupied / trackCapacity * 100) : 0,
          maxPerWeek: MAX_FILES_PER_WEEK,
          maxPerMonth: MAX_FILES_PER_WEEK * 52, // 7280 max per year (52 weeks × 140)
          maxPerYear: MAX_FILES_PER_WEEK * 52,
          binsConfigured: trackLocations.length,
          binFormat: t === 'Outbound' ? 'OUT27MMWW-WW' : 'INB27MMWW-WW',
        };
      });

      // Recommendations: retention statuses, retention due within 90 days, or the 10 oldest by gr_date.
      const reviewCutoff = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
      const [flagged, oldest] = await Promise.all([
        run(sb.from('records').select('id,retention_status,retention_date')),
        run(sb.from('records').select('id').order('gr_date', { ascending: true }).limit(10)),
      ]);
      const candidateIds = new Set(oldest.map(r => r.id));
      for (const r of flagged) {
        if (['Near Expiry', 'Disposal Due', 'Semi-Active'].includes(r.retention_status)) candidateIds.add(r.id);
        else if (r.retention_date && r.retention_date <= reviewCutoff) candidateIds.add(r.id);
      }
      let recRows = [];
      const idList = [...candidateIds];
      for (let i = 0; i < idList.length; i += 100) {
        const chunk = await run(
          sb.from('records').select(recordSelect).in('id', idList.slice(i, i + 100))
        );
        recRows.push(...chunk);
      }
      if (transactionType) recRows = recRows.filter(r => r.transaction_type === transactionType);
      recRows.sort((a, b) => String(a.retention_date || '').localeCompare(String(b.retention_date || '')) || String(a.gr_date || '').localeCompare(String(b.gr_date || '')));
      const recViews = await hydrateRecords(recRows);
      const recommendations = recViews.map((view, index) => {
        const row = recRows[index];
        if (row.storage_locations?.track_type) view.location = { ...view.location, trackType: row.storage_locations.track_type };
        const locationDisplay = view.location?.code
          ? view.location.code
          : (view.location?.zone && view.location?.shelf && view.location?.folder
            ? `${view.location.zone} / ${view.location.shelf} / ${view.location.folder}`
            : 'UNASSIGNED BIN');
        return {
          ...view,
          locationDisplay,
          recommendationReason: ['Near Expiry', 'Disposal Due', 'Semi-Active'].includes(row.retention_status)
            ? row.retention_status
            : (row.retention_date && row.retention_date <= reviewCutoff
              ? `Retention due by ${row.retention_date}`
              : 'Oldest records for review'),
        };
      });

      return json(res, 200, {
        locations,
        shelves,
        trackSummary,
        totalCapacity,
        occupied: totalOccupied,
        occupancy: totalOccupancy,
        expansionAlert,
        recommendations,
        maxFilesPerWeek: MAX_FILES_PER_WEEK,
        maxFilesPerMonth: getMonthCapacity(year, month),
        maxFilesPerYear: MAX_FILES_PER_WEEK * 52,
        currentYear: year,
        currentMonth: month,
      });
    }

    // === Private: create a BIN (management only) ===
    if (method === 'POST' && parts[0] === 'private' && parts[1] === 'storage-locations' && parts.length === 2) {
      requireManagement(auth.user);
      try {
        const body = await readBody(req);
        const { zone, shelf, folder, maxCapacity, track_type } = body || {};
        const id = await upsertLocation({ zone, shelf, folder, track_type: track_type || 'Inbound' }, maxCapacity, true);
        return json(res, 201, { id, zone, shelf, folder, track_type: track_type || 'Inbound', max_capacity: Math.max(1, Number(maxCapacity) || DEFAULT_FOLDER_CAPACITY) });
      } catch (error) {
        return json(res, 400, { error: error.message });
      }
    }

    // === Private: encoding compliance ===
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'encoding-compliance' && parts.length === 2) {
      const rows = await run(sb.from('records').select('encoder,created_at'));
      const agg = new Map();
      for (const r of rows) {
        const day = String(r.created_at || '').slice(0, 10);
        const key = `${r.encoder ?? ''}\u0000${day}`;
        agg.set(key, (agg.get(key) || 0) + 1);
      }
      const result = [...agg.entries()]
        .map(([key, entries]) => { const [encoder, day] = key.split('\u0000'); return { encoder: encoder === '' ? null : encoder, day, entries }; })
        .sort((a, b) => b.day.localeCompare(a.day) || String(a.encoder ?? '').localeCompare(String(b.encoder ?? '')));
      return json(res, 200, result);
    }

    // === Private: distinct transaction types ===
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'transaction-types' && parts.length === 2) {
      const rows = await run(sb.from('records').select('transaction_type').neq('transaction_type', ''));
      const types = [...new Set(rows.map(r => r.transaction_type).filter(Boolean))].sort();
      return json(res, 200, types);
    }

    // === Private: user list (management only) ===
    if (method === 'GET' && parts[0] === 'private' && parts[1] === 'users' && parts.length === 2) {
      requireManagement(auth.user);
      const rows = await run(sb.from('users').select('id,username,email,full_name,role,role_title,department').order('role').order('username'));
      return json(res, 200, rows.map(r => ({ id: r.id, username: r.username, email: r.email, name: r.full_name, role: r.role, roleTitle: r.role_title, department: r.department })));
    }

    return json(res, 404, { error: 'API route not found' });
  } catch (error) {
    console.error(`API ${req.method} ${req.url} failed:`, error?.stack || error);
    return json(res, error?.status || 500, { error: error?.message || 'Server error' });
  }
}
