import React, { useState, useMemo, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { FileRecord, BorrowRequest, LogEntry, ActiveUserPresence, User } from '../../types';
import { Search, X, Eye, Printer, Edit2, FolderOpen, Clock, Truck, FileText, Users, ArrowLeft } from 'lucide-react';

type DrillDownCategory = 'archived' | 'pendingForLog' | 'pendingForPosting' | 'pendingForArchive' | 'borrowed' | 'activeUsers';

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
  archived: { 
    title: 'Archived Files', 
    subtitle: 'Records filed in BINs and physically stored', 
    icon: <FileText className="w-5 h-5" />,
    color: 'text-emerald-700',
    bgColor: 'bg-emerald-50 border-emerald-100'
  },
  pendingForLog: { 
    title: 'Pending for Log', 
    subtitle: 'Intake items requiring organization and logging', 
    icon: <Clock className="w-5 h-5" />,
    color: 'text-amber-700',
    bgColor: 'bg-amber-50 border-amber-100'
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
    currentUser,
    setActiveTab,
    updateFileRecord,
    archiveLogEntry,
    returnBorrowedFile,
    markPhysicalBorrowed,
  } = useApp();

  const [activeCategory, setActiveCategory] = useState<DrillDownCategory>(initialCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItem, setSelectedItem] = useState<any>(null);

  // With the section switcher tabs removed, the ONLY way a category is selected
  // is the `initialCategory` prop passed by the clicked Dashboard KPI card.
  // Re-sync on every open so each card always drills into its own section only.
  useEffect(() => {
    if (isOpen) {
      setActiveCategory(initialCategory);
      setSearchQuery('');
    }
  }, [isOpen, initialCategory]);

  // Filter and search logic per category - STRICT PER-CARD DATA ISOLATION
  // Each category uses its own dedicated data source and filter logic matching KPI computation exactly
  const filteredData = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    
    switch (activeCategory) {
      case 'archived': {
        // KPI: files.filter(file => file.archiveStatus === 'Archived').length
        let data = files.filter(f => isStatus(f.archiveStatus ?? '', 'Archived'));
        if (query) {
          data = data.filter(f => 
            f.armsRef.toLowerCase().includes(query) ||
            f.materialDescription?.toLowerCase().includes(query) ||
            f.transactionType.toLowerCase().includes(query) ||
            f.location?.code.toLowerCase().includes(query) ||
            f.location?.shelf.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'pendingForLog': {
        // KPI: dailyLogs[0]?.inbound + outbound + scrap + inventory
        // Show unlogged intake items from daily logs (latest log only)
        const latestLog = dailyLogs[0];
        if (!latestLog) return [];
        
        // Create virtual items from daily log counts - matching KPI aggregation
        const items: any[] = [];
        if (latestLog.inbound > 0) {
          for (let i = 0; i < latestLog.inbound; i++) {
            items.push({ 
              id: `inbound-${latestLog.date}-${i}`, 
              type: 'Inbound', 
              date: latestLog.date, 
              count: latestLog.inbound,
              status: 'Pending Log',
              description: `Inbound intake - ${latestLog.inbound} item(s) pending`
            });
          }
        }
        if (latestLog.outbound > 0) {
          for (let i = 0; i < latestLog.outbound; i++) {
            items.push({ 
              id: `outbound-${latestLog.date}-${i}`, 
              type: 'Outbound', 
              date: latestLog.date, 
              count: latestLog.outbound,
              status: 'Pending Log',
              description: `Outbound intake - ${latestLog.outbound} item(s) pending`
            });
          }
        }
        if (latestLog.scrap > 0) {
          for (let i = 0; i < latestLog.scrap; i++) {
            items.push({ 
              id: `scrap-${latestLog.date}-${i}`, 
              type: 'Scrap', 
              date: latestLog.date, 
              count: latestLog.scrap,
              status: 'Pending Log',
              description: `Scrap management - ${latestLog.scrap} item(s) pending`
            });
          }
        }
        if (latestLog.inventory > 0) {
          for (let i = 0; i < latestLog.inventory; i++) {
            items.push({ 
              id: `inventory-${latestLog.date}-${i}`, 
              type: 'Inventory', 
              date: latestLog.date, 
              count: latestLog.inventory,
              status: 'Pending Log',
              description: `Inventory count - ${latestLog.inventory} item(s) pending`
            });
          }
        }
        if (query) {
          return items.filter(item => 
            item.type.toLowerCase().includes(query) ||
            item.date.includes(query) ||
            item.description.toLowerCase().includes(query)
          );
        }
        return items;
      }
      case 'pendingForPosting': {
        // KPI: logEntries.filter(entry => entry.status === 'Pre-Print').length
        let data = logEntries.filter(e => isStatus(e.status, 'Pre-Print'));
        if (query) {
          data = data.filter(e => 
            e.uniqueCode.toLowerCase().includes(query) ||
            e.materialNumber.toLowerCase().includes(query) ||
            e.materialDescription.toLowerCase().includes(query) ||
            e.transactionType.toLowerCase().includes(query) ||
            e.date.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'pendingForArchive': {
        // KPI: logEntries.filter(entry => entry.status === 'Posted').length
        let data = logEntries.filter(e => isStatus(e.status, 'Posted'));
        if (query) {
          data = data.filter(e => 
            e.uniqueCode.toLowerCase().includes(query) ||
            e.materialNumber.toLowerCase().includes(query) ||
            e.materialDescription.toLowerCase().includes(query) ||
            e.transactionType.toLowerCase().includes(query) ||
            e.date.toLowerCase().includes(query)
          );
        }
        return data;
      }
      case 'borrowed': {
        // KPI: files.filter(file => file.status === 'Borrowed' || file.physicalStatus === 'Borrowed').length
        // CRITICAL FIX: Use FileRecord (files) not BorrowRequest - matches KPI computation exactly
        let data = files.filter(f => isStatus(f.status, 'Borrowed') || isStatus(f.physicalStatus ?? '', 'Borrowed'));
        if (query) {
          data = data.filter(f => 
            f.armsRef.toLowerCase().includes(query) ||
            f.materialDescription?.toLowerCase().includes(query) ||
            f.transactionType.toLowerCase().includes(query) ||
            f.location?.code.toLowerCase().includes(query) ||
            f.location?.shelf.toLowerCase().includes(query)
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
  }, [activeCategory, searchQuery, files, logEntries, dailyLogs, borrowRequests, activeUsers, currentUser]);

  // Action handlers
  const handleViewFile = (file: FileRecord) => {
    setSelectedItem({ type: 'file', data: file });
  };

  const handlePrintFile = (file: FileRecord) => {
    // Navigate to find file view with this file selected for printing
    setActiveTab('findfile');
    onClose();
    // The FindFileView will handle the print from there
  };

  const handleEditLogEntry = (entry: LogEntry) => {
    setActiveTab('logbook');
    onClose();
    // LogBookView will show the entry for editing
  };

  const handleArchiveLogEntry = async (entry: LogEntry) => {
    // Open archive completion modal - this would need the LogEntryPrintModal
    // For now, navigate to logbook
    setActiveTab('logbook');
    onClose();
  };

  const handleReturnBorrowed = async (request: BorrowRequest) => {
    try {
      await returnBorrowedFile(request.armsRef);
    } catch (error) {
      console.error('Failed to return file:', error);
    }
  };

  const handleApproveBorrow = async (request: BorrowRequest) => {
    // This would trigger the approval flow
    setActiveTab('notifications');
    onClose();
  };

  const renderArchivedRow = (file: FileRecord) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{file.armsRef}</td>
      <td className="px-4 py-3 text-sm text-slate-600">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          file.transactionType === 'Inbound' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
        }`}>
          {file.transactionType}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{file.materialDescription || file.materialNumber}</td>
      <td className="px-4 py-3 text-sm text-slate-600 font-mono">
        {file.location?.zone} {file.location?.shelf} {file.location?.folder}
      </td>
      <td className="px-4 py-3 text-sm text-slate-500">{file.createdAt?.slice(0, 10)}</td>
      <td className="px-4 py-3 text-sm">
        <div className="flex items-center space-x-2">
          <button 
            onClick={() => handleViewFile(file)}
            className="text-emerald-600 hover:text-emerald-800 p-1.5 rounded hover:bg-emerald-50 transition-colors"
            title="View details"
          >
            <Eye className="w-4 h-4" />
          </button>
          <button 
            onClick={() => handlePrintFile(file)}
            className="text-slate-600 hover:text-slate-800 p-1.5 rounded hover:bg-slate-100 transition-colors"
            title="Print"
          >
            <Printer className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  );

  const renderPendingForLogRow = (item: any) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{item.id}</td>
      <td className="px-4 py-3 text-sm text-slate-600">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          item.type === 'Inbound' ? 'bg-emerald-100 text-emerald-700' : 
          item.type === 'Outbound' ? 'bg-blue-100 text-blue-700' :
          item.type === 'Scrap' ? 'bg-amber-100 text-amber-700' : 'bg-purple-100 text-purple-700'
        }`}>
          {item.type}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-900">{item.description}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{item.date}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{item.count} item(s)</td>
      <td className="px-4 py-3 text-sm">
        <button 
          onClick={() => { setActiveTab('logbook'); onClose(); }}
          className="text-emerald-600 hover:text-emerald-800 font-medium text-sm px-3 py-1.5 rounded bg-emerald-50 hover:bg-emerald-100 transition-colors"
        >
          Log Entry
        </button>
      </td>
    </tr>
  );

  const renderPendingForPostingRow = (entry: LogEntry) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{entry.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-600">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          entry.transactionType === 'Inbound' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
        }`}>
          {entry.transactionType}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{entry.materialDescription}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{entry.date}</td>
      <td className="px-4 py-3 text-sm">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
          Pre-Print
        </span>
      </td>
      <td className="px-4 py-3 text-sm">
        <div className="flex items-center space-x-2">
          <button 
            onClick={() => handleEditLogEntry(entry)}
            className="text-blue-600 hover:text-blue-800 p-1.5 rounded hover:bg-blue-50 transition-colors"
            title="Edit & Post"
          >
            <Edit2 className="w-4 h-4" />
          </button>
          <button 
            onClick={() => handleViewFile({ ...entry } as any)}
            className="text-slate-600 hover:text-slate-800 p-1.5 rounded hover:bg-slate-100 transition-colors"
            title="View"
          >
            <Eye className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  );

  const renderPendingForArchiveRow = (entry: LogEntry) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{entry.uniqueCode}</td>
      <td className="px-4 py-3 text-sm text-slate-600">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          entry.transactionType === 'Inbound' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
        }`}>
          {entry.transactionType}
        </span>
      </td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{entry.materialDescription}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{entry.date}</td>
      <td className="px-4 py-3 text-sm">
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-700">
          Posted
        </span>
      </td>
      <td className="px-4 py-3 text-sm">
        <div className="flex items-center space-x-2">
          <button 
            onClick={() => handleArchiveLogEntry(entry)}
            className="text-purple-600 hover:text-purple-800 font-medium text-sm px-3 py-1.5 rounded bg-purple-50 hover:bg-purple-100 transition-colors"
          >
            Assign BIN
          </button>
          <button 
            onClick={() => handleViewFile({ ...entry } as any)}
            className="text-slate-600 hover:text-slate-800 p-1.5 rounded hover:bg-slate-100 transition-colors"
            title="View"
          >
            <Eye className="w-4 h-4" />
          </button>
        </div>
      </td>
    </tr>
  );

  const renderBorrowedRow = (file: FileRecord) => (
    <tr className="hover:bg-slate-50 transition-colors">
      <td className="px-4 py-3 text-sm font-mono text-slate-700">{file.armsRef}</td>
      <td className="px-4 py-3 text-sm text-slate-900 max-w-xs truncate">{file.materialDescription || file.materialNumber}</td>
      <td className="px-4 py-3 text-sm text-slate-600">{file.transactionType}</td>
      <td className="px-4 py-3 text-sm text-slate-500">{file.createdAt?.slice(0, 10)}</td>
      <td className="px-4 py-3 text-sm">
        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
          isStatus(file.physicalStatus ?? '', 'Borrowed') ? 'bg-rose-100 text-rose-700' : 
          isStatus(file.status, 'Borrowed') ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-700'
        }`}>
          {file.physicalStatus || file.status}
        </span>
      </td>
      <td className="px-4 py-3 text-sm">
        <div className="flex items-center space-x-2">
          <button 
            onClick={() => handleViewFile(file)}
            className="text-rose-600 hover:text-rose-800 p-1.5 rounded hover:bg-rose-50 transition-colors"
            title="View details"
          >
            <Eye className="w-4 h-4" />
          </button>
          <button 
            onClick={() => handlePrintFile(file)}
            className="text-slate-600 hover:text-slate-800 p-1.5 rounded hover:bg-slate-100 transition-colors"
            title="Print"
          >
            <Printer className="w-4 h-4" />
          </button>
        </div>
      </td>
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
    switch (activeCategory) {
      case 'archived':
        return filteredData.map((file: FileRecord) => renderArchivedRow(file));
      case 'pendingForLog':
        return filteredData.map((item: any) => renderPendingForLogRow(item));
      case 'pendingForPosting':
        return filteredData.map((entry: LogEntry) => renderPendingForPostingRow(entry));
      case 'pendingForArchive':
        return filteredData.map((entry: LogEntry) => renderPendingForArchiveRow(entry));
      case 'borrowed':
        return filteredData.map((file: FileRecord) => renderBorrowedRow(file));
      case 'activeUsers':
        return filteredData.map((user: any) => renderActiveUsersRow(user));
    }
  };

  const renderHeaders = () => {
    switch (activeCategory) {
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
      case 'pendingForLog':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">ID</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Description</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Date</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Count</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Action</th>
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
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Actions</th>
          </>
        );
      case 'borrowed':
        return (
          <>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Document Code</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Material / Details</th>
            <th className="px-4 py-3 text-left text-xs font-bold uppercase tracking-wider text-slate-500">Type</th>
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
                    <td colSpan={6} className="px-4 py-12 text-center">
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