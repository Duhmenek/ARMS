import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { FileRecord, LogEntry, RecordStatus } from '../../types';
import { PullOutModal } from './PullOutModal';
import { RecordDetailDrawer } from './RecordDetailDrawer';
import { PhysicalBorrowModal } from './PhysicalBorrowModal';
import { RecordPrintModal } from './RecordPrintModal';
import { LogEntryPrintModal } from '../logbook/LogEntryPrintModal';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import {
  Search,
  FolderMinus,
  Filter,
  Clock,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  FolderArchive,
  Lock,
  RotateCcw,
  ChevronRight,
  ArrowLeft,
  Printer,
  ShieldAlert,
  CheckCircle2,
  Home
} from 'lucide-react';

interface MonthBinFolder {
  key: string;
  locationId: string;
  trackType: 'Inbound' | 'Outbound';
  year: number;
  month: number;
  monthYearLabel: string;
  binLabel: string;
  binCode: string; // e.g., INB2701W1-W4
  allFiles: FileRecord[];
  matchedFiles: FileRecord[];
  isArchived: boolean;
  borrowedCount: number;
  maxFilesPerWeek: number;
  maxFilesPerMonth: number;
}

const formatMonthYear = (year: number, month: number) =>
  new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });

const formatBinCode = (trackType: 'Inbound' | 'Outbound', year: number, month: number, week: number) => {
  const prefix = trackType === 'Outbound' ? 'OUT' : 'INB';
  const yearStr = String(year).slice(-2);
  const monthStr = String(month).padStart(2, '0');
  const weekStr = String(week);
  return `${prefix}${yearStr}${monthStr}W${weekStr}`;
};

const formatBinCodeRange = (trackType: 'Inbound' | 'Outbound', year: number, month: number) => {
  const prefix = trackType === 'Outbound' ? 'OUT' : 'INB';
  const yearStr = String(year).slice(-2);
  const monthStr = String(month).padStart(2, '0');
  return `${prefix}${yearStr}${monthStr}W1-W4`;
};

