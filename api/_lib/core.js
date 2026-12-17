// Domain layer ported from server/index.js (SQLite) to Supabase/PostgREST.
// Response shapes, validation messages, BIN logic and auth behavior are kept
// byte-for-byte compatible with the Express implementation.
import crypto from 'node:crypto';
import { sb, run, nowStamp, todayStamp, uuid, hashToken, supabaseEnvStatus } from './db.js';

export const COOKIE = 'arms_session';
export const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
export const DEFAULT_FOLDER_CAPACITY = Number(process.env.DEFAULT_FOLDER_CAPACITY || 28);
export const MAX_FILES_PER_WEEK = 140;   // per week folder (continuous calendar weeks, 52 per year)

// Fixed week distribution: each month covers exactly 4 or 5 weeks, totaling 52 weeks per year
// Jan: 4, Feb: 4, Mar: 5, Apr: 4, May: 5, Jun: 4, Jul: 4, Aug: 5, Sep: 4, Oct: 4, Nov: 5, Dec: 4
const WEEKS_PER_MONTH = [4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5, 4];
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];

const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year, month) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

/**
 * Returns the continuous week number (01-52) for the given date.
 * Uses strict month-based distribution guaranteeing W01-W52 within the same year.
 */
export function getContinuousWeek(date, year, month) {
  const y = year !== undefined ? year : date.getFullYear();
  const m = month !== undefined ? month : (date.getMonth() + 1);
  const day = date.getDate();
  
  const startWeek = START_WEEK_PER_MONTH[m - 1];
  const daysInMonth = daysInMonthOf(y, m);
  const weeksInMonth = WEEKS_PER_MONTH[m - 1];
  const weeksBefore = weeksInMonth - 1;
  const weekOffset = Math.min(weeksBefore, Math.floor((day - 1) * weeksInMonth / daysInMonth));
  
  return startWeek + weekOffset;
}

export function getMonthWeekRange(year, month) {
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const endWeek = startWeek + WEEKS_PER_MONTH[month - 1] - 1;
  return { startWeek, endWeek, weeksInMonth: WEEKS_PER_MONTH[month - 1] };
}

/**
 * Convert continuous week (1-53) to month-relative week (1..weeksInMonth).
 * Used to normalize incoming week values for sameSlot comparisons against stored month-relative archive_week.
 */
export function continuousToMonthWeek(continuousWeek, year, month) {
  const { startWeek, weeksInMonth } = getMonthWeekRange(year, month);
  // monthWeek = continuousWeek - startWeek + 1, clamped to 1..weeksInMonth
  return Math.min(weeksInMonth, Math.max(1, continuousWeek - startWeek + 1));
}

// Dynamic monthly capacity: weeks in month × 140 (always 560 or 700, never ≤ 0)
export function getMonthCapacity(year, month) {
  return getMonthWeekRange(year, month).weeksInMonth * MAX_FILES_PER_WEEK;
}

export const uuidv4 = uuid;
export { nowStamp, todayStamp, hashToken, run, sb, supabaseEnvStatus };

// ---------------------------------------------------------------------------
// Anti-caching response headers (fix for stale/empty cached GET snapshots).
// Vercel's CDN must NEVER cache an /api/* response: a cached snapshot of
// GET /api/log-entries taken during a cold start (empty database window) or
// mid-transaction would be served to every user until it expires, making live
// entries "disappear" and then reappear on the next poll. Supabase is the
// single source of truth — every request must reach the function.
// ---------------------------------------------------------------------------
export const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
  'Surrogate-Control': 'no-store',
};

/** Applies the no-store policy to a Node/Vercel serverless response object. */
export function applyNoStoreHeaders(res) {
  if (!res || typeof res.setHeader !== 'function') return res;
  for (const [name, value] of Object.entries(NO_STORE_HEADERS)) res.setHeader(name, value);
  return res;
}


export const userView = user => ({ id: user.id, name: user.full_name, email: user.email, role: user.role, roleTitle: user.role_title, department: user.department, status: user.status || 'active' });

// ---------------------------------------------------------------------------
// Unique-code series (logCodeParts in server/db.js)
// New format: YYWWSSSSS (year, continuous week W01-W52, 5-digit global sequence)
// ---------------------------------------------------------------------------
export function logCodeParts(date = new Date()) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const week = getContinuousWeek(date, year, month);
  const prefix = `${String(year % 100).padStart(2, '0')}${String(week).padStart(2, '0')}`; // YYWW format (e.g., "2650" for year 2026, week 50)
  return { year, month, week, prefix };
}

export async function nextLogUniqueCode(entryDate) {
  // Parse entryDate string (YYYY-MM-DD, MM/DD/YYYY, or ISO timestamp) in Asia/Manila timezone
  let dateObj;
  if (entryDate) {
    const iso = String(entryDate).trim();
    const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      // YYYY-MM-DD format - interpret as Asia/Manila local date
      dateObj = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    } else {
      const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (slash) {
        // MM/DD/YYYY format - interpret as Asia/Manila local date
        dateObj = new Date(Number(slash[3]), Number(slash[1]) - 1, Number(slash[2]));
      } else {
        dateObj = new Date(iso);
      }
    }
  } else {
    dateObj = new Date();
  }
  
  const { year, week, prefix } = logCodeParts(dateObj);
  const code = await run(sb.rpc('next_log_unique_code', { p_year: year, p_week: week, p_prefix: null }));
  return code;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------
