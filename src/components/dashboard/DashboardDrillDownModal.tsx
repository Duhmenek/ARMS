import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FileRecord, BorrowRequest, LogEntry, ActiveUserPresence, User } from '../../types';
import { UnifiedTransaction, STAGE_FILTERS, TransactionStage } from '../../utils/transactions';
import StatusBadge from '../common/StatusBadge';
import { RecordWorkflowStatus, MISSING_BIN_MESSAGE } from '../../constants/recordStatus';
import { errorMessage } from '../../services/api';
import { Search, X, Eye, Printer, Edit2, FolderOpen, Truck, FileText, Users, Layers, ArrowLeft, Archive } from 'lucide-react';

type DrillDownCategory = 'allTransactions' | 'archived' | 'pendingForPosting' | 'pendingForArchive' | 'borrowed' | 'activeUsers';

interface DashboardDrillDownModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategory?: DrillDownCategory;
}

const categoryConfig: Record<DrillDownCategory, { 
  title: string; 
  subtitle: string; 
  icon: React.ReactNode; 
  color: string;
  bgColor: string;
}> = {
  allTransactions: { 
    title: 'All Transactions', 
    subtitle: 'Every document from Pre-Print to Archive', 
    icon: <Layers className="w-5 h-5" />,
    color: 'text-[#0A5C1D]',
    bgColor: 'bg-[#A8E0A8]/30 border-[#A8E0A8]'
  },
  archived: { 
    title: 'Archived Files', 
    subtitle: 'Records filed in BINs and physically stored', 
    icon: <FileText className="w-5 h-5" />,
    color: 'text-emerald-700',
    bgColor: 'bg-emerald-50 border-emerald-100'
  },
  pendingForPosting: { 
    title: 'Pending for Posting', 
    subtitle: 'Pre-print forms ready for authority completion', 
    icon: <FileText className="w-5 h-5" />,
    color: 'text-blue-700',
    bgColor: 'bg-blue-50 border-blue-100'
  },
  pendingForArchive: { 
    title: 'Pending for Archive', 
    subtitle: 'Posted forms awaiting physical BIN filing', 
    icon: <FolderOpen className="w-5 h-5" />,
    color: 'text-purple-700',
    bgColor: 'bg-purple-50 border-purple-100'
  },
  borrowed: { 
    title: 'Borrowed Files', 
    subtitle: 'Files currently checked out for borrow', 
    icon: <Truck className="w-5 h-5" />,
    color: 'text-rose-700',
    bgColor: 'bg-rose-50 border-rose-100'
  },
  activeUsers: { 
    title: 'Active Users', 
    subtitle: 'Staff currently in live sessions', 
    icon: <Users className="w-5 h-5" />,
    color: 'text-[#0A5C1D]',
    bgColor: 'bg-[#A8E0A8]/30 border-[#A8E0A8]'
  },
};

// Normalize status for case-insensitive, trimmed comparison
const normalizeStatus = (status: string): string => status.trim().toLowerCase();
const isStatus = (status: string, target: string): boolean => normalizeStatus(status) === normalizeStatus(target);