const formatTimestamp = (value?: string) => {
  if (!value) return '';
  const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

const sortByUniqueCode = (a: FileRecord, b: FileRecord) => {
  const codeA = a.archivedLogEntry?.uniqueCode || a.armsRef || '';
  const codeB = b.archivedLogEntry?.uniqueCode || b.armsRef || '';
  const isCodeA = /^\d{8}$/.test(codeA);
  const isCodeB = /^\d{8}$/.test(codeB);
  if (isCodeA && isCodeB) return codeA.localeCompare(codeB, undefined, { numeric: true });
  return (a.fileSequence || 99) - (b.fileSequence || 99) || codeA.localeCompare(codeB, undefined, { numeric: true });
};

export const FindFileView: React.FC = () => {
  const {
    files,
    storageLocations,
    setActiveTab,
    archiveLogEntry,
    markPhysicalBorrowed,
    markPhysicalReturned,
    returnBorrowedFile,
    showToast
  } = useApp();

  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [filterType, setFilterType] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | RecordStatus | 'Stored'>('ALL');
  const [filterBin, setFilterBin] = useState('');
  const [filterTrackType, setFilterTrackType] = useState<'ALL' | 'Inbound' | 'Outbound'>('ALL');
  const [filterRetention, setFilterRetention] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // 3-Level Hierarchical Navigation State
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | null>(null);
  const [selectedWeek, setSelectedWeek] = useState<number | null>(null);

  // Modals & Drawers
  const [isPullOutOpen, setIsPullOutOpen] = useState(false);
  const [preSelectedRef, setPreSelectedRef] = useState<string | undefined>(undefined);
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [borrowModalRecord, setBorrowModalRecord] = useState<FileRecord | null>(null);
  const [printRecord, setPrintRecord] = useState<FileRecord | null>(null);
  const [selectedLogEntry, setSelectedLogEntry] = useState<LogEntry | null>(null);
  const [pendingApprovalInfo, setPendingApprovalInfo] = useState<{ series: string; ref: string } | null>(null);

  const selectedRecord = useMemo(
    () => (selectedRecordId ? files.find(f => f.id === selectedRecordId) || null : null),
    [files, selectedRecordId]
  );

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchQuery.trim());
  };

  const hasActiveFilter = Boolean(
    appliedSearch ||
    filterType !== 'ALL' ||
    filterStatus !== 'ALL' ||
    filterTrackType !== 'ALL' ||
    filterRetention !== 'ALL' ||
    fromDate ||
    toDate
  );

  // Filtered files calculation (searches across ALL folders, including Archived Month BINs)
  const filteredFiles = useMemo(() => {
    return files.filter(item => {
      const query = appliedSearch.toLowerCase();
      const matchSearch =
        !query ||
        item.armsRef.toLowerCase().includes(query) ||
        (item.archivedLogEntry?.uniqueCode || '').toLowerCase().includes(query) ||
        item.location.code.toLowerCase().includes(query) ||
        item.location.shelf.toLowerCase().includes(query) ||
        item.location.folder.toLowerCase().includes(query) ||
        item.location.zone.toLowerCase().includes(query) ||
        item.materialDoc.toLowerCase().includes(query) ||
        item.deliveryPo.toLowerCase().includes(query) ||
        item.custodian.toLowerCase().includes(query) ||
        (item.assignedCustodian || '').toLowerCase().includes(query) ||
        (item.physicalStaffName || '').toLowerCase().includes(query) ||
        item.materialNumber.toLowerCase().includes(query) ||
        (item.materialDescription || '').toLowerCase().includes(query) ||
        (item.archivedLogEntry?.drInvNumber || '').toLowerCase().includes(query) ||
        (item.lineItems || []).some(line => (line.batchCode || '').toLowerCase().includes(query)) ||
        item.transactionType.toLowerCase().includes(query);

      const matchType =
        filterType === 'ALL' ||
        item.transactionType.toLowerCase().includes(filterType.toLowerCase());

      const isPhysBorrowed = item.physicalStatus === 'Borrowed' || item.status === 'Borrowed';
      const matchStatus =
        filterStatus === 'ALL' ||
        (filterStatus === 'Stored' && !isPhysBorrowed) ||
        (filterStatus === 'Borrowed' && isPhysBorrowed) ||
        item.status === filterStatus;

      const matchBin = !filterBin || item.location.id === filterBin;
      const matchRetention = filterRetention === 'ALL' || item.retentionStatus === filterRetention;

      const dateValue = item.grDate.includes('/') ? item.grDate.split('/').reverse().join('-') : item.grDate;
      const matchDate = (!fromDate || dateValue >= fromDate) && (!toDate || dateValue <= toDate);

      return matchSearch && matchType && matchStatus && matchBin && matchRetention && matchDate;
    });
  }, [files, appliedSearch, filterType, filterStatus, filterBin, filterRetention, fromDate, toDate]);

  // Build Level 1 Month Year BIN Folders
  const monthFolders = useMemo<MonthBinFolder[]>(() => {
    const map = new Map<string, MonthBinFolder>();
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth() + 1;

    // Include all configured BINs for the current month so empty BINs are also navigable
    for (const loc of storageLocations) {
      if (filterBin && loc.id !== filterBin) continue;
      if (filterTrackType !== 'ALL' && loc.track_type !== filterTrackType) continue;
      const year = loc.year || curYear;
      const month = loc.month || curMonth;
      const key = `${loc.id}:${year}:${month}`;
      const trackType = (loc.track_type as 'Inbound' | 'Outbound') || 'Inbound';
      map.set(key, {
        key,
        locationId: loc.id,
        trackType,
        year,
        month,
        monthYearLabel: formatMonthYear(year, month),
        binLabel: `${loc.zone} / ${loc.shelf} / ${loc.folder}`,
        binCode: formatBinCodeRange(trackType, year, month),
        allFiles: [],
        matchedFiles: [],
        isArchived: loc.monthStatus === 'Archived' || loc.monthCount >= (loc.maxFilesPerMonth || 560),
        borrowedCount: 0,
        maxFilesPerWeek: loc.maxFilesPerWeek || 140,
        maxFilesPerMonth: loc.maxFilesPerMonth || 560,
      });
    }

    // Group all records into their exact Month Year + BIN folder
    for (const file of files) {
      const locationId = file.location.id || 'unassigned';
      if (filterBin && locationId !== filterBin) continue;
      if (filterTrackType !== 'ALL' && file.location.trackType !== filterTrackType) continue;
      const parsedDate = file.createdAt ? new Date(file.createdAt.replace(' ', 'T') + (file.createdAt.includes('Z') ? '' : 'Z')) : now;
      const fallbackDate = Number.isNaN(parsedDate.getTime()) ? now : parsedDate;
      const year = file.archiveYear || fallbackDate.getFullYear();
      const month = file.archiveMonth || (fallbackDate.getMonth() + 1);
      const key = `${locationId}:${year}:${month}`;
      let folder = map.get(key);
      if (!folder) {
        const trackType = (file.location.trackType as 'Inbound' | 'Outbound') || 'Inbound';
        const binLabel = file.location.folder
          ? `${file.location.zone} / ${file.location.shelf} / ${file.location.folder}`
          : file.location.code || 'Unassigned BIN';
        folder = {
          key,
          locationId,
          trackType,
          year,
          month,
          monthYearLabel: formatMonthYear(year, month),
          binLabel,
          binCode: formatBinCodeRange(trackType, year, month),
          allFiles: [],
          matchedFiles: [],
          isArchived: false,
          borrowedCount: 0,
          maxFilesPerWeek: 140,
          maxFilesPerMonth: 560,
        };
        map.set(key, folder);
      }
      folder.allFiles.push(file);
      if (file.physicalStatus === 'Borrowed' || file.status === 'Borrowed') {
        folder.borrowedCount += 1;
      }
      if (file.monthBinStatus === 'Archived') {
        folder.isArchived = true;
      }
    }

    const matchedIds = new Set(filteredFiles.map(f => f.id));
    for (const folder of map.values()) {
      folder.matchedFiles = folder.allFiles.filter(f => matchedIds.has(f.id));
      const allFourFull = [1, 2, 3, 4].every(
        w => folder.allFiles.filter(f => (f.archiveWeek || 1) === w).length >= folder.maxFilesPerWeek
      );
      if (folder.allFiles.length >= folder.maxFilesPerMonth || allFourFull) {
        folder.isArchived = true;
      }
    }

    let list = Array.from(map.values());
    if (hasActiveFilter) {
      list = list.filter(folder => folder.matchedFiles.length > 0);
    }

    // Sort: Inbound first, then Outbound; then by year desc, month desc, binLabel
    return list.sort((a, b) =>
      (a.trackType === 'Outbound' ? 1 : 0) - (b.trackType === 'Outbound' ? 1 : 0) ||
      b.year - a.year ||
      b.month - a.month ||
      a.binLabel.localeCompare(b.binLabel)
    );
  }, [files, filteredFiles, storageLocations, filterBin, hasActiveFilter]);

  const activeMonthFolder = useMemo(
    () => (selectedMonthKey ? monthFolders.find(m => m.key === selectedMonthKey) || null : null),
    [monthFolders, selectedMonthKey]
  );

  // Build Level 2 Week 1..4 summary for selected Month Year BIN
  const weekFolders = useMemo(() => {
    if (!activeMonthFolder) return [];
    const maxFilesPerWeek = activeMonthFolder.maxFilesPerWeek || 140;
    return [1, 2, 3, 4].map(week => {
      const weekAll = activeMonthFolder.allFiles
        .filter(f => (f.archiveWeek || 1) === week)
        .sort(sortByUniqueCode);
      const weekMatched = activeMonthFolder.matchedFiles
        .filter(f => (f.archiveWeek || 1) === week)
        .sort(sortByUniqueCode);
      const borrowedInWeek = weekAll.filter(f => f.physicalStatus === 'Borrowed' || f.status === 'Borrowed').length;
      const binCode = formatBinCode(activeMonthFolder.trackType, activeMonthFolder.year, activeMonthFolder.month, week);
      return {
        week,
        label: binCode, // Use the new format like INB2701W1
        allFiles: weekAll,
        matchedFiles: weekMatched,
        count: weekAll.length,
        isFull: weekAll.length >= maxFilesPerWeek,
        borrowedCount: borrowedInWeek,
      };
    });
  }, [activeMonthFolder]);

  const activeWeekFolder = useMemo(
    () => (selectedWeek ? weekFolders.find(w => w.week === selectedWeek) || null : null),
    [weekFolders, selectedWeek]
  );

  // Build 140 slots for Level 3 (maxFilesPerWeek), ordered sequentially by fileSequence
  const weekSlots = useMemo(() => {
    if (!activeWeekFolder) return [];
    const maxFilesPerWeek = activeMonthFolder?.maxFilesPerWeek || 140;
    const sourceFiles = hasActiveFilter ? activeWeekFolder.matchedFiles : activeWeekFolder.allFiles;
    const orderedFiles = [...sourceFiles].sort(sortByUniqueCode);

    // Map occupied files to slots 1..maxFilesPerWeek if no active filter; if filtered, show matching ordered files
    if (hasActiveFilter) {
      return orderedFiles.map(file => ({
        slotNumber: file.fileSequence || 1,
        file,
      }));
    }

    const slotMap = new Map<number, FileRecord>();
    const unslotted: FileRecord[] = [];
    for (const file of orderedFiles) {
      const seq = file.fileSequence;
      if (seq && seq >= 1 && seq <= maxFilesPerWeek && !slotMap.has(seq)) {
        slotMap.set(seq, file);
      } else {
        unslotted.push(file);
      }
    }
    for (const file of unslotted) {
      for (let s = 1; s <= maxFilesPerWeek; s++) {
        if (!slotMap.has(s)) {
          slotMap.set(s, file);
          break;
        }
      }
    }

    return Array.from({ length: maxFilesPerWeek }, (_, index) => {
      const slotNumber = index + 1;
      return {
        slotNumber,
        file: slotMap.get(slotNumber) || null,
      };
    });
  }, [activeWeekFolder, activeMonthFolder, hasActiveFilter]);

  const handleQuickReturn = async (e: React.MouseEvent, file: FileRecord) => {
    e.stopPropagation();
    try {
      if (file.physicalStatus === 'Borrowed') {
        await markPhysicalReturned(file.id);
      } else {
        await returnBorrowedFile(file.armsRef);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not mark file as returned');
    }
  };

  const handlePrintFile = (e: React.MouseEvent, file: FileRecord) => {
    e.stopPropagation();
    if (file.archivedLogEntry) {
      setSelectedLogEntry(file.archivedLogEntry);
    } else {
      setPrintRecord(file);
    }
  };

  const jumpToFileFolder = (file: FileRecord) => {
    const locationId = file.location.id || 'unassigned';
    const year = file.archiveYear || new Date(file.createdAt).getFullYear();
    const month = file.archiveMonth || (new Date(file.createdAt).getMonth() + 1);
    setSelectedMonthKey(`${locationId}:${year}:${month}`);
    setSelectedWeek(file.archiveWeek || 1);
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setAppliedSearch('');
    setFilterType('ALL');
    setFilterStatus('ALL');
    setFilterBin('');
    setFilterRetention('ALL');
    setFromDate('');
    setToDate('');
  };

  const renderStatusBadges = (file: FileRecord) => {
    const isPhysBorrowed = file.physicalStatus === 'Borrowed' || file.status === 'Borrowed';
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {isPhysBorrowed ? (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-rose-700">
              <Lock className="h-2.5 w-2.5" />
              Borrowed
            </span>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
              Slot Locked
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
            <CheckCircle2 className="h-2.5 w-2.5" />
            Stored
          </span>
        )}
        {file.status === 'Pending' && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-700">
            Pending Pull-Out
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-xl font-bold uppercase tracking-wider text-slate-900">
            FIND A FILE & HIERARCHICAL BIN MANAGER
          </h2>
          <p className="text-xs text-slate-500">
            Navigate Month Year BIN folders → Weeks 1–4 → 7 sequential slots, manage physical borrow locks, and print archived forms
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setPreSelectedRef(undefined);
              setIsPullOutOpen(true);
            }}
            className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-[#222222] hover:bg-black text-white font-heading text-sm font-bold uppercase tracking-wider flex items-center justify-center space-x-2 transition-colors shadow-sm"
          >
            <FolderMinus className="w-4 h-4 text-[#A8E0A8]" />
            <span>+ Pull Out Form</span>
          </button>
        </div>
      </div>

      {/* Search & Synced Filters Bar */}
      <div className="bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-slate-200 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-700">
            <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-[#0A5C1D] font-bold">
              {monthFolders.length} Month BIN{monthFolders.length === 1 ? '' : 's'}
            </span>
            <span className="text-slate-500">
              {filteredFiles.length} of {files.length} total files matched
            </span>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex items-center space-x-2 flex-1 max-w-lg">
            <div className="relative flex-1">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Search className="w-4 h-4" />
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search Unique Code (YYMMWWNN), ARMS Ref, BIN, PO, or Borrower"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[#222222] hover:bg-black text-white text-xs font-bold uppercase tracking-wider transition-colors shadow-xs"
            >
              Search
            </button>
            {(hasActiveFilter || filterBin) && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-2.5 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800"
              >
                Reset
              </button>
            )}
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex items-center space-x-1.5 text-slate-500 font-semibold mr-1">
            <Filter className="w-3.5 h-3.5 text-[#0A5C1D]" />
            <span>Filters:</span>
          </div>

          <StorageLocationSelect
            value={filterBin}
            includeAll
            label="Filter by BIN"
            onChange={id => {
              setFilterBin(id);
              setSelectedMonthKey(null);
              setSelectedWeek(null);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
          />

          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
          >
            <option value="ALL">All Transaction Types</option>
            <option value="Inbound">Inbound</option>
            <option value="Outbound">Outbound</option>
          </select>

          <select
            value={filterTrackType}
            onChange={e => setFilterTrackType(e.target.value as 'ALL' | 'Inbound' | 'Outbound')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
          >
            <option value="ALL">All Tracks</option>
            <option value="Inbound">Inbound Track</option>
            <option value="Outbound">Outbound Track</option>
          </select>

          <select
            value={filterStatus}
            onChange={e => setFilterStatus(e.target.value as 'ALL' | RecordStatus | 'Stored')}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
          >
            <option value="ALL">All Physical Statuses</option>
            <option value="Stored">Stored Only</option>
            <option value="Borrowed">Borrowed Only (Locked)</option>
            <option value="Available">Available Only</option>
            <option value="Pending">Pending Approval Only</option>
          </select>

          <select
            value={filterRetention}
            onChange={e => setFilterRetention(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
          >
            <option value="ALL">All Retention Cycles</option>
            <option value="Active">Active Retention</option>
            <option value="Semi-Active">Semi-Active</option>
            <option value="Near Expiry">Near Expiry Alert</option>
            <option value="Disposal Due">Disposal Due</option>
          </select>

          <label className="flex items-center gap-1.5 text-slate-600">
            From <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5" />
          </label>
          <label className="flex items-center gap-1.5 text-slate-600">
            To <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1.5" />
          </label>
        </div>
      </div>

      {/* Hierarchical File Manager Breadcrumb Bar */}
      <div className="bg-white rounded-xl px-4 py-3 shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="BIN File Manager Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setSelectedMonthKey(null);
              setSelectedWeek(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
              !activeMonthFolder ? 'bg-[#0A5C1D] text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span>Root · Month Year BINs</span>
          </button>

          {activeMonthFolder && (
            <>
              <ChevronRight className="h-4 w-4 text-slate-400" />
              <button
                type="button"
                onClick={() => setSelectedWeek(null)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                  !activeWeekFolder ? 'bg-[#0A5C1D] text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {activeMonthFolder.isArchived ? <FolderArchive className="h-3.5 w-3.5" /> : <FolderOpen className="h-3.5 w-3.5" />}
                <span>{activeMonthFolder.monthYearLabel}</span>
                <span className="opacity-80">({activeMonthFolder.binLabel})</span>
              </button>
            </>
          )}

          {activeWeekFolder && (
            <>
              <ChevronRight className="h-4 w-4 text-slate-400" />
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C1D] px-2.5 py-1.5 text-white">
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{activeWeekFolder.label}</span>
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">
                  {activeWeekFolder.count} / 7 files
                </span>
              </span>
            </>
          )}
        </nav>

        {(activeMonthFolder || activeWeekFolder) && (
          <button
            type="button"
            onClick={() => {
              if (activeWeekFolder) {
                setSelectedWeek(null);
              } else {
                setSelectedMonthKey(null);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{activeWeekFolder ? `Back to ${activeMonthFolder?.monthYearLabel}` : 'Back to All BINs'}</span>
          </button>
        )}
      </div>

      {/* LEVEL 1: ROOT — MONTH YEAR BIN FOLDERS */}
      {!activeMonthFolder && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {monthFolders.length > 0 ? (
              monthFolders.map(folder => {
                const count = folder.allFiles.length;
                const maxFiles = folder.maxFilesPerMonth || 560;
                const pct = Math.min(100, Math.round((count / maxFiles) * 100));
                return (
                  <button
                    key={folder.key}
                    type="button"
                    onClick={() => {
                      setSelectedMonthKey(folder.key);
                      setSelectedWeek(null);
                    }}
                    className={`group text-left rounded-2xl border p-5 shadow-sm transition-all hover:shadow-md ${
                      folder.isArchived
                        ? 'border-blue-200 bg-blue-50/40 hover:border-blue-400'
                        : 'border-slate-200 bg-white hover:border-[#0A5C1D]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-xl ${
                          folder.isArchived
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-[#0A5C1D]/10 text-[#0A5C1D]'
                        }`}
                      >
                        {folder.isArchived ? (
                          <FolderArchive className="h-7 w-7" />
                        ) : (
                          <Folder className="h-7 w-7" />
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            folder.isArchived
                              ? 'bg-blue-600 text-white'
                              : count >= (folder.maxFilesPerMonth || 560) * 0.85
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {count} / {folder.maxFilesPerMonth || 560} files
                        </span>
                        {folder.isArchived ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-blue-800">
                            <Lock className="h-2.5 w-2.5" />
                            Archived
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                            Open
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-4">
                      <h3 className="font-heading text-xl font-black uppercase tracking-wide text-slate-900 group-hover:text-[#0A5C1D]">
                        {folder.monthYearLabel}
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-slate-500 truncate">
                        {folder.binLabel}
                      </p>
                    </div>

                    <div className="mt-4 space-y-1.5">
                      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all ${
                            folder.isArchived ? 'bg-blue-600' : 'bg-[#0A5C1D]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{folder.binCode} · 4 Weeks · Max {folder.maxFilesPerWeek} / week</span>
                        {folder.borrowedCount > 0 && (
                          <span className="font-bold text-rose-600">
                            {folder.borrowedCount} Borrowed
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-400">
                <Folder className="mx-auto mb-2 h-10 w-10 opacity-40" />
                <p className="font-semibold text-slate-600">No BIN folders match your filter criteria</p>
                <p className="mt-1 text-xs">Configure a BIN in Reports → Storage Utilization or reset filters.</p>
              </div>
            )}
          </div>

          {/* Direct Search Results Across All Folders (including Archived Month BINs) */}
          {hasActiveFilter && filteredFiles.length > 0 && (
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                <div>
                  <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-slate-900">
                    Matching Files Across All BINs ({filteredFiles.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Includes files inside Archived Month BINs — viewable, searchable, and printable
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 uppercase font-heading font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">Unique Code / ARMS Ref</th>
                      <th className="px-4 py-3">Month Year → Week → Slot</th>
                      <th className="px-4 py-3">Transaction & Doc</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredFiles.map(file => {
                      const yr = file.archiveYear || new Date(file.createdAt).getFullYear();
                      const mo = file.archiveMonth || (new Date(file.createdAt).getMonth() + 1);
                      const isPhysBorrowed = file.physicalStatus === 'Borrowed' || file.status === 'Borrowed';
                      return (
                        <tr
                          key={file.id}
                          onClick={() => setSelectedRecordId(file.id)}
                          className="hover:bg-emerald-50/40 cursor-pointer"
                        >
                          <td className="px-4 py-3 font-mono font-black text-sm text-[#0A5C1D]">
                            {file.armsRef}
                            {file.monthBinStatus === 'Archived' && (
                              <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 font-sans text-[10px] font-bold uppercase text-blue-800">
                                Archived BIN
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">
                              {file.location.trackType ? formatBinCode(file.location.trackType, yr, mo, file.archiveWeek || 1) : formatMonthYear(yr, mo)} → Slot {String(file.fileSequence || 1).padStart(3, '0')}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {file.location.zone ? `${file.location.zone} / ${file.location.shelf} / ${file.location.folder}` : file.location.code || 'Unassigned BIN'}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">{file.transactionType}</div>
                            <div className="text-[11px] text-slate-500">{file.materialDoc || file.deliveryPo || '—'} · {file.grDate || '—'}</div>
                          </td>
                          <td className="px-4 py-3">{renderStatusBadges(file)}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => jumpToFileFolder(file)}
                                className="rounded-lg border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                              >
                                Open Folder
                              </button>
                              <button
                                type="button"
                                onClick={e => handlePrintFile(e, file)}
                                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:text-[#0A5C1D] hover:bg-slate-50"
                                title="Print"
                              >
                                <Printer className="h-3.5 w-3.5" />
                              </button>
                              {isPhysBorrowed ? (
                                <button
                                  type="button"
                                  onClick={e => handleQuickReturn(e, file)}
                                  className="rounded-lg bg-[#0A5C1D] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#147426]"
                                >
                                  Mark Returned
                                </button>
                              ) : file.status === 'Available' ? (
                                <button
                                  type="button"
                                  onClick={() => setBorrowModalRecord(file)}
                                  className="rounded-lg bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-800"
                                >
                                  Mark Borrowed
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LEVEL 2: INSIDE MONTH YEAR BIN — 4 WEEK SUB-FOLDERS */}
      {activeMonthFolder && !activeWeekFolder && (
        <div className="space-y-4">
          <div
            className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              activeMonthFolder.isArchived
                ? 'border-blue-200 bg-blue-50 text-blue-900'
                : 'border-emerald-200 bg-emerald-50/60 text-slate-900'
            }`}
          >
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-heading text-2xl font-black uppercase tracking-wide">
                  {activeMonthFolder.monthYearLabel} · {activeMonthFolder.binCode}
                </h3>
                <span className="rounded-full bg-white px-3 py-0.5 text-xs font-bold text-slate-700 border border-slate-200">
                  {activeMonthFolder.allFiles.length} / {activeMonthFolder.maxFilesPerMonth || 560} files
                </span>
                {activeMonthFolder.isArchived && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3 py-0.5 text-xs font-bold uppercase text-white">
                    <Lock className="h-3 w-3" />
                    Archived (Full · Sealed)
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-600">
                BIN Location: <strong>{activeMonthFolder.binLabel}</strong>
                {activeMonthFolder.isArchived
                  ? ` — All 4 weeks are full (${activeMonthFolder.maxFilesPerMonth || 560}/${activeMonthFolder.maxFilesPerMonth || 560}). Sealed against new insertions; all records remain viewable, searchable, and printable.`
                  : ` — Select a Week sub-folder to inspect its ${activeMonthFolder.maxFilesPerWeek || 140} physical file slots.`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {weekFolders.map(week => (
              <button
                key={week.week}
                type="button"
                onClick={() => setSelectedWeek(week.week)}
                className={`group text-left rounded-2xl border p-5 shadow-sm transition-all hover:shadow-md ${
                  week.isFull
                    ? 'border-rose-200 bg-rose-50/30 hover:border-rose-400'
                    : 'border-slate-200 bg-white hover:border-[#0A5C1D]'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div
                    className={`flex h-12 w-12 items-center justify-center rounded-xl ${
                      week.isFull ? 'bg-rose-100 text-rose-700' : 'bg-[#0A5C1D]/10 text-[#0A5C1D]'
                    }`}
                  >
                    <Folder className="h-7 w-7" />
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        week.isFull ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {week.count} / {activeMonthFolder.maxFilesPerWeek || 140} files
                    </span>
                    {week.isFull && (
                      <span className="text-[10px] font-bold uppercase text-rose-700">
                        Max Capacity
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4">
                  <h4 className="font-heading text-xl font-black uppercase tracking-wide text-slate-900 group-hover:text-[#0A5C1D]">
                    {week.label}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {week.count === 0
                      ? `0 of ${activeMonthFolder.maxFilesPerWeek || 140} slots occupied`
                      : `${week.count} occupied · ${(activeMonthFolder.maxFilesPerWeek || 140) - week.count} open slot${(activeMonthFolder.maxFilesPerWeek || 140) - week.count === 1 ? '' : 's'}`}
                  </p>
                </div>

                {/* Visual occupancy strip - show first 7 slots as sample */}
                <div className="mt-4 grid grid-cols-7 gap-1.5">
                  {Array.from({ length: 7 }, (_, idx) => {
                    const slotNum = idx + 1;
                    const occupant = week.allFiles.find(f => f.fileSequence === slotNum);
                    const isOut = occupant && (occupant.physicalStatus === 'Borrowed' || occupant.status === 'Borrowed');
                    return (
                      <div
                        key={slotNum}
                        title={
                          occupant
                            ? `Slot ${slotNum}: ${occupant.armsRef} (${isOut ? 'Borrowed' : 'Stored'})`
                            : `Slot ${slotNum}: Empty`
                        }
                        className={`h-2.5 rounded-full ${
                          isOut ? 'bg-rose-500' : occupant ? 'bg-[#0A5C1D]' : 'bg-slate-200'
                        }`}
                      />
                    );
                  })}
                </div>

                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
                  <span>{week.borrowedCount > 0 ? `${week.borrowedCount} Borrowed (Locked)` : 'All stored'}</span>
                  <span className="font-bold text-[#0A5C1D] group-hover:underline">Open →</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* LEVEL 3: INSIDE WEEK FOLDER — STRICTLY MAX 140 FILE SLOTS PER WEEK */}
      {activeMonthFolder && activeWeekFolder && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-heading text-2xl font-black uppercase tracking-wide text-slate-900">
                  {activeMonthFolder.monthYearLabel} · {activeWeekFolder.label}
                </h3>
                <span
                  className={`rounded-full px-3 py-0.5 text-xs font-bold ${
                    activeWeekFolder.isFull
                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {activeWeekFolder.count} / {activeMonthFolder.maxFilesPerWeek || 140} files
                </span>
                {activeMonthFolder.isArchived && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold uppercase text-blue-800">
                    <Lock className="h-3 w-3" />
                    Month BIN Archived
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                BIN: <strong>{activeMonthFolder.binLabel}</strong> · Ordered sequentially by Unique Code (strictly max {activeMonthFolder.maxFilesPerWeek || 140} slots per week)
              </p>
            </div>
          </div>

          {(activeWeekFolder.isFull || activeMonthFolder.isArchived) && (
            <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {activeMonthFolder.isArchived
                  ? `This Month Year BIN (${activeMonthFolder.monthYearLabel}) is Archived at ${activeMonthFolder.maxFilesPerMonth || 560} / ${activeMonthFolder.maxFilesPerMonth || 560} files and sealed against new insertions.`
                  : `${activeWeekFolder.label} has reached its hard limit of ${activeMonthFolder.maxFilesPerWeek || 140} / ${activeMonthFolder.maxFilesPerWeek || 140} files. Additional files are blocked from entering this week folder.`}
              </span>
            </div>
          )}

          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#0A5C1D]/5 text-slate-700 uppercase font-heading font-bold tracking-wider text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3.5">Slot</th>
                    <th className="px-4 py-3.5">Unique Code / ARMS Ref</th>
                    <th className="px-4 py-3.5">Transaction & Docs</th>
                    <th className="px-4 py-3.5">Record Date</th>
                    <th className="px-4 py-3.5">Custodian / Borrower</th>
                    <th className="px-4 py-3.5">Physical Status</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {weekSlots.map(({ slotNumber, file }) => {
                    if (!file) {
                      return (
                        <tr key={`empty-slot-${slotNumber}`} className="bg-slate-50/50 text-slate-400">
                          <td className="px-4 py-3 font-mono font-bold">
                            Slot {String(slotNumber).padStart(3, '0')}
                          </td>
                          <td colSpan={5} className="px-4 py-3 italic">
                            {activeMonthFolder.isArchived
                              ? 'Sealed (Month BIN Archived)'
                              : 'Empty Physical Slot — Available for Log Book / Archive assignment'}
                          </td>
                          <td className="px-4 py-3 text-right text-[11px]">—</td>
                        </tr>
                      );
                    }

                    const isPhysBorrowed = file.physicalStatus === 'Borrowed' || file.status === 'Borrowed';
                    const uniqueCode = file.archivedLogEntry?.uniqueCode || file.armsRef;

                    return (
                      <tr
                        key={file.id}
                        onClick={() => setSelectedRecordId(file.id)}
                        className={`cursor-pointer transition-colors ${
                          isPhysBorrowed ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'hover:bg-emerald-50/40'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono font-bold text-slate-700">
                          Slot {String(file.fileSequence || slotNumber).padStart(3, '0')}
                        </td>

                        <td className="px-4 py-3">
                          <span className="font-mono font-black text-sm text-[#0A5C1D] hover:underline">
                            {uniqueCode}
                          </span>
                          {file.archiveStatus === 'Archived' && (
                            <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold uppercase text-blue-800">
                              Archived Form
                            </span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{file.transactionType}</div>
                          <div className="text-[11px] text-slate-500">
                            {file.materialDoc || file.deliveryPo || file.materialNumber || '—'}
                          </div>
                        </td>

                        <td className="px-4 py-3 font-mono text-slate-600">{file.grDate || '—'}</td>

                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-800">{file.custodian}</div>
                          {isPhysBorrowed && (
                            <div className="mt-0.5 text-[11px] text-rose-700">
                              Out to: <strong>{file.physicalStaffName || file.borrowInfo?.borrowerName || 'Staff'}</strong>
                              {file.physicalBorrowedAt && ` · ${formatTimestamp(file.physicalBorrowedAt)}`}
                              {file.physicalBorrowNotes && (
                                <span className="block text-[10px] text-rose-600 truncate max-w-[220px]">
                                  Note: {file.physicalBorrowNotes}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-3">{renderStatusBadges(file)}</td>

                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5" onClick={e => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => setSelectedRecordId(file.id)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0A5C1D] hover:bg-slate-100 transition-colors"
                              title="View Record Details"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={e => handlePrintFile(e, file)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0A5C1D] hover:bg-slate-100 transition-colors"
                              title="Print Record / Authority to Receive"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                            {isPhysBorrowed ? (
                              <button
                                type="button"
                                onClick={e => handleQuickReturn(e, file)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#0A5C1D] px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white hover:bg-[#147426]"
                              >
                                <RotateCcw className="h-3 w-3" />
                                <span>Mark as Returned</span>
                              </button>
                            ) : file.status === 'Available' ? (
                              <button
                                type="button"
                                onClick={() => setBorrowModalRecord(file)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide text-white hover:bg-rose-800"
                              >
                                <Lock className="h-3 w-3" />
                                <span>Mark as Borrowed</span>
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {weekSlots.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-6 py-10 text-center text-slate-400">
                        <FileText className="w-8 h-8 mx-auto mb-2 opacity-40" />
                        <p className="font-medium text-slate-600">No matching files in this Week folder</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Pull Out Modal */}
      <PullOutModal
        isOpen={isPullOutOpen}
        preSelectedRef={preSelectedRef}
        onClose={() => setIsPullOutOpen(false)}
        onSuccess={info => {
          setIsPullOutOpen(false);
          setPendingApprovalInfo(info);
        }}
      />

      {/* Record Inspection Drawer */}
      <RecordDetailDrawer
        record={selectedRecord}
        onClose={() => setSelectedRecordId(null)}
        onOpenArchivedForm={entry => {
          setSelectedRecordId(null);
          setSelectedLogEntry(entry);
        }}
        onOpenPhysicalBorrow={record => {
          setBorrowModalRecord(record);
        }}
        onPrintRecord={record => {
          setPrintRecord(record);
        }}
        onRequestBorrow={file => {
          setPreSelectedRef(file.armsRef);
          setIsPullOutOpen(true);
        }}
      />

      {/* Physical Borrow Modal */}
      <PhysicalBorrowModal
        record={borrowModalRecord}
        onClose={() => setBorrowModalRecord(null)}
        onConfirm={async (id, staffName, notes, borrowedAt) => {
          await markPhysicalBorrowed(id, staffName, notes, borrowedAt);
        }}
      />

      {/* Record Sheet Print Modal */}
      <RecordPrintModal
        record={printRecord}
        onClose={() => setPrintRecord(null)}
      />

      {/* Authority to Receive Print / Archive Modal */}
      <LogEntryPrintModal
        entry={selectedLogEntry}
        onClose={() => setSelectedLogEntry(null)}
        onSaveArchive={archiveLogEntry}
      />

      {/* Requisition Pending Approval Popup */}
      {pendingApprovalInfo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 sm:p-7 border border-slate-100 text-center">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 mx-auto flex items-center justify-center mb-4 ring-8 ring-amber-50">
              <Clock className="w-8 h-8" />
            </div>

            <div className="text-[11px] font-bold uppercase tracking-widest text-amber-600 mb-1">
              {pendingApprovalInfo.series}
            </div>

            <h3 className="font-heading text-2xl font-bold uppercase tracking-wide text-slate-900 mb-2">
              Pending Approval
            </h3>

            <p className="text-xs text-slate-600 leading-relaxed mb-6">
              Your requisition for <span className="font-bold text-slate-900">{pendingApprovalInfo.ref}</span> has been logged under{' '}
              <span className="font-mono font-bold text-[#0A5C1D]">{pendingApprovalInfo.series}</span>. Check notifications for live status updates from Operations Management.
            </p>

            <div className="flex items-center space-x-3">
              <button
                onClick={() => setPendingApprovalInfo(null)}
                className="w-1/2 py-2.5 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setPendingApprovalInfo(null);
                  setActiveTab('notifications');
                }}
                className="w-1/2 py-2.5 rounded-lg bg-[#222222] hover:bg-black text-white text-xs font-bold uppercase tracking-wider transition-colors shadow-sm"
              >
                Go to Notifications
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
