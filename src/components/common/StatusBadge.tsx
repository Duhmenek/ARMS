import React from 'react';
import { RecordWorkflowStatus, RECORD_STATUS_META } from '../../constants/recordStatus';

interface StatusBadgeProps {
  status: RecordWorkflowStatus | string | null | undefined;
  /** Show the coloured dot before the label (default true). */
  dot?: boolean;
  className?: string;
  title?: string;
}

/** Pill badge for a record_status lifecycle value (pending_posting … borrowed). */
const StatusBadge: React.FC<StatusBadgeProps> = ({ status, dot = true, className = '', title }) => {
  if (!status) return null;
  const key = String(status).trim().toLowerCase() as RecordWorkflowStatus;
  const meta = RECORD_STATUS_META[key];
  if (!meta) return null;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${meta.badgeClass} ${className}`}
      title={title || meta.description}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />}
      {meta.label}
    </span>
  );
};

export default StatusBadge;
