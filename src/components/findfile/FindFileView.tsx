import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { FileRecord, LogEntry, RecordStatus } from '../../types';
import { PullOutModal } from './PullOutModal';
import { RecordDetailDrawer } from './RecordDetailDrawer';
import { PhysicalBorrowModal } from './PhysicalBorrowModal';
import { RecordPrintModal } from './RecordPrintModal';
import { LogEntryPrintModal } from '../logbook/LogEntryPrintModal';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import StatusBadge from '../common/StatusBadge';
import StatusFilterBar from '../common/StatusFilterBar';
import { RecordWorkflowStatus, RECORD_STATUSES, MISSING_BIN_MESSAGE, deriveWorkflowStatus } from '../../constants/recordStatus';
import { errorMessage } from '../../services/api';
import { getMonthWeekRange, MAX_FILES_PER_WEEK, getYearMonthWeek, parseUniqueCode, formatBinCodeRange } from '../common/utils';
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
  Archive,
  Home
} from 'lucide-react';

interface TrackFolder {
  trackType: 'Inbound' | 'Outbound';
  label: string;
  zone: string;
  shelfPrefix: string;
  icon: JSX.Element;
  color: string;
  bgColor: string;
  months: MonthFolder[];
}

interface MonthFolder {
  key: string;
  locationId: string;
  trackType: 'Inbound' | 'Outbound';
  year: number;
  month: number;
  monthYearLabel: string;
  binLabel: string;
  binCode: string;
  allFiles: FileRecord[];
  matchedFiles: FileRecord[];
  isArchived: boolean;
  borrowedCount: number;
  maxFilesPerWeek: number;
  maxFilesPerMonth: number;
  weeks: WeekFolder[];
}

interface WeekFolder {
  week: number;
  label: string;
  allFiles: FileRecord[];
  matchedFiles: FileRecord[];
  count: number;
  isFull: boolean;
  borrowedCount: number;
}

interface SlotItem {
  slotNumber: number;
  file: FileRecord | null;
}

const formatMonthYear = (year: number, month: number) =>
  new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });

const formatBinCode = (trackType: 'Inbound' | 'Outbound', year: number, month: number, week: number) => {
  const prefix = trackType === 'Outbound' ? 'OUT' : 'INB';
  const yearStr = String(year).slice(-2);
  const monthStr = String(month).padStart(2, '0');
  const weekStr = String(week).padStart(2, '0');
  return `${prefix}${yearStr}${monthStr}W${weekStr}`;
};

