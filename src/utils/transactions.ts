import { FileRecord, LogEntry, TransactionType } from '../types';
import { RecordWorkflowStatus, RECORD_STATUSES } from '../constants/recordStatus';

/** Best-effort normalization of a raw record_status value to the enum. */
const normalizeWorkflowStatus = (value?: string | null): RecordWorkflowStatus | null => {
  const key = String(value ?? '').trim().toLowerCase() as RecordWorkflowStatus;
  return (RECORD_STATUSES as string[]).includes(key) ? key : null;
};

/**
 * Deterministic lifecycle stages shared by the Dashboard KPI boxes, the
 * ALL TRANSACTIONS panel, the FIND FILE sidebar badge, and the category
 * charts. Every unique document sits in EXACTLY one stage at any moment:
 *
 *   pending_posting  – Pre-print log entry, not yet posted
 *   pending_archive  – Posted form (or registered file) awaiting BIN assignment / physical filing
 *   archived         – Explicitly archived / stored in a BIN (archiveStatus "Archived")
 *   borrowed         – Archived file currently pulled out / borrowed (wins over archived)
 */
export type TransactionStage = 'pending_posting' | 'pending_archive' | 'archived' | 'borrowed';

/** One deduplicated document merged from log_entries + records. */
export interface UnifiedTransaction {
  /** Dedupe key: unique_code (log entries) / arms_ref (records); record id fallback. */
  key: string;
  /** Document unique code (YYWWSSSSS) or ARMS ref. */
  uniqueCode: string;
  transactionType: TransactionType;
  materialNumber: string;
  materialDescription: string;
  /** Document date (GR date / log entry date), falling back to created date. */
  documentDate: string;
  stage: TransactionStage;
  /** Raw human-readable status for display (Pre-Print / Posted / Archived / Borrowed). */
  statusText: string;
  /** Assigned BIN code, or null while not physically filed ("Unassigned"). */
  binCode: string | null;
  source: 'log' | 'record';
  logEntry?: LogEntry;
  record?: FileRecord;
}

export interface StageMeta {
  label: string;
  badgeClass: string;
}

export const STAGE_META: Record<TransactionStage, StageMeta> = {
  pending_posting: { label: 'Pre-Print', badgeClass: 'bg-amber-100 text-amber-700' },
  pending_archive: { label: 'Pending for Archive', badgeClass: 'bg-blue-100 text-blue-700' },
  archived: { label: 'Archived', badgeClass: 'bg-emerald-100 text-emerald-700' },
  borrowed: { label: 'Borrowed', badgeClass: 'bg-rose-100 text-rose-700' },
};

/** Quick stage filter pills used inside the ALL TRANSACTIONS panel. */
export const STAGE_FILTERS: Array<{ id: 'all' | TransactionStage; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending_posting', label: 'Pre-print / Pending Posting' },
  { id: 'pending_archive', label: 'Pending for Archive' },
  { id: 'archived', label: 'Archived' },
  { id: 'borrowed', label: 'Borrowed' },
];

const eq = (value: string | null | undefined, target: string): boolean =>
  (value ?? '').trim().toLowerCase() === target;

const isBorrowedFile = (record: FileRecord): boolean =>
  eq(record.status, 'borrowed') || eq(record.physicalStatus, 'borrowed');

const isArchivedFile = (record: FileRecord): boolean => eq(record.archiveStatus, 'archived');

const recordStage = (record: FileRecord): TransactionStage => {
  if (isBorrowedFile(record)) return 'borrowed';
  // Explicit workflow status wins when present (kept in sync by the status
  // endpoints); a physical file awaiting filing still surfaces as
  // pending_archive regardless of a pending_posting marker.
  const explicit = normalizeWorkflowStatus(record.recordStatus);
  if (explicit === 'borrowed') return 'borrowed';
  if (explicit === 'archived') return 'archived';
  if (explicit === 'pending_archive' || explicit === 'pending_posting') return 'pending_archive';
  // Registered file that never went through the log-entry archive flow yet:
  // it is a physical document awaiting filing.
  if (isArchivedFile(record)) return 'archived';
  return 'pending_archive';
};

const entryStage = (entry: LogEntry): TransactionStage => {
  // Explicit workflow status wins when present (pending_archive -> archived ⇄ borrowed).
  const explicit = normalizeWorkflowStatus(entry.recordStatus);
  if (explicit) return explicit;
  if (eq(entry.status, 'pre-print')) return 'pending_posting';
  if (eq(entry.status, 'posted')) return 'pending_archive';
  // 'Archived' (or unknown legacy values) left the posting flow — physically filed.
  return 'archived';
};

const recordBinCode = (record?: FileRecord): string | null => {
  const code = (record?.location?.code ?? '').trim();
  return code ? code : null;
};

/**
 * Merge log_entries + records into ONE deduplicated transaction list keyed by
 * the document's unique code, so a single document is never counted twice
 * across lifecycle boxes. The physical record row (when present) is the source
 * of truth for the archived/borrowed stages and the assigned BIN; the matching
 * log entry is attached for detail/print actions.
 */
export function buildAllTransactions(files: FileRecord[], logEntries: LogEntry[]): UnifiedTransaction[] {
  const byKey = new Map<string, UnifiedTransaction>();

  // Records first — they carry the physical truth (BIN code, borrow state).
  for (const record of files) {
    const key = (record.armsRef || record.id).trim();
    if (!key || byKey.has(key)) continue;
    const stage = recordStage(record);
    byKey.set(key, {
      key,
      uniqueCode: record.armsRef || record.id,
      transactionType: record.transactionType,
      materialNumber: record.materialNumber ?? '',
      materialDescription: record.materialDescription ?? '',
      documentDate: record.grDate || (record.createdAt ?? '').slice(0, 10),
      stage,
      statusText: isBorrowedFile(record) ? 'Borrowed' : isArchivedFile(record) ? 'Archived' : 'Awaiting filing',
      binCode: recordBinCode(record),
      source: 'record',
      record,
    });
  }

  // Log entries deduped against records by unique code.
  for (const entry of logEntries) {
    const key = (entry.uniqueCode || entry.id).trim();
    if (!key) continue;
    const existing = byKey.get(key);
    if (existing) {
      // Same document: keep the record's stage/BIN, attach the entry for actions.
      existing.logEntry = entry;
      continue;
    }
    byKey.set(key, {
      key,
      uniqueCode: entry.uniqueCode || entry.id,
      transactionType: entry.transactionType,
      materialNumber: entry.materialNumber ?? '',
      materialDescription: entry.materialDescription ?? '',
      documentDate: entry.date || (entry.createdAt ?? '').slice(0, 10),
      stage: entryStage(entry),
      statusText: entry.status || 'Pre-Print',
      binCode: null,
      source: 'log',
      logEntry: entry,
    });
  }

  // Newest documents first for the panel/table.
  return Array.from(byKey.values()).sort((a, b) => {
    const byDate = (b.documentDate || '').localeCompare(a.documentDate || '');
    if (byDate !== 0) return byDate;
    return (b.key || '').localeCompare(a.key || '');
  });
}

export const countByStage = (
  transactions: UnifiedTransaction[]
): Record<TransactionStage, number> => {
  const counts: Record<TransactionStage, number> = {
    pending_posting: 0,
    pending_archive: 0,
    archived: 0,
    borrowed: 0,
  };
  for (const transaction of transactions) counts[transaction.stage] += 1;
  return counts;
};
