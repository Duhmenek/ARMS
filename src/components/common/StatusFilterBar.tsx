import React from 'react';
import { RecordWorkflowStatus, RECORD_STATUS_META } from '../../constants/recordStatus';

interface StatusFilterBarProps {
  statuses: RecordWorkflowStatus[];
  /** Counts keyed by status; missing keys render as 0. */
  counts?: Partial<Record<RecordWorkflowStatus, number>>;
  selected: RecordWorkflowStatus | 'all';
  onChange: (next: RecordWorkflowStatus | 'all') => void;
  className?: string;
}

/**
 * Reusable status filter pills (All + one per lifecycle status) with counts.
 * Mirrors the stage filter pill styling used across the dashboard.
 */
const StatusFilterBar: React.FC<StatusFilterBarProps> = ({ statuses, counts, selected, onChange, className = '' }) => {
  const totalCount = statuses.reduce((sum, status) => sum + (counts?.[status] || 0), 0);
  const pill = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
      active
        ? 'bg-[#0A5C1D] text-white border-[#0A5C1D]'
        : 'bg-white text-slate-600 border-slate-200 hover:border-[#0A5C1D] hover:text-[#0A5C1D]'
    }`;
  const countChip = (active: boolean, count: number) =>
    `inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-bold ${
      active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
    }`;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <button onClick={() => onChange('all')} className={pill(selected === 'all')}>
        All
        <span className={countChip(selected === 'all', totalCount)}>{totalCount}</span>
      </button>
      {statuses.map((status) => {
        const meta = RECORD_STATUS_META[status];
        const active = selected === status;
        return (
          <button key={status} onClick={() => onChange(status)} className={pill(active)} title={meta.description}>
            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
            {meta.label}
            <span className={countChip(active, counts?.[status] || 0)}>{counts?.[status] || 0}</span>
          </button>
        );
      })}
    </div>
  );
};

export default StatusFilterBar;