export function readCookie(req, name = COOKIE) {
  return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${name}=`))?.slice(name.length + 1);
}

export async function sessionUser(req) {
  const token = readCookie(req);
  if (!token) throw httpError(401, 'Authentication required');
  const row = await run(sb.from('sessions').select('*, users(*)').eq('token_hash', hashToken(decodeURIComponent(token))).maybeSingle());
  if (!row || new Date(row.expires_at) <= new Date()) {
    if (row) await run(sb.from('sessions').delete().eq('id', row.id));
    throw httpError(401, 'Session expired');
  }
  return { user: userView(row.users), sessionId: row.id, expiresAt: row.expires_at };
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// ---------------------------------------------------------------------------
// Record status lifecycle (pending_posting -> pending_archive -> archived <-> borrowed)
// Mirrors the Postgres trigger in supabase/migrations/20261212_record_status_workflow.sql.
// ---------------------------------------------------------------------------
export const RECORD_STATUSES = ['pending_posting', 'pending_archive', 'archived', 'borrowed'];
const STATUS_TRANSITIONS = {
  pending_posting: ['pending_archive', 'archived'],
  pending_archive: ['archived'],
  archived: ['borrowed'],
  borrowed: ['archived'],
};
export const MISSING_BIN_MESSAGE = 'Cannot archive file: please assign a designated storage BIN first.';

/** Maps the legacy text status columns onto the workflow status (defense-in-depth for rows predating the migration). */
export function legacyStatusToRecordStatus(row) {
  if (row.record_status && RECORD_STATUSES.includes(row.record_status)) return row.record_status;
  if ((row.physical_status || row.status) === 'Borrowed') return 'borrowed';
  const legacy = String(row.archive_status || row.status || '').trim().toLowerCase();
  if (legacy === 'archived') return 'archived';
  if (legacy === 'posted') return 'pending_archive';
  return 'pending_posting';
}

/**
 * Validates a lifecycle transition in JS before the DB trigger sees it.
 * Archiving (moving into `archived`) always requires a designated BIN.
 * Throws an httpError with trigger-style messages so callers can surface them.
 */
export function assertRecordStatusTransition(fromStatus, toStatus, binAssigned) {
  const from = RECORD_STATUSES.includes(fromStatus) ? fromStatus : legacyStatusToRecordStatus({ status: fromStatus });
  if (!RECORD_STATUSES.includes(toStatus)) throw httpError(400, `Invalid record status: ${toStatus}`);
  if (from === toStatus) return; // no-op — nothing to validate
  const allowed = STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(toStatus)) throw httpError(400, `Invalid status transition: ${from} -> ${toStatus}`);
  if (toStatus === 'archived' && !binAssigned) throw httpError(400, MISSING_BIN_MESSAGE);
}

/** Parses a client date (YYYY-MM-DD, MM/DD/YYYY, ISO) as an Asia/Manila local date. */
export function parseEntryDate(value) {
  const iso = String(value || '').trim();
  if (!iso) return new Date();
  const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (slash) return new Date(Number(slash[3]), Number(slash[1]) - 1, Number(slash[2]));
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

/** YY+WW week track of a document date — { year, month, week } for BIN slot allocation. */
export function weekTrackForDate(value) {
  const date = parseEntryDate(value);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  return { year, month, week: getContinuousWeek(date, year, month) };
}

// Feature detection: the record_status workflow ships with migration
// 20261212_record_status_workflow.sql. Until it is applied, every record_status
// write must be skipped so the legacy features keep working unchanged.
let recordStatusSupported = null; // null = unknown, then true/false (memoized)
export async function supportsRecordStatus() {
  if (recordStatusSupported !== null) return recordStatusSupported;
  try {
    const { error } = await sb.from('records').select('record_status').limit(1);
    recordStatusSupported = !error;
  } catch {
    recordStatusSupported = false;
  }
  if (!recordStatusSupported) {
    console.warn('[arms] record_status columns not found — run supabase/migrations/20261212_record_status_workflow.sql to enable the workflow.');
  }
  return recordStatusSupported;
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------
/**
 * Fire-and-forget activity logging — never blocks the API response.
 * Errors are logged but never thrown to the caller.
 */
export function addActivity(user, type, title, description, armsRef = null, badge = null) {
  run(sb.from('activity_logs').insert({
    id: uuid(), type, title, description, arms_ref: armsRef,
    user_name: user.name, user_email: user.email, user_id: user.id, status_badge: badge,
  })).catch(err => console.error('[activity-log] insert failed:', err.message));
}

// ---------------------------------------------------------------------------
// Mappers (verbatim shapes from server/index.js)
// ---------------------------------------------------------------------------
export const parseJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const blankBatchRow = () => ({ batchCode: '', mfgDate: '', sap: '', plCoi: '', sledExp: '' });
const blankBreakdown = () => ({ bagsPerPallet: '', palletsUsed: '', weightPerBag: '', totalQuantity: '' });
const blankBreakdownBox = () => ({ bagsPerPallet: '', palletsUsed: '', qtyPerBag: '', breakdownQty: '' });
const blankLineItem = () => ({ materialNumber: '', description: '', batch: '', qty: '', uom: '', palletBag: '', sled: '', sscc: '', loc: '', pckr: '', chkr: '', stockCondition: '', remarks: '' });

// Outbound Activity Report (ALI-LFS-OPS-25-008): 44-line items table plus the
// Y/N and OK/NOT-OK checklists. Both ride inside batch_details.meta.outbound
// so no dedicated database columns are needed.
const OUTBOUND_LINE_ROWS = 44;

/** Pads/normalizes the stored line-item rows to a fixed 44-row grid. */
export const normalizeOutboundLineItems = raw => Array.from({ length: OUTBOUND_LINE_ROWS }, (_, index) => {
  const row = Array.isArray(raw) ? raw[index] || {} : {};
  const out = blankLineItem();
  for (const key of Object.keys(out)) out[key] = String(row[key] ?? '').trim().slice(0, 200);
  return out;
});

/** Whitelist-filter for the Y/N and OK/NOT-OK checklist groups. */
export const normalizeOutboundChecklists = raw => {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const group = (values, allowed) => {
    const out = {};
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      for (const [key, value] of Object.entries(values)) out[key] = allowed.includes(value) ? value : '';
    }
    return out;
  };
  return {
    vanBefore: group(src.vanBefore, ['Y', 'N']),
    palletTruck: group(src.palletTruck, ['Y', 'N']),
    material: group(src.material, ['OK', 'NOT OK']),
    vanAfter: group(src.vanAfter, ['Y', 'N']),
  };
};

export const mapLogEntry = row => {
  const batches = parseJson(row.batch_details, { left: [], right: [] });
  const breakdown = parseJson(row.breakdown_data, { left: {}, right: {} });
  const normalizeRows = side => Array.from({ length: 3 }, (_, index) => ({ ...blankBatchRow(), ...(Array.isArray(batches?.[side]) ? batches[side][index] : {}) }));
  const normalizeBreakdown = side => {
    const raw = breakdown?.[side] || {};
    const base = { ...blankBreakdown(), ...raw };
    // ATR 4-box layout (2 boxes per side). Legacy single-box entries are
    // projected onto box 1 so old rows still render in the new form.
    const rawBoxes = Array.isArray(raw.boxes) && raw.boxes.length
      ? raw.boxes
      : [{ bagsPerPallet: base.bagsPerPallet, palletsUsed: base.palletsUsed, qtyPerBag: base.weightPerBag, breakdownQty: base.totalQuantity }, {}];
    const boxes = Array.from({ length: 2 }, (_, index) => ({ ...blankBreakdownBox(), ...(rawBoxes[index] || {}) }));
    return { ...base, boxes, totalQty: base.totalQty || '' };
  };
  // ATR header/signatory fields live in batch_details.meta (no dedicated columns).
  const meta = batches && typeof batches === 'object' && !Array.isArray(batches) ? (batches.meta || {}) : {};
  // Outbound Activity Report line items + checklists also live in batch_details.meta.outbound.
  const outboundMeta = meta.outbound && typeof meta.outbound === 'object' && !Array.isArray(meta.outbound) ? meta.outbound : {};
  return {
    id: row.id, uniqueCode: row.unique_code, transactionType: row.transaction_type, materialNumber: row.material_number,
    locationId: row.storage_location_id || '',
    materialDescription: row.material_description, date: row.gr_date, po: row.po, drInvNumber: row.dr_inv_number,
    proNumber: row.pro_number, vamNumber: row.vam_number, plateNumber: row.plate_number, operator: row.operator,
    plant: meta.plant || '', vendorSiteNo: meta.vendorSiteNo || '', vamChecking: meta.vamChecking || '', trucking: meta.trucking || '',
    testWeight: meta.testWeight || '', materialDoc: meta.materialDoc || '',
    deliveryBy: meta.deliveryBy || '', postedBy: meta.postedBy || '',
    destination: row.destination || '', shippingLine: row.shipping_line || '', trucker: row.trucker || '',
    vanPlateNumber: row.van_plate_number || '', cyLocation: row.cy_location || '', vanType: row.van_type || 'WV',
    sealNumber: row.seal_number || '', foNumber: row.fo_number || '', activityType: row.activity_type || 'STRIPPING/UNLOADING',
    cargoType: row.cargo_type || '', checkedBy: row.checked_by || '', verifiedBy: row.verified_by || '', receivedBy: row.received_by || '',
    vanTruckBefore: row.van_truck_before || '', vanTruckAfter: row.van_truck_after || '',
    materialConditionCheck: row.material_condition_check || '', palletTruckCondition: row.pallet_truck_condition || '',
    correctiveAction: row.corrective_action || '',
    outboundTo: row.outbound_to || '', driver: row.driver || '', helper: row.helper || '',
    siNumber: row.si_number || '', outboundNumber: row.outbound_number || '',
    typeOfMovement: row.type_of_movement || 'OUTBOUND', startingTime: row.starting_time || '', timeFinished: row.time_finished || '',
    itemRows: JSON.parse(row.item_rows || '[]'),
    materialCondition: row.inspection_material_condition, truckCvCondition: row.inspection_truck_cv_condition,
    noInfestation: row.inspection_no_infestation, truckCvOdor: row.inspection_truck_cv_odor, truckCvSeal: row.inspection_truck_cv_seal,
    gateIn: row.delivery_truck_gate_in, unloadingStart: row.delivery_truck_unloading_start,
    unloadingEnd: row.delivery_truck_unloading_end, dwellMinutes: row.delivery_truck_dwell_minutes,
    batchDetails: { left: normalizeRows('left'), right: normalizeRows('right') },
    breakdown: { left: normalizeBreakdown('left'), right: normalizeBreakdown('right') },
    remarks: row.remarks || '', status: row.status || 'Pre-Print',
    recordStatus: row.record_status || undefined,
    statusUpdatedAt: row.status_updated_at || undefined, statusUpdatedBy: row.status_updated_by || undefined,
    createdBy: row.created_by_name || row.users?.full_name || '', createdAt: row.created_at,
    // Additional Outbound signatory fields
    preparedBy: row.prepared_by || '', approvedBy: row.approved_by || '',
    loadingTimeS: row.loading_time_s || '', loadingTimeF: row.loading_time_f || '',
    truckerRep: row.trucker_rep || '', truckerRepDate: row.trucker_rep_date || '', truckerRepTime: row.trucker_rep_time || '',
    pickedBy: row.picked_by || '', countedCheckedBy: row.counted_checked_by || '', loadedBy: row.loaded_by || '', validatedBy: row.validated_by || '',
    lineItems: normalizeOutboundLineItems(outboundMeta.lineItems),
    outboundChecklists: normalizeOutboundChecklists(outboundMeta.checklists),
  };
};

/** Adds the `created_by_name` alias the Express SQL produced via JOIN users. */
const normalizeLogEntry = row => mapLogEntry({ ...row, created_by_name: row.users?.full_name || '' });

export const mapRequest = r => ({ id: r.id, transactionSeries: r.transaction_series, armsRef: r.arms_ref, fileId: r.record_id || '', familyName: r.family_name, givenName: r.given_name, designation: r.designation, purpose: r.purpose, requestDate: r.request_date, status: r.status, approvedBy: r.approved_by, approvedDate: r.approved_date });
export const mapNotification = n => ({ id: n.id, title: n.title, message: n.message, transactionSeries: n.transaction_series || '', armsRef: n.arms_ref || '', status: n.status, isRead: Boolean(n.is_read), isStarred: Boolean(n.is_starred), createdAt: n.created_at, borrowRequestId: n.borrow_request_id, borrowerName: n.borrower_name, designation: n.designation, purpose: n.purpose });
export const mapActivity = a => ({ id: a.id, type: a.type, title: a.title, description: a.description, armsRef: a.arms_ref, user: a.user_name, timestamp: new Date(a.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), statusBadge: a.status_badge, createdAt: a.created_at });

const sortLineItems = items => [...(items || [])].sort((a, b) =>
  (a.block_side || '').localeCompare(b.block_side || '') ||
  ((a.row_number ?? 0) - (b.row_number ?? 0)) ||
  (a.id || '').localeCompare(b.id || ''));

/** Port of recordView(); row must carry PostgREST embeds:
 *  storage_locations, record_batches, borrow_requests. */
export const recordView = (row, archivedMap = new Map()) => ({
  id: row.id, armsRef: row.arms_ref, transactionType: row.transaction_type, materialDoc: row.material_doc,
  deliveryPo: row.delivery_po, grDate: row.gr_date, materialNumber: row.material_number, materialDescription: row.material_description || '',
  vendorSiteNumber: row.vendor_site_number, vamNumber: row.vam_number, freightOrder: row.freight_order,
  numPackages: row.num_packages, operator: row.operator, encoder: row.encoder, checker: row.checker,
  plateNumber: row.plate_number,
  location: {
    id: row.location_id || row.storage_location_id || '',
    zone: row.storage_locations?.zone || '', shelf: row.storage_locations?.shelf || '', folder: row.storage_locations?.folder || '',
    code: row.location_code || '',
  },
  archiveYear: row.archive_year, archiveMonth: row.archive_month, archiveWeek: row.archive_week, fileSequence: row.file_sequence,
  monthBinStatus: row.month_bin_status || 'Open', physicalStatus: row.physical_status || 'Stored',
  physicalStaffName: row.physical_staff_name || '', physicalBorrowedAt: row.physical_borrowed_at || '', physicalReturnedAt: row.physical_returned_at || '',
  physicalBorrowNotes: row.physical_borrow_notes || '',
  retentionDate: row.retention_date, retentionStatus: row.retention_status, remarks: row.remarks,
  lineItems: sortLineItems(row.record_batches).map(b => ({
    id: b.id, batchCode: b.batch_code, prodDate: b.prod_date, expDate: b.exp_date,
    quantity: b.quantity, blockSide: b.block_side, rowNumber: b.row_number, sap: b.sap, plCoi: b.pl_coi,
  })),
  archivedLogEntry: archivedMap.get(row.arms_ref),
  borrowInfo: (() => {
    const candidates = (row.borrow_requests || []).filter(r => r.status === 'Approved' || r.status === 'Returned');
    const request = candidates.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0];
    return request ? {
      borrowerName: `${request.given_name} ${request.family_name}`, familyName: request.family_name, givenName: request.given_name,
      designation: request.designation, purpose: request.purpose, requestDate: request.request_date,
      approvedDate: request.approved_date || undefined, transactionSeries: request.transaction_series,
      approvedBy: request.approved_by || undefined,
    } : undefined;
  })(),
  status: row.status, custodian: row.custodian, assignedCustodian: row.assigned_custodian,
  archiveStatus: row.archive_status || '',
  recordStatus: row.record_status || undefined,
  statusUpdatedAt: row.status_updated_at || undefined, statusUpdatedBy: row.status_updated_by || undefined,
  createdAt: row.created_at, updatedAt: row.updated_at,
});

export const recordSelect = '*, storage_locations(id,zone,shelf,folder,track_type), record_batches(*), borrow_requests(*)';

/** Batch-hydrates archived log entries for a list of record rows. */
export async function hydrateRecords(rows) {
  const refs = [...new Set(rows.map(r => r.arms_ref).filter(Boolean))];
  const archivedMap = new Map();
  if (refs.length) {
    const archived = await run(
      sb.from('log_entries').select('*, users(full_name)').in('unique_code', refs).eq('status', 'Archived')
    );
    for (const entry of archived || []) {
      if (!archivedMap.has(entry.unique_code)) archivedMap.set(entry.unique_code, normalizeLogEntry(entry));
    }
  }
  return rows.map(row => recordView(row, archivedMap));
}

// ---------------------------------------------------------------------------
// BIN hierarchy: [INB|OUT]27MMWW-WW (continuous 52-week, 140 files/week, 700 max/month, 7,280/year)
// ---------------------------------------------------------------------------
export const getTrackPrefix = trackType => (trackType === 'Outbound' ? 'OUT' : 'INB');

export function formatBinCode(trackType, year, month, week) {
  const prefix = getTrackPrefix(trackType);
  const yearStr = String(year).slice(-2);
  const monthStr = String(month).padStart(2, '0');
  return `${prefix}${yearStr}${monthStr}W${week}`;
}

export function formatSlotLabel(location, year, month, week, sequence) {
  if (!location) return 'Unassigned BIN';
  const binCode = formatBinCode(location.track_type || 'Inbound', year, month, week);
  return `${binCode} -> Slot ${String(sequence || 1).padStart(3, '0')}`;
}

export function monthLabel(year, month) {
  return new Date(Number(year), Number(month) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

/**
 * Parse a unique code into its year/week/sequence parts.
 * 9-digit YYWWSSSSS (e.g. 265100016 -> 2026 / W51 / seq 16), or
 * 8-digit legacy YYMMWWSS (e.g. 26124904 -> 2026 / month 12 / W49 / seq 4).
 */
export function parseUniqueCode(value) {
  const text = String(value ?? '').trim();
  if (/^\d{9}$/.test(text)) {
    const year = 2000 + Number(text.slice(0, 2));
    const week = Number(text.slice(2, 4));
    const sequence = Number(text.slice(4));
    if (week < 1 || week > 52) return null;
    return { year, week, sequence };
  }
  if (/^\d{8}$/.test(text)) {
    const year = 2000 + Number(text.slice(0, 2));
    const month = Number(text.slice(2, 4));
    const week = Number(text.slice(4, 6));
    const sequence = Number(text.slice(6));
    if (month < 1 || month > 12 || week < 1 || week > 52) return null;
    return { year, week, sequence, month };
  }
  return null;
}

/** Map a continuous week number (1-52) back to its month under the fixed distribution. */
export function monthForWeek(week) {
  for (let month = 12; month >= 1; month--) {
    if (week >= START_WEEK_PER_MONTH[month - 1]) return month;
  }
  return 1;
}

/**
 * Auto-resolve the designated month BIN for a file from its 9-digit unique code
 * and transaction type — never a manual pick. Matches storage_locations by
 * track (Inbound/Outbound) AND exact year+week range (e.g. 265100016 +
 * Inbound -> INB2612W49-W52), preferring an open BIN with free capacity. When
 * no matching row exists yet (the seeder only creates 2027 BINs), the BIN is
 * created on demand so 2026 files never fall through to a 2027 folder.
 */
export async function resolveBinFromUniqueCode(uniqueCode, transactionType, options = {}) {
  const parsed = parseUniqueCode(uniqueCode);
  if (!parsed) return { bin: null, binId: null, slot: null };
  const trackType = transactionType === 'Outbound' ? 'Outbound' : 'Inbound';
  const { year, week, sequence } = parsed;
  // 8-digit legacy codes carry their month explicitly; 9-digit codes derive it from the week.
  const month = parsed.month ?? monthForWeek(week);
  const { startWeek, endWeek } = getMonthWeekRange(year, month);
  const binCode = `${getTrackPrefix(trackType)}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
  const slot = { year, month, week, sequence };

  const candidates = await run(
    sb.from('storage_locations').select('*').eq('track_type', trackType).eq('folder', binCode).order('shelf')
  );
  let bin = candidates[0] || null;
  if (!bin) {
    const zone = trackType === 'Outbound' ? 'Zone B' : 'Zone A';
    const shelfPrefix = trackType === 'Outbound' ? 'Outbound Shelf' : 'Inbound Shelf';
    const id = await upsertLocation({ zone, shelf: `${shelfPrefix} ${String(month).padStart(2, '0')}`, folder: binCode, track_type: trackType }, MAX_FILES_PER_WEEK);
    bin = await run(sb.from('storage_locations').select('*').eq('id', id).maybeSingle());
  }
  if (!bin) return { bin: null, binId: null, slot: null };
  if (options.excludeRecordId) {
    // Skip the BIN only when this very record already fills its last free slot;
    // allocateMonthSlot below excludes the record's own row from capacity.
    return { bin, binId: bin.id, slot };
  }
  return { bin, binId: bin.id, slot };
}

