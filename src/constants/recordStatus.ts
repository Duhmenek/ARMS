/**
 * Record status lifecycle shared by the Dashboard drill-downs, the FIND FILE
 * queue, the record detail drawer, and the status endpoints.
 *
 *   pending_posting  -> pending_archive -> archived <-> borrowed
 *
 * These keys mirror the Postgres enum `record_status` and the transition rules
 * enforced by the DB trigger (see supabase/migrations/20261212_record_status_workflow.sql):
 *   pending_posting -> pending_archive | archived (only when a BIN is assigned)
 *   pending_archive -> archived (STRICT: a designated BIN is required)
 *   archived        -> borrowed
 *   borrowed        -> archived (a designated BIN is required)
 */
export type RecordWorkflowStatus = 'pending_posting' | 'pending_archive' | 'archived' | 'borrowed';

export interface RecordStatusMeta {
  label: string;
  /** Full Tailwind badge classes (pill background + text). */
  badgeClass: string;
  /** Tailwind classes for a small status dot next to the label. */
  dotClass: string;
  /** Human-readable explanation used in tooltips / notices. */
  description: string;
}

export const RECORD_STATUS_META: Record<RecordWorkflowStatus, RecordStatusMeta> = {
  pending_posting: {
    label: 'Pending for Posting',
    badgeClass: 'bg-amber-100 text-amber-700',
    dotClass: 'bg-amber-500',
    description: 'Pre-print form awaiting posting.',
  },
  pending_archive: {
    label: 'Pending for Archive',
    badgeClass: 'bg-blue-100 text-blue-700',
    dotClass: 'bg-blue-500',
    description: 'Posted form awaiting BIN assignment and physical filing.',
  },
  archived: {
    label: 'Archived',
    badgeClass: 'bg-emerald-100 text-emerald-700',
    dotClass: 'bg-emerald-500',
    description: 'Filed in its designated storage BIN.',
  },
  borrowed: {
    label: 'Borrowed',
    badgeClass: 'bg-rose-100 text-rose-700',
    dotClass: 'bg-rose-500',
    description: 'Archived file currently pulled out / borrowed.',
  },
};

/** Allowed transitions — identical to the Postgres BEFORE UPDATE trigger. */
export const NEXT_STATUSES: Record<RecordWorkflowStatus, RecordWorkflowStatus[]> = {
  pending_posting: ['pending_archive', 'archived'],
  pending_archive: ['archived'],
  archived: ['borrowed'],
  borrowed: ['archived'],
};

export const RECORD_STATUSES: RecordWorkflowStatus[] = ['pending_posting', 'pending_archive', 'archived', 'borrowed'];

/** True when `current` may legally move to `next` (mirrors the DB trigger). */
export const canTransitionStatus = (current: RecordWorkflowStatus | string | null | undefined, next: RecordWorkflowStatus): boolean => {
  if (!current) return false;
  const from = String(current).trim().toLowerCase() as RecordWorkflowStatus;
  const allowed = NEXT_STATUSES[from];
  return Array.isArray(allowed) && allowed.includes(next);
};

/** Archiving (moving into `archived`) always requires a designated storage BIN. */
export const requiresAssignedBin = (nextStatus: RecordWorkflowStatus): boolean => nextStatus === 'archived';

/** Error text shown when archiving without a designated BIN (matches the DB trigger). */
export const MISSING_BIN_MESSAGE = 'Cannot archive file: please assign a designated storage BIN first.';

/** Legacy text statuses -> workflow status (kept in sync by the API). */
export const LEGACY_STATUS_TO_WORKFLOW: Record<string, RecordWorkflowStatus> = {
  'pre-print': 'pending_posting',
  posted: 'pending_archive',
  archived: 'archived',
  borrowed: 'borrowed',
  pending: 'pending_archive',
  available: 'pending_posting',
};

/**
 * Best-effort derivation of a document's workflow status from legacy fields.
 * Used where only legacy statuses exist (log entries keep 'Pre-Print' /
 * 'Posted' / 'Archived', records keep 'Available' / 'Borrowed' + archiveStatus).
 */
export const deriveWorkflowStatus = (input: {
  recordStatus?: string | null;
  status?: string | null;
  archiveStatus?: string | null;
  physicalStatus?: string | null;
}): RecordWorkflowStatus | null => {
  if (input.recordStatus) {
    const key = String(input.recordStatus).trim().toLowerCase() as RecordWorkflowStatus;
    if ((RECORD_STATUSES as string[]).includes(key)) return key;
  }
  if (String(input.physicalStatus || '').trim().toLowerCase() === 'borrowed') return 'borrowed';
  if (String(input.status || '').trim().toLowerCase() === 'borrowed') return 'borrowed';
  const legacy = String(input.archiveStatus || input.status || '').trim().toLowerCase();
  if (!legacy) return null;
  return LEGACY_STATUS_TO_WORKFLOW[legacy] ?? null;
};