export const DashboardDrillDownModal: React.FC<DashboardDrillDownModalProps> = ({ 
  isOpen, 
  onClose, 
  initialCategory = 'archived' 
}) => {
  const { 
    files, 
    borrowRequests, 
    logEntries, 
    dailyLogs, 
    activeUsers, 
    allTransactions,
    currentUser,
    storageLocations,
    setActiveTab,
    updateFileRecord,
    archiveLogEntry,
    returnBorrowedFile,
    markPhysicalBorrowed,
    setLogEntryStatus,
    setRecordStatus,
    showToast,
  } = useApp();

  const [activeCategory, setActiveCategory] = useState<DrillDownCategory>(initialCategory);
  const [stageFilter, setStageFilter] = useState<'all' | TransactionStage>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<any>(null);
  // PENDING FOR ARCHIVE inline BIN choices keyed by transaction key, plus the
  // busy flags that keep the per-row / section-level archive actions exclusive.
  const [binSelections, setBinSelections] = useState<Record<string, string>>({});
  const [busyRows, setBusyRows] = useState<Record<string, boolean>>({});
  const [bulkArchiving, setBulkArchiving] = useState(false);

  // Reset transient archive state whenever the modal opens or the section changes.
  useEffect(() => {
    setBinSelections({});
    setBusyRows({});
    setBulkArchiving(false);
  }, [isOpen, initialCategory]);

  // ---------------------------------------------------------------------
  // PENDING FOR ARCHIVE workflow helpers
  // ---------------------------------------------------------------------
  /** Designated BIN id for a pending row: record's BIN, inline choice, or the log entry's saved BIN. */
  const resolvedBinId = (t: UnifiedTransaction): string | null => {
    if (t.record?.location?.id) return t.record.location.id;
    const picked = binSelections[t.key];
    if (picked) return picked;
    const entryBin = t.logEntry?.locationId;
    if (entryBin && storageLocations.some((l) => l.id === entryBin)) return entryBin;
    return null;
  };

  /** Designated BIN label (zone-shelf-folder) for a pending row, or null. */
  const resolvedBinLabel = (t: UnifiedTransaction): string | null => {
    const id = resolvedBinId(t);
    if (!id) return null;
    const location = storageLocations.find((l) => l.id === id);
    return location ? `${location.zone}-${location.shelf}-${location.folder}` : null;
  };

  const archiveRow = async (t: UnifiedTransaction) => {
    const binId = resolvedBinId(t);
    if (!binId) {
      showToast(MISSING_BIN_MESSAGE);
      return;
    }
    setBusyRows((prev) => ({ ...prev, [t.key]: true }));
    try {
      if (t.source === 'log' && t.logEntry) {
        await setLogEntryStatus(t.logEntry.id, 'archived', binId);
      } else if (t.record) {
        await setRecordStatus(t.record.id, 'archived', binId);
      }
    } catch (error) {
      showToast(errorMessage(error) || MISSING_BIN_MESSAGE);
    } finally {
      setBusyRows((prev) => ({ ...prev, [t.key]: false }));
    }
  };

  /** Archives every pending row that already has a designated BIN; rows without one stay. */
  const archiveAllWithBin = async () => {
    const targets = (filteredData as UnifiedTransaction[]).filter((t) => resolvedBinId(t));
    if (targets.length === 0) {
      showToast(MISSING_BIN_MESSAGE);
      return;
    }
    setBulkArchiving(true);
    let archived = 0;
    const failures: string[] = [];
    for (const t of targets) {
      try {
        if (t.source === 'log' && t.logEntry) {
          await setLogEntryStatus(t.logEntry.id, 'archived', resolvedBinId(t)!);
        } else if (t.record) {
          await setRecordStatus(t.record.id, 'archived', resolvedBinId(t)!);
        }
        archived += 1;
      } catch (error) {
        failures.push(`${t.uniqueCode}: ${errorMessage(error) || 'failed'}`);
      }
    }
    setBulkArchiving(false);
    showToast(
      failures.length > 0
        ? `Archived ${archived} of ${targets.length}. ${failures.slice(0, 3).join(' | ')}`
        : `Archived ${archived} file${archived === 1 ? '' : 's'} into their designated BINs`
    );
  };

  // With the section switcher tabs removed, the ONLY way a category is selected
  // is the `initialCategory` prop passed by the clicked Dashboard KPI card.
  // Re-sync on every open so each card always drills into its own section only.
  useEffect(() => {
    if (isOpen) {
      setActiveCategory(initialCategory);
      setStageFilter('all');
      setSearchQuery('');
    }
  }, [isOpen, initialCategory]);

  // Filter and search logic per category - STRICT PER-CARD DATA ISOLATION
  // Every transaction category draws from the same unified, deduplicated
  // `allTransactions` list the KPI boxes use, so counts can never diverge.
  const filteredData = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    
    switch (activeCategory) {
      case 'allTransactions': {
        let data = allTransactions;
        if (stageFilter !== 'all') data = data.filter(t => t.stage === stageFilter);
        if (query) {
          data = data.filter(t => 
            t.uniqueCode.toLowerCase().includes(query) ||
            t.materialNumber.toLowerCase().includes(query) ||
            t.materialDescription.toLowerCase().includes(query) ||
            t.transactionType.toLowerCase().includes(query) ||
            t.documentDate.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'archived': {
        // KPI: unified stage "archived" only (never pre-print / pending entries)
        let data = allTransactions.filter(t => t.stage === 'archived');
        if (query) {
          data = data.filter(t => 
            t.uniqueCode.toLowerCase().includes(query) ||
            t.materialNumber.toLowerCase().includes(query) ||
            t.materialDescription.toLowerCase().includes(query) ||
            t.transactionType.toLowerCase().includes(query) ||
            (t.binCode || '').toLowerCase().includes(query) ||
            t.documentDate.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'pendingForPosting': {
        // KPI: unified stage "pending_posting" (Pre-Print log entries)
        let data = allTransactions.filter(t => t.stage === 'pending_posting');
        if (query) {
          data = data.filter(t => 
            t.uniqueCode.toLowerCase().includes(query) ||
            t.materialNumber.toLowerCase().includes(query) ||
            t.materialDescription.toLowerCase().includes(query) ||
            t.transactionType.toLowerCase().includes(query) ||
            t.documentDate.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'pendingForArchive': {
        // KPI: unified stage "pending_archive" (Posted forms awaiting BIN assignment)
        let data = allTransactions.filter(t => t.stage === 'pending_archive');
        if (query) {
          data = data.filter(t => 
            t.uniqueCode.toLowerCase().includes(query) ||
            t.materialNumber.toLowerCase().includes(query) ||
            t.materialDescription.toLowerCase().includes(query) ||
            t.transactionType.toLowerCase().includes(query) ||
            t.documentDate.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'borrowed': {
        // KPI: unified stage "borrowed" (archived files currently pulled out)
        let data = allTransactions.filter(t => t.stage === 'borrowed');
        if (query) {
          data = data.filter(t => 
            t.uniqueCode.toLowerCase().includes(query) ||
            t.materialNumber.toLowerCase().includes(query) ||
            t.materialDescription.toLowerCase().includes(query) ||
            t.transactionType.toLowerCase().includes(query) ||
            (t.binCode || '').toLowerCase().includes(query) ||
            t.documentDate.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'activeUsers': {
        // KPI: activeUsers.length (from context, populated by sessions API)
        // Use exact same source - no extra currentUser injection
        let data: any[] = [...activeUsers];
        if (query) {
          data = data.filter(u => 
            u.name.toLowerCase().includes(query) ||
            u.email.toLowerCase().includes(query) ||
            u.role.toLowerCase().includes(query)
          );
        }
        return data;
      }
      default:
        return [];
    }
  }, [activeCategory, stageFilter, searchQuery, allTransactions, activeUsers]);

  // Action handlers
  // Records (physically filed files) live in FIND FILE; log entries live in
  // the LOG BOOK where pre-print forms are completed, posted, and archived.
  const navigateTo = (tab: string) => {
    setActiveTab(tab);
    onClose();
  };

  const handleViewTransaction = (t: UnifiedTransaction) => navigateTo(t.record ? 'findfile' : 'logbook');
  const handleEditTransaction = (t: UnifiedTransaction) => navigateTo(t.source === 'log' ? 'logbook' : 'findfile');
  const handlePrintTransaction = (t: UnifiedTransaction) => navigateTo(t.record ? 'findfile' : 'logbook');

  const transactionTypeBadge = (type: string) => (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
      type === 'Inbound' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
    }`}>
      {type}
    </span>
  );

  const stageBadge = (t: UnifiedTransaction) => (
    <StatusBadge status={t.stage as RecordWorkflowStatus} title={t.statusText} />
  );

  const binCell = (binCode: string | null) => binCode ? (
    <span className="font-mono text-slate-700">{binCode}</span>
  ) : (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-500">
      Unassigned
    </span>
  );

  const actionButtons = (t: UnifiedTransaction) => (
    <div className="flex items-center space-x-2">
      <button 
        onClick={() => handleViewTransaction(t)}
        className="text-emerald-600 hover:text-emerald-800 p-1.5 rounded hover:bg-emerald-50 transition-colors"
        title="View details"
      >
        <Eye className="w-4 h-4" />
      </button>
      <button 
        onClick={() => handleEditTransaction(t)}
        className="text-blue-600 hover:text-blue-800 p-1.5 rounded hover:bg-blue-50 transition-colors"
        title="Edit"
      >
        <Edit2 className="w-4 h-4" />
      </button>
      <button 
        onClick={() => handlePrintTransaction(t)}
        className="text-slate-600 hover:text-slate-800 p-1.5 rounded hover:bg-slate-100 transition-colors"
        title="Print"
      >
        <Printer className="w-4 h-4" />
      </button>
    </div>
  );

  const renderAllTransactionsRow = (t: UnifiedTransaction) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{t.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-600">{transactionTypeBadge(t.transactionType)}</td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{t.materialDescription || t.materialNumber || '—'}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{t.documentDate || '—'}</td>
      <td className="px-4 py-3 text-sm">{stageBadge(t)}</td>
      <td className="px-4 py-3 text-sm">{binCell(t.binCode)}</td>
      <td className="px-4 py-3 text-sm">{actionButtons(t)}</td>
    </tr>
  );

  const renderArchivedRow = (t: UnifiedTransaction) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{t.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-600">{transactionTypeBadge(t.transactionType)}</td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{t.materialDescription || t.materialNumber || '—'}</td>
      <td className="px-4 py-3 text-sm">{binCell(t.binCode)}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{t.documentDate || '—'}</td>
      <td className="px-4 py-3 text-sm">{actionButtons(t)}</td>
    </tr>
  );

  const renderPendingForPostingRow = (t: UnifiedTransaction) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{t.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-600">{transactionTypeBadge(t.transactionType)}</td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{t.materialDescription || t.materialNumber || '—'}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{t.documentDate || '—'}</td>
      <td className="px-4 py-3 text-sm">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
          Pre-Print
        </span>
      </td>
      <td className="px-4 py-3 text-sm">{actionButtons(t)}</td>
    </tr>
  );

  const renderPendingForArchiveRow = (t: UnifiedTransaction) => {
    const binId = resolvedBinId(t);
    const busy = Boolean(busyRows[t.key]) || bulkArchiving;
    return (
      <tr className="hover:bg-slate-50 transition-colors">
        <td className="px-4 py-3 text-sm font-mono text-slate-700">{t.uniqueCode}</td>
        <td className="px-4 py-3 text-sm text-slate-600">{transactionTypeBadge(t.transactionType)}</td>
        <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{t.materialDescription || t.materialNumber || '—'}</td>
        <td className="px-4 py-3 text-sm text-slate-500">{t.documentDate || '—'}</td>
        <td className="px-4 py-3 text-sm"><StatusBadge status={t.stage as RecordWorkflowStatus} /></td>
        <td className="px-4 py-3 text-sm">
          {t.binCode || (binId && resolvedBinLabel(t)) ? (
            <span className="font-mono text-slate-700">{t.binCode || resolvedBinLabel(t)}</span>
          ) : (
            <select
              value={binSelections[t.key] || ''}
              onChange={(e) => setBinSelections((prev) => ({ ...prev, [t.key]: e.target.value }))}
              disabled={busy}
              className="max-w-[11rem] px-2 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-60"
              title="Assign a designated storage BIN"
            >
              <option value="">Select BIN…</option>
              {storageLocations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.zone}-{location.shelf}-{location.folder}
                </option>
              ))}
            </select>
          )}
        </td>
        <td className="px-4 py-3 text-sm">
          <div className="flex items-center space-x-2">
            {actionButtons(t)}
            <button
              onClick={() => archiveRow(t)}
              disabled={busy || !binId}
              title={binId ? 'Archive into the designated BIN' : MISSING_BIN_MESSAGE}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
            >
              <Archive className="w-3.5 h-3.5" />
              {busy ? 'Archiving…' : 'Archive'}
            </button>
          </div>
        </td>
      </tr>
    );
  };

  const renderBorrowedRow = (t: UnifiedTransaction) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{t.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{t.materialDescription || t.materialNumber || '—'}</td>
      <td className="px-4 py-3 text-sm text-slate-600">{transactionTypeBadge(t.transactionType)}</td>
      <td className="px-4 py-3 text-sm">{binCell(t.binCode)}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{t.documentDate || '—'}</td>
      <td className="px-4 py-3 text-sm">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-rose-100 text-rose-700">
          Borrowed
        </span>
      </td>
      <td className="px-4 py-3 text-sm">{actionButtons(t)}</td>
    </tr>
  );

  const renderActiveUsersRow = (user: any) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-full bg-[#0A5C1D] text-white text-xs font-bold flex items-center justify-center uppercase">
            {user.name.slice(0, 2)}
          </div>
          <div>
            <div className="font-medium text-slate-900">{user.name}</div>
            <div className="text-xs text-slate-500">{user.email}</div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-slate-600">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-[#A8E0A8] text-[#0A5C1D]">
          {user.role}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-500">
        {new Date(user.onlineAt).toLocaleString()}
      </td>
      <td className="px-4 py-3 text-sm">
        <span className="inline-flex items-center space-x-1 text-emerald-700 font-medium text-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          <span>Online</span>
        </span>
      </td>
      <td className="px-4 py-3 text-sm"></td>
    </tr>
  );

  const renderRows = () => {
    const rows = filteredData as UnifiedTransaction[];
    switch (activeCategory) {
      case 'allTransactions':
        return rows.map((t) => renderAllTransactionsRow(t));
      case 'archived':
        return rows.map((t) => renderArchivedRow(t));
      case 'pendingForPosting':
        return rows.map((t) => renderPendingForPostingRow(t));
      case 'pendingForArchive':
        return rows.map((t) => renderPendingForArchiveRow(t));
      case 'borrowed':
        return rows.map((t) => renderBorrowedRow(t));
      case 'activeUsers':
        return (filteredData as any[]).map((user) => renderActiveUsersRow(user));
    }
  };

  const renderHeaders = () => {
    switch (activeCategory) {
      case 'allTransactions':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Unique Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Transaction Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Reference No.</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Document Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Stage</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Assigned BIN</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'archived':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Unique Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Details</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Assigned BIN</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'pendingForPosting':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Unique Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Details</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'pendingForArchive':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Unique Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Details</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Designated BIN</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'borrowed':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Document Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Details</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Assigned BIN</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'activeUsers':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Name</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Role</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Last Active</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Status</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500"></th>
          </>
        );
    }
  };

  if (!isOpen) return null;

  const config = categoryConfig[activeCategory];
  const columnCount = activeCategory === 'allTransactions' || activeCategory === 'pendingForArchive' || activeCategory === 'borrowed'
    ? 7
    : activeCategory === 'activeUsers' ? 5 : 6;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/50 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />
      
      {/* Modal */}
      <div className="relative w-full max-w-7xl mx-auto mt-10 mb-10 p-4">
        <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
          {/* Header - single focused section only (no section switcher tabs):
              clicked KPI card's title + exact item count badge + search + close */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-5 sm:p-6 border-b border-slate-100">
            <div className="flex items-center space-x-4 min-w-0">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${config.bgColor}`}>
                {config.icon}
              </div>
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-x-3 gap-y-1">
                  <h2 id="modal-title" className="font-heading text-xl font-bold text-slate-900 uppercase tracking-wide">
                    {config.title}
                  </h2>
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${config.bgColor} ${config.color}`}>
                    {filteredData.length} {filteredData.length === 1 ? 'item' : 'items'}
                  </span>
                </div>
                <p className="text-sm text-slate-500 mt-0.5">{config.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full lg:w-auto flex-shrink-0">
              {/* Section-level archive: files with a designated BIN can be filed
                  in one pass; rows without a BIN stay pending. */}
              {activeCategory === 'pendingForArchive' && (
                <button
                  onClick={archiveAllWithBin}
                  disabled={bulkArchiving}
                  title="Archive every file below that already has a designated storage BIN"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 transition-colors flex-shrink-0"
                >
                  <Archive className="w-4 h-4" />
                  <span>{bulkArchiving ? 'Archiving…' : 'Archive with BIN'}</span>
                </button>
              )}
              {/* Search input scoped to this section only */}
              <div className="relative flex-1 lg:w-72 lg:flex-none">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${config.title.toLowerCase()}...`}
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
                />
              </div>
              {/* Close / Back to Dashboard */}
              <button
                onClick={onClose}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 transition-colors flex-shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Dashboard</span>
              </button>
              <button
                onClick={onClose}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors flex-shrink-0"
                aria-label="Close modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Stage filter pills — ALL TRANSACTIONS only. Counts come from the
              same unified list, so pills always match the KPI boxes exactly. */}
          {activeCategory === 'allTransactions' && (
            <div className="px-5 sm:px-6 py-3 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-2">
              {STAGE_FILTERS.map((pill) => {
                const count = pill.id === 'all'
                  ? allTransactions.length
                  : allTransactions.filter((t) => t.stage === pill.id).length;
                const isActive = stageFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    onClick={() => setStageFilter(pill.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                      isActive
                        ? 'bg-[#0A5C1D] text-white border-[#0A5C1D]'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-[#0A5C1D] hover:text-[#0A5C1D]'
                    }`}
                  >
                    {pill.label}
                    <span className={`inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1 rounded-full text-[10px] font-bold ${
                      isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Results Table */}
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-100">
                <tr>{renderHeaders()}</tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredData.length > 0 ? (
                  renderRows()
                ) : (
                  <tr>
                    <td colSpan={columnCount} className="px-4 py-12 text-center">
                      <div className="flex flex-col items-center space-y-3 text-slate-400">
                        {config.icon}
                        <p className="text-sm font-medium text-slate-600">No {config.title.toLowerCase()} found</p>
                        {searchQuery && (
                          <button 
                            onClick={() => setSearchQuery('')}
                            className="text-emerald-600 hover:text-emerald-800 text-sm font-medium underline"
                          >
                            Clear search
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Footer */}
          <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50">
            <div className="flex items-center justify-between text-sm text-slate-500">
              <span>{filteredData.length} item{filteredData.length !== 1 ? 's' : ''} found</span>
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-lg font-medium text-slate-600 hover:text-slate-900 hover:bg-white border border-slate-200 transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};