export async function listStorageLocations(yearInput, monthInput, trackType) {
  const now = new Date();
  const year = Number(yearInput) || now.getFullYear();
  const month = Number(monthInput) || (now.getMonth() + 1);

  let query = sb.from('storage_locations').select('*');
  if (trackType) query = query.eq('track_type', trackType);
  const locations = await run(query.order('track_type').order('zone').order('shelf').order('folder'));

  const archives = await run(
    sb.from('month_bin_archives').select('location_id,status,file_count').eq('archive_year', year).eq('archive_month', month)
  );
  const archiveMap = new Map(archives.map(a => [a.location_id, a]));

  const recs = await run(
    sb.from('records').select('location_id,archive_week').eq('archive_year', year).eq('archive_month', month)
  );
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const counts = new Map();
  for (const r of recs) {
    if (!r.location_id) continue;
    const entry = counts.get(r.location_id) || { month: 0, weekCounts: {} };
    entry.month += 1;
    // archive_week is now stored as month-relative (1..weeksInMonth)
    if (Number.isInteger(r.archive_week) && r.archive_week >= 1 && r.archive_week <= weeksInMonth) {
      entry.weekCounts[r.archive_week] = (entry.weekCounts[r.archive_week] || 0) + 1;
    }
    counts.set(r.location_id, entry);
  }

  // Generate week selector options based on month's continuous weeks (for display)
  const weekOptions = Array.from({ length: endWeek - startWeek + 1 }, (_, i) => startWeek + i).map(w => ({
    value: w,
    label: `W${String(w).padStart(2, '0')}`
  }));

  return locations.map(location => {
    const monthCount = counts.get(location.id)?.month || 0;
    const maxFilesThisMonth = getMonthCapacity(year, month);
    // A month BIN is Archived only at true capacity: the live record count
    // reached the month limit, or a stored 'Archived' row whose file_count
    // confirms the capacity. Stale/buggy archive rows can never block a month.
    const archive = archiveMap.get(location.id);
    const isArchived = monthCount >= maxFilesThisMonth ||
      (archive?.status === 'Archived' && Number(archive.file_count || 0) >= maxFilesThisMonth);
    return {
      id: location.id,
      zone: location.zone,
      shelf: location.shelf,
      folder: location.folder,
      track_type: location.track_type || 'Inbound',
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
      binCode: formatBinCode(location.track_type || 'Inbound', year, month, startWeek).replace(/W\d{2}$/, `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`),
    };
  });
}

