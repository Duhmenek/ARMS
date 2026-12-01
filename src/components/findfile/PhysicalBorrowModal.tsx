import React, { useEffect, useState } from 'react';
import { FileRecord } from '../../types';
import { Lock, User, Clock, FileText, X } from 'lucide-react';

interface PhysicalBorrowModalProps {
  record: FileRecord | null;
  onClose: () => void;
  onConfirm: (id: string, staffName: string, notes: string, borrowedAt: string) => Promise<void>;
}

const localDateTimeValue = () => {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
};

export const PhysicalBorrowModal: React.FC<PhysicalBorrowModalProps> = ({
  record,
  onClose,
  onConfirm,
}) => {
  const [staffName, setStaffName] = useState('');
  const [borrowedAt, setBorrowedAt] = useState(localDateTimeValue);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (record) {
      setStaffName('');
      setBorrowedAt(localDateTimeValue());
      setNotes('');
      setError('');
    }
  }, [record?.id]);

  if (!record) return null;

  const year = record.archiveYear || new Date().getFullYear();
  const month = record.archiveMonth || new Date().getMonth() + 1;
  const monthYear = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const week = record.archiveWeek || 1;
  const slot = String(record.fileSequence || 1).padStart(2, '0');
  const binLabel = record.location.folder
    ? `${record.location.zone} / ${record.location.shelf} / ${record.location.folder}`
    : record.location.code || 'Unassigned BIN';

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanName = staffName.trim();
    if (!cleanName) {
      setError('Borrower staff name is required.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const isoTimestamp = borrowedAt ? new Date(borrowedAt).toISOString() : new Date().toISOString();
      await onConfirm(record.id, cleanName, notes.trim(), isoTimestamp);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark file as borrowed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mb-4 flex items-center gap-3 border-b border-slate-100 pb-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-heading text-xl font-bold uppercase tracking-wide text-slate-900">
              Mark Physical File Borrowed
            </h3>
            <p className="text-xs text-slate-500">
              {record.armsRef} · {monthYear} → Week {week} → Slot {slot}
            </p>
          </div>
        </div>

        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-bold">Physical BIN Slot Lock</p>
          <p className="mt-0.5 text-amber-800">
            BIN <span className="font-semibold">{binLabel}</span> ({monthYear} · Week {week} · Slot {slot}) will be locked while out so no new file can fill or overwrite it.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <User className="h-3.5 w-3.5 text-[#0A5C1D]" />
              <span>Borrower Staff Name <span className="text-rose-500">*</span></span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={staffName}
              onChange={e => setStaffName(e.target.value)}
              placeholder="Enter staff full name"
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Clock className="h-3.5 w-3.5 text-[#0A5C1D]" />
              <span>Borrow Timestamp</span>
            </label>
            <input
              type="datetime-local"
              value={borrowedAt}
              onChange={e => setBorrowedAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
            />
          </div>

          <div>
            <label className="mb-1 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
              <FileText className="h-3.5 w-3.5 text-[#0A5C1D]" />
              <span>Borrow Notes / Purpose</span>
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Reason for pull-out, department, or audit reference..."
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="w-1/2 rounded-lg border border-slate-300 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="w-1/2 rounded-lg bg-rose-700 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {submitting ? 'Locking Slot…' : 'Mark as Borrowed'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
