import React, { useEffect } from 'react';
import { FileRecord } from '../../types';
import { Printer, X } from 'lucide-react';
import { fitSheetToPage, resetSheetFit } from '../../utils/printFit';

interface RecordPrintModalProps {
  record: FileRecord | null;
  onClose: () => void;
}

const formatStamp = (value?: string) => {
  if (!value) return '—';
  const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

export const RecordPrintModal: React.FC<RecordPrintModalProps> = ({ record, onClose }) => {
  // Fit guard for every print path (button and Ctrl+P): scale #record-sheet-print
  // down to the 287mm x 200mm printable box, restore after printing.
  useEffect(() => {
    if (!record) return;
    const onBeforePrint = () => fitSheetToPage('record-sheet-print');
    const onAfterPrint = () => resetSheetFit('record-sheet-print');
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
      resetSheetFit('record-sheet-print');
    };
  }, [record]);

  if (!record) return null;

  const year = record.archiveYear || new Date().getFullYear();
  const month = record.archiveMonth || new Date().getMonth() + 1;
  const monthYear = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const slot = String(record.fileSequence || 1).padStart(2, '0');
  const isBorrowed = record.physicalStatus === 'Borrowed' || record.status === 'Borrowed';

  return (
    <div className="log-entry-print-modal fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
      <div className="log-entry-print-panel my-auto w-full print:w-full print:min-w-[900px] max-w-3xl rounded-xl bg-white shadow-2xl">
        <div className="log-entry-screen-only flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <h3 className="font-heading text-lg font-bold uppercase text-slate-900">Archive Record Print Sheet</h3>
            <p className="text-xs text-slate-500">
              {record.armsRef} · {monthYear} · Week {record.archiveWeek || 1} · Slot {slot}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                fitSheetToPage('record-sheet-print');
                window.print();
                // afterprint may not fire on every engine; restore anyway.
                setTimeout(() => resetSheetFit('record-sheet-print'), 500);
              }}
              className="flex items-center gap-2 rounded-lg bg-[#0A5C1D] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#084917]"
            >
              <Printer className="h-4 w-4" />
              <span>Print Sheet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <article id="record-sheet-print" className="m-5 border border-slate-800 bg-white text-slate-900">
          <header className="flex items-center justify-between border-b border-slate-800 bg-[#0A5C1D] px-5 py-3 text-white">
            <div>
              <p className="text-[9px] font-bold uppercase tracking-widest text-white/80">ADSIA Logistics · ARMS Physical Archive</p>
              <h1 className="font-heading text-xl font-extrabold uppercase tracking-wide">ARCHIVE RECORD INDEX SHEET</h1>
            </div>
            <div className="text-right">
              <p className="text-[9px] font-bold uppercase tracking-widest text-white/80">Unique Code / ARMS Ref</p>
              <p className="font-mono text-lg font-black">{record.armsRef}</p>
            </div>
          </header>

          <div className="grid grid-cols-2 border-b border-slate-800 text-xs">
            <div className="border-r border-slate-800 p-3">
              <span className="block text-[9px] font-bold uppercase text-slate-500">BIN Storage Position</span>
              <span className="font-bold">
                {record.location.zone || 'Unassigned'} / {record.location.shelf || '—'} / {record.location.folder || '—'}
              </span>
            </div>
            <div className="p-3">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Hierarchical Slot</span>
              <span className="font-bold">
                {monthYear} → Week {record.archiveWeek || 1} → Slot {slot} ({record.monthBinStatus || 'Open'})
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 border-b border-slate-800 text-xs">
            <div className="border-r border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Transaction Type</span>
              <span className="font-semibold">{record.transactionType}</span>
            </div>
            <div className="border-r border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Material Document</span>
              <span className="font-semibold">{record.materialDoc || '—'}</span>
            </div>
            <div className="border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Delivery / PO</span>
              <span className="font-semibold">{record.deliveryPo || '—'}</span>
            </div>
            <div className="border-r border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">GR Date</span>
              <span className="font-semibold">{record.grDate || '—'}</span>
            </div>
            <div className="border-r border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Material Number</span>
              <span className="font-semibold">{record.materialNumber || '—'}</span>
            </div>
            <div className="border-b border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">VAM / Plate No.</span>
              <span className="font-semibold">{record.vamNumber || '—'} / {record.plateNumber || '—'}</span>
            </div>
            <div className="border-r border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Custodian</span>
              <span className="font-semibold">{record.custodian || '—'}</span>
            </div>
            <div className="border-r border-slate-800 p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Retention Status</span>
              <span className="font-semibold">{record.retentionStatus} ({record.retentionDate || 'N/A'})</span>
            </div>
            <div className="p-2.5">
              <span className="block text-[9px] font-bold uppercase text-slate-500">Physical Status</span>
              <span className="font-bold uppercase">{isBorrowed ? 'Borrowed (Slot Locked)' : 'Stored'}</span>
            </div>
          </div>

          {isBorrowed && (
            <div className="border-b border-slate-800 bg-rose-50/50 p-3 text-xs">
              <p className="font-bold uppercase text-rose-800">Active Borrow Lock Details</p>
              <p className="mt-1">
                Borrower: <strong>{record.physicalStaffName || record.borrowInfo?.borrowerName || '—'}</strong> · Borrowed At:{' '}
                <strong>{formatStamp(record.physicalBorrowedAt)}</strong>
              </p>
              {record.physicalBorrowNotes && <p className="mt-1">Notes: {record.physicalBorrowNotes}</p>}
            </div>
          )}

          <div className="border-b border-slate-800 p-3 text-xs">
            <p className="mb-1.5 text-[9px] font-bold uppercase text-slate-500">Batch Line Items ({record.lineItems?.length || 0})</p>
            <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
              <thead className="bg-slate-100">
                <tr>
                  <th className="border border-slate-300 px-2 py-1">Batch Code</th>
                  <th className="border border-slate-300 px-2 py-1">Prod Date</th>
                  <th className="border border-slate-300 px-2 py-1">Exp Date</th>
                  <th className="border border-slate-300 px-2 py-1 text-right">Quantity</th>
                </tr>
              </thead>
              <tbody>
                {record.lineItems && record.lineItems.length > 0 ? (
                  record.lineItems.map((item, index) => (
                    <tr key={index}>
                      <td className="border border-slate-300 px-2 py-1 font-mono">{item.batchCode || '—'}</td>
                      <td className="border border-slate-300 px-2 py-1">{item.prodDate || '—'}</td>
                      <td className="border border-slate-300 px-2 py-1">{item.expDate || '—'}</td>
                      <td className="border border-slate-300 px-2 py-1 text-right">{item.quantity || '—'}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="border border-slate-300 px-2 py-2 text-center text-slate-400">
                      No batch items recorded
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="p-3 text-xs">
            <span className="block text-[9px] font-bold uppercase text-slate-500">Remarks</span>
            <p className="mt-1 whitespace-pre-wrap">{record.remarks || '—'}</p>
          </div>
        </article>
      </div>
    </div>
  );
};