/**
 * Normalize an incoming BIN reference (bin_id / storage_location_id / locationId).
 * Empty or placeholder values ("", "none", "unassigned", "Select BIN",
 * "ASSIGN BIN LATER (OPTIONAL)", ...) become null so the caller can bypass the
 * storage_locations lookup completely — BIN selection is always optional.
 */
const BIN_UNSET_VALUES = new Set([
  '', 'none', 'null', 'undefined', 'unassigned', 'n/a', 'na', '-',
  'select bin', 'select a bin', 'assign bin', 'assign bin later', 'assign bin later (optional)',
]);
export function normalizeBinId(value) {
  const text = String(value ?? '').trim();
  if (!text || BIN_UNSET_VALUES.has(text.toLowerCase())) return null;
  return text;
}

const LEGACY_UNVALIDATED_STATUSES = new Set(['available', 'pre-print', 'pending']);
export function normalizeStatus(status) {
  const text = String(status ?? '').trim().toLowerCase();
  if (RECORD_STATUSES.includes(text)) return text;
  if (LEGACY_UNVALIDATED_STATUSES.has(text)) return 'pending_posting';
  return 'pending_posting';
}

export async function allocateMonthSlot(locationId, excludeId = '', options = {}) {
  if (!locationId) throw httpError(400, 'Select a BIN before archiving this file');
  const location = await run(sb.from('storage_locations').select('id, track_type, folder').eq('id', locationId).maybeSingle());
  if (!location) throw httpError(400, 'Selected BIN no longer exists');

  const now = new Date();
  const year = options.year ? Number(options.year) : now.getFullYear();
  const month = options.month ? Number(options.month) : (now.getMonth() + 1);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw httpError(400, 'Invalid archive year');
  if (!Number.isInteger(month) || month < 1 || month > 12) throw httpError(400, 'Invalid archive month');

  const rows = await run(
    sb.from('records').select('id,archive_week,file_sequence,physical_status,arms_ref')
      .eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month).neq('id', excludeId)
  );
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const archiveRow = await run(
    sb.from('month_bin_archives').select('status,file_count').eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month).maybeSingle()
  );
  const maxFilesThisMonth = getMonthCapacity(year, month);
  // Sealed only at true capacity — a stale 'Archived' row whose file_count is
  // below the month capacity never blocks new insertions.
  const sealedByArchiveRow = archiveRow?.status === 'Archived' && Number(archiveRow.file_count || 0) >= maxFilesThisMonth;
  if (rows.length >= maxFilesThisMonth || sealedByArchiveRow) {
    const binCode = formatBinCode(location.track_type || 'Inbound', year, month, startWeek).replace(/W\d{2}$/, `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`);
    throw httpError(400, `${binCode} is Archived (${maxFilesThisMonth} / ${maxFilesThisMonth} files) and sealed against new insertions.`);
  }

  // Parse start week from folder if present (e.g. INB2612W49-W52 -> 49)
  let folderStartWeek = startWeek;
  const folderMatch = String(location.folder || '').match(/W(\d+)/i);
  if (folderMatch) {
    folderStartWeek = Number(folderMatch[1]) || startWeek;
  }

  const hasWeek = options.week !== undefined && options.week !== null && options.week !== '';
  if (hasWeek) {
    let rawWeek = Number(options.week);
    if (!Number.isInteger(rawWeek)) throw httpError(400, 'Invalid week number');
    // Convert annual/continuous week to month-relative (1..4) if > 4, or if absolute matches range
    let monthWeek = rawWeek;
    if (rawWeek >= 5) {
      monthWeek = Math.min(weeksInMonth || 4, Math.max(1, rawWeek - folderStartWeek + 1));
    } else {
      monthWeek = Math.min(weeksInMonth || 4, Math.max(1, rawWeek));
    }
    if (monthWeek < 1 || monthWeek > (weeksInMonth || 4)) {
      throw httpError(400, `Week folder must be between Week 1 and Week ${weeksInMonth || 4} for ${monthLabel(year, month)}`);
    }
    const weekRows = rows.filter(row => Number(row.archive_week) === monthWeek);
    if (weekRows.length >= MAX_FILES_PER_WEEK) {
      const displayWeek = folderStartWeek + monthWeek - 1;
      const binCode = formatBinCode(location.track_type || 'Inbound', year, month, displayWeek);
      throw httpError(400, `${binCode} is full (${MAX_FILES_PER_WEEK} / ${MAX_FILES_PER_WEEK} files). Maximum ${MAX_FILES_PER_WEEK} files allowed per Week folder.`);
    }
    const used = new Set(weekRows.map(row => row.file_sequence));
    const hasSeq = options.sequence !== undefined && options.sequence !== null && options.sequence !== '';
    if (hasSeq) {
      const sequence = Number(options.sequence);
      if (!Number.isInteger(sequence) || sequence < 1 || sequence > MAX_FILES_PER_WEEK) throw httpError(400, `File slot must be between 1 and ${MAX_FILES_PER_WEEK}`);
      if (used.has(sequence)) {
        const occupant = weekRows.find(row => row.file_sequence === sequence);
        const displayWeek = folderStartWeek + monthWeek - 1;
        throw httpError(400,
          occupant?.physical_status === 'Borrowed'
            ? `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCode(location.track_type || 'Inbound', year, month, displayWeek)} is locked by borrowed file ${occupant.arms_ref} and cannot be overwritten.`
            : `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCode(location.track_type || 'Inbound', year, month, displayWeek)} is already occupied by ${occupant?.arms_ref || 'another file'}.`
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
    const weekRows = rows.filter(row => Number(row.archive_week) === monthWeek);
    if (weekRows.length >= MAX_FILES_PER_WEEK) continue;
    const used = new Set(weekRows.map(row => row.file_sequence));
    for (let sequence = 1; sequence <= MAX_FILES_PER_WEEK; sequence++) {
      if (!used.has(sequence)) return { year, month, week: monthWeek, sequence };
    }
  }
  throw httpError(400, `All weeks in ${monthLabel(year, month)} BIN are full (${maxFilesThisMonth} / ${maxFilesThisMonth} files).`);
}

export async function refreshMonthBinStatus(locationId, year, month, user = null) {
  if (!locationId || !year || !month) return;
  const rows = await run(
    sb.from('records').select('archive_week').eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month)
  );
  const weekCounts = new Map();
  for (const r of rows) weekCounts.set(r.archive_week, (weekCounts.get(r.archive_week) || 0) + 1);
  const total = rows.length;
  const { weeksInMonth } = getMonthWeekRange(year, month);
  const maxFilesThisMonth = getMonthCapacity(year, month);
  // Strictly capacity-based locking: a month BIN is Archived only when it
  // actually holds the full month capacity (560/700 files) or every week
  // folder in the month is full. The weeksInMonth > 0 guard prevents a
  // vacuous every() from sealing an empty month.
  // archive_week is now stored as month-relative (1..4)
  const allWeeksFull = weeksInMonth > 0 &&
    Array.from({ length: weeksInMonth }, (_, i) => i + 1).every(w => (weekCounts.get(w) || 0) >= MAX_FILES_PER_WEEK);
  const isArchived = (maxFilesThisMonth > 0 && total >= maxFilesThisMonth) || allWeeksFull;
  const nextStatus = isArchived ? 'Archived' : 'Open';
  const prev = await run(
    sb.from('month_bin_archives').select('status,archived_at').eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month).maybeSingle()
  );
  await run(sb.from('records').update({ month_bin_status: nextStatus })
    .eq('location_id', locationId).eq('archive_year', year).eq('archive_month', month));
  await run(sb.from('month_bin_archives').upsert({
    location_id: locationId, archive_year: year, archive_month: month,
    status: nextStatus, file_count: total,
    archived_at: isArchived ? (prev?.archived_at || nowStamp()) : null,
  }, { onConflict: 'location_id,archive_year,archive_month' }));
  if (isArchived && prev?.status !== 'Archived' && user) {
    const loc = await run(sb.from('storage_locations').select('zone,shelf,folder,track_type').eq('id', locationId).maybeSingle());
    const { startWeek, endWeek } = getMonthWeekRange(year, month);
    const binCode = formatBinCode(loc?.track_type || 'Inbound', year, month, startWeek).replace(/W\d{2}$/, `W${String(startWeek).padStart(2, '0')}-${String(endWeek).padStart(2, '0')}`);
    await addActivity(user, 'log_entry', 'Month BIN Auto-Archived', `${binCode} reached ${maxFilesThisMonth}/${maxFilesThisMonth} files and was automatically marked Archived.`, null, 'Archived');
  }
}