const formatTimestamp = (value?: string) => {
  if (!value) return '';
  const normalized = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

/**
 * Stored archive_week is month-relative (1..4) for current records, but some
 * legacy rows already hold a continuous week (1..52). Detect by range: values
 * within the month's week count are month-relative, anything larger is
 * continuous and only needs clamping.
 */
const storedWeekToContinuous = (stored: number, year: number, month: number): number => {
  const { startWeek, endWeek, weeksInMonth } = getMonthWeekRange(year, month);
  if (stored >= 1 && stored <= weeksInMonth) return startWeek + stored - 1;
  return Math.min(endWeek, Math.max(startWeek, stored));
};

interface FileBinPlacement {
  isArchived: boolean;
  track: 'Inbound' | 'Outbound';
  year: number;
  month: number;
  week: number;
  monthBinCode: string;
  weekBinCode: string;
}

/** Parses a month-range BIN (INB2612W49-W52) or week BIN (INB2612W50). */
const parseBinCode = (value?: string | null) => {
  if (!value) return null;
  const text = value.trim().toUpperCase();
  const range = /^(INB|OUT)(\d{2})(\d{2})W(\d{2})-W(\d{2})$/.exec(text);
  if (range) {
    return {
      trackPrefix: range[1] as 'INB' | 'OUT',
      year: 2000 + Number(range[2]),
      month: Number(range[3]),
      startWeek: Number(range[4]),
      endWeek: Number(range[5]),
    };
  }
  const single = /^(INB|OUT)(\d{2})(\d{2})W(\d{2})$/.exec(text);
  if (single) {
    return {
      trackPrefix: single[1] as 'INB' | 'OUT',
      year: 2000 + Number(single[2]),
      month: Number(single[3]),
      startWeek: Number(single[4]),
      endWeek: Number(single[4]),
    };
  }
  return null;
};

/**
 * THE single source of truth for where an archived file physically lives.
 * Track cards, Month BIN cards, Week sub-folder cards, the inside-folder file
 * list, and the search table all match through this helper so they can never
 * disagree:
 * - only archived files count (recordStatus === 'archived' or archiveStatus === 'Archived')
 * - track from transactionType, then location zone, then BIN folder/code prefix
 * - year/month/week from the BIN location folder/code first (INB2612W49-W52 /
 *   INB2612W50), then the unique code (YYWWSSSSS or 8-digit YYMMWWSS), then
 *   archiveYear/archiveMonth/archiveWeek, then the created date
 */
const resolveBinRouting = (file: FileRecord): FileBinPlacement => {
  const isArchived = file.recordStatus === 'archived' || file.archiveStatus === 'Archived';

  const folderBin = parseBinCode(file.location?.folder) || parseBinCode(file.location?.code);
  const track: 'Inbound' | 'Outbound' =
    file.transactionType === 'Outbound'
      ? 'Outbound'
      : file.transactionType === 'Inbound'
      ? 'Inbound'
      : file.location?.zone === 'Zone B'
      ? 'Outbound'
      : file.location?.zone === 'Zone A'
      ? 'Inbound'
      : folderBin?.trackPrefix === 'OUT'
      ? 'Outbound'
      : folderBin?.trackPrefix === 'INB'
      ? 'Inbound'
      : file.location?.trackType === 'Outbound'
      ? 'Outbound'
      : 'Inbound';

  const parsedCode = parseUniqueCode(file.archivedLogEntry?.uniqueCode || file.armsRef);

  let year: number;
  let month: number;
  let week = 0; // 0 = not yet resolved from the primary source

  if (folderBin) {
    year = folderBin.year;
    month = folderBin.month;
    if (folderBin.startWeek === folderBin.endWeek) week = folderBin.startWeek;
  } else if (parsedCode) {
    year = parsedCode.year;
    month = parsedCode.month ?? getYearMonthWeek(parsedCode.week, parsedCode.year).month;
    week = parsedCode.week;
  } else if (file.archiveYear != null && file.archiveMonth != null) {
    year = file.archiveYear;
    month = file.archiveMonth;
  } else {
    const created = new Date(file.createdAt);
    year = created.getFullYear();
    month = created.getMonth() + 1;
  }

  // The month BIN folder only pins year+month; recover the week from the
  // unique code first, then the stored (month-relative) archive_week.
  if (week === 0) {
    week = parsedCode
      ? parsedCode.week
      : storedWeekToContinuous(file.archiveWeek || 1, year, month);
  }

  return {
    isArchived,
    track,
    year,
    month,
    week,
    monthBinCode: formatBinCodeRange(track, year, month),
    weekBinCode: formatBinCode(track, year, month, week),
  };
};

/**
 * Strict Archived-only placement for every BIN display (Track cards, Month BIN
 * cards, Week sub-folder cards, slot rows, and the search table). A file only
 * lives inside a Track / Month BIN / Week BIN / Slot when it is explicitly
 * Archived (recordStatus 'archived' or archiveStatus 'Archived', never
 * pending_posting / pending_archive / borrowed) AND has an assigned physical
 * location. Pending files never get a BIN placement inferred from their
 * uniqueCode, even when the code maps to a valid week.
 */
const resolveFileBinPlacement = (file: FileRecord): FileBinPlacement | null => {
  const isArchived = file.recordStatus === 'archived' || file.archiveStatus === 'Archived';
  if (!isArchived || file.recordStatus === 'borrowed' || !file.location?.id) return null;
  return resolveBinRouting(file);
};

const sortByUniqueCode = (a: FileRecord, b: FileRecord) => {
  const codeA = a.archivedLogEntry?.uniqueCode || a.armsRef || '';
  const codeB = b.archivedLogEntry?.uniqueCode || b.armsRef || '';
  const isCodeA = /^\d{9}$/.test(codeA); // Support 9-digit codes (YYWWSSSSS)
  const isCodeB = /^\d{9}$/.test(codeB);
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
    setRecordStatus,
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
  // Record-status lifecycle filter (pending_posting -> pending_archive -> archived ⇄ borrowed)
  const [workflowFilter, setWorkflowFilter] = useState<RecordWorkflowStatus | 'all'>('all');
  const [busyArchiveIds, setBusyArchiveIds] = useState<Record<string, boolean>>({});
  const [bulkArchiving, setBulkArchiving] = useState(false);

  /** Derived workflow status for a file (explicit record_status first, legacy fallback). */
  const workflowStatusOf = (file: FileRecord): RecordWorkflowStatus | null =>
    deriveWorkflowStatus({
      recordStatus: file.recordStatus,
      status: file.status,
      archiveStatus: file.archiveStatus,
      physicalStatus: file.physicalStatus,
    });

  // 4-Level Hierarchical Navigation State
  const [selectedTrack, setSelectedTrack] = useState<'Inbound' | 'Outbound' | null>(null);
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
    workflowFilter !== 'all' ||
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

      // Lifecycle (record_status) filter — additive to the legacy physical filter.
      const matchWorkflow = workflowFilter === 'all' || workflowStatusOf(item) === workflowFilter;

      const matchBin = !filterBin || item.location.id === filterBin;
      const matchRetention = filterRetention === 'ALL' || item.retentionStatus === filterRetention;

      const dateValue = item.grDate.includes('/') ? item.grDate.split('/').reverse().join('-') : item.grDate;
      const matchDate = (!fromDate || dateValue >= fromDate) && (!toDate || dateValue <= toDate);

      return matchSearch && matchType && matchStatus && matchWorkflow && matchBin && matchRetention && matchDate;
    });
  }, [files, appliedSearch, filterType, filterStatus, filterBin, filterRetention, fromDate, toDate, workflowFilter]);

  // Lifecycle pill counts over every file (independent of the other filters).
  const workflowCounts = useMemo(() => {
    const counts: Partial<Record<RecordWorkflowStatus, number>> = {};
    for (const file of files) {
      const status = workflowStatusOf(file);
      if (status) counts[status] = (counts[status] || 0) + 1;
    }
    return counts;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  // Posted files awaiting physical filing — the PENDING FOR ARCHIVE queue.
  const pendingArchiveFiles = useMemo(
    () => files.filter((file) => workflowStatusOf(file) === 'pending_archive'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [files]
  );

  // Build Level 1: Track Folders (Inbound/Outbound)
  const trackFolders = useMemo<TrackFolder[]>(() => {
    // Years with archive activity, oldest first. December 2026 (W49-W52) must
    // always appear BEFORE the 2027 folders so 2026 codes (2650xxxxx-2652xxxxx)
    // are never misrouted into 2027 BINs.
    const activeYears = new Set<number>([2026, 2027]);
    for (const file of files) {
      const year = file.archiveYear ?? (file.archivedLogEntry?.uniqueCode || file.armsRef ? parseUniqueCode(file.archivedLogEntry?.uniqueCode || file.armsRef)?.year : null);
      if (year) activeYears.add(year);
    }
    const years = Array.from(activeYears).sort((a, b) => a - b);

    const inboundTrack: TrackFolder = {
      trackType: 'Inbound',
      label: 'Inbound Track',
      zone: 'Zone A',
      shelfPrefix: 'Inbound Shelf',
      icon: <FolderOpen className="h-7 w-7" />,
      color: '#0A5C1D',
      bgColor: 'bg-[#0A5C1D]/10',
      months: []
    };

    const outboundTrack: TrackFolder = {
      trackType: 'Outbound',
      label: 'Outbound Track',
      zone: 'Zone B',
      shelfPrefix: 'Outbound Shelf',
      icon: <FolderOpen className="h-7 w-7" />,
      color: '#1E3A8A',
      bgColor: 'bg-blue-100/30',
      months: []
    };

    for (const year of years) {
      const months = Array.from({ length: 12 }, (_, i) => i + 1);
      for (const month of months) {
      const monthStr = String(month).padStart(2, '0');

      // Inbound months
      const inboundLocation = storageLocations.find(l =>
        l.track_type === 'Inbound' && l.shelf === `Inbound Shelf ${monthStr}` && l.folder === formatBinCodeRange('Inbound', year, month)
      );
      const inboundPlacement = { track: 'Inbound', year, month };
      const inboundBinCode = formatBinCodeRange('Inbound', year, month);
      const inboundFiles = files.filter(f => {
        const p = resolveFileBinPlacement(f);
        return p && p.track === 'Inbound' && p.year === year && p.month === month;
      });
      const inboundMatchedFiles = filteredFiles.filter(f => {
        const p = resolveFileBinPlacement(f);
        return p && p.track === 'Inbound' && p.year === year && p.month === month;
      });
      const inboundAllFiles = inboundFiles;
      const inboundBorrowedCount = inboundAllFiles.filter(f => f.physicalStatus === 'Borrowed' || f.status === 'Borrowed').length;

      // Build weeks for this month (continuous calendar weeks W01-W52)
      const { startWeek, endWeek, weeksInMonth: weeksCount } = getMonthWeekRange(year, month);
      const weeksInMonthArr = Array.from({ length: endWeek - startWeek + 1 }, (_, i) => startWeek + i);
      // Convert stored month-relative archive_week (1..4) to continuous week for display grouping
      const inboundWeeks = weeksInMonthArr.map(week => {
        const weekAll = inboundAllFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === week;
        }).sort(sortByUniqueCode);
        const weekMatched = inboundMatchedFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === week;
        }).sort(sortByUniqueCode);
        const borrowedInWeek = weekAll.filter(f => f.physicalStatus === 'Borrowed' || f.status === 'Borrowed').length;
        const binCode = formatBinCode('Inbound', year, month, week);
        return {
          week,
          label: binCode,
          allFiles: weekAll,
          matchedFiles: weekMatched,
          count: weekAll.length,
          isFull: weekAll.length >= MAX_FILES_PER_WEEK,
          borrowedCount: borrowedInWeek,
        };
      });

      const inboundMaxFilesPerMonth = weeksCount * MAX_FILES_PER_WEEK;
      const inboundIsArchived = inboundAllFiles.length >= inboundMaxFilesPerMonth || weeksInMonthArr.every(w =>
        inboundAllFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === w;
        }).length >= MAX_FILES_PER_WEEK
      );

      inboundTrack.months.push({
        key: `Inbound:${year}:${month}`,
        locationId: inboundLocation?.id || '',
        trackType: 'Inbound',
        year,
        month,
        monthYearLabel: formatMonthYear(year, month),
        binLabel: `Zone A / Inbound Shelf ${monthStr} / W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`,
        binCode: formatBinCodeRange('Inbound', year, month),
        allFiles: inboundAllFiles,
        matchedFiles: inboundMatchedFiles,
        isArchived: inboundIsArchived,
        borrowedCount: inboundBorrowedCount,
        maxFilesPerWeek: MAX_FILES_PER_WEEK,
        maxFilesPerMonth: inboundMaxFilesPerMonth,
        weeks: inboundWeeks
      });

      // Outbound months
      const outboundLocation = storageLocations.find(l =>
        l.track_type === 'Outbound' && l.shelf === `Outbound Shelf ${monthStr}` && l.folder === formatBinCodeRange('Outbound', year, month)
      );
      const outboundPlacement = { track: 'Outbound', year, month };
      const outboundBinCode = formatBinCodeRange('Outbound', year, month);
      const outboundFiles = files.filter(f => {
        const p = resolveFileBinPlacement(f);
        return p && p.track === 'Outbound' && p.year === year && p.month === month;
      });
      const outboundMatchedFiles = filteredFiles.filter(f => {
        const p = resolveFileBinPlacement(f);
        return p && p.track === 'Outbound' && p.year === year && p.month === month;
      });
      const outboundAllFiles = outboundFiles;
      const outboundBorrowedCount = outboundAllFiles.filter(f => f.physicalStatus === 'Borrowed' || f.status === 'Borrowed').length;

      // Build weeks for this month (continuous calendar weeks W01-W52)
      const outStartEnd = getMonthWeekRange(year, month);
      const outWeeksInMonth = Array.from({ length: outStartEnd.endWeek - outStartEnd.startWeek + 1 }, (_, i) => outStartEnd.startWeek + i);
      const outboundWeeks = outWeeksInMonth.map(week => {
        const weekAll = outboundAllFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === week;
        }).sort(sortByUniqueCode);
        const weekMatched = outboundMatchedFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === week;
        }).sort(sortByUniqueCode);
        const borrowedInWeek = weekAll.filter(f => f.physicalStatus === 'Borrowed' || f.status === 'Borrowed').length;
        const binCode = formatBinCode('Outbound', year, month, week);
        return {
          week,
          label: binCode,
          allFiles: weekAll,
          matchedFiles: weekMatched,
          count: weekAll.length,
          isFull: weekAll.length >= MAX_FILES_PER_WEEK,
          borrowedCount: borrowedInWeek,
        };
      });

      const outboundMaxFilesPerMonth = outWeeksInMonth.length * MAX_FILES_PER_WEEK;
      const outboundIsArchived = outboundAllFiles.length >= outboundMaxFilesPerMonth || outWeeksInMonth.every(w =>
        outboundAllFiles.filter(f => {
          const p = resolveFileBinPlacement(f);
          return p && p.week === w;
        }).length >= MAX_FILES_PER_WEEK
      );

      outboundTrack.months.push({
        key: `Outbound:${year}:${month}`,
        locationId: outboundLocation?.id || '',
        trackType: 'Outbound',
        year,
        month,
        monthYearLabel: formatMonthYear(year, month),
        binLabel: `Zone B / Outbound Shelf ${monthStr} / W${String(outStartEnd.startWeek).padStart(2, '0')}-W${String(outStartEnd.endWeek).padStart(2, '0')}`,
        binCode: formatBinCodeRange('Outbound', year, month),
        allFiles: outboundAllFiles,
        matchedFiles: outboundMatchedFiles,
        isArchived: outboundIsArchived,
        borrowedCount: outboundBorrowedCount,
        maxFilesPerWeek: MAX_FILES_PER_WEEK,
        maxFilesPerMonth: outboundMaxFilesPerMonth,
        weeks: outboundWeeks
      });
      }
    }

    // Sort months: ascending year then month (2026 Dec -> 2027 Jan -> ...)
    inboundTrack.months.sort((a, b) => a.year - b.year || a.month - b.month);
    outboundTrack.months.sort((a, b) => a.year - b.year || a.month - b.month);

    return [inboundTrack, outboundTrack];
  }, [files, filteredFiles, storageLocations, filterBin, filterTrackType]);

  // Selected track folder
  const activeTrackFolder = useMemo(
    () => (selectedTrack ? trackFolders.find(t => t.trackType === selectedTrack) || null : null),
    [trackFolders, selectedTrack]
  );

  // Selected month folder
  const activeMonthFolder = useMemo(
    () => (selectedMonthKey ? activeTrackFolder?.months.find(m => m.key === selectedMonthKey) || null : null),
    [activeTrackFolder, selectedMonthKey]
  );

  // Selected week folder
  const activeWeekFolder = useMemo(
    () => (selectedWeek ? activeMonthFolder?.weeks.find(w => w.week === selectedWeek) || null : null),
    [activeMonthFolder, selectedWeek]
  );

  // Build slots for active week (140 slots)
  const weekSlots = useMemo(() => {
    if (!activeWeekFolder) return [];
    const maxFilesPerWeek = activeMonthFolder?.maxFilesPerWeek || 140;
    const sourceFiles = hasActiveFilter ? activeWeekFolder.matchedFiles : activeWeekFolder.allFiles;
    const orderedFiles = [...sourceFiles].sort(sortByUniqueCode);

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
    const placement = resolveFileBinPlacement(file);
    if (!placement) return;
    setSelectedTrack(placement.track);
    setSelectedMonthKey(`${placement.track}:${placement.year}:${placement.month}`);
    setSelectedWeek(placement.week);
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setAppliedSearch('');
    setFilterType('ALL');
    setFilterStatus('ALL');
    setFilterBin('');
    setFilterTrackType('ALL');
    setFilterRetention('ALL');
    setWorkflowFilter('all');
    setFromDate('');
    setToDate('');
  };

  // ---------------------------------------------------------------------
  // Pending-for-archive actions (workflow: pending_archive -> archived)
  // ---------------------------------------------------------------------
  /**
   * Gets the BIN code (month-range) for a file's archive placement.
   * Delegates to resolveFileBinPlacement for consistent logic.
   */
  const resolvedBinCode = (file: FileRecord): string | null => {
    const p = resolveBinRouting(file);
    return p?.monthBinCode ?? null;
  };

  /** Zone/shelf/folder location matching the auto-resolved BIN code, or null. */
  const resolvedBinLocation = (file: FileRecord) => {
    const p = resolveBinRouting(file);
    if (!p) return null;
    return storageLocations.find((l) => l.track_type === p.track && l.folder === p.monthBinCode) || null;
  };

  /** Kept for the row's saved location id (already-filed files); null when unfiled. */
  const resolvedBinId = (file: FileRecord): string | null => resolvedBinLocation(file)?.id ?? file.location?.id ?? null;

  /** zone-shelf-folder label for a queued file's auto-designated BIN, or the folder code itself. */
  const resolvedBinLabel = (file: FileRecord): string | null => {
    const code = resolvedBinCode(file);
    if (!code) return null;
    const location = resolvedBinLocation(file);
    return location ? `${location.zone}-${location.shelf}-${location.folder}` : code;
  };

  const archivePendingFile = async (file: FileRecord) => {
    setBusyArchiveIds((prev) => ({ ...prev, [file.id]: true }));
    try {
      await setRecordStatus(file.id, 'archived', resolvedBinId(file) ?? null);
    } catch (error) {
      showToast(errorMessage(error) || MISSING_BIN_MESSAGE);
    } finally {
      setBusyArchiveIds((prev) => ({ ...prev, [file.id]: false }));
    }
  };

  /** Archives every queued file in one pass; the backend auto-routes each one. */
  const archiveAllPending = async () => {
    if (pendingArchiveFiles.length === 0) {
      showToast('No files are queued for archive');
      return;
    }
    setBulkArchiving(true);
    let archived = 0;
    const failures: string[] = [];
    for (const file of pendingArchiveFiles) {
      try {
        await setRecordStatus(file.id, 'archived', resolvedBinId(file) ?? null);
        archived += 1;
      } catch (error) {
        failures.push(`${file.armsRef}: ${errorMessage(error) || 'failed'}`);
      }
    }
    setBulkArchiving(false);
    showToast(
      failures.length > 0
        ? `Archived ${archived} of ${pendingArchiveFiles.length}. ${failures.slice(0, 3).join(' | ')}`
        : `Archived ${archived} file${archived === 1 ? '' : 's'} into their designated BINs`
    );
  };

  const renderStatusBadges = (file: FileRecord) => {
    const isPhysBorrowed = file.physicalStatus === 'Borrowed' || file.status === 'Borrowed';
    const isArchived = file.archiveStatus === 'Archived';
    const workflow = workflowStatusOf(file);
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Lifecycle badge (pending_posting / pending_archive / archived / borrowed)
            replaces the legacy hardcoded pill chain — same visual language. */}
        {workflow ? (
          <StatusBadge status={workflow} dot={false} className="!text-[10px] !font-bold uppercase" />
        ) : isArchived ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
            <CheckCircle2 className="h-2.5 w-2.5" />
            Archived
          </span>
        ) : null}
        {isPhysBorrowed && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
            Slot Locked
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

  // Render methods for each level
  const renderTrackLevel = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {trackFolders.map(track => {
          const totalFiles = track.months.reduce((sum, m) => sum + m.allFiles.length, 0);
          const totalCapacity = track.months.reduce((sum, m) => sum + m.maxFilesPerMonth, 0);
          const totalBorrowed = track.months.reduce((sum, m) => sum + m.borrowedCount, 0);
          const pct = totalCapacity > 0 ? Math.round((totalFiles / totalCapacity) * 100) : 0;
          const activeBinsSummary = track.months
            .filter(m => m.allFiles.length > 0)
            .map(m => {
              const weekCounts = (m.weeks || [])
                .map(w => ({ week: w.week, count: w.count }))
                .filter(w => w.count > 0);
              const perWeek = weekCounts.length > 0
                ? ` (${weekCounts.map(w => `W${String(w.week).padStart(2, '0')}: ${w.count}`).join(', ')})`
                : ` (${m.allFiles.length})`;
              return `${m.monthYearLabel}${perWeek}`;
            })
            .join(', ');
          
          return (
            <button
              key={track.trackType}
              type="button"
              onClick={() => {
                setSelectedTrack(track.trackType);
                setSelectedMonthKey(null);
                setSelectedWeek(null);
              }}
              className="group text-left rounded-2xl border p-6 shadow-sm transition-all hover:shadow-xl min-h-[280px] flex flex-col"
              style={{ borderColor: track.color + '40', backgroundColor: track.color + '10' }}
            >
              <div className="flex items-start justify-between gap-3 mb-4">
                <div
                  className="flex h-14 w-14 items-center justify-center rounded-xl"
                  style={{ backgroundColor: track.color + '20', color: track.color }}
                >
                  {track.icon}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="rounded-full px-3 py-1 text-sm font-bold" style={{ backgroundColor: track.color + '20', color: track.color }}>
                    {totalFiles.toLocaleString()} / {totalCapacity.toLocaleString()} files
                  </span>
                  {totalBorrowed > 0 && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                      {totalBorrowed} Borrowed
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1">
                <h3 className="font-heading text-xl font-black uppercase tracking-wide text-slate-900 group-hover:underline" style={{ color: track.color }}>
                  {track.label}
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  {track.zone} · {track.shelfPrefix} 01-12 · 52 Weekly BINs · 7,280 capacity
                </p>
                {activeBinsSummary && (
                  <p className="mt-1.5 text-[11px] font-semibold" style={{ color: track.color }}>
                    Active BINs: {activeBinsSummary}
                  </p>
                )}
              </div>

              <div className="mt-4 space-y-2">
                <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: track.color }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>12 Months × 52 Continuous Weeks × 140 slots = 7,280 capacity</span>
                  <span className="font-bold" style={{ color: track.color }}>Open →</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Direct Search Results Across All Folders */}
      {hasActiveFilter && filteredFiles.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
            <div>
              <h3 className="font-heading text-sm font-bold uppercase tracking-wider text-slate-900">
                Matching Files Across All Tracks ({filteredFiles.length})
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
                  <th className="px-4 py-3">Track</th>
                  <th className="px-4 py-3">Unique Code / ARMS Ref</th>
                  <th className="px-4 py-3">Month → Week → Slot</th>
                  <th className="px-4 py-3">Transaction & Doc</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredFiles.map(file => {
                  const placement = resolveFileBinPlacement(file);
                  const yr = placement?.year ?? 2026;
                  const mo = placement?.month ?? 1;
                  const wk = placement?.week ?? 1;
                  const trackColor = placement?.track === 'Outbound' ? '#1E3A8A' : '#0A5C1D';
                  const trackLabel = placement?.track === 'Outbound' ? 'OUT' : 'INB';
                  const isPhysBorrowed = file.physicalStatus === 'Borrowed' || file.status === 'Borrowed';
                  return (
                    <tr
                      key={file.id}
                      onClick={() => jumpToFileFolder(file)}
                      className="hover:bg-emerald-50/40 cursor-pointer"
                    >
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold" style={{ backgroundColor: trackColor + '15', color: trackColor }}>
                          {trackLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono font-black text-sm" style={{ color: trackColor }}>
                        {file.armsRef}
                        {file.monthBinStatus === 'Archived' && (
                          <span className="ml-2 rounded-full bg-blue-100 px-2 py-0.5 font-sans text-[10px] font-bold uppercase text-blue-800">
                            Archived
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">
                          {placement ? formatBinCode(placement.track, yr, mo, wk) : formatMonthYear(yr, mo)} → Slot {String(file.fileSequence || 1).padStart(3, '0')}
                        </div>
                        <div className="mt-1">
                          {file.archiveStatus === 'Archived' && resolvedBinLabel(file) ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-800 ring-1 ring-blue-200"
                              title="Physical BIN location and slot of the archived file"
                            >
                              {resolvedBinLabel(file)} · Slot #{String(file.fileSequence || 1).padStart(3, '0')}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              {file.location.zone ? `${file.location.zone} / ${file.location.shelf} / ${file.location.folder}` : file.location.code || 'Unassigned'}
                            </span>
                          )}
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
  );

  const renderMonthLevel = () => {
    if (!activeTrackFolder) return null;
    
    const monthsToShow = hasActiveFilter 
      ? activeTrackFolder.months.filter(m => m.matchedFiles.length > 0)
      : activeTrackFolder.months;

    return (
      <div className="space-y-6">
        <div
          className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            activeTrackFolder.trackType === 'Inbound'
              ? 'border-emerald-200 bg-emerald-50/60'
              : 'border-blue-200 bg-blue-50/60'
          }`}
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-sm font-bold" style={{ 
                backgroundColor: activeTrackFolder.color + '20', 
                color: activeTrackFolder.color 
              }}>
                {activeTrackFolder.trackType === 'Outbound' ? 'OUT' : 'INB'} Track
              </span>
              <h3 className="font-heading text-2xl font-black uppercase tracking-wide" style={{ color: activeTrackFolder.color }}>
                {activeTrackFolder.label} — {activeTrackFolder.months.length} Month Folders
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              BIN Location: <strong>{activeTrackFolder.zone} / {activeTrackFolder.shelfPrefix} 01-12</strong> — Select a Month folder to inspect its 4 Week sub-folders.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {monthsToShow.length > 0 ? (
            monthsToShow.map(folder => {
              const count = folder.allFiles.length;
              const maxFiles = folder.maxFilesPerMonth || 560;
              const pct = Math.min(100, Math.round((count / maxFiles) * 100));
              const isCurrentTrack = activeTrackFolder.trackType === folder.trackType;
              const trackColor = isCurrentTrack ? activeTrackFolder.color : (folder.trackType === 'Outbound' ? '#1E3A8A' : '#0A5C1D');
              const weekFilesSummary = (folder.weeks || [])
                .map(w => ({ week: w.week, count: w.count }))
                .filter(w => w.count > 0)
                .map(w => `W${String(w.week).padStart(2, '0')} (${w.count})`)
                .join(', ');
              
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
                    <h3 className="font-heading text-xl font-black uppercase tracking-wide text-slate-900 group-hover:underline" style={{ color: trackColor }}>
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
                    {weekFilesSummary && (
                      <p className="mt-1.5 text-[11px] font-semibold" style={{ color: trackColor }}>
                        Files in: {weekFilesSummary}
                      </p>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>{folder.binCode} · {folder.weeks?.length || 4} Weeks · Max {folder.maxFilesPerWeek} / week</span>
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
              <p className="font-semibold text-slate-600">No Month folders match your filter criteria</p>
              <p className="mt-1 text-xs">Reset filters or adjust search to find matching Month BINs.</p>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderWeekLevel = () => {
    if (!activeMonthFolder) return null;

    return (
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
                ? ` — All ${activeMonthFolder.weeks?.length || 4} weeks are full (${activeMonthFolder.maxFilesPerMonth || 560}/${activeMonthFolder.maxFilesPerMonth || 560}). Sealed against new insertions; all records remain viewable, searchable, and printable.`
                : ` — Select a Week sub-folder to inspect its ${activeMonthFolder.maxFilesPerWeek || 140} physical file slots.`}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {activeMonthFolder.weeks.map(week => (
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
                      week.isFull ? 'bg-rose-600 text-white' : week.count > 0 ? 'bg-[#0A5C1D] text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {week.count} / {activeMonthFolder.maxFilesPerWeek || 140} files
                  </span>
                  {week.isFull && (
                    <span className="text-[10px] font-bold uppercase text-rose-700">
                      Max Capacity
                    </span>
                  )}
                  {!week.isFull && week.count > 0 && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                      {week.count} file{week.count === 1 ? '' : 's'} stored
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <h4 className="font-heading text-xl font-black uppercase tracking-wide text-slate-900 group-hover:underline">
                  {week.label}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  {week.count} of {activeMonthFolder.maxFilesPerWeek || 140} slots occupied
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all ${
                      week.isFull ? 'bg-rose-500' : week.count > 0 ? 'bg-[#0A5C1D]' : ''
                    }`}
                    style={{ width: `${Math.min(100, Math.round((week.count / (activeMonthFolder.maxFilesPerWeek || 140)) * 100))}%` }}
                  />
                </div>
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
    );
  };

  const renderSlotLevel = () => {
    if (!activeMonthFolder || !activeWeekFolder) return null;

    return (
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
            Navigate Track → Month → Week → 140 Slots, manage physical borrow locks, and print archived forms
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
              {trackFolders.reduce((sum, t) => sum + t.months.length, 0)} Month BINs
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
                placeholder="Search Unique Code (YYWWSSSSS), ARMS Ref, BIN, PO, or Borrower"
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
              setSelectedTrack(null);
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
            <option value="Posted">Posted Only</option>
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

          <StatusFilterBar
            statuses={['pending_posting', 'pending_archive', 'archived', 'borrowed'] as RecordWorkflowStatus[]}
            counts={workflowCounts}
            selected={workflowFilter}
            onChange={setWorkflowFilter}
            className="rounded-lg border border-slate-300 bg-white"
          />
        </div>
      </div>

      {/* Hierarchical Breadcrumb Bar - 4 Level Navigation */}
      <div className="bg-white rounded-xl px-4 py-3 shadow-sm border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="BIN File Manager Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          {/* Level 0: Root */}
          <button
            type="button"
            onClick={() => {
              setSelectedTrack(null);
              setSelectedMonthKey(null);
              setSelectedWeek(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
              !selectedTrack ? 'bg-[#0A5C1D] text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Home className="h-3.5 w-3.5" />
            <span>Root · All Tracks</span>
          </button>

          {/* Level 1: Track */}
          {selectedTrack && (
            <>
              <ChevronRight className="h-4 w-4 text-slate-400" />
              <button
                type="button"
                onClick={() => {
                  setSelectedMonthKey(null);
                  setSelectedWeek(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                  !selectedMonthKey ? 'bg-[#0A5C1D] text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
                style={{ borderColor: activeTrackFolder?.color }}
              >
                <FolderOpen className="h-3.5 w-3.5" style={{ color: activeTrackFolder?.color }} />
                <span style={{ color: activeTrackFolder?.color }}>{activeTrackFolder?.label}</span>
              </button>
            </>
          )}

          {/* Level 2: Month */}
          {selectedMonthKey && activeMonthFolder && (
            <>
              <ChevronRight className="h-4 w-4 text-slate-400" />
              <button
                type="button"
                onClick={() => setSelectedWeek(null)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 transition-colors ${
                  !selectedWeek ? 'bg-[#0A5C1D] text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {activeMonthFolder.isArchived ? <FolderArchive className="h-3.5 w-3.5" /> : <FolderOpen className="h-3.5 w-3.5" />}
                <span>{activeMonthFolder.monthYearLabel}</span>
                <span className="opacity-80">({activeMonthFolder.binLabel})</span>
              </button>
            </>
          )}

          {/* Level 3: Week */}
          {selectedWeek && activeWeekFolder && (
            <>
              <ChevronRight className="h-4 w-4 text-slate-400" />
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C1D] px-2.5 py-1.5 text-white">
                <FolderOpen className="h-3.5 w-3.5" />
                <span>{activeWeekFolder.label}</span>
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">
                  {activeWeekFolder.count} / 140 slots
                </span>
              </span>
            </>
          )}
        </nav>

        {(selectedTrack || selectedMonthKey || selectedWeek) && (
          <button
            type="button"
            onClick={() => {
              if (selectedWeek) {
                setSelectedWeek(null);
              } else if (selectedMonthKey) {
                setSelectedMonthKey(null);
              } else {
                setSelectedTrack(null);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>
              {selectedWeek ? `Back to ${activeMonthFolder?.monthYearLabel}` : 
               selectedMonthKey ? `Back to ${activeTrackFolder?.label}` : 
               'Back to All Tracks'}
            </span>
          </button>
        )}
      </div>

      {/* Render Current Level */}
      {!selectedTrack ? renderTrackLevel() : 
       !selectedMonthKey ? renderMonthLevel() : 
       !selectedWeek ? renderWeekLevel() : 
       renderSlotLevel()}

      {/* Pending for Archive Queue - files posted and awaiting physical filing */}
      {pendingArchiveFiles.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50 px-5 py-3.5">
            <div className="flex items-center justify-between">
              <h3 className="font-heading text-xs font-bold uppercase tracking-wider text-slate-900">
                Pending for Archive ({pendingArchiveFiles.length})
              </h3>
              <button
                onClick={archiveAllPending}
                disabled={bulkArchiving}
                title="Archive all queued files into their system-designated BINs"
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 transition-colors"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>{bulkArchiving ? 'Archiving…' : 'Archive All with BIN'}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Posted forms awaiting physical assignment to a storage BIN.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase font-heading font-bold text-[11px] border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Unique Code</th>
                  <th className="px-4 py-3 text-left">Material / Doc</th>
                  <th className="px-4 py-3 text-left">Posted</th>
                  <th className="px-4 py-3 text-left">Designated BIN</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingArchiveFiles.map((file) => {
                  const busy = Boolean(busyArchiveIds[file.id]) || bulkArchiving;
                  const binLabel = resolvedBinLabel(file);
                  return (
                    <tr key={file.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2.5 font-mono text-sm text-slate-700">{file.armsRef}</td>
                      <td className="px-4 py-2.5 text-sm text-slate-900 max-w-[220px] truncate">
                        {file.materialDescription || file.materialNumber || file.materialDoc || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-sm text-slate-500">
                        {file.createdAt?.slice(0, 10) || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-sm">
                        {binLabel ? (
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-mono text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"
                            title="System-assigned target BIN (from the 9-digit unique code)"
                          >
                            <Archive className="h-3 w-3" />
                            Auto BIN: {binLabel}
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                            Unresolvable code — cannot auto-route
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setSelectedRecordId(file.id)}
                            title="View file details"
                            className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:text-[#0A5C1D] hover:bg-slate-50 transition-colors"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => archivePendingFile(file)}
                            disabled={busy}
                            title="Archive with BIN — the system routes the file into its designated BIN"
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            {busy ? 'Archiving…' : 'Archive with BIN'}
                          </button>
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

      <PullOutModal
          isOpen={isPullOutOpen}
          onClose={() => setIsPullOutOpen(false)}
          preSelectedRef={preSelectedRef}
          onSuccess={info => {
            setIsPullOutOpen(false);
            showToast(`Form requested: ${info.ref}`);
          }}
        />

        <RecordDetailDrawer
          record={selectedRecord}
          onClose={() => setSelectedRecordId(null)}
          onRequestBorrow={setBorrowModalRecord}
          onOpenArchivedForm={setSelectedLogEntry}
          onOpenPhysicalBorrow={setBorrowModalRecord}
          onPrintRecord={setPrintRecord}
        />

        <PhysicalBorrowModal
          record={borrowModalRecord}
          onClose={() => setBorrowModalRecord(null)}
          onConfirm={async (id, name, notes, date) => {
            await markPhysicalBorrowed(id, name, notes, date);
          }}
        />

        <RecordPrintModal
          record={printRecord}
          onClose={() => setPrintRecord(null)}
        />

        <LogEntryPrintModal
          entry={selectedLogEntry}
          onClose={() => setSelectedLogEntry(null)}
        />
    </div>
  );
};