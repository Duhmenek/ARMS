import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, logCodeParts, importMaterialsFromXlsx } from './db.js';

const app = express();
app.set('trust proxy', 'loopback');
const PORT = Number(process.env.PORT || 3000);
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 30);
const DEFAULT_FOLDER_CAPACITY = Number(process.env.DEFAULT_FOLDER_CAPACITY || 28);
const COOKIE = 'arms_session';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const loginAttempts=new Map();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  if (req.path.startsWith('/api/')) {
    // Never cache API responses (mirrors the Vercel function headers): a stale
    // or empty cached GET snapshot must never wipe live data in the UI.
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
  }
  next();
});
app.use(express.json({ limit: '1mb' }));

const uuid = () => crypto.randomUUID();
const hashToken = value => crypto.createHash('sha256').update(value).digest('hex');
const userView = user => ({ id:user.id, name:user.full_name, email:user.email, role:user.role, roleTitle:user.role_title, department:user.department, status:user.status || 'active' });
const blankBatchRow = () => ({batchCode:'',mfgDate:'',sap:'',plCoi:'',sledExp:''});
const blankBreakdown = () => ({bagsPerPallet:'',palletsUsed:'',weightPerBag:'',totalQuantity:''});
const blankBreakdownBox = () => ({bagsPerPallet:'',palletsUsed:'',qtyPerBag:'',breakdownQty:''});
const blankLineItem = () => ({materialNumber:'',description:'',batch:'',qty:'',uom:'',palletBag:'',sled:'',sscc:'',loc:'',pckr:'',chkr:'',stockCondition:'',remarks:''});

// Outbound Activity Report (ALI-LFS-OPS-25-008): 44-line items table plus the
// Y/N and OK/NOT-OK checklists. Both ride inside batch_details.meta.outbound
// so no dedicated database columns are needed.
const OUTBOUND_LINE_ROWS = 44;

/** Pads/normalizes the stored line-item rows to a fixed 44-row grid. */
const normalizeOutboundLineItems = raw => Array.from({ length: OUTBOUND_LINE_ROWS }, (_, index) => {
  const row = Array.isArray(raw) ? raw[index] || {} : {};
  const out = blankLineItem();
  for (const key of Object.keys(out)) out[key] = String(row[key] ?? '').trim().slice(0, 200);
  return out;
});

/** Whitelist-filter for the Y/N and OK/NOT-OK checklist groups. */
const normalizeOutboundChecklists = raw => {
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
const parseJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const mapLogEntry = row => {
  const batches=parseJson(row.batch_details,{left:[],right:[]});
  const breakdown=parseJson(row.breakdown_data,{left:{},right:{}});
  const normalizeRows=side=>Array.from({length:3},(_,index)=>({...blankBatchRow(),...(Array.isArray(batches?.[side])?batches[side][index]:{})}));
  const normalizeBreakdown=side=>{
    const raw=breakdown?.[side]||{};
    const base={...blankBreakdown(),...raw};
    // ATR 4-box layout (2 boxes per side). Legacy single-box entries are
    // projected onto box 1 so old rows still render in the new form.
    const rawBoxes=Array.isArray(raw.boxes)&&raw.boxes.length
      ? raw.boxes
      : [{bagsPerPallet:base.bagsPerPallet,palletsUsed:base.palletsUsed,qtyPerBag:base.weightPerBag,breakdownQty:base.totalQuantity},{}];
    const boxes=Array.from({length:2},(_,index)=>({...blankBreakdownBox(),...(rawBoxes[index]||{})}));
    return {...base,boxes,totalQty:base.totalQty||''};
  };
  // ATR header/signatory fields live in batch_details.meta (no dedicated columns).
  const meta=batches&&typeof batches==='object'&&!Array.isArray(batches)?(batches.meta||{}):{};
  // Outbound Activity Report line items + checklists also live in batch_details.meta.outbound.
  const outboundMeta=meta.outbound&&typeof meta.outbound==='object'&&!Array.isArray(meta.outbound)?meta.outbound:{};
  return {
    id:row.id,uniqueCode:row.unique_code,transactionType:row.transaction_type,materialNumber:row.material_number,
    locationId:row.storage_location_id||"",
    materialDescription:row.material_description,date:row.gr_date,po:row.po,drInvNumber:row.dr_inv_number,
    proNumber:row.pro_number,vamNumber:row.vam_number,plateNumber:row.plate_number,operator:row.operator,
    plant:meta.plant||"",testWeight:meta.testWeight||"",materialDoc:meta.materialDoc||"",deliveryBy:meta.deliveryBy||"",postedBy:meta.postedBy||"",
    // Outbound ADSIA Activity Report fields (ALI-LFS-OPS-25-008 REV 00)
    destination:row.destination||"",shippingLine:row.shipping_line||"",trucker:row.trucker||"",
    vanPlateNumber:row.van_plate_number||"",cyLocation:row.cy_location||"",vanType:row.van_type||"WV",
    sealNumber:row.seal_number||"",foNumber:row.fo_number||"",activityType:row.activity_type||"STRIPPING/UNLOADING",
    cargoType:row.cargo_type||"",checkedBy:row.checked_by||"",verifiedBy:row.verified_by||"",receivedBy:row.received_by||"",
    // Checklist fields
    vanTruckBefore:row.van_truck_before||"",vanTruckAfter:row.van_truck_after||"",
    materialConditionCheck:row.material_condition_check||"",palletTruckCondition:row.pallet_truck_condition||"",
    // Corrective action/remarks
    correctiveAction:row.corrective_action||"",
    // Legacy fields (for backward compatibility)
    outboundTo:row.outbound_to||"",driver:row.driver||"",helper:row.helper||"",
    siNumber:row.si_number||"",outboundNumber:row.outbound_number||"",
    typeOfMovement:row.type_of_movement||"OUTBOUND",startingTime:row.starting_time||"",timeFinished:row.time_finished||"",
    itemRows:JSON.parse(row.item_rows||"[]"),
    materialCondition:row.inspection_material_condition,truckCvCondition:row.inspection_truck_cv_condition,
    noInfestation:row.inspection_no_infestation,truckCvOdor:row.inspection_truck_cv_odor,truckCvSeal:row.inspection_truck_cv_seal,
    gateIn:row.delivery_truck_gate_in,unloadingStart:row.delivery_truck_unloading_start,
    unloadingEnd:row.delivery_truck_unloading_end,dwellMinutes:row.delivery_truck_dwell_minutes,
    batchDetails:{left:normalizeRows("left"),right:normalizeRows("right")},
    breakdown:{left:normalizeBreakdown("left"),right:normalizeBreakdown("right")},
    remarks:row.remarks||"",status:row.status||"Pre-Print",
    recordStatus:row.record_status||undefined,statusUpdatedAt:row.status_updated_at||undefined,statusUpdatedBy:row.status_updated_by||undefined,
    createdBy:row.created_by_name||"",createdAt:row.created_at,
    // Additional Outbound signatory fields
    preparedBy:row.prepared_by||"",approvedBy:row.approved_by||"",
    loadingTimeS:row.loading_time_s||"",loadingTimeF:row.loading_time_f||"",
    truckerRep:row.trucker_rep||"",truckerRepDate:row.trucker_rep_date||"",truckerRepTime:row.trucker_rep_time||"",
    pickedBy:row.picked_by||"",countedCheckedBy:row.counted_checked_by||"",loadedBy:row.loaded_by||"",validatedBy:row.validated_by||"",
    lineItems:normalizeOutboundLineItems(outboundMeta.lineItems),
    outboundChecklists:normalizeOutboundChecklists(outboundMeta.checklists),
  };
};
const recordView = row => ({
  id: row.id, armsRef: row.arms_ref, transactionType: row.transaction_type, materialDoc: row.material_doc,
  deliveryPo: row.delivery_po, grDate: row.gr_date, materialNumber: row.material_number, materialDescription:row.material_description||'',
  vendorSiteNumber: row.vendor_site_number, vamNumber: row.vam_number, freightOrder: row.freight_order,
  numPackages: row.num_packages, operator: row.operator, encoder: row.encoder, checker: row.checker,
  plateNumber: row.plate_number,
  location: { id: row.location_id || row.storage_location_id || '', zone: row.zone || '', shelf: row.shelf || '', folder: row.folder || '', code: row.location_code || '' },
  archiveYear: row.archive_year, archiveMonth: row.archive_month, archiveWeek: row.archive_week, fileSequence: row.file_sequence,
  monthBinStatus: row.month_bin_status || 'Open', physicalStatus: row.physical_status || 'Stored',
  physicalStaffName: row.physical_staff_name || '', physicalBorrowedAt: row.physical_borrowed_at || '', physicalReturnedAt: row.physical_returned_at || '',
  physicalBorrowNotes: row.physical_borrow_notes || '',
  retentionDate: row.retention_date, retentionStatus: row.retention_status, remarks: row.remarks,
  lineItems: db.prepare('SELECT id,batch_code as batchCode,prod_date as prodDate,exp_date as expDate,quantity,block_side as blockSide,row_number as rowNumber,sap,pl_coi as plCoi FROM record_batches WHERE record_id=? ORDER BY block_side,row_number,id').all(row.id),
  archivedLogEntry: (()=>{const archived=db.prepare(`SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.unique_code=? AND e.status='Archived'`).get(row.arms_ref);return archived?mapLogEntry(archived):undefined;})(),
  borrowInfo: (()=>{const request=db.prepare("SELECT * FROM borrow_requests WHERE record_id=? AND status IN ('Approved','Returned') ORDER BY created_at DESC LIMIT 1").get(row.id);return request?{borrowerName:`${request.given_name} ${request.family_name}`,familyName:request.family_name,givenName:request.given_name,designation:request.designation,purpose:request.purpose,requestDate:request.request_date,approvedDate:request.approved_date||undefined,transactionSeries:request.transaction_series,approvedBy:request.approved_by||undefined}:undefined;})(),
  status: row.status, custodian: row.custodian, assignedCustodian: row.assigned_custodian,
  archiveStatus: row.archive_status || '',
  recordStatus: row.record_status || undefined, statusUpdatedAt: row.status_updated_at || undefined, statusUpdatedBy: row.status_updated_by || undefined,
  createdAt: row.created_at, updatedAt: row.updated_at,
});
const recordSelect = `SELECT r.*,l.id AS storage_location_id,l.zone,l.shelf,l.folder FROM records r LEFT JOIN storage_locations l ON l.id=r.location_id`;
const mapRequest = r => ({ id:r.id, transactionSeries:r.transaction_series, armsRef:r.arms_ref, fileId:r.record_id || '', familyName:r.family_name, givenName:r.given_name, designation:r.designation, purpose:r.purpose, requestDate:r.request_date, status:r.status, approvedBy:r.approved_by, approvedDate:r.approved_date });
const mapNotification = n => ({ id:n.id, title:n.title, message:n.message, transactionSeries:n.transaction_series || '', armsRef:n.arms_ref || '', status:n.status, isRead:Boolean(n.is_read), isStarred:Boolean(n.is_starred), createdAt:n.created_at, borrowRequestId:n.borrow_request_id, borrowerName:n.borrower_name, designation:n.designation, purpose:n.purpose });
const mapActivity = a => ({ id:a.id, type:a.type, title:a.title, description:a.description, armsRef:a.arms_ref, user:a.user_name, timestamp:new Date(a.created_at).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }), statusBadge:a.status_badge, createdAt:a.created_at });

const sessionUser = (req, res, next) => {
  const token = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!token) return res.status(401).json({ error:'Authentication required' });
  const row = db.prepare(`SELECT u.*,s.id AS session_id,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?`).get(hashToken(decodeURIComponent(token)));
  if (!row || new Date(row.expires_at) <= new Date()) {
    if (row) db.prepare('DELETE FROM sessions WHERE id=?').run(row.session_id);
    return res.status(401).json({ error:'Session expired' });
  }
  req.user = userView(row); req.sessionId = row.session_id; req.sessionExpiresAt = row.expires_at;
  next();
};
const managementOnly = (req, res, next) => ['management','admin'].includes(req.user.role) ? next() : res.status(403).json({ error:'Management role required' });
const mutatingRequest = (req, res, next) => {
  const origin = req.get('origin');
  if (origin) {
    const remoteAddress = req.socket.remoteAddress || '';
    const localProxy = remoteAddress === '127.0.0.1' || remoteAddress === '::1' || remoteAddress === '::ffff:127.0.0.1';
    const host = (localProxy && req.get('x-forwarded-host')) || req.get('host');
    const forwardedProto = localProxy && req.get('x-forwarded-proto');
    const protocol = forwardedProto ? forwardedProto.split(',')[0].trim() : req.protocol;
    let originUrl;
    try { originUrl = new URL(origin); } catch { return res.status(403).json({ error:'Cross-origin request rejected' }); }
    if (originUrl.origin !== `${protocol}://${host}`) return res.status(403).json({ error:'Cross-origin request rejected' });
  }
  if (req.get('x-arms-request') !== '1') return res.status(403).json({ error:'Request validation failed' });
  next();
};
app.use('/api', (req,res,next) => ['GET','HEAD','OPTIONS'].includes(req.method) ? next() : mutatingRequest(req,res,next));
app.use('/api', (req,res,next) => ['/login','/auth/login','/session','/health'].includes(req.path) ? next() : sessionUser(req,res,next));