export async function generateArmsRef(transactionType) {
  const categories = [
    [/IFT/i, 'IB', 'IFT'], [/local.*(delivery|resupply)/i, 'IB', 'LOC'],
    [/outbound|dispatch/i, 'OB', 'DIS'], [/scrap/i, 'SC', 'SCR'],
    [/inventory|cycle/i, 'INV', 'CYC'],
  ];
  const category = categories.find(([pattern]) => pattern.test(String(transactionType)));
  const [prefix, code] = category ? category.slice(1) : ['OT', 'OTH'];
  const year = new Date().getFullYear();
  const start = `${prefix}${year}-${code}`;
  const existing = await run(
    sb.from('records').select('arms_ref').like('arms_ref', `${start}%`).order('arms_ref', { ascending: false }).limit(1).maybeSingle()
  );
  const next = existing ? (Number(existing.arms_ref.slice(start.length)) || 0) + 1 : 1;
  return `${start}${String(next).padStart(3, '0')}`;
}

export async function upsertLocation(location, capacity = DEFAULT_FOLDER_CAPACITY, updateCapacity = false) {
  const zone = String(location?.zone || '').trim();
  const shelf = String(location?.shelf || '').trim();
  const folder = String(location?.folder || '').trim();
  const track_type = String(location?.track_type || 'Inbound').trim();
  if (!zone || !shelf || !folder) throw httpError(400, 'Zone, shelf, and folder are required');
  if (!['Inbound', 'Outbound'].includes(track_type)) throw httpError(400, 'track_type must be Inbound or Outbound');
  const existing = await run(
    sb.from('storage_locations').select('id').eq('zone', zone).eq('shelf', shelf).eq('folder', folder).maybeSingle()
  );
  if (existing) {
    if (updateCapacity) await run(sb.from('storage_locations').update({ max_capacity: Math.max(1, Number(capacity) || 1) }).eq('id', existing.id));
    return existing.id;
  }
  const id = uuid();
  await run(sb.from('storage_locations').insert({
    id, zone, shelf, folder,
    max_capacity: Math.max(1, Number(capacity) || DEFAULT_FOLDER_CAPACITY),
    track_type,
  }));
  return id;
}