function addActivity(user, type, title, description, armsRef = null, badge = null) {
  db.prepare('INSERT INTO activity_logs(id,type,title,description,arms_ref,user_name,user_email,user_id,status_badge) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(uuid(), type, title, description, armsRef, user.name, user.email, user.id, badge);
}
function upsertLocation(location, capacity = DEFAULT_FOLDER_CAPACITY, updateCapacity = false) {
  const zone = String(location?.zone || '').trim();
  const shelf = String(location?.shelf || '').trim();
  const folder = String(location?.folder || '').trim();
  const track_type = String(location?.track_type || 'Inbound').trim();
  if (!zone || !shelf || !folder) throw new Error('Zone, shelf, and folder are required');
  if (!['Inbound', 'Outbound'].includes(track_type)) throw new Error('track_type must be Inbound or Outbound');
  const id = uuid();
  const existing = db.prepare('SELECT id FROM storage_locations WHERE zone=? AND shelf=? AND folder=?').get(zone,shelf,folder);
  if (existing) {
    if (updateCapacity) db.prepare('UPDATE storage_locations SET max_capacity=? WHERE id=?').run(Math.max(1, Number(capacity) || 1), existing.id);
    return existing.id;
  }
  db.prepare('INSERT INTO storage_locations(id,zone,shelf,folder,max_capacity,track_type) VALUES(?,?,?,?,?,?)').run(id, zone, shelf, folder, Math.max(1, Number(capacity) || DEFAULT_FOLDER_CAPACITY), track_type);
  return id;
}
function monthLabel(year, month) {
  return new Date(Number(year), Number(month) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

// New BIN hierarchy format: [INB|OUT]27MMWW-WW (continuous 52-week, 140 files/week, 700 max/month, 7,280/year)
// INB27MMWW-WW for Inbound, OUT27MMWW-WW for Outbound
// Continuous calendar weeks (ISO) W01-W52 across all 12 months
// 48 BINs per track (96 total), 140 files/week, 700-7280 files/month depending on week count in month
function getTrackPrefix(trackType) {
  return trackType === 'Outbound' ? 'OUT' : 'INB';
}

function formatBinCode(trackType, year, month, week) {
  const prefix = getTrackPrefix(trackType);
  const yearStr = String(year).slice(-2); // e.g., "27" for 2027
  const monthStr = String(month).padStart(2, '0');
  const weekStr = String(week);
  return `${prefix}${yearStr}${monthStr}W${weekStr}`;
}

function formatSlotLabel(location, year, month, week, sequence) {
  if (!location) return 'Unassigned BIN';
  const binCode = formatBinCode(location.track_type || 'Inbound', year, month, week);
  return `${binCode} -> Slot ${String(sequence || 1).padStart(3, '0')}`;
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
function normalizeBinId(value) {
  const text = String(value ?? '').trim();
  if (!text || BIN_UNSET_VALUES.has(text.toLowerCase())) return null;
  return text;
}

// ---------------------------------------------------------------------------
// Record status lifecycle (pending_posting -> pending_archive -> archived <-> borrowed)
// Mirrors the Postgres trigger in supabase/migrations/20261212_record_status_workflow.sql
// and the shared helpers in api/_lib/core.js. SQLite has no triggers, so the
// transition rules are enforced here in JS.
// ---------------------------------------------------------------------------
const RECORD_STATUSES = ['pending_posting', 'pending_archive', 'archived', 'borrowed'];
const STATUS_TRANSITIONS = {
  pending_posting: ['pending_archive', 'archived'],
  pending_archive: ['archived'],
  archived: ['borrowed'],
  borrowed: ['archived'],
};
const MISSING_BIN_MESSAGE = 'Cannot archive file: please assign a designated storage BIN first.';

/** Maps the legacy text status columns onto the workflow status (defense-in-depth for rows predating the migration). */
function legacyStatusToRecordStatus(row) {
  if (row.record_status && RECORD_STATUSES.includes(row.record_status)) return row.record_status;
  if ((row.physical_status || row.status) === 'Borrowed') return 'borrowed';
  const legacy = String(row.archive_status || row.status || '').trim().toLowerCase();
  if (legacy === 'archived') return 'archived';
  if (legacy === 'posted') return 'pending_archive';
  return 'pending_posting';
}

/**
 * Validates a lifecycle transition in JS. Archiving (moving into `archived`)
 * always requires a designated BIN. Throws an Error whose message mirrors the
 * DB trigger so callers can surface it.
 */
function assertRecordStatusTransition(fromStatus, toStatus, binAssigned) {
  const from = RECORD_STATUSES.includes(fromStatus) ? fromStatus : legacyStatusToRecordStatus({ status: fromStatus });
  if (!RECORD_STATUSES.includes(toStatus)) throw new Error(`Invalid record status: ${toStatus}`);
  if (from === toStatus) return; // no-op — nothing to validate
  const allowed = STATUS_TRANSITIONS[from] || [];
  if (!allowed.includes(toStatus)) throw new Error(`Invalid status transition: ${from} -> ${toStatus}`);
  if (toStatus === 'archived' && !binAssigned) throw new Error(MISSING_BIN_MESSAGE);
}

/** Parses a client date (YYYY-MM-DD, MM/DD/YYYY, ISO) as an Asia/Manila local date. */
function parseEntryDate(value) {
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
function weekTrackForDate(value) {
  const date = parseEntryDate(value);
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  return { year, month, week: getContinuousWeek(date, month) };
}

/** Writes the audit row consumed by the record_status_logs table (no triggers in SQLite). */
function logRecordStatusChange(recordId, uniqueCode, oldStatus, newStatus, binId, changedBy, reason = null) {
  if (oldStatus === newStatus) return; // mirror the PG trigger's WHEN (old IS DISTINCT FROM new)
  db.prepare('INSERT INTO record_status_logs(record_id,unique_code,old_status,new_status,bin_id,changed_by,reason) VALUES(?,?,?,?,?,?,?)')
    .run(recordId, uniqueCode || '', oldStatus, newStatus, binId, changedBy, reason);
}

const MAX_FILES_PER_WEEK = 140;

// Month-based week numbering: week folders belong to the calendar year
// (W01-W52), NOT ISO weeks. January always starts at W01 (never spills into
// the previous year's W53) and December always ends at W52. Each month covers
// 4 weeks (560 files) or 5 weeks (700 files); the 12 months total exactly 52.
// Fixed distribution: Jan:4, Feb:4, Mar:5, Apr:4, May:5, Jun:4, Jul:4, Aug:5, Sep:4, Oct:4, Nov:5, Dec:4
const WEEKS_PER_MONTH = [4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5, 4];
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];
const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year, month) =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

function getContinuousWeek(date, monthOverride) {
  const year = date.getFullYear();
  const month = monthOverride !== undefined ? monthOverride : (date.getMonth() + 1);
  const day = date.getDate();
  
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const daysInMonth = daysInMonthOf(year, month);
  const weeksInMonth = WEEKS_PER_MONTH[month - 1];
  const weeksBefore = weeksInMonth - 1;
  const weekOffset = Math.min(weeksBefore, Math.floor((day - 1) * weeksInMonth / daysInMonth));
  
  return startWeek + weekOffset;
}

function getMonthWeekRange(year, month) {
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const endWeek = startWeek + WEEKS_PER_MONTH[month - 1] - 1;
  return { startWeek, endWeek, weeksInMonth: WEEKS_PER_MONTH[month - 1] };
}

function getMonthCapacity(year, month) {
  return getMonthWeekRange(year, month).weeksInMonth * MAX_FILES_PER_WEEK;
}

function getMaxFilesPerWeek() { return MAX_FILES_PER_WEEK; }
function getMaxFilesPerMonth(year, month) { return getMonthCapacity(year, month); }
function getMaxFilesPerYear() { return MAX_FILES_PER_WEEK * 52; }
function listStorageLocations(yearInput, monthInput, trackType) {
  const now = new Date();
  const year = Number(yearInput) || now.getFullYear();
  const month = Number(monthInput) || (now.getMonth() + 1);
  
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const maxFilesPerMonth = getMaxFilesPerMonth(year, month);
  const maxFilesPerWeek = getMaxFilesPerWeek();
  
  // Filter by track_type if provided
  const trackFilter = trackType ? ' AND l.track_type = ?' : '';
  // 1 subquery * 2 params = 2, LEFT JOIN * 2 params = 2, trackFilter * 1 = 1, total = 5 (or 4 without trackFilter)
  const trackParams = trackType 
    ? [year, month, year, month, trackType] 
    : [year, month, year, month];

  const rows = db.prepare(`SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
    COALESCE(a.status,'Open') AS archive_table_status,
    COALESCE(a.file_count,0) AS archive_file_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count
  FROM storage_locations l
  LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
  ${trackFilter ? 'WHERE l.track_type = ?' : ''}
  ORDER BY l.track_type, l.zone, l.shelf, l.folder`).all(...trackParams);

  // Week counts per location keyed by the month's real (continuous) week
  // numbers — a month spans startWeek..endWeek (4 or 5 weeks, e.g. W13-W17),
  // so hard-coded week1-week4 subqueries would miss everything.
  const weekRows = db.prepare(`SELECT location_id, archive_week, COUNT(*) AS n
    FROM records WHERE archive_year=? AND archive_month=? AND location_id IS NOT NULL
    GROUP BY location_id, archive_week`).all(year, month);
  const weekCountsByLocation = new Map();
  for (const wr of weekRows) {
    const counts = weekCountsByLocation.get(wr.location_id) || {};
    counts[wr.archive_week] = wr.n;
    weekCountsByLocation.set(wr.location_id, counts);
  }
  
  return rows.map(location => {
    // Archived only at true capacity (560/700 files); a stale 'Archived' row
    // whose file_count is below the month capacity never blocks the month.
    const isArchived = location.month_count >= maxFilesPerMonth ||
      (location.archive_table_status === 'Archived' && Number(location.archive_file_count || 0) >= maxFilesPerMonth);
    const trackType = location.track_type || 'Inbound';
    const binCode = `${getTrackPrefix(trackType)}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
    return {
      id: location.id,
      zone: location.zone,
      shelf: location.shelf,
      folder: location.folder,
      track_type: trackType,
      max_capacity: location.max_capacity,
      year,
      month,
      monthCount: location.month_count,
      monthStatus: isArchived ? 'Archived' : 'Open',
      available: !isArchived,
      weekCounts: weekCountsByLocation.get(location.id) || {},
      maxFilesPerWeek,
      maxFilesPerMonth,
      startWeek,
      endWeek,
      binCode,
    };
  });
}
function allocateMonthSlot(locationId, excludeId = '', options = {}) {
  if (!locationId) throw new Error('Select a BIN before archiving this file');
  const location = db.prepare('SELECT id, track_type FROM storage_locations WHERE id=?').get(locationId);
  if (!location) throw new Error('Selected BIN no longer exists');
  
  const now = new Date();
  const year = options.year ? Number(options.year) : now.getFullYear();
  const month = options.month ? Number(options.month) : (now.getMonth() + 1);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error('Invalid archive year');
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('Invalid archive month');
  
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const maxFilesPerMonth = getMaxFilesPerMonth(year, month);
  const maxFilesPerWeek = getMaxFilesPerWeek();
  
  const rows = db.prepare(`SELECT id,archive_week,file_sequence,physical_status,arms_ref FROM records WHERE location_id=? AND archive_year=? AND archive_month=? AND id<>?`)
    .all(locationId, year, month, excludeId);
  const archiveRow = db.prepare('SELECT status, file_count FROM month_bin_archives WHERE location_id=? AND archive_year=? AND archive_month=?').get(locationId, year, month);
  // Sealed only at true capacity — a stale 'Archived' row whose file_count is
  // below the month capacity never blocks new insertions.
  const sealedByArchiveRow = archiveRow?.status === 'Archived' && Number(archiveRow.file_count || 0) >= maxFilesPerMonth;
  if (rows.length >= maxFilesPerMonth || sealedByArchiveRow) {
    const binCode = `${getTrackPrefix(location.track_type || 'Inbound')}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
    throw new Error(`${binCode} is Archived (${maxFilesPerMonth} / ${maxFilesPerMonth} files) and sealed against new insertions.`);
  }
  const hasWeek = options.week !== undefined && options.week !== null && options.week !== '';
  if (hasWeek) {
    const week = Number(options.week);
    if (!Number.isInteger(week) || week < startWeek || week > endWeek) throw new Error(`Week folder must be between Week ${startWeek} and Week ${endWeek} for ${monthLabel(year, month)}`);
    const weekRows = rows.filter(row => row.archive_week === week);
    if (weekRows.length >= maxFilesPerWeek) {
      const binCode = formatBinCode(location.track_type || 'Inbound', year, month, week);
      throw new Error(`${binCode} is full (${maxFilesPerWeek} / ${maxFilesPerWeek} files). Maximum ${maxFilesPerWeek} files allowed per Week folder.`);
    }
    const used = new Set(weekRows.map(row => row.file_sequence));
    const hasSeq = options.sequence !== undefined && options.sequence !== null && options.sequence !== '';
    if (hasSeq) {
      const sequence = Number(options.sequence);
      if (!Number.isInteger(sequence) || sequence < 1 || sequence > maxFilesPerWeek) throw new Error(`File slot must be between 1 and ${maxFilesPerWeek}`);
      if (used.has(sequence)) {
        const occupant = weekRows.find(row => row.file_sequence === sequence);
        throw new Error(
          occupant?.physical_status === 'Borrowed'
            ? `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCode(location.track_type || 'Inbound', year, month, week)} is locked by borrowed file ${occupant.arms_ref} and cannot be overwritten.`
            : `Slot ${String(sequence).padStart(3, '0')} in ${formatBinCode(location.track_type || 'Inbound', year, month, week)} is already occupied by ${occupant?.arms_ref || 'another file'}.`
        );
      }
      return { year, month, week, sequence };
    }
    for (let sequence = 1; sequence <= maxFilesPerWeek; sequence++) {
      if (!used.has(sequence)) return { year, month, week, sequence };
    }
    throw new Error(`Week ${week} in ${monthLabel(year, month)} is full (${maxFilesPerWeek} / ${maxFilesPerWeek} files).`);
  }
  for (let week = startWeek; week <= endWeek; week++) {
    const weekRows = rows.filter(row => row.archive_week === week);
    if (weekRows.length >= maxFilesPerWeek) continue;
    const used = new Set(weekRows.map(row => row.file_sequence));
    for (let sequence = 1; sequence <= maxFilesPerWeek; sequence++) {
      if (!used.has(sequence)) return { year, month, week, sequence };
    }
  }
  throw new Error(`All ${weeksInMonth} weeks in ${monthLabel(year, month)} BIN are full (${maxFilesPerMonth} / ${maxFilesPerMonth} files).`);
}
function refreshMonthBinStatus(locationId, year, month, user = null) {
  if (!locationId || !year || !month) return;
  const location = db.prepare('SELECT track_type FROM storage_locations WHERE id=?').get(locationId);
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const maxFilesPerMonth = getMaxFilesPerMonth(year, month);
  const maxFilesPerWeek = getMaxFilesPerWeek();
  
  const rows = db.prepare('SELECT archive_week, COUNT(*) AS n FROM records WHERE location_id=? AND archive_year=? AND archive_month=? GROUP BY archive_week').all(locationId, year, month);
  const total = rows.reduce((sum, r) => sum + r.n, 0);
  const weekCounts = new Map(rows.map(r => [r.archive_week, r.n]));
  // Strictly capacity-based locking: a month BIN is Archived only when it
  // actually holds the full month capacity (560/700 files) or every week
  // folder in the month is full. The weeksInMonth > 0 guard prevents a
  // vacuous every() from sealing an empty month.
  const allWeeksFull = weeksInMonth > 0 &&
    Array.from({ length: weeksInMonth }, (_, i) => startWeek + i).every(w => (weekCounts.get(w) || 0) >= maxFilesPerWeek);
  const isArchived = (maxFilesPerMonth > 0 && total >= maxFilesPerMonth) || allWeeksFull;
  const nextStatus = isArchived ? 'Archived' : 'Open';
  const prev = db.prepare('SELECT status FROM month_bin_archives WHERE location_id=? AND archive_year=? AND archive_month=?').get(locationId, year, month);
  db.prepare('UPDATE records SET month_bin_status=? WHERE location_id=? AND archive_year=? AND archive_month=?')
    .run(nextStatus, locationId, year, month);
  db.prepare(`INSERT INTO month_bin_archives(location_id,archive_year,archive_month,status,file_count,archived_at)
    VALUES(?,?,?,?,?,CASE WHEN ?='Archived' THEN CURRENT_TIMESTAMP ELSE NULL END)
    ON CONFLICT(location_id,archive_year,archive_month) DO UPDATE SET
      status=excluded.status,
      file_count=excluded.file_count,
      archived_at=CASE WHEN excluded.status='Archived' THEN COALESCE(month_bin_archives.archived_at, CURRENT_TIMESTAMP) ELSE NULL END`)
    .run(locationId, year, month, nextStatus, total, nextStatus);
  if (isArchived && prev?.status !== 'Archived' && user) {
    const loc = db.prepare('SELECT zone,shelf,folder,track_type FROM storage_locations WHERE id=?').get(locationId);
    const binCode = `${getTrackPrefix(loc?.track_type || 'Inbound')}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
    addActivity(user, 'log_entry', 'Month BIN Auto-Archived', `${binCode} reached ${maxFilesPerMonth}/${maxFilesPerMonth} files and was automatically marked Archived.`, null, 'Archived');
  }
}
function generateArmsRef(transactionType) {
  const categories = [
    [/IFT/i, 'IB', 'IFT'], [/local.*(delivery|resupply)/i, 'IB', 'LOC'],
    [/outbound|dispatch/i, 'OB', 'DIS'], [/scrap/i, 'SC', 'SCR'],
    [/inventory|cycle/i, 'INV', 'CYC'],
  ];
  const category = categories.find(([pattern]) => pattern.test(String(transactionType)));
  const [prefix,code] = category ? category.slice(1) : ['OT','OTH'];
  const year = new Date().getFullYear();
  const start = `${prefix}${year}-${code}`;
  const existing = db.prepare('SELECT arms_ref FROM records WHERE arms_ref LIKE ? ORDER BY arms_ref DESC LIMIT 1').get(`${start}%`);
  const next = existing ? (Number(existing.arms_ref.slice(start.length)) || 0) + 1 : 1;
  return `${start}${String(next).padStart(3,'0')}`;
}
function nextLogUniqueCode(entryDate) {
  // Parse entryDate string in Asia/Manila timezone
  let dateObj;
  if (entryDate) {
    const iso = String(entryDate).trim();
    const isoMatch = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      // YYYY-MM-DD format - interpret as local date
      dateObj = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    } else {
      const slash = iso.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (slash) {
        // MM/DD/YYYY format - interpret as local date
        dateObj = new Date(Number(slash[3]), Number(slash[1]) - 1, Number(slash[2]));
      } else {
        dateObj = new Date(iso);
      }
    }
  } else {
    dateObj = new Date();
  }
  
  const parts = logCodeParts(dateObj);
  const { year, week, prefix } = parts;
  
  const seed = `INSERT OR IGNORE INTO unique_code_counters(code_year,code_week,counter)
    SELECT ?,?,?,?,COALESCE(MAX(cccc),0) FROM (
      SELECT CAST(substr(unique_code,5,5) AS INTEGER) AS cccc FROM log_entries WHERE substr(unique_code,1,4)=? AND length(unique_code)=9
      UNION ALL
      SELECT CAST(substr(arms_ref,5,5) AS INTEGER) AS cccc FROM records WHERE substr(arms_ref,1,4)=? AND length(arms_ref)=9
    )`;
  db.prepare(seed).run(year, week, prefix, prefix);
  db.prepare(seed.replaceAll('unique_code_counters', 'log_code_counters')).run(year, week, prefix, prefix);
  
  const advance = `INSERT INTO unique_code_counters(code_year,code_week,counter) VALUES(?,?,1)
    ON CONFLICT(code_year,code_week) DO UPDATE SET counter=counter+1 WHERE counter<99999 RETURNING counter`;
  const result = db.prepare(advance).get(year, week);
  db.prepare(advance.replaceAll('unique_code_counters', 'log_code_counters')).get(year, week);
  
  if (!result || result.counter > 99999) throw new Error('This year-week has reached the 99999 log-entry code limit.');
  return `${prefix}${String(result.counter).padStart(5,'0')}`;
}
function saveRecord(input, user, id = uuid()) {
  if (!['Inbound','Outbound'].includes(input.transactionType)) throw new Error('Transaction must be Inbound or Outbound');
  input.armsRef ||= generateArmsRef(input.transactionType);
  const prior = db.prepare('SELECT * FROM records WHERE id=?').get(id);
  // BIN is optional: an unset/placeholder value stays empty (cleared for the
  // record) and never triggers a storage_locations lookup or an error. A stale
  // BIN id that no longer exists is cleared to null instead of throwing.
  const requestedBin = input.locationId === undefined ? undefined : normalizeBinId(input.locationId);
  let locationId = requestedBin !== undefined
    ? (requestedBin || '')
    : (prior?.location_id && !input.location?.zone ? prior.location_id : (input.location?.zone && input.location?.shelf && input.location?.folder ? upsertLocation(input.location, input.folderCapacity || DEFAULT_FOLDER_CAPACITY) : ''));
  let location = null;
  if (locationId) {
    location = db.prepare('SELECT * FROM storage_locations WHERE id=?').get(locationId);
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
    if (slotChanged) throw new Error('A borrowed file must be returned before its BIN or slot can be changed');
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
      : allocateMonthSlot(locationId, id, { year: reqYear, month: reqMonth, week: reqWeek, sequence: reqSeq });
  const locationCode = location ? `${location.zone}-${location.shelf}-${location.folder}` : '';
  // Workflow mirror: a record saved with a designated BIN sits in the archived
  // stage; without one it stays pending for archive. A settled stage
  // (archived/borrowed) is never regressed — the status routes validate moves.
  const priorStage = prior ? legacyStatusToRecordStatus(prior) : null;
  const settledStage = priorStage === 'borrowed' || priorStage === 'archived' ? priorStage : null;
  const recordStatus = settledStage || (locationId ? 'archived' : 'pending_archive');
  const fields = [input.armsRef,input.transactionType,input.materialDoc || '',input.deliveryPo || '',input.grDate || '',input.materialNumber || '',input.materialDescription || '',input.vendorSiteNumber || '',input.vendorSiteNumber || '',input.vamNumber || '',input.freightOrder || '',Number(input.numPackages)||0,input.operator||'',input.encoder||user.name,input.checker||'',input.plateNumber||'',locationId||null,locationCode,input.retentionDate||'',input.retentionStatus||'Active',input.remarks||'',input.status||'Available',input.assignedCustodian||user.name,input.custodian||input.assignedCustodian||user.name,slot.year,slot.month,slot.week,slot.sequence,recordStatus,user.name];
  const tx = db.transaction(() => {
    if (prior) {
      db.prepare(`UPDATE records SET arms_ref=?,transaction_type=?,material_doc=?,delivery_po=?,gr_date=?,material_number=?,material_description=?,vendor_site_number=?,vendor_site_no=?,vam_number=?,freight_order=?,num_packages=?,operator=?,encoder=?,checker=?,plate_number=?,location_id=?,location_code=?,retention_date=?,retention_status=?,remarks=?,status=?,assigned_custodian=?,custodian=?,archive_year=?,archive_month=?,archive_week=?,file_sequence=?,record_status=?,status_updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...fields,id);
      logRecordStatusChange(id, prior.arms_ref, prior.record_status, recordStatus, locationId || null, user.name);
      db.prepare('DELETE FROM record_batches WHERE record_id=?').run(id);
    } else {
      db.prepare(`INSERT INTO records(arms_ref,transaction_type,material_doc,delivery_po,gr_date,material_number,material_description,vendor_site_number,vendor_site_no,vam_number,freight_order,num_packages,operator,encoder,checker,plate_number,location_id,location_code,retention_date,retention_status,remarks,status,assigned_custodian,custodian,archive_year,archive_month,archive_week,file_sequence,record_status,status_updated_by,id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...fields,id);
      logRecordStatusChange(id, input.armsRef, null, recordStatus, locationId || null, user.name);
    }
    for (const batch of input.lineItems || []) db.prepare('INSERT INTO record_batches(id,record_id,batch_code,prod_date,exp_date,quantity) VALUES(?,?,?,?,?,?)').run(uuid(),id,batch.batchCode||'',batch.prodDate||'',batch.expDate||'',batch.quantity||'');
    if (prior?.location_id && prior.archive_year && prior.archive_month) refreshMonthBinStatus(prior.location_id,prior.archive_year,prior.archive_month,user);
    if (locationId && slot.year && slot.month) refreshMonthBinStatus(locationId,slot.year,slot.month,user);
  });
  tx();
  return id;
}

app.get('/api/health', (_req,res) => {
  const setupRequired = db.prepare('SELECT COUNT(*) AS count FROM users').get().count === 0;
  res.json({ ok:true, setupRequired });
});
app.get('/api/session', (req,res,next) => sessionUser(req,res,() => {
  db.prepare('UPDATE sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?').run(req.sessionId);
  // Sliding expiry: while the session is still valid, extend it once less than
  // half of SESSION_DAYS remains, and re-issue the cookie with a fresh Max-Age
  // so active users are never logged out mid-usage.
  const renewWindow = SESSION_DAYS * 86400000 / 2;
  if (!req.sessionExpiresAt || new Date(req.sessionExpiresAt).getTime() < Date.now() + renewWindow) {
    const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
    db.prepare('UPDATE sessions SET expires_at=? WHERE id=?').run(expires, req.sessionId);
    const token = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (token) res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS*86400}${req.secure?'; Secure':''}`);
  }
  res.json({ user:req.user });
}));
app.get('/api/storage-locations', (req,res) => {
  res.json(listStorageLocations(req.query.year, req.query.month, req.query.trackType));
});
app.post(['/api/login','/api/auth/login'], (req,res) => {
  try {
  const username = String(req.body?.username || req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const source=req.ip||req.socket.remoteAddress||'unknown';
  const prior=loginAttempts.get(source)||{count:0,until:0};
  if(prior.until>Date.now()&&prior.count>=10)return res.status(429).json({error:'Too many sign-in attempts. Try again later.'});
  const user = db.prepare("SELECT * FROM users WHERE (username=? OR email=?) AND COALESCE(status,'active') IN ('active','approved')").get(username,username);
  if (!user || !bcrypt.compareSync(password,user.password_hash)) {
    const count=prior.until>Date.now()?prior.count+1:1;loginAttempts.set(source,{count,until:Date.now()+15*60*1000});
    return res.status(401).json({ error:'Invalid username or password' });
  }
  loginAttempts.delete(source);
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000).toISOString();
  db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at,last_seen_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP)').run(uuid(),user.id,hashToken(token),expires);
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS*86400}${req.secure?'; Secure':''}`);
  addActivity(userView(user),'login','User signed in',`${user.full_name} signed in to the local archive portal`);
  res.json({ user:userView(user) });
  } catch (error) {
    console.error('Login failed:', error?.stack || error);
    res.status(500).json({ error:'Login failed due to a server error. Please try again.' });
  }
});

const masterCategories = new Set(['material_number','material_description','vam_number','vendor_site_number','plate_number','pallet_count']);
app.get('/api/master-materials', (req, res) => {
  res.json(db.prepare('SELECT material_number AS value, material_description AS pairedValue FROM material_master ORDER BY material_number').all());
});
app.post('/api/master-materials/import-xlsx', managementOnly, (req, res) => {
  try {
    const count = importMaterialsFromXlsx();
    res.json({ message: `Successfully seeded ${count} SKUs` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});
app.post('/api/logout', (req,res) => {
  if(req.user)addActivity(req.user,'logout','User signed out',`${req.user.name} signed out of the local archive portal`);
  const token = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(decodeURIComponent(token)));
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
  res.json({ ok:true });
});
app.get('/api/private/data', (req,res) => {
  const records = db.prepare(`${recordSelect} ORDER BY r.created_at DESC`).all().map(recordView);
  const requests = db.prepare('SELECT * FROM borrow_requests ORDER BY created_at DESC').all().map(mapRequest);
  const notifications = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC').all().map(mapNotification);
  const dailyLogs = db.prepare('SELECT * FROM log_counts ORDER BY created_at DESC').all().map(r=>({ id:r.id,date:r.date,inbound:r.inbound,outbound:r.outbound,scrap:r.scrap,inventory:r.inventory,rhTemp:r.rh_temp,rackInspections:r.rack_inspections,mhePreOps:r.mhe_pre_ops,submittedBy:r.submitted_by,submittedAt:r.created_at }));
  const logEntries = db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC,e.rowid DESC').all().map(mapLogEntry);
  const activities = db.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 100').all().map(mapActivity);
  const activeUsers = db.prepare('SELECT DISTINCT u.id,u.full_name,u.email,u.role,s.last_seen_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.expires_at>CURRENT_TIMESTAMP AND s.last_seen_at>=datetime(\'now\',\'-2 minutes\')').all().map(u=>({ userId:u.id,name:u.full_name,email:u.email,role:u.role,onlineAt:u.last_seen_at }));
  const storageLocations = listStorageLocations(undefined, undefined, undefined);
  res.json({ user:req.user, records, requests, notifications, dailyLogs, logEntries, activities, activeUsers, storageLocations });
});
// === Individual list endpoints (Live Sync polls) — previously missing, which
// made the frontend live off its localStorage cache and freshly saved rows
// "disappear" until a full bootstrap. Mirrors the Vercel API routes. ===
app.get('/api/private/records', (req,res) => res.json(db.prepare(`${recordSelect} ORDER BY r.created_at DESC`).all().map(recordView)));
app.get('/api/private/log-entries', (req,res) => res.json(db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC,e.rowid DESC').all().map(mapLogEntry)));
app.get('/api/private/notifications', (req,res) => res.json(db.prepare('SELECT * FROM notifications ORDER BY created_at DESC').all().map(mapNotification)));
app.get('/api/private/borrow-requests', (req,res) => res.json(db.prepare('SELECT * FROM borrow_requests ORDER BY created_at DESC').all().map(mapRequest)));
app.get('/api/private/activities', (req,res) => res.json(db.prepare('SELECT * FROM activity_logs ORDER BY created_at DESC LIMIT 100').all().map(mapActivity)));
app.get('/api/private/active-users', (req,res) => res.json(db.prepare('SELECT DISTINCT u.id,u.full_name,u.email,u.role,s.last_seen_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.expires_at>CURRENT_TIMESTAMP AND s.last_seen_at>=datetime(\'now\',\'-2 minutes\')').all().map(u=>({ userId:u.id,name:u.full_name,email:u.email,role:u.role,onlineAt:u.last_seen_at }))));
app.get('/api/private/log-counts', (req,res) => res.json(db.prepare('SELECT * FROM log_counts ORDER BY created_at DESC').all().map(r=>({ id:r.id,date:r.date,inbound:r.inbound,outbound:r.outbound,scrap:r.scrap,inventory:r.inventory,rhTemp:r.rh_temp,rackInspections:r.rack_inspections,mhePreOps:r.mhe_pre_ops,submittedBy:r.submitted_by,submittedAt:r.created_at }))));
app.post('/api/private/heartbeat', (req,res)=>{ db.prepare('UPDATE sessions SET last_seen_at=CURRENT_TIMESTAMP WHERE id=?').run(req.sessionId); res.json({ok:true}); });
app.post('/api/private/records', (req,res) => {
  try { const id=saveRecord(req.body,req.user); const saved=recordView(db.prepare(`${recordSelect} WHERE r.id=?`).get(id)); addActivity(req.user,'upload','Record registered',`Registered ${saved.armsRef}`,saved.armsRef,'Available'); res.status(201).json(saved); }
  catch(e){ res.status(400).json({error:e.message}); }
});
app.put('/api/private/records/:id', (req,res) => {
  try { saveRecord(req.body,req.user,req.params.id); res.json(recordView(db.prepare(`${recordSelect} WHERE r.id=?`).get(req.params.id))); }
  catch(e){ res.status(400).json({error:e.message}); }
});
app.delete('/api/private/records/:id', managementOnly, (req,res) => { const row=db.prepare('SELECT * FROM records WHERE id=?').get(req.params.id); if(row?.physical_status==='Borrowed')return res.status(409).json({error:'Return the physical file before deleting it'}); db.prepare('DELETE FROM records WHERE id=?').run(req.params.id); if(row)refreshMonthBinStatus(row.location_id,row.archive_year,row.archive_month,req.user); res.json({ok:true}); });
// Record-status workflow transition for a file record.
// Body: { status: 'pending_archive'|'archived'|'borrowed', binId?, reason? }
// 'archived' requires a designated BIN (mirrors the DB trigger); when a BIN is
// posted the record is routed into its YY+WW week track (slot allocated).
app.post('/api/private/records/:id/status', (req,res) => {
  const row=db.prepare('SELECT * FROM records WHERE id=?').get(req.params.id);
  if(!row) return res.status(404).json({error:'Record not found'});
  const input=req.body||{};
  const toStatus=String(input.status||'').trim();
  let binId=normalizeBinId(input.binId ?? input.locationId)||row.location_id||null;
  let bin=null;
  if(binId){ bin=db.prepare('SELECT * FROM storage_locations WHERE id=?').get(binId); if(!bin) binId=null; }
  if(!RECORD_STATUSES.includes(toStatus)) return res.status(400).json({error:`Invalid record status: ${toStatus||'(missing)'}`});
  if(toStatus==='borrowed'&&row.physical_status==='Borrowed') return res.status(400).json({error:'File is already borrowed'});
  try { assertRecordStatusTransition(legacyStatusToRecordStatus(row),toStatus,Boolean(binId)); }
  catch(error){ return res.status(400).json({error:error.message}); }
  try {
    if(toStatus==='archived'){
      const sameSlot=row.location_id===binId&&row.archive_year&&row.archive_month&&row.archive_week&&row.file_sequence;
      const slot=sameSlot
        ? {year:row.archive_year,month:row.archive_month,week:row.archive_week,sequence:row.file_sequence}
        : allocateMonthSlot(binId,row.id,weekTrackForDate(row.gr_date));
      db.prepare(`UPDATE records SET status='Available',archive_status='Archived',location_id=?,location_code=?,archive_year=?,archive_month=?,archive_week=?,file_sequence=?,record_status='archived',status_updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(binId,bin?`${bin.zone}-${bin.shelf}-${bin.folder}`:'',slot.year,slot.month,slot.week,slot.sequence,req.user.name,row.id);
      logRecordStatusChange(row.id,row.arms_ref,row.record_status,'archived',binId,req.user.name,input.reason||null);
      if(slot.year&&slot.month) refreshMonthBinStatus(binId,slot.year,slot.month,req.user);
      if(row.location_id&&row.location_id!==binId) refreshMonthBinStatus(row.location_id,row.archive_year,row.archive_month,req.user);
      addActivity(req.user,'archive','File Archived',`Archived ${row.arms_ref} to ${formatSlotLabel(bin,slot.year,slot.month,slot.week,slot.sequence)}`,row.arms_ref,'Archived');
    } else {
      // pending_archive (post) / borrowed (pull-out) — legacy mirror keeps the
      // existing consumers (FIND FILE badges, borrow checks) consistent.
      const legacySet=toStatus==='borrowed'?"status='Borrowed',":"";
      db.prepare(`UPDATE records SET record_status=?,status_updated_by=?,${legacySet}updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(toStatus,req.user.name,row.id);
      logRecordStatusChange(row.id,row.arms_ref,row.record_status,toStatus,binId,req.user.name,input.reason||null);
      addActivity(req.user,'status','File Status Updated',`${row.arms_ref} status set to ${toStatus}`,row.arms_ref,toStatus);
    }
    res.json(recordView(db.prepare(`${recordSelect} WHERE r.id=?`).get(row.id)));
  } catch(error){ res.status(400).json({error:error.message}); }
});
app.post('/api/private/borrow-requests', (req,res) => {
  const input=req.body||{}; const record=db.prepare('SELECT * FROM records WHERE arms_ref=?').get(input.armsRef);
  if(!record || record.status!=='Available' || record.physical_status==='Borrowed') return res.status(400).json({error:'File is missing, borrowed, or unavailable'});
  const next=db.prepare(`SELECT COALESCE(MAX(CAST(substr(transaction_series,6) AS INTEGER)),0)+1 AS n FROM borrow_requests WHERE transaction_series LIKE ?`).get(`${new Date().getFullYear()}-%`).n;
  const series=`${new Date().getFullYear()}-${String(next).padStart(3,'0')}`; const id=uuid();
  const tx=db.transaction(()=>{
    db.prepare('INSERT INTO borrow_requests(id,transaction_series,arms_ref,record_id,family_name,given_name,designation,purpose,request_date) VALUES(?,?,?,?,?,?,?,?,?)').run(id,series,input.armsRef,record.id,input.familyName,input.givenName,input.designation,input.purpose,input.date);
    db.prepare("UPDATE records SET status='Pending',updated_at=CURRENT_TIMESTAMP WHERE id=?").run(record.id);
    db.prepare('INSERT INTO notifications(id,title,message,transaction_series,arms_ref,status,is_starred,borrow_request_id,borrower_name,designation,purpose) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(uuid(),'Pending Approval',`Requisition to borrow ARMS Ref. ${input.armsRef} is pending approval.`,series,input.armsRef,'Pending',1,id,`${input.givenName} ${input.familyName}`,input.designation,input.purpose);
    addActivity(req.user,'borrow','Pull-Out Request Submitted',`Requested ${input.armsRef} for ${input.purpose} (${series})`,input.armsRef,'Pending');
  });
  try { tx(); res.status(201).json({transactionSeries:series,armsRef:input.armsRef}); } catch(e){res.status(400).json({error:e.message});}
});
app.post('/api/private/notifications/:id/decision', managementOnly, (req,res) => {
  const { decision }=req.body||{}; const n=db.prepare('SELECT * FROM notifications WHERE id=?').get(req.params.id);
  if(!n?.borrow_request_id || !['approve','reject'].includes(decision)) return res.status(400).json({error:'Invalid requisition decision'});
  const approved=decision==='approve'; const title=approved?'Request Approved':'Request Rejected'; const status=approved?'Approved':'Rejected';
  // Workflow mirror: archived -> borrowed on approval, borrowed -> archived on
  // rejection (only when the row actually sits in that stage; BIN retained).
  const recordRow=db.prepare('SELECT * FROM records WHERE arms_ref=?').get(n.arms_ref);
  const workflowStatus=approved
    ? (recordRow && legacyStatusToRecordStatus(recordRow)==='archived' ? 'borrowed' : null)
    : (recordRow && legacyStatusToRecordStatus(recordRow)==='borrowed' && recordRow.location_id ? 'archived' : null);
  db.transaction(()=>{
    db.prepare('UPDATE borrow_requests SET status=?,approved_by=?,approved_by_id=?,approved_date=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(status,approved?req.user.name:null,approved?req.user.id:null,approved?new Date().toISOString().slice(0,10):null,n.borrow_request_id);
    db.prepare(`UPDATE records SET status=?,physical_status=?,physical_staff_name=?,physical_borrowed_at=CASE WHEN ?='Borrowed' THEN CURRENT_TIMESTAMP ELSE physical_borrowed_at END,physical_returned_at=CASE WHEN ?='Available' THEN CURRENT_TIMESTAMP ELSE physical_returned_at END,record_status=COALESCE(?,record_status),status_updated_by=COALESCE(?,status_updated_by),updated_at=CURRENT_TIMESTAMP WHERE arms_ref=?`).run(approved?'Borrowed':'Available',approved?'Borrowed':'Stored',approved?n.borrower_name:null,approved?'Borrowed':'Available',approved?'Borrowed':'Available',workflowStatus,workflowStatus?req.user.name:null,n.arms_ref);
    if (workflowStatus && recordRow) logRecordStatusChange(recordRow.id, recordRow.arms_ref, recordRow.record_status, workflowStatus, recordRow.location_id || null, req.user.name);
    db.prepare('UPDATE notifications SET status=?,title=?,message=?,is_read=1 WHERE id=?').run(status,title,`${n.arms_ref} was ${status.toLowerCase()} by ${req.user.name}.`,n.id);
    addActivity(req.user,approved?'approval':'reject',title,`${req.user.name} ${status.toLowerCase()} request for ${n.arms_ref}`,n.arms_ref,status);
  })(); res.json({ok:true});
});
app.post('/api/private/records/:armsRef/return', (req,res) => {
  const record=db.prepare('SELECT * FROM records WHERE arms_ref=?').get(req.params.armsRef);
  if(!record || record.status!=='Borrowed') return res.status(400).json({error:'File is not currently borrowed'});
  const location=record.location_id?db.prepare('SELECT zone,shelf,folder FROM storage_locations WHERE id=?').get(record.location_id):null;
  const slotPos=formatSlotLabel(location,record.archive_year,record.archive_month,record.archive_week,record.file_sequence);
  const returnedAt=new Date().toISOString();
  // Workflow mirror: borrowed -> archived (BIN retained on the row satisfies the rule).
  const workflowStatus = legacyStatusToRecordStatus(record)==='borrowed' && record.location_id ? 'archived' : null;
  db.transaction(()=>{
    db.prepare("UPDATE records SET status='Available',physical_status='Stored',physical_returned_at=?,record_status=COALESCE(?,record_status),status_updated_by=COALESCE(?,status_updated_by),updated_at=CURRENT_TIMESTAMP WHERE id=?").run(returnedAt,workflowStatus,workflowStatus?req.user.name:null,record.id);
    if (workflowStatus) logRecordStatusChange(record.id, record.arms_ref, record.record_status, workflowStatus, record.location_id || null, req.user.name);
    db.prepare("UPDATE borrow_requests SET status='Returned',updated_at=CURRENT_TIMESTAMP WHERE arms_ref=? AND status='Approved'").run(record.arms_ref);
    db.prepare("INSERT INTO notifications(id,title,message,arms_ref,status) VALUES(?,?,?,?, 'System')").run(uuid(),'File Check-In Completed',`${record.arms_ref} was returned to ${slotPos}.`,record.arms_ref);
    addActivity(req.user,'return','File Returned to Archive',`${record.arms_ref} checked back into ${slotPos}`,record.arms_ref,'Stored');
  })(); res.json({ok:true});
});
app.post('/api/private/records/:id/physical-borrow', (req,res) => {
  const record=db.prepare('SELECT * FROM records WHERE id=?').get(req.params.id);
  const staffName=String(req.body?.staffName||'').trim().slice(0,160);
  const notes=String(req.body?.notes||'').trim().slice(0,1000);
  const rawTimestamp=String(req.body?.borrowedAt||'').trim();
  let borrowedAt=new Date().toISOString();
  if(rawTimestamp){
    const parsed=new Date(rawTimestamp);
    if(Number.isNaN(parsed.getTime()))return res.status(400).json({error:'Invalid borrow timestamp'});
    borrowedAt=parsed.toISOString();
  }
  if(!record)return res.status(404).json({error:'Archived file not found'});
  if(record.status==='Pending')return res.status(409).json({error:'This file has a pending pull-out requisition'});
  if(record.physical_status==='Borrowed'||record.status==='Borrowed')return res.status(409).json({error:'This physical file is already borrowed and its BIN slot is locked'});
  if(!staffName)return res.status(400).json({error:'Borrower staff name is required'});
  const location=record.location_id?db.prepare('SELECT zone,shelf,folder FROM storage_locations WHERE id=?').get(record.location_id):null;
  const slotPos=formatSlotLabel(location,record.archive_year,record.archive_month,record.archive_week,record.file_sequence);
  // Workflow mirror: archived -> borrowed when the file sits in the archived stage.
  const workflowStatus = legacyStatusToRecordStatus(record)==='archived' ? 'borrowed' : null;
  db.transaction(()=>{
    db.prepare("UPDATE records SET physical_status='Borrowed',physical_staff_name=?,physical_borrowed_at=?,physical_returned_at=NULL,physical_borrow_notes=?,record_status=COALESCE(?,record_status),status_updated_by=COALESCE(?,status_updated_by),updated_at=CURRENT_TIMESTAMP WHERE id=?").run(staffName,borrowedAt,notes,workflowStatus,workflowStatus?req.user.name:null,record.id);
    if (workflowStatus) logRecordStatusChange(record.id, record.arms_ref, record.record_status, workflowStatus, record.location_id || null, req.user.name);
    addActivity(req.user,'borrow','Physical File Marked Borrowed',`${record.arms_ref} marked borrowed by ${staffName} (${slotPos} locked)${notes?` Â· Notes: ${notes}`:''}`,record.arms_ref,'Borrowed');
  })();
  res.json(recordView(db.prepare(`${recordSelect} WHERE r.id=?`).get(record.id)));
});
app.post('/api/private/records/:id/physical-return', (req,res) => {
  const record=db.prepare('SELECT * FROM records WHERE id=?').get(req.params.id);
  if(!record)return res.status(404).json({error:'Archived file not found'});
  if(record.physical_status!=='Borrowed'&&record.status!=='Borrowed')return res.status(409).json({error:'This physical file is already stored'});
  const location=record.location_id?db.prepare('SELECT zone,shelf,folder FROM storage_locations WHERE id=?').get(record.location_id):null;
  const slotPos=formatSlotLabel(location,record.archive_year,record.archive_month,record.archive_week,record.file_sequence);
  const returnedAt=new Date().toISOString();
  // Workflow mirror: borrowed -> archived (BIN retained on the row satisfies the rule).
  const workflowStatus = legacyStatusToRecordStatus(record)==='borrowed' && record.location_id ? 'archived' : null;
  db.transaction(()=>{
    db.prepare("UPDATE records SET status='Available',physical_status='Stored',physical_returned_at=?,record_status=COALESCE(?,record_status),status_updated_by=COALESCE(?,status_updated_by),updated_at=CURRENT_TIMESTAMP WHERE id=?").run(returnedAt,workflowStatus,workflowStatus?req.user.name:null,record.id);
    if (workflowStatus) logRecordStatusChange(record.id, record.arms_ref, record.record_status, workflowStatus, record.location_id || null, req.user.name);
    db.prepare("UPDATE borrow_requests SET status='Returned',updated_at=CURRENT_TIMESTAMP WHERE arms_ref=? AND status='Approved'").run(record.arms_ref);
    addActivity(req.user,'return','Physical File Marked Returned',`${record.arms_ref} returned to ${slotPos} (was borrowed by ${record.physical_staff_name||'staff'})`,record.arms_ref,'Stored');
  })();
  res.json(recordView(db.prepare(`${recordSelect} WHERE r.id=?`).get(record.id)));
});
app.post('/api/private/log-counts', (req,res) => {
  const d=req.body||{}; const id=uuid();
  db.prepare('INSERT INTO log_counts(id,date,inbound,outbound,scrap,inventory,rh_temp,rack_inspections,mhe_pre_ops,submitted_by,user_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,d.date,Number(d.inbound)||0,Number(d.outbound)||0,Number(d.scrap)||0,Number(d.inventory)||0,Number(d.rhTemp)||0,Number(d.rackInspections)||0,Number(d.mhePreOps)||0,req.user.name,req.user.id);
  addActivity(req.user,'log_count','Daily Log Count Recorded',`Shift counts logged: ${d.inbound} Inbound, ${d.outbound} Outbound, ${d.scrap} Scrap, ${d.inventory} Inventory`,null,'Shift Log');
  res.status(201).json({id});
});
app.post('/api/private/log-entries', (req,res) => {
  const input=req.body||{};
  const transactionType=String(input.transactionType||'').trim();
  if(!['Inbound','Outbound'].includes(transactionType)) return res.status(400).json({error:'Transaction must be Inbound or Outbound'});
  if (transactionType === "Inbound") {
    const required = [
      ["Select Transaction", transactionType],
      ["MATERIAL No.", input.materialNumber],
      ["MATERIAL DESCRIPTION", input.materialDescription],
      ["DATE", input.date],
      ["DR/INV No.", input.drInvNumber],
      ["VAM No.", input.vamNumber],
      ["PO / OBD No.", input.po],
      ["PRO No. (PRD No.)", input.proNumber],
      ["PL/CV No.", input.plateNumber],
    ];
    const missing = required.filter(([, value]) => !String(value ?? "").trim()).map(([label]) => label);
    if (missing.length) return res.status(400).json({ error: "Complete all required fields: " + missing.join(", ") });
  } else {
    const required = [
      ["Select Transaction", transactionType],
      ["DATE", input.date],
      ["DESTINATION", input.destination],
      ["SHIPPING LINE", input.shippingLine],
      ["TRUCKER", input.trucker],
      ["VAN/PLATE NUMBER", input.vanPlateNumber],
      ["CY LOCATION", input.cyLocation],
      ["TYPE (WV/CV)", input.vanType],
      ["SEAL NUMBER", input.sealNumber],
      ["FO NUMBER", input.foNumber],
      ["ACTIVITY TYPE", input.activityType],
      ["CARGO TYPE", input.cargoType],
    ];
    const missing = required.filter(([, value]) => !String(value ?? "").trim()).map(([label]) => label);
    if (missing.length) return res.status(400).json({ error: "Complete all required fields: " + missing.join(", ") });
  }

  // BIN is optional: empty/placeholder values normalize to null and skip the
  // storage_locations lookup; a stale BIN id is cleared to null, not an error.
  let locationId = normalizeBinId(input.locationId);
  if (locationId && !db.prepare("SELECT id FROM storage_locations WHERE id=?").get(locationId)) {
    locationId = null;
  }

  const create = db.transaction(() => {
    const uniqueCode = nextLogUniqueCode(input.date);
    const id = uuid();
    
    if (transactionType === "Inbound") {
      db.prepare("INSERT INTO log_entries"
        + "(id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,"
        + "checked_by,verified_by,received_by,approved_by,prepared_by,"
        + "inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,created_by)"
        + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, uniqueCode, locationId, transactionType,
          String(input.materialNumber || "").trim(),
          String(input.materialDescription || "").trim(),
          String(input.date || "").trim(),
          String(input.po || "").trim(),
          String(input.drInvNumber || "").trim(),
          String(input.proNumber || "").trim(),
          String(input.vamNumber || "").trim(),
          String(input.plateNumber || "").trim(),
          "", // operator is empty for Inbound
          String(input.checkedBy || "").trim(),
          String(input.verifiedBy || "").trim(),
          String(input.receivedBy || "").trim(),
          String(input.approvedBy || "").trim(),
          String(input.preparedBy || "").trim(),
          null, null, null, null, null, null, null, null, null, req.user.id);
    } else {
      // Outbound - use column names matching DB schema
      db.prepare("INSERT INTO log_entries"
        + "(id,unique_code,storage_location_id,transaction_type,material_number,material_description,gr_date,po,dr_inv_number,pro_number,vam_number,plate_number,operator,"
        + "destination,shipping_line,van_plate_number,cy_location,van_type,fo_number,activity_type,trucker,driver,helper,si_number,seal_number,outbound_number,type_of_movement,starting_time,time_finished,cargo_type,"
        + "checked_by,verified_by,received_by,item_rows,"
        + "inspection_material_condition,inspection_truck_cv_condition,inspection_no_infestation,inspection_truck_cv_odor,inspection_truck_cv_seal,"
        + "delivery_truck_gate_in,delivery_truck_unloading_start,delivery_truck_unloading_end,delivery_truck_dwell_minutes,"
        + "loading_time_s,loading_time_f,trucker_rep,trucker_rep_date,trucker_rep_time,"
        + "picked_by,counted_checked_by,loaded_by,validated_by,prepared_by,approved_by,created_by)"
        + "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(id, uniqueCode, locationId, transactionType,
          String(input.materialNumber || "").trim(),
          String(input.materialDescription || "").trim(),
          String(input.date || "").trim(),
          String(input.po || "").trim(),
          String(input.drInvNumber || "").trim(),
          String(input.proNumber || "").trim(),
          String(input.vamNumber || "").trim(),
          String(input.plateNumber || "").trim(),
          String(input.operator || "").trim(), // operator for Outbound
          String(input.destination || "").trim(),        // destination
          String(input.shippingLine || "").trim(),       // shipping_line
          String(input.vanPlateNumber || "").trim(),     // van_plate_number
          String(input.cyLocation || "").trim(),         // cy_location
          String(input.vanType || "WV").trim(),          // van_type
          String(input.foNumber || "").trim(),           // fo_number
          String(input.activityType || "STRIPPING/UNLOADING").trim(), // activity_type
          String(input.trucker || "").trim(),
          String(input.driver || "").trim(),
          String(input.helper || "").trim(),
          String(input.siNumber || "").trim(),
          String(input.sealNumber || "").trim(),
          String(input.outboundNumber || "").trim(),
          String(input.typeOfMovement || "OUTBOUND").trim(),
          String(input.startingTime || "").trim(),
          String(input.timeFinished || "").trim(),
          String(input.cargoType || "").trim(),
          String(input.checkedBy || "").trim(),
          String(input.verifiedBy || "").trim(),
          String(input.receivedBy || "").trim(),
          JSON.stringify(input.itemRows || []),
          null, null, null, null, null,
          null, null, null, null,
          String(input.loadingTimeS || "").trim(),
          String(input.loadingTimeF || "").trim(),
          String(input.truckerRep || "").trim(),
          String(input.truckerRepDate || "").trim(),
          String(input.truckerRepTime || "").trim(),
          String(input.pickedBy || "").trim(),
          String(input.countedCheckedBy || "").trim(),
          String(input.loadedBy || "").trim(),
          String(input.validatedBy || "").trim(),
          String(input.preparedBy || "").trim(),
          String(input.approvedBy || "").trim(),
          req.user.id);
    }
    
    addActivity(req.user, "log_entry", "Pre-Print Log Entry Created", `Created ${transactionType} for ${uniqueCode}`, uniqueCode, "Pre-Print");
    const row = db.prepare("SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.id=?").get(id);
    return mapLogEntry(row);
  });
  try { res.status(201).json(create()); } catch (error) { res.status(500).json({ error: error.message }); }
});
app.post('/api/private/log-entries/:id/archive', (req,res) => {
  const prior=db.prepare('SELECT * FROM log_entries WHERE id=?').get(req.params.id);
  if(!prior) return res.status(404).json({error:'Log entry not found'});
  const input=req.body||{};
  const choice=value=>['OK','NOT OK',''].includes(value)?value:'';
  const conditions={
    materialCondition:choice(input.materialCondition),truckCvCondition:choice(input.truckCvCondition),
    noInfestation:choice(input.noInfestation),truckCvOdor:choice(input.truckCvOdor),truckCvSeal:choice(input.truckCvSeal),
  };
  const times={gateIn:String(input.gateIn||'').trim(),unloadingStart:String(input.unloadingStart||'').trim(),unloadingEnd:String(input.unloadingEnd||'').trim()};
  const validTime=value=>value===''||/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  if(!Object.values(times).every(validTime)) return res.status(400).json({error:'Enter valid delivery truck times'});
  const toMinutes=value=>value?Number(value.slice(0,2))*60+Number(value.slice(3,5)):null;
  let dwellMinutes=null;
  if(times.gateIn&&times.unloadingEnd){dwellMinutes=toMinutes(times.unloadingEnd)-toMinutes(times.gateIn);if(dwellMinutes<0)dwellMinutes+=1440;}

  const sourceBatches=input.batchDetails||{};
  const batchDetails={left:[],right:[]};
  for (const side of ['left','right']) {
    batchDetails[side]=Array.from({length:3},(_,index)=>{
      const row=Array.isArray(sourceBatches[side])?sourceBatches[side][index]||{}:{};
      return {
        batchCode:String(row.batchCode||'').trim().slice(0,10),mfgDate:String(row.mfgDate||'').trim().slice(0,6),
        sap:String(row.sap||'').trim().slice(0,6),plCoi:String(row.plCoi||'').trim().slice(0,6),sledExp:String(row.sledExp||'').trim().slice(0,6),
      };
    });
  }
  // ATR header/signatory fields (plant, test weight, material doc, delivery
  // by, posted by) ride inside batch_details.meta - no dedicated columns.
  // Merge with the stored meta so re-archiving never wipes existing values.
  const priorBatches=parseJson(prior.batch_details,{});
  const priorMeta=priorBatches&&typeof priorBatches==='object'&&!Array.isArray(priorBatches)?(priorBatches.meta||{}):{};
  const meta={...priorMeta};
  for (const key of ['plant','testWeight','materialDoc','deliveryBy','postedBy']) {
    if (input[key]!==undefined) meta[key]=String(input[key]||'').trim().slice(0,200);
  }
  // Outbound Activity Report (ALI-LFS-OPS-25-008): line items + checklists ride
  // inside batch_details.meta.outbound. Merged non-destructively so archiving
  // one form never wipes the other's stored data.
  if (input.lineItems!==undefined||input.outboundChecklists!==undefined) {
    const priorOutbound=priorMeta.outbound&&typeof priorMeta.outbound==='object'&&!Array.isArray(priorMeta.outbound)?priorMeta.outbound:{};
    meta.outbound={
      lineItems:input.lineItems!==undefined?normalizeOutboundLineItems(input.lineItems):normalizeOutboundLineItems(priorOutbound.lineItems),
      checklists:input.outboundChecklists!==undefined?normalizeOutboundChecklists(input.outboundChecklists):normalizeOutboundChecklists(priorOutbound.checklists),
    };
  }
  batchDetails.meta=meta;
  // Outbound header/signatory edits persist to their existing columns (only the
  // fields the client actually sent, so re-archiving stays non-destructive).
  const outboundColumnMap=[
    ['destination','destination'],['shippingLine','shipping_line'],['trucker','trucker'],
    ['vanPlateNumber','van_plate_number'],['cyLocation','cy_location'],['vanType','van_type'],
    ['sealNumber','seal_number'],['foNumber','fo_number'],['activityType','activity_type'],
    ['cargoType','cargo_type'],['correctiveAction','corrective_action'],
    ['loadingTimeS','loading_time_s'],['loadingTimeF','loading_time_f'],
    ['truckerRep','trucker_rep'],['truckerRepDate','trucker_rep_date'],['truckerRepTime','trucker_rep_time'],
    ['pickedBy','picked_by'],['countedCheckedBy','counted_checked_by'],
    ['loadedBy','loaded_by'],['validatedBy','validated_by'],
  ];
  const outboundColumns={};
  for (const [key,column] of outboundColumnMap) {
    if (input[key]!==undefined) outboundColumns[column]=String(input[key]||'').trim().slice(0,200);
  }
  const normalizeNumber=(value,label)=>{
    const text=String(value??'').trim();
    if(!text) return '';
    const number=Number(text);
    if(!Number.isFinite(number)||number<0) throw new Error(`${label} must be a non-negative number`);
    return text;
  };
  let breakdown;
  try {
    breakdown={};
    for(const side of ['left','right']){
      const raw=input.breakdown?.[side]||{};
      // ATR 4-box layout: each box multiplies bags/pallet × pallets × qty/bag.
      const rawBoxes=Array.isArray(raw.boxes)?raw.boxes:[];
      const boxes=Array.from({length:2},(_,index)=>{
        const box=rawBoxes[index]||{};
        const boxBags=normalizeNumber(box.bagsPerPallet,'No. of Bags / Pallet');
        const boxPallets=normalizeNumber(box.palletsUsed,'No. of Pallets Used');
        const boxQtyPerBag=normalizeNumber(box.qtyPerBag,'Qty / Bag');
        const autoQty=boxBags!==''&&boxPallets!==''&&boxQtyPerBag!==''
          ? String(Number(boxBags)*Number(boxPallets)*Number(boxQtyPerBag)) : '';
        return {bagsPerPallet:boxBags,palletsUsed:boxPallets,qtyPerBag:boxQtyPerBag,breakdownQty:normalizeNumber(box.breakdownQty,'Breakdown Qty')||autoQty};
      });
      // Legacy single-box shape stays in sync for old clients/reports;
      // when the legacy inputs are absent, mirror box 1 of the ATR layout.
      const firstBox=boxes[0];
      const legacyBags=normalizeNumber(raw.bagsPerPallet,'No. of Bags / Pallet')||firstBox.bagsPerPallet;
      const legacyPallets=normalizeNumber(raw.palletsUsed,'No. of Pallets Used')||firstBox.palletsUsed;
      const legacyWeight=normalizeNumber(raw.weightPerBag,'Weight / Bag')||firstBox.qtyPerBag;
      const legacyAuto=legacyBags!==''&&legacyPallets!==''&&legacyWeight!==''
        ? String(Number(legacyBags)*Number(legacyPallets)*Number(legacyWeight)) : '';
      const boxesSum=boxes.reduce((sum,box)=>sum+(Number(box.breakdownQty)||0),0);
      breakdown[side]={
        bagsPerPallet:legacyBags,palletsUsed:legacyPallets,weightPerBag:legacyWeight,
        totalQuantity:normalizeNumber(raw.totalQuantity,'Total Quantity')||legacyAuto||firstBox.breakdownQty,
        boxes,
        totalQty:normalizeNumber(raw.totalQty,'Total Qty')||(boxesSum?String(boxesSum):''),
      };
    }
  } catch(error) { return res.status(400).json({error:error.message}); }

  const remarks=String(input.remarks||'').trim().slice(0,4000);
  const transaction=db.transaction(()=>{
    db.prepare(`UPDATE log_entries SET
      inspection_material_condition=?,inspection_truck_cv_condition=?,inspection_no_infestation=?,inspection_truck_cv_odor=?,inspection_truck_cv_seal=?,
      delivery_truck_gate_in=?,delivery_truck_unloading_start=?,delivery_truck_unloading_end=?,delivery_truck_dwell_minutes=?,
      batch_details=?,breakdown_data=?,remarks=?,status='Archived',archived_at=CURRENT_TIMESTAMP WHERE id=?`)
      .run(conditions.materialCondition||null,conditions.truckCvCondition||null,conditions.noInfestation||null,conditions.truckCvOdor||null,conditions.truckCvSeal||null,
        times.gateIn||null,times.unloadingStart||null,times.unloadingEnd||null,dwellMinutes,JSON.stringify(batchDetails),JSON.stringify(breakdown),remarks,prior.id);
    if (Object.keys(outboundColumns).length) {
      const sets=Object.keys(outboundColumns).map(column=>`${column}=?`).join(',');
      db.prepare(`UPDATE log_entries SET ${sets} WHERE id=?`).run(...Object.values(outboundColumns),prior.id);
    }

    const totalPallets=['left','right'].reduce((sum,side)=>{
      const boxesPallets=breakdown[side].boxes.reduce((acc,box)=>acc+(Number(box.palletsUsed)||0),0);
      return sum+(boxesPallets||Number(breakdown[side].palletsUsed)||0);
    },0);
    const existingRecord=db.prepare('SELECT * FROM records WHERE arms_ref=?').get(prior.unique_code);
    const recordId=existingRecord?.id||uuid();
    // BIN is optional when archiving a log entry: keep an existing valid BIN
    // when the user leaves it unselected, clear a stale one to null, and never
    // block the save. The physical file stays "awaiting physical archiving"
    // (location_id null) until a BIN is assigned later.
    let locationId=normalizeBinId(input.locationId)||existingRecord?.location_id||null;
    let location=null;
    if(locationId){
      location=db.prepare('SELECT * FROM storage_locations WHERE id=?').get(locationId);
      if(!location)locationId=null; // stale BIN → clear instead of throwing
    }
    const reqYear=input.archiveYear!==undefined&&input.archiveYear!==''?Number(input.archiveYear):undefined;
    const reqMonth=input.archiveMonth!==undefined&&input.archiveMonth!==''?Number(input.archiveMonth):undefined;
    const reqWeek=input.archiveWeek!==undefined&&input.archiveWeek!==''?Number(input.archiveWeek):undefined;
    if(existingRecord?.physical_status==='Borrowed'){
      const slotChanged=existingRecord.location_id!==locationId||
        (reqYear!==undefined&&reqYear!==existingRecord.archive_year)||
        (reqMonth!==undefined&&reqMonth!==existingRecord.archive_month)||
        (reqWeek!==undefined&&reqWeek!==existingRecord.archive_week);
      if(slotChanged)throw new Error('Return the borrowed file before changing its BIN or week slot');
    }
    const sameSlot=locationId&&existingRecord&&existingRecord.location_id===locationId&&existingRecord.archive_year&&existingRecord.archive_month&&existingRecord.archive_week&&existingRecord.file_sequence&&
      (reqYear===undefined||reqYear===existingRecord.archive_year)&&
      (reqMonth===undefined||reqMonth===existingRecord.archive_month)&&
      (reqWeek===undefined||reqWeek===existingRecord.archive_week);
    const slot=!locationId
      ? {year:null,month:null,week:null,sequence:null}
      : sameSlot
        ? {year:existingRecord.archive_year,month:existingRecord.archive_month,week:existingRecord.archive_week,sequence:existingRecord.file_sequence}
        : allocateMonthSlot(locationId,recordId,{year:reqYear,month:reqMonth,week:reqWeek});
    const slotLabel=location?`${location.zone}-${location.shelf}-${location.folder}`:'';
    // Workflow mirror: an archived file with a designated BIN moves to the
    // archived stage; a physically borrowed file keeps its current stage; an
    // archive without a BIN stays pending (awaiting physical archiving).
    const recordStatus=existingRecord?.physical_status==='Borrowed'
      ? (RECORD_STATUSES.includes(existingRecord.record_status)?existingRecord.record_status:'borrowed')
      : locationId
        ? 'archived'
        : (existingRecord?legacyStatusToRecordStatus(existingRecord):'pending_archive');
    const recordFields=[prior.transaction_type,prior.material_document||prior.dr_inv_number,prior.po,prior.gr_date,prior.material_number,prior.material_description,prior.vam_number,Math.round(totalPallets),prior.operator,req.user.name,prior.plate_number,remarks,req.user.name,req.user.name];
    if(existingRecord){
      db.prepare(`UPDATE records SET transaction_type=?,material_doc=?,delivery_po=?,gr_date=?,material_number=?,material_description=?,vam_number=?,num_packages=?,operator=?,encoder=?,plate_number=?,remarks=?,status='Available',archive_status='Archived',assigned_custodian=?,custodian=?,location_id=?,location_code=?,archive_year=?,archive_month=?,archive_week=?,file_sequence=?,record_status=?,status_updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
        .run(...recordFields.slice(0,12),...recordFields.slice(12),locationId,slotLabel,slot.year,slot.month,slot.week,slot.sequence,recordStatus,req.user.name,recordId);
      logRecordStatusChange(recordId,prior.unique_code,existingRecord.record_status,recordStatus,locationId,req.user.name);
      db.prepare('DELETE FROM record_batches WHERE record_id=?').run(recordId);
    } else {
      db.prepare(`INSERT INTO records
        (id,arms_ref,transaction_type,material_doc,delivery_po,gr_date,material_number,material_description,vam_number,num_packages,operator,encoder,plate_number,remarks,status,archive_status,assigned_custodian,custodian,location_id,location_code,archive_year,archive_month,archive_week,file_sequence,record_status,status_updated_by)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,'Available','Archived',?,?,?,?,?,?,?,?,?,?)`)
        .run(recordId,prior.unique_code,...recordFields.slice(0,12),...recordFields.slice(12),locationId,slotLabel,slot.year,slot.month,slot.week,slot.sequence,recordStatus,req.user.name);
      logRecordStatusChange(recordId,prior.unique_code,null,recordStatus,locationId,req.user.name);
    }
    db.prepare('UPDATE log_entries SET storage_location_id=? WHERE id=?').run(locationId,prior.id);
    // Workflow mirror: with a designated BIN the log entry's lifecycle stage
    // becomes archived.
    if (locationId) {
      db.prepare("UPDATE log_entries SET record_status='archived',status_updated_by=? WHERE id=?").run(req.user.name,prior.id);
      logRecordStatusChange(prior.id,prior.unique_code,prior.record_status,'archived',locationId,req.user.name);
    }
    if(locationId&&slot.year&&slot.month) refreshMonthBinStatus(locationId,slot.year,slot.month,req.user);
    if(existingRecord?.location_id&&(existingRecord.location_id!==locationId||existingRecord.archive_year!==slot.year||existingRecord.archive_month!==slot.month)){
      refreshMonthBinStatus(existingRecord.location_id,existingRecord.archive_year,existingRecord.archive_month,req.user);
    }

    for(const side of ['left','right']){
      batchDetails[side].forEach((batch,index)=>{
        if(!batch.batchCode&&!batch.mfgDate&&!batch.sap&&!batch.plCoi&&!batch.sledExp) return;
        db.prepare(`INSERT INTO record_batches
          (id,record_id,batch_code,prod_date,exp_date,quantity,block_side,row_number,sap,pl_coi)
          VALUES(?,?,?,?,?,?,?,?,?,?)`)
          .run(uuid(),recordId,batch.batchCode,batch.mfgDate,batch.sledExp,'',side,index+1,batch.sap,batch.plCoi);
      });
    }
    addActivity(req.user,'log_entry','Authority to Receive Archived',`Completed and archived ${prior.unique_code} to ${formatSlotLabel(location,slot.year,slot.month,slot.week,slot.sequence)}`,prior.unique_code,'Archived');
    return mapLogEntry(db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.id=?').get(prior.id));
  });

  try { res.json(transaction()); } catch(error) { res.status(400).json({error:error.message}); }
});
// Record-status workflow transition for a log entry.
// Body: { status: 'pending_archive'|'archived'|'borrowed', binId?, reason? }
// pending_archive posts the Pre-Print; archived performs the full archive
// (slot allocation + record upsert) — the compact path of the ATR endpoint
// above, which remains available for detailed completion forms.
app.post('/api/private/log-entries/:id/status', (req,res) => {
  const prior=db.prepare('SELECT * FROM log_entries WHERE id=?').get(req.params.id);
  if(!prior) return res.status(404).json({error:'Log entry not found'});
  const input=req.body||{};
  const toStatus=String(input.status||'').trim();
  let binId=normalizeBinId(input.binId ?? input.locationId)||prior.storage_location_id||null;
  let bin=null;
  if(binId){ bin=db.prepare('SELECT * FROM storage_locations WHERE id=?').get(binId); if(!bin) binId=null; }
  if(!RECORD_STATUSES.includes(toStatus)) return res.status(400).json({error:`Invalid record status: ${toStatus||'(missing)'}`});
  try { assertRecordStatusTransition(legacyStatusToRecordStatus(prior),toStatus,Boolean(binId)); }
  catch(error){ return res.status(400).json({error:error.message}); }
  try {
    if(toStatus==='pending_archive'){
      // Post — keep the legacy status mirror in sync ('Pre-Print' → 'Posted').
      const legacySet=prior.status==='Pre-Print'?",status='Posted'":"";
      db.prepare(`UPDATE log_entries SET record_status=?,status_updated_by=?,${legacySet} WHERE id=?`).run(toStatus,req.user.name,prior.id);
      logRecordStatusChange(prior.id,prior.unique_code,prior.record_status,toStatus,binId,req.user.name,input.reason||null);
      addActivity(req.user,'log_entry','Log Entry Posted',`${prior.unique_code} posted — pending for archive`,prior.unique_code,'Posted');
    } else if(toStatus==='archived'){
      const existingRecord=db.prepare('SELECT * FROM records WHERE arms_ref=?').get(prior.unique_code);
      const recordId=existingRecord?.id||uuid();
      if(existingRecord?.physical_status==='Borrowed') throw new Error('Return the borrowed file before archiving it');
      const sameSlot=existingRecord&&existingRecord.location_id===binId&&existingRecord.archive_year&&existingRecord.archive_month&&existingRecord.archive_week&&existingRecord.file_sequence;
      const slot=sameSlot
        ? {year:existingRecord.archive_year,month:existingRecord.archive_month,week:existingRecord.archive_week,sequence:existingRecord.file_sequence}
        : allocateMonthSlot(binId,recordId,weekTrackForDate(prior.gr_date));
      const slotLabel=bin?`${bin.zone}-${bin.shelf}-${bin.folder}`:'';
      const recordFields=[prior.transaction_type,prior.material_document||prior.dr_inv_number,prior.po,prior.gr_date,prior.material_number,prior.material_description,prior.vam_number,prior.operator,req.user.name,prior.plate_number,prior.remarks||''];
      if(existingRecord){
        db.prepare(`UPDATE records SET transaction_type=?,material_doc=?,delivery_po=?,gr_date=?,material_number=?,material_description=?,vam_number=?,num_packages=0,operator=?,encoder=?,plate_number=?,remarks=?,status='Available',archive_status='Archived',assigned_custodian=?,custodian=?,location_id=?,location_code=?,archive_year=?,archive_month=?,archive_week=?,file_sequence=?,record_status='archived',status_updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
          .run(...recordFields,req.user.name,req.user.name,binId,slotLabel,slot.year,slot.month,slot.week,slot.sequence,req.user.name,recordId);
        logRecordStatusChange(recordId,prior.unique_code,existingRecord.record_status,'archived',binId,req.user.name,input.reason||null);
      } else {
        db.prepare(`INSERT INTO records
          (id,arms_ref,transaction_type,material_doc,delivery_po,gr_date,material_number,material_description,vam_number,num_packages,operator,encoder,plate_number,remarks,status,archive_status,assigned_custodian,custodian,location_id,location_code,archive_year,archive_month,archive_week,file_sequence,record_status,status_updated_by)
          VALUES(?,?,?,?,?,?,?,?,?,0,?,?,?,?, 'Available','Archived',?,?,?,?,?,?,?,?,'archived',?)`)
          .run(recordId,prior.unique_code,...recordFields,req.user.name,req.user.name,binId,slotLabel,slot.year,slot.month,slot.week,slot.sequence,req.user.name);
        logRecordStatusChange(recordId,prior.unique_code,null,'archived',binId,req.user.name,input.reason||null);
      }
      db.prepare("UPDATE log_entries SET status='Archived',archived_at=CURRENT_TIMESTAMP,storage_location_id=?,record_status='archived',status_updated_by=? WHERE id=?").run(binId,req.user.name,prior.id);
      logRecordStatusChange(prior.id,prior.unique_code,prior.record_status,'archived',binId,req.user.name,input.reason||null);
      if(slot.year&&slot.month) refreshMonthBinStatus(binId,slot.year,slot.month,req.user);
      if(existingRecord?.location_id&&(existingRecord.location_id!==binId||existingRecord.archive_year!==slot.year||existingRecord.archive_month!==slot.month)){
        refreshMonthBinStatus(existingRecord.location_id,existingRecord.archive_year,existingRecord.archive_month,req.user);
      }
      addActivity(req.user,'log_entry','Log Entry Archived',`Archived ${prior.unique_code} to ${formatSlotLabel(bin,slot.year,slot.month,slot.week,slot.sequence)}`,prior.unique_code,'Archived');
    } else {
      // Generic transitions (e.g. archived -> borrowed) — legacy columns untouched.
      db.prepare('UPDATE log_entries SET record_status=?,status_updated_by=? WHERE id=?').run(toStatus,req.user.name,prior.id);
      logRecordStatusChange(prior.id,prior.unique_code,prior.record_status,toStatus,binId,req.user.name,input.reason||null);
      addActivity(req.user,'log_entry','Log Entry Status Updated',`${prior.unique_code} status set to ${toStatus}`,prior.unique_code,toStatus);
    }
    res.json(mapLogEntry(db.prepare('SELECT e.*,u.full_name AS created_by_name FROM log_entries e JOIN users u ON u.id=e.created_by WHERE e.id=?').get(prior.id)));
  } catch(error){ res.status(400).json({error:error.message}); }
});
app.patch('/api/private/notifications/:id', (req,res) => {
  const n=db.prepare('SELECT * FROM notifications WHERE id=?').get(req.params.id); if(!n)return res.status(404).json({error:'Notification not found'});
  db.prepare('UPDATE notifications SET is_read=?,is_starred=? WHERE id=?').run(req.body.isRead===undefined?n.is_read:Number(Boolean(req.body.isRead)),req.body.isStarred===undefined?n.is_starred:Number(Boolean(req.body.isStarred)),n.id); res.json({ok:true});
});
app.delete('/api/private/notifications/:id', (req,res) => { db.prepare('DELETE FROM notifications WHERE id=?').run(req.params.id); res.json({ok:true}); });
app.get('/api/private/storage-utilization', (req,res) => {
  const now=new Date();
  const year=Number(req.query.year) || now.getFullYear();
  const month=Number(req.query.month) || (now.getMonth()+1);
  const trackType=req.query.trackType || ''; // 'Inbound' | 'Outbound' | ''
  const transactionType=req.query.transactionType || ''; // Transaction type filter
  
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  const maxFilesPerMonth = getMaxFilesPerMonth(year, month);
  const maxFilesPerWeek = getMaxFilesPerWeek();
  const maxFilesPerYear = getMaxFilesPerYear();
  
  // Filter by track_type if provided
  const trackFilter=trackType ? ' AND l.track_type = ?' : '';
  const trackParams=trackType ? [year, month, year, month, trackType] : [year, month, year, month];

  // Week counts per location keyed by the month's real (continuous) week
  // numbers — a month spans startWeek..endWeek (4 or 5 weeks, e.g. W13-W17),
  // so hard-coded week1-week4 subqueries would miss everything.
  const weekRows=db.prepare(`SELECT location_id, archive_week, COUNT(*) AS n
    FROM records WHERE archive_year=? AND archive_month=? AND location_id IS NOT NULL
    GROUP BY location_id, archive_week`).all(year, month);
  const weekCountsByLocation=new Map();
  for (const wr of weekRows) {
    const counts=weekCountsByLocation.get(wr.location_id) || {};
    counts[wr.archive_week]=wr.n;
    weekCountsByLocation.set(wr.location_id, counts);
  }

  // Get storage locations with BIN info for the selected track
  const locations=db.prepare(`SELECT l.id,l.zone,l.shelf,l.folder,l.max_capacity,l.track_type,
    COALESCE(a.status,'Open') AS archive_table_status,
    COALESCE(a.file_count,0) AS archive_file_count,
    (SELECT COUNT(*) FROM records r WHERE r.location_id=l.id AND r.archive_year=? AND r.archive_month=?) AS month_count
  FROM storage_locations l
  LEFT JOIN month_bin_archives a ON a.location_id=l.id AND a.archive_year=? AND a.archive_month=?
  ${trackFilter}
  ORDER BY l.track_type, l.zone, l.shelf, l.folder`).all(...trackParams)
    .map(location => {
      // Archived only at true capacity (560/700 files); a stale 'Archived' row
      // whose file_count is below the month capacity never blocks the month.
      const isArchived = location.month_count >= maxFilesPerMonth ||
        (location.archive_table_status === 'Archived' && Number(location.archive_file_count || 0) >= maxFilesPerMonth);
      const track_type = location.track_type || 'Inbound';
      const binPrefix = track_type === 'Outbound' ? 'OUT' : 'INB';
      const monthNum = String(month).padStart(2, '0');
      const binCode = `${binPrefix}${String(year).slice(-2)}${monthNum}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
      return {
        id: location.id,
        zone: location.zone,
        shelf: location.shelf,
        folder: location.folder,
        track_type,
        max_capacity: location.max_capacity,
        year,
        month,
        monthCount: location.month_count,
        monthStatus: isArchived ? 'Archived' : 'Open',
        available: !isArchived,
        weekCounts: weekCountsByLocation.get(location.id) || {},
        maxFilesPerWeek,
        maxFilesPerMonth,
        startWeek,
        endWeek,
        binCode,
      };
    });

  // Also get occupied counts including borrowed files
  const locationIds = locations.map(l => l.id);
  let occupiedMap = new Map();
  if (locationIds.length > 0) {
    const placeholders = locationIds.map(() => '?').join(',');
    const occupiedRows = db.prepare(`SELECT location_id, COUNT(*) as occupied 
      FROM records 
      WHERE location_id IN (${placeholders}) 
      AND (physical_status IS NULL OR physical_status = 'Stored')
      GROUP BY location_id`).all(...locationIds);
    occupiedRows.forEach(row => occupiedMap.set(row.location_id, row.occupied));
  }
  
  // Add occupied count and remaining
  const locationsWithOccupied = locations.map(loc => ({
    ...loc,
    occupied: occupiedMap.get(loc.id) || 0,
    remaining: Math.max(0, loc.max_capacity - (occupiedMap.get(loc.id) || 0)),
    occupancyPercent: loc.max_capacity > 0 ? Math.round(((occupiedMap.get(loc.id) || 0) / loc.max_capacity) * 100) : 0,
    status: (occupiedMap.get(loc.id) || 0) >= loc.max_capacity ? 'Full' : 
            (occupiedMap.get(loc.id) || 0) > 0 ? 'Partial' : 'Empty'
  }));
  
  // Calculate shelf aggregates
  const shelfMap = new Map();
  for (const location of locationsWithOccupied) {
    const key = `${location.track_type}\u0000${location.zone}\u0000${location.shelf}`;
    const shelf = shelfMap.get(key) || { track_type: location.track_type, zone: location.zone, shelf: location.shelf, capacity: 0, occupied: 0 };
    shelf.capacity += location.max_capacity;
    shelf.occupied += location.occupied;
    shelfMap.set(key, shelf);
  }
  const shelves = [...shelfMap.values()].map(shelf => ({
    ...shelf,
    occupancy: shelf.capacity ? Math.round(shelf.occupied / shelf.capacity * 100) : 0,
    expansionAlert: shelf.capacity > 0 && shelf.occupied / shelf.capacity > 0.85
  }));
  
  // Overall totals
  const totalCapacity = locationsWithOccupied.reduce((sum, l) => sum + l.max_capacity, 0);
  const totalOccupied = locationsWithOccupied.reduce((sum, l) => sum + l.occupied, 0);
  const totalOccupancy = totalCapacity ? Math.round(totalOccupied / totalCapacity * 100) : 0;
  const expansionAlert = totalCapacity > 0 && totalOccupied / totalCapacity > 0.85;
  
  // Track-level summary (Inbound vs Outbound)
  const trackSummary = ['Inbound', 'Outbound'].map(t => {
    const trackLocations = locationsWithOccupied.filter(l => l.track_type === t);
    const trackCapacity = trackLocations.reduce((sum, l) => sum + l.max_capacity, 0);
    const trackOccupied = trackLocations.reduce((sum, l) => sum + l.occupied, 0);
    return {
      trackType: t,
      capacity: trackCapacity,
      occupied: trackOccupied,
      remaining: trackCapacity - trackOccupied,
      occupancyPercent: trackCapacity ? Math.round(trackOccupied / trackCapacity * 100) : 0,
      maxPerWeek: maxFilesPerWeek,
      maxPerMonth: maxFilesPerMonth,
      maxPerYear: maxFilesPerYear,
      binsConfigured: trackLocations.length,
      binFormat: t === 'Outbound' ? `OUT${String(year).slice(-2)}MMW${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}` : `INB${String(year).slice(-2)}MMW${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`
    };
  });
  
  // Retention reduction recommendations with proper location info
  const reviewCutoff = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  
  // Get file records for recommendations with full location details including track_type
  let recQuery = `SELECT r.*, l.id AS storage_location_id, l.zone, l.shelf, l.folder, l.track_type
    FROM records r LEFT JOIN storage_locations l ON l.id=r.location_id
    WHERE (r.retention_status IN ('Near Expiry','Disposal Due','Semi-Active') OR (r.retention_date<>'' AND r.retention_date<=?) OR r.id IN (SELECT id FROM records ORDER BY gr_date ASC LIMIT 10))`;
  const recParams = [reviewCutoff];
  
  // Apply transaction type filter if provided
  if (transactionType) {
    recQuery += ` AND r.transaction_type = ?`;
    recParams.push(transactionType);
  }
  
  recQuery += ` ORDER BY r.retention_date ASC, r.gr_date ASC`;
  
  const recommendations = db.prepare(recQuery).all(...recParams).map(row => {
    const view = recordView(row);
    // Add track_type to location if available
    if (row.track_type) {
      view.location = { ...view.location, trackType: row.track_type };
    }
    let locationDisplay = 'UNASSIGNED BIN';
    if (view.location && view.location.code) {
      locationDisplay = view.location.code;
    } else if (view.location && view.location.zone && view.location.shelf && view.location.folder) {
      locationDisplay = `${view.location.zone} / ${view.location.shelf} / ${view.location.folder}`;
    }
    return {
      ...view,
      locationDisplay,
      recommendationReason: ['Near Expiry','Disposal Due','Semi-Active'].includes(row.retention_status)
        ? row.retention_status
        : (row.retention_date && row.retention_date <= reviewCutoff
            ? `Retention due by ${row.retention_date}`
            : 'Oldest records for review')
    };
  });
  
  res.json({
    locations: locationsWithOccupied,
    shelves,
    trackSummary,
    totalCapacity,
    occupied: totalOccupied,
    occupancy: totalOccupancy,
    expansionAlert,
    recommendations,
    maxFilesPerWeek: getMaxFilesPerWeek(),
    maxFilesPerMonth: getMaxFilesPerMonth(),
    maxFilesPerYear: getMaxFilesPerYear(),
    currentYear: year,
    currentMonth: month
  });
});
app.post('/api/private/storage-locations', managementOnly, (req,res) => {
  try {
    const { zone,shelf,folder,maxCapacity,track_type }=req.body||{};
    const id=upsertLocation({zone,shelf,folder,track_type:track_type||'Inbound'},maxCapacity,true);
    res.status(201).json({id,zone,shelf,folder,track_type:track_type||'Inbound',max_capacity:Math.max(1,Number(maxCapacity)||DEFAULT_FOLDER_CAPACITY)});
  } catch(error) { res.status(400).json({error:error.message}); }
});
app.get('/api/private/encoding-compliance', (_req,res) => {
  const rows=db.prepare(`SELECT encoder,substr(created_at,1,10) AS day,COUNT(*) AS entries FROM records GROUP BY encoder,day ORDER BY day DESC,encoder`).all(); res.json(rows);
});
app.get('/api/private/transaction-types', (_req,res) => {
  const types=db.prepare(`SELECT DISTINCT transaction_type FROM records WHERE transaction_type IS NOT NULL AND transaction_type <> '' ORDER BY transaction_type`).all(); res.json(types.map(t=>t.transaction_type));
});
app.get('/api/private/users', managementOnly, (_req,res) => res.json(db.prepare('SELECT id,username,email,full_name as name,role,role_title as roleTitle,department FROM users ORDER BY role,username').all()));
app.use('/api', (_req,res)=>res.status(404).json({error:'API route not found'}));
app.use(express.static(path.join(root,'dist'), { index:false, fallthrough:true, setHeaders(res){res.setHeader('Cache-Control','no-store');} }));
app.get(/.*/, (req,res) => req.path.startsWith('/api/') ? res.status(404).end() : res.sendFile(path.join(root,'dist','index.html')));
app.listen(PORT,'0.0.0.0',()=>console.log(`ARMS on-prem portal listening on http://0.0.0.0:${PORT}`));