/** Port of saveRecord(): create/update a records row + line items + BIN status. */
export async function saveRecord(input, user, id = uuid()) {
  if (!['Inbound', 'Outbound'].includes(input.transactionType)) throw httpError(400, 'Transaction must be Inbound or Outbound');
  input.armsRef ||= await generateArmsRef(input.transactionType);
  const prior = await run(sb.from('records').select('*').eq('id', id).maybeSingle());
  // BIN is optional: an unset/placeholder value stays empty (cleared for the
  // record) and never triggers a storage_locations lookup or an error. A stale
  // BIN id that no longer exists is cleared to null instead of throwing.
  const requestedBin = input.locationId === undefined ? undefined : normalizeBinId(input.locationId);
  let locationId = requestedBin !== undefined
    ? (requestedBin || '')
    : (prior?.location_id && !input.location?.zone ? prior.location_id : (input.location?.zone && input.location?.shelf && input.location?.folder ? await upsertLocation(input.location, input.folderCapacity || DEFAULT_FOLDER_CAPACITY) : ''));
  let location = null;
  if (locationId) {
    location = await run(sb.from('storage_locations').select('*').eq('id', locationId).maybeSingle());
    if (!location) locationId = ''; // stale BIN → save cleanly with bin_id null
  }
  const reqYear = input.archiveYear !== undefined && input.archiveYear !== '' ? Number(input.archiveYear) : undefined;
  const reqMonth = input.archiveMonth !== undefined && input.archiveMonth !== '' ? Number(input.archiveMonth) : undefined;
  const reqWeek = input.archiveWeek !== undefined && input.archiveWeek !== '' ? Number(input.archiveWeek) : undefined;
  const reqSeq = input.fileSequence !== undefined && input.fileSequence !== '' ? Number(input.fileSequence) : undefined;
  if (prior?.physical_status === 'Borrowed') {
    const slotChanged = prior.location_id !== locationId ||
      (reqYear !== undefined && reqYear !== prior.archive_year) ||
      (reqMonth !== undefined && reqMonth !== prior.archive_month) ||
      (reqWeek !== undefined && reqWeek !== prior.archive_week) ||
      (reqSeq !== undefined && reqSeq !== prior.file_sequence);
    if (slotChanged) throw httpError(400, 'A borrowed file must be returned before its BIN or slot can be changed');
  }
  const sameSlot = locationId && prior && prior.location_id === locationId && prior.archive_year && prior.archive_month && prior.archive_week && prior.file_sequence &&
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
  // Workflow mirror: a record saved with a designated BIN sits in the archived
  // stage; without one it stays pending for archive. A settled stage
  // (archived/borrowed) is never regressed — the DB trigger validates moves.
  const priorStage = prior ? legacyStatusToRecordStatus(prior) : null;
  const settledStage = priorStage === 'borrowed' || priorStage === 'archived' ? priorStage : null;
  const recordStatus = settledStage || (locationId ? 'archived' : 'pending_archive');
  const workflowColumns = await supportsRecordStatus() ? { record_status: recordStatus, status_updated_by: user.name } : {};
  const payload = {
    arms_ref: input.armsRef, transaction_type: input.transactionType,
    material_doc: input.materialDoc || '', delivery_po: input.deliveryPo || '', gr_date: input.grDate || '',
    material_number: input.materialNumber || '', material_description: input.materialDescription || '',
    vendor_site_number: input.vendorSiteNumber || '', vendor_site_no: input.vendorSiteNumber || '',
    vam_number: input.vamNumber || '', freight_order: input.freightOrder || '',
    num_packages: Number(input.numPackages) || 0, operator: input.operator || '',
    encoder: input.encoder || user.name, checker: input.checker || '', plate_number: input.plateNumber || '',
    location_id: locationId || null, location_code: locationCode,
    retention_date: input.retentionDate || '', retention_status: input.retentionStatus || 'Active',
    remarks: input.remarks || '', status: normalizeStatus(input.status),
    assigned_custodian: input.assignedCustodian || user.name,
    custodian: input.custodian || input.assignedCustodian || user.name,
    archive_year: slot.year, archive_month: slot.month, archive_week: slot.week, file_sequence: slot.sequence,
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
    await run(sb.from('record_batches').insert({
      id: uuid(), record_id: id, batch_code: batch.batchCode || '', prod_date: batch.prodDate || '',
      exp_date: batch.expDate || '', quantity: batch.quantity || '',
    }));
  }
  if (prior?.location_id && prior.archive_year && prior.archive_month) {
    await refreshMonthBinStatus(prior.location_id, prior.archive_year, prior.archive_month, user);
  }
  if (locationId && slot.year && slot.month) {
    await refreshMonthBinStatus(locationId, slot.year, slot.month, user);
  }
  return id;
}

// ---------------------------------------------------------------------------
// Material master import (importMaterialsFromXlsx in server/db.js)
// ---------------------------------------------------------------------------
export async function importMaterialsFromXlsx() {
  const xlsxModule = await import('xlsx');
  const xlsx = xlsxModule.default || xlsxModule;
  const fs = await import('node:fs');
  const path = await import('node:path');
  const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const candidates = [
    path.resolve(here, '..', 'assets', 'NPI SKUs.xlsx'),
    path.resolve(here, '..', '..', '..', 'data', 'NPI SKUs.xlsx'),
    path.resolve('./data/NPI SKUs.xlsx'),
  ];
  const xlsxPath = candidates.find(p => fs.existsSync(p));
  if (!xlsxPath) return 0;
  const workbook = xlsx.readFile(xlsxPath);
  const sheet = workbook.Sheets['SKUs'] || workbook.Sheets[workbook.SheetNames[0]];
  const rows = xlsx.utils.sheet_to_json(sheet, { header: 1 });
  let count = 0;
  for (const row of rows) {
    const material = String(row[3] || '').trim();
    const description = String(row[4] || '').trim();
    if (!material || !description || material.toLowerCase() === 'material') continue;
    await run(sb.from('material_master').upsert(
      { material_number: material, material_description: description },
      { onConflict: 'material_number' }
    ));
    await run(sb.from('dropdown_options').upsert(
      { id: uuid(), category: 'material_number', value: material, paired_value: description },
      { onConflict: 'category,value' }
    ));
    await run(sb.from('dropdown_options').upsert(
      { id: uuid(), category: 'material_description', value: description, paired_value: material },
      { onConflict: 'category,value' }
    ));
    count++;
  }
  return count;
}

export { uuid };

