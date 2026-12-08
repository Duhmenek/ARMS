import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useApp } from '../../context/AppContext';
import { ReportType } from '../../types';
import { api } from '../../services/api';
import { getMonthWeekRange } from '../common/utils';
import {
  DownloadCloud,
  Calendar,
  FileSpreadsheet,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FolderMinus,
  Layers,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Database,
  Truck,
  Warehouse,
  BarChart2,
  Filter,
  X
} from 'lucide-react';

export const ReportsView: React.FC = () => {
  const { files, borrowRequests, dailyLogs, currentUser, showToast, refreshStorageLocations } = useApp();

  const [activeReport, setActiveReport] = useState<ReportType>('borrow');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Report 1: Borrow Reports Data
  const borrowRecords = useMemo(() => {
    return borrowRequests;
  }, [borrowRequests]);

  // Report 2: Retention Reports Data
  const retentionRecords = useMemo(() => {
    return files.map(f => ({
      armsRef: f.armsRef,
      location: f.location.code,
      transactionType: f.transactionType,
      grDate: f.grDate,
      retentionDate: f.retentionDate,
      retentionStatus: f.retentionStatus,
      custodian: f.custodian
    }));
  }, [files]);

  // Report 3: On-Time Archiving Data
  const [complianceData, setComplianceData] = useState<{metric:string;target:string;actual:string;status:string}[]>([]);
  
  // Report 4: Storage Utilization - new data structure
  const [storageReport, setStorageReport] = useState<{
    locations: any[];
    shelves: any[];
    trackSummary: any[];
    totalCapacity: number;
    occupied: number;
    occupancy: number;
    expansionAlert: boolean;
    recommendations: any[];
    maxFilesPerWeek: number;
    maxFilesPerMonth: number;
    maxFilesPerYear: number;
    currentYear: number;
    currentMonth: number;
  } | null>(null);
  
  const [storageForm, setStorageForm] = useState({zone:'',shelf:'',folder:'',maxCapacity:140, trackType:'Inbound'});
  const [storageFilters, setStorageFilters] = useState({year: new Date().getFullYear(), month: new Date().getMonth()+1, trackType: '', transactionType: ''});
  const [transactionTypes, setTransactionTypes] = useState<string[]>([]);

  // Storage report type
  interface StorageReportData {
    locations: any[];
    shelves: any[];
    trackSummary: any[];
    totalCapacity: number;
    occupied: number;
    occupancy: number;
    expansionAlert: boolean;
    recommendations: any[];
    maxFilesPerWeek: number;
    maxFilesPerMonth: number;
    maxFilesPerYear: number;
    currentYear: number;
    currentMonth: number;
  }

  // Fetch storage utilization with filters
  const fetchStorageUtilization = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('year', String(storageFilters.year));
      params.set('month', String(storageFilters.month));
      if (storageFilters.trackType) params.set('trackType', storageFilters.trackType);
      if (storageFilters.transactionType) params.set('transactionType', storageFilters.transactionType);
      const data = await api<StorageReportData>(`/private/storage-utilization?${params.toString()}`);
      setStorageReport(data);
    } catch (error) {
      console.error('Could not load storage utilization:', error);
    }
  }, [storageFilters]);

  // Fetch transaction types for filter dropdown
  useEffect(() => {
    api<string[]>('/private/transaction-types').then(setTransactionTypes).catch(() => {});
  }, []);

  // Load compliance data
  useEffect(() => {
    api<{encoder:string;day:string;entries:number}[]>('/private/encoding-compliance')
      .then(rows => setComplianceData(rows.map(row=>({metric:row.encoder||'Unassigned',target:row.day,actual:`${row.entries} records`,status:'Tracked'}))))
      .catch(error=>console.error('Could not load encoding compliance:',error));
  }, [files]);

  // Load storage utilization when filters change
  useEffect(() => {
    fetchStorageUtilization();
  }, [fetchStorageUtilization]);

  const addStorageLocation = async (event:React.FormEvent) => {
    event.preventDefault();
    await api('/private/storage-locations',{method:'POST',headers:{'Content-Type':'application/json','X-ARMS-Request':'1'},body:JSON.stringify(storageForm)});
    setStorageForm({zone:'',shelf:'',folder:'',maxCapacity:140, trackType:'Inbound'});
    await fetchStorageUtilization();
    await refreshStorageLocations();
    showToast('Storage location capacity saved');
  };

  // Report 4: Document Master Inventory Data
  const masterRecords = useMemo(() => {
    return files;
  }, [files]);

  const inDateRange = (value: string) => {
    if (!value) return !startDate && !endDate;
    const normalized = value.includes('/')
      ? value.split('/').reverse().join('-')
      : value.slice(0, 10);
    return (!startDate || normalized >= startDate) && (!endDate || normalized <= endDate);
  };
  const filteredBorrowRecords = useMemo(() => borrowRecords.filter(record => inDateRange(record.requestDate)), [borrowRecords, startDate, endDate]);
  const filteredRetentionRecords = useMemo(() => retentionRecords.filter(record => inDateRange(record.grDate)), [retentionRecords, startDate, endDate]);
  const filteredComplianceData = useMemo(() => complianceData.filter(row => inDateRange(row.target)), [complianceData, startDate, endDate]);
  const filteredMasterRecords = useMemo(() => masterRecords.filter(record => inDateRange(record.grDate)), [masterRecords, startDate, endDate]);

  // CSV Generator function
  const handleExportCSV = () => {
    let headers: string[] = [];
    let rows: string[][] = [];
    let filename = `ARMS_${activeReport.toUpperCase()}_REPORT_${new Date().toISOString().slice(0, 10)}.csv`;

    if (activeReport === 'borrow') {
      headers = ['ARMS Reference', 'Location Code', 'Transaction Series', 'Borrower Name', 'Designation', 'Audit Purpose', 'Request Date', 'Status'];
      rows = filteredBorrowRecords.map(f => [
        `"${f.armsRef}"`, `"${f.fileId}"`, `"${f.transactionSeries}"`,
        `"${f.givenName} ${f.familyName}"`, `"${f.designation}"`, `"${f.purpose}"`,
        `"${f.requestDate}"`, `"${f.status}"`
      ]);
    } else if (activeReport === 'retention') {
      headers = ['ARMS Reference', 'Location Code', 'Transaction Type', 'GR Date', 'Retention / Disposal Due', 'Retention Lifecycle Status', 'Custodian'];
      rows = filteredRetentionRecords.map(r => [
        `"${r.armsRef}"`,
        `"${r.location}"`,
        `"${r.transactionType}"`,
        `"${r.grDate}"`,
        `"${r.retentionDate}"`,
        `"${r.retentionStatus}"`,
        `"${r.custodian}"`
      ]);
    } else if (activeReport === 'compliance') {
      headers = ['Archiving SLA / Compliance Metric', 'SLA Target', 'Actual Performance', 'Status'];
      rows = filteredComplianceData.map(c => [
        `"${c.metric}"`,
        `"${c.target}"`,
        `"${c.actual}"`,
        `"${c.status}"`
      ]);
    } else if (activeReport === 'storage') {
      // Week columns follow the month's real (continuous) week range —
      // months can span W13-W17 etc. and have 4 or 5 weeks.
      const { startWeek, endWeek } = getMonthWeekRange(storageFilters.year, storageFilters.month);
      const weekHeaders = Array.from({ length: endWeek - startWeek + 1 }, (_, i) => `Week ${startWeek + i}`);
      headers = ['Track', 'Zone', 'Shelf', 'Folder/BIN', 'BIN Code', 'Capacity', 'Occupied', 'Remaining', 'Status', 'Occupancy %', ...weekHeaders, 'Month Count', 'Month Status'];
      rows = (storageReport?.locations || []).map(location=>[
        `"${location.track_type}"`,
        `"${location.zone}"`,
        `"${location.shelf}"`,
        `"${location.folder}"`,
        `"${location.binCode}"`,
        `"${location.max_capacity}"`,
        `"${location.occupied}"`,
        `"${location.remaining}"`,
        `"${location.status}"`,
        `"${location.occupancyPercent}%"`,
        ...Array.from({ length: endWeek - startWeek + 1 }, (_, i) => `"${location.weekCounts?.[startWeek + i] || 0}"`),
        `"${location.monthCount ?? 0} / ${location.maxFilesPerMonth || 560}"`,
        `"${location.monthStatus || 'Open'}"`
      ]);
    } else {
      headers = ['ARMS Reference', 'Location Code', 'Zone', 'Transaction Type', 'Material Doc', 'PO/DO', 'GR Date', 'Material Number', 'Packages', 'Status', 'Custodian'];
      rows = filteredMasterRecords.map(m => [
        `"${m.armsRef}"`,
        `"${m.location.code}"`,
        `"${m.location.zone}"`,
        `"${m.transactionType}"`,
        `"${m.materialDoc}"`,
        `"${m.deliveryPo}"`,
        `"${m.grDate}"`,
        `"${m.materialNumber}"`,
        `"${m.numPackages}"`,
        `"${m.status}"`,
        `"${m.custodian}"`
      ]);
    }

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Exported ${filename} successfully!`);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Bar: "Export" button and Date Range inputs (`DD MM YYYY` to `DD MM YYYY`) */}
      <div className="bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-xl font-bold uppercase tracking-wider text-slate-900">
            DOWNLOAD REPORTS & LIFECYCLE COMPLIANCE
          </h2>
          <p className="text-xs text-slate-500">
            Generate and export official audit trails, circulation logs, and retention schedules
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Date Range inputs (`DD MM YYYY` to `DD MM YYYY`) */}
          <div className="flex items-center space-x-2 bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs">
            <Calendar className="w-4 h-4 text-[#0A5C1D]" />
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="w-20 bg-transparent text-slate-800 font-semibold focus:outline-none text-center"
            />
            <span className="text-slate-400 font-bold">to</span>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="w-20 bg-transparent text-slate-800 font-semibold focus:outline-none text-center"
            />
          </div>

          {/* "Export" Button (Dark button) */}
          <button
            onClick={handleExportCSV}
            className="px-5 py-2 rounded-lg bg-[#222222] hover:bg-black text-white font-heading text-sm font-bold uppercase tracking-wider flex items-center space-x-2 transition-colors shadow-sm"
          >
            <DownloadCloud className="w-4 h-4 text-[#A8E0A8]" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* 2x2 Report Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* Card 1: BORROW REPORTS */}
        <div
          onClick={() => setActiveReport('borrow')}
          className={`p-5 rounded-xl border cursor-pointer transition-all ${
            activeReport === 'borrow'
              ? 'bg-white border-[#0A5C1D] ring-2 ring-[#0A5C1D]/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-3">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                activeReport === 'borrow' ? 'bg-[#0A5C1D] text-[#A8E0A8]' : 'bg-rose-50 text-rose-600'
              }`}>
                <FolderMinus className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                  BORROW REPORTS
                </h3>
                <p className="text-xs text-slate-500">
                  Circulation logs, borrower history, overdue items
                </p>
              </div>
            </div>
            {activeReport === 'borrow' && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#0A5C1D] text-white">
                Active Preview
              </span>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Circulating Files</span>
              <span className="font-heading font-black text-slate-900 text-base">
                {files.filter(f => f.status === 'Borrowed').length} active
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Total History</span>
              <span className="font-heading font-black text-slate-900 text-base">
                {filteredBorrowRecords.length} records in range
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Audit Inquiries</span>
              <span className="font-heading font-black text-[#0A5C1D] text-base">{filteredBorrowRecords.length} logged</span>
            </div>
          </div>
        </div>

        {/* Card 2: RETENTION REPORTS */}
        <div
          onClick={() => setActiveReport('retention')}
          className={`p-5 rounded-xl border cursor-pointer transition-all ${
            activeReport === 'retention'
              ? 'bg-white border-[#0A5C1D] ring-2 ring-[#0A5C1D]/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-3">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                activeReport === 'retention' ? 'bg-[#0A5C1D] text-[#A8E0A8]' : 'bg-emerald-50 text-emerald-700'
              }`}>
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                  RETENTION REPORTS
                </h3>
                <p className="text-xs text-slate-500">
                  Active vs semi-active records, upcoming disposal/expiry alerts
                </p>
              </div>
            </div>
            {activeReport === 'retention' && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#0A5C1D] text-white">
                Active Preview
              </span>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Active Records</span>
              <span className="font-heading font-black text-slate-900 text-base">
                {files.filter(f => f.retentionStatus === 'Active').length} files
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Near Expiry</span>
              <span className="font-heading font-black text-amber-600 text-base">
                {files.filter(f => f.retentionStatus === 'Near Expiry').length} alerts
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Disposal Due</span>
              <span className="font-heading font-black text-rose-600 text-base">
                {files.filter(f => f.retentionStatus === 'Disposal Due').length} pending
              </span>
            </div>
          </div>
        </div>

        {/* Card 3: ON-TIME ARCHIVING */}
        <div
          onClick={() => setActiveReport('compliance')}
          className={`p-5 rounded-xl border cursor-pointer transition-all ${
            activeReport === 'compliance'
              ? 'bg-white border-[#0A5C1D] ring-2 ring-[#0A5C1D]/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-3">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                activeReport === 'compliance' ? 'bg-[#0A5C1D] text-[#A8E0A8]' : 'bg-blue-50 text-blue-700'
              }`}>
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                  ON-TIME ARCHIVING
                </h3>
                <p className="text-xs text-slate-500">
                  Archiving turnaround metrics vs target SLAs
                </p>
              </div>
            </div>
            {activeReport === 'compliance' && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#0A5C1D] text-white">
                Active Preview
              </span>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Encoder / Day Rows</span>
              <span className="font-heading font-black text-[#0A5C1D] text-base">{filteredComplianceData.length}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Records Encoded</span>
              <span className="font-heading font-black text-slate-900 text-base">{files.length}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Shift Count Logs</span>
              <span className="font-heading font-black text-emerald-700 text-base">{dailyLogs.length}</span>
            </div>
          </div>
        </div>

        {/* Card 4: DOCUMENT REPORTS */}
        <div
          onClick={() => setActiveReport('documents')}
          className={`p-5 rounded-xl border cursor-pointer transition-all ${
            activeReport === 'documents'
              ? 'bg-white border-[#0A5C1D] ring-2 ring-[#0A5C1D]/20 shadow-md'
              : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
          }`}
        >
          <div className="flex items-start justify-between">
            <div className="flex items-center space-x-3">
              <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                activeReport === 'documents' ? 'bg-[#0A5C1D] text-[#A8E0A8]' : 'bg-slate-100 text-slate-800'
              }`}>
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                  DOCUMENT REPORTS
                </h3>
                <p className="text-xs text-slate-500">
                  Full master inventory by category, location, and transaction
                </p>
              </div>
            </div>
            {activeReport === 'documents' && (
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-[#0A5C1D] text-white">
                Active Preview
              </span>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Master Records</span>
              <span className="font-heading font-black text-slate-900 text-base">{files.length} indexed</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Storage Grids</span>
              <span className="font-heading font-black text-slate-900 text-base">{new Set(files.map(file => file.location.code)).size} locations</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px] uppercase font-bold">Physical Sync</span>
              <span className="font-heading font-black text-[#0A5C1D] text-base">{files.length} records</span>
            </div>
          </div>
        </div>

        <div onClick={() => setActiveReport('storage')} className={`p-5 rounded-xl border cursor-pointer transition-all ${activeReport === 'storage' ? 'bg-white border-[#0A5C1D] ring-2 ring-[#0A5C1D]/20 shadow-md' : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'}`}>
          <div className="flex items-center space-x-3">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${activeReport === 'storage' ? 'bg-[#0A5C1D] text-[#A8E0A8]' : 'bg-amber-50 text-amber-700'}`}><Layers className="w-6 h-6" /></div>
            <div><h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">STORAGE UTILIZATION</h3><p className="text-xs text-slate-500">Inbound/Outbound BIN hierarchy, capacity, occupancy, and retention actions</p></div>
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-3 gap-2 text-xs">
            <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Total Capacity</span><span className="font-heading font-black text-slate-900 text-base">{storageReport?.totalCapacity || 0}</span></div>
            <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Occupied</span><span className="font-heading font-black text-slate-900 text-base">{storageReport?.occupied || 0}</span></div>
            <div><span className="text-slate-400 block text-[10px] uppercase font-bold">Utilization</span><span className="font-heading font-black text-amber-700 text-base">{storageReport?.occupancy || 0}%</span></div>
          </div>
          {/* Track Summary Cards */}
          {storageReport?.trackSummary && storageReport.trackSummary.length > 0 && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {storageReport.trackSummary.map((track: any) => (
                <div key={track.trackType} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold uppercase text-xs text-slate-700">{track.trackType} Track</span>
                    <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${track.occupancyPercent >= 85 ? 'bg-rose-100 text-rose-700' : track.occupancyPercent >= 70 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {track.occupancyPercent}%
                    </span>
                  </div>
                  <div className="mt-1 grid grid-cols-4 gap-1 text-[10px]">
                    <div><span className="text-slate-500">Bins:</span> <span className="font-bold text-slate-900">{track.binsConfigured}</span></div>
                    <div><span className="text-slate-500">Cap:</span> <span className="font-bold text-slate-900">{track.capacity}</span></div>
                    <div><span className="text-slate-500">Max/Month:</span> <span className="font-bold text-slate-900">{track.maxPerMonth}</span></div>
                    <div><span className="text-slate-500">Max/Year:</span> <span className="font-bold text-slate-900">{track.maxPerYear}</span></div>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500 font-mono">{track.binFormat}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live Preview Table of the Selected Report */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div className="flex items-center space-x-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0A5C1D]" />
            <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
              Live Report Preview: {activeReport.toUpperCase()}
            </h3>
          </div>
          <button
            onClick={handleExportCSV}
            className="px-3.5 py-1.5 rounded-lg bg-[#0A5C1D] hover:bg-[#147426] text-white text-xs font-bold uppercase tracking-wider flex items-center space-x-1.5 transition-colors"
          >
            <DownloadCloud className="w-3.5 h-3.5 text-[#A8E0A8]" />
            <span>Download CSV</span>
          </button>
        </div>

        {/* Dynamic Table for selected report */}
        <div className="overflow-x-auto">
          {activeReport === 'borrow' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                <tr>
                  <th className="px-3 py-2.5">ARMS Ref.</th>
                  <th className="px-3 py-2.5">Series #</th>
                  <th className="px-3 py-2.5">Borrower Name</th>
                  <th className="px-3 py-2.5">Designation</th>
                  <th className="px-3 py-2.5">Purpose</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredBorrowRecords.map((f, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-[#0A5C1D]">{f.armsRef}</td>
                    <td className="px-3 py-2 font-mono">{f.transactionSeries}</td>
                    <td className="px-3 py-2 font-semibold text-slate-800">{f.givenName} {f.familyName}</td>
                    <td className="px-3 py-2 text-slate-600">{f.designation}</td>
                    <td className="px-3 py-2 text-slate-700">{f.purpose}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{f.requestDate}</td>
                    <td className="px-3 py-2 text-right">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        f.status === 'Approved' ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-700'
                      }`}>
                        {f.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeReport === 'retention' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                <tr>
                  <th className="px-3 py-2.5">ARMS Ref.</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Transaction</th>
                  <th className="px-3 py-2.5">GR Date</th>
                  <th className="px-3 py-2.5">Retention / Disposal Date</th>
                  <th className="px-3 py-2.5">Custodian</th>
                  <th className="px-3 py-2.5 text-right">Lifecycle Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRetentionRecords.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-[#0A5C1D]">{r.armsRef}</td>
                    <td className="px-3 py-2 font-mono font-bold">{r.location}</td>
                    <td className="px-3 py-2 text-slate-700">{r.transactionType}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{r.grDate}</td>
                    <td className="px-3 py-2 font-mono font-bold text-slate-900">{r.retentionDate}</td>
                    <td className="px-3 py-2 text-slate-800">{r.custodian}</td>
                    <td className="px-3 py-2 text-right">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        r.retentionStatus === 'Active'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.retentionStatus === 'Near Expiry'
                          ? 'bg-amber-100 text-amber-800'
                          : r.retentionStatus === 'Disposal Due'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}>
                        {r.retentionStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeReport === 'compliance' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                <tr>
                  <th className="px-3 py-2.5">Compliance & Archiving Standard</th>
                  <th className="px-3 py-2.5">Target SLA</th>
                  <th className="px-3 py-2.5">Current Shift Performance</th>
                  <th className="px-3 py-2.5 text-right">Audit Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredComplianceData.map((c, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">{c.metric}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{c.target}</td>
                    <td className="px-3 py-2.5 font-mono font-bold text-[#0A5C1D]">{c.actual}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800">
                        {c.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeReport === 'documents' && (
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                <tr>
                  <th className="px-3 py-2.5">ARMS Ref.</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Transaction Type</th>
                  <th className="px-3 py-2.5">Mat Doc</th>
                  <th className="px-3 py-2.5">PO / DO</th>
                  <th className="px-3 py-2.5">GR Date</th>
                  <th className="px-3 py-2.5">Packages</th>
                  <th className="px-3 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMasterRecords.slice(0, 10).map((m, i) => (
                  <tr key={i} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-bold text-[#0A5C1D]">{m.armsRef}</td>
                    <td className="px-3 py-2 font-mono font-bold">{m.location.code}</td>
                    <td className="px-3 py-2 text-slate-700">{m.transactionType}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{m.materialDoc}</td>
                    <td className="px-3 py-2 font-mono text-slate-600">{m.deliveryPo}</td>
                    <td className="px-3 py-2 font-mono">{m.grDate}</td>
                    <td className="px-3 py-2 font-bold text-slate-800">{m.numPackages}</td>
                    <td className="px-3 py-2 text-right">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-slate-100 text-slate-800">
                        {m.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeReport === 'storage' && (
            <div className="space-y-6">
              {/* Configure Location Form */}
              {(currentUser?.role === 'management' || currentUser?.role === 'admin') && (
                <form onSubmit={addStorageLocation} className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
                  <h4 className="font-bold uppercase tracking-wider text-slate-800 flex items-center space-x-2">
                    <Database className="w-4 h-4 text-[#0A5C1D]" />
                    <span>Configure Location</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Track Type <span className="text-rose-500">*</span></label>
                      <select required value={storageForm.trackType} onChange={e=>setStorageForm({...storageForm,trackType:e.target.value})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white">
                        <option value="Inbound">INBOUND</option>
                        <option value="Outbound">OUTBOUND</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Zone <span className="text-rose-500">*</span></label>
                      <input required placeholder="Zone (e.g., A)" value={storageForm.zone} onChange={e=>setStorageForm({...storageForm,zone:e.target.value.toUpperCase()})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Shelf <span className="text-rose-500">*</span></label>
                      <input required placeholder="Shelf (e.g., 01)" value={storageForm.shelf} onChange={e=>setStorageForm({...storageForm,shelf:e.target.value.toUpperCase()})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Folder/BIN <span className="text-rose-500">*</span></label>
                      <input required placeholder="Folder (e.g., W1)" value={storageForm.folder} onChange={e=>setStorageForm({...storageForm,folder:e.target.value.toUpperCase()})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Capacity <span className="text-rose-500">*</span></label>
                      <input required type="number" min="1" max="140" placeholder="140" value={storageForm.maxCapacity} onChange={e=>setStorageForm({...storageForm,maxCapacity:Math.min(140, Math.max(1, Number(e.target.value)||1))})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm bg-white" />
                    </div>
                    <div className="flex items-end">
                      <button type="submit" className="w-full rounded-md bg-[#0A5C1D] px-4 py-2 text-sm font-bold text-white hover:bg-[#147426] transition-colors">
                        Configure Location
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">Default capacity: 140 files/week (560/month per BIN). Max 140 per week per BIN slot.</p>
                </form>
              )}

              {/* Filters */}
              <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                <h4 className="font-bold uppercase tracking-wider text-slate-800 flex items-center space-x-2">
                  <Filter className="w-4 h-4 text-[#0A5C1D]" />
                  <span>Filters</span>
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Year <span className="text-rose-500">*</span></label>
                    <input type="number" min="2020" max="2030" value={storageFilters.year} onChange={e=>setStorageFilters({...storageFilters,year:Number(e.target.value)||new Date().getFullYear()})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Month <span className="text-rose-500">*</span></label>
                    <select value={storageFilters.month} onChange={e=>setStorageFilters({...storageFilters,month:Number(e.target.value)})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                      {[...Array(12)].map((_,i)=>i+1).map(m=>(<option key={m} value={m}>{String(m).padStart(2,'0')}</option>))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Track Type</label>
                    <select value={storageFilters.trackType} onChange={e=>setStorageFilters({...storageFilters,trackType:e.target.value})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                      <option value="">ALL TRACKS</option>
                      <option value="Inbound">INBOUND</option>
                      <option value="Outbound">OUTBOUND</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Transaction Type</label>
                    <select value={storageFilters.transactionType} onChange={e=>setStorageFilters({...storageFilters,transactionType:e.target.value})} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
                      <option value="">ALL TYPES</option>
                      {transactionTypes.map(t=>(<option key={t} value={t}>{t}</option>))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button type="button" onClick={()=>{setStorageFilters({year:new Date().getFullYear(),month:new Date().getMonth()+1,trackType:'',transactionType:''});fetchStorageUtilization();}} className="w-full rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors flex items-center justify-center space-x-1">
                      <X className="w-3.5 h-3.5" /><span>Clear</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Expansion Alerts */}
              {storageReport?.expansionAlert && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900 flex items-center space-x-2">
                  <AlertTriangle className="w-5 h-5" />
                  <span>Overall archive storage exceeds the 85% expansion threshold.</span>
                </div>
              )}
              {storageReport?.shelves && storageReport.shelves.some((shelf:any)=>shelf.expansionAlert) && (
                <div className="space-y-2">
                  {storageReport.shelves.filter((shelf:any)=>shelf.expansionAlert).map((shelf:any)=>(
                    <div key={`${shelf.track_type}-${shelf.zone}-${shelf.shelf}`} className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 flex items-center space-x-2">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Expansion alert: {shelf.track_type} / {shelf.zone} / {shelf.shelf} is {shelf.occupancy}% full ({shelf.occupied}/{shelf.capacity}).</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Track Summary */}
              {storageReport?.trackSummary && storageReport.trackSummary.length > 0 && (
                <div className="rounded-lg border border-slate-200 bg-white p-4">
                  <h4 className="font-bold uppercase tracking-wider text-slate-800 mb-3 flex items-center space-x-2">
                    <Warehouse className="w-4 h-4 text-[#0A5C1D]" />
                    <span>Track Summary (Inbound / Outbound)</span>
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                        <tr>
                          <th className="px-3 py-2">Track</th>
                          <th className="px-3 py-2">BIN Format</th>
                          <th className="px-3 py-2">Bins Configured</th>
                          <th className="px-3 py-2">Capacity</th>
                          <th className="px-3 py-2">Occupied</th>
                          <th className="px-3 py-2">Remaining</th>
                          <th className="px-3 py-2">Occupancy %</th>
                          <th className="px-3 py-2">Max/Week</th>
                          <th className="px-3 py-2">Max/Month</th>
                          <th className="px-3 py-2">Max/Year</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {storageReport.trackSummary.map((track:any)=>(
                          <tr key={track.trackType} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-bold text-slate-900">{track.trackType}</td>
                            <td className="px-3 py-2 font-mono text-slate-800">{track.binFormat}</td>
                            <td className="px-3 py-2">{track.binsConfigured}</td>
                            <td className="px-3 py-2">{track.capacity}</td>
                            <td className="px-3 py-2">{track.occupied}</td>
                            <td className="px-3 py-2">{track.remaining}</td>
                            <td className="px-3 py-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${track.occupancyPercent >= 85 ? 'bg-rose-100 text-rose-700' : track.occupancyPercent >= 70 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                                {track.occupancyPercent}%
                              </span>
                            </td>
                            <td className="px-3 py-2">{track.maxPerWeek}</td>
                            <td className="px-3 py-2">{track.maxPerMonth}</td>
                            <td className="px-3 py-2">{track.maxPerYear}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Live Report Preview Table - BIN Hierarchy */}
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h4 className="font-bold uppercase tracking-wider text-slate-800 mb-3 flex items-center space-x-2">
                  <BarChart2 className="w-4 h-4 text-[#0A5C1D]" />
                  <span>Live Report Preview - BIN Hierarchy</span>
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                      <tr>
                        <th className="px-3 py-2">Track</th>
                        <th className="px-3 py-2">Zone</th>
                        <th className="px-3 py-2">Shelf</th>
                        <th className="px-3 py-2">Folder / BIN</th>
                        <th className="px-3 py-2">BIN Code</th>
                        <th className="px-3 py-2">Capacity</th>
                        <th className="px-3 py-2">Occupied</th>
                        <th className="px-3 py-2">Remaining</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Occupancy %</th>
                        {(() => {
                          const { startWeek, endWeek } = getMonthWeekRange(storageFilters.year, storageFilters.month);
                          return Array.from({ length: endWeek - startWeek + 1 }, (_, i) => (
                            <th key={`week-${startWeek + i}`} className="px-3 py-2">Week {startWeek + i}</th>
                          ));
                        })()}
                        <th className="px-3 py-2">Month Count</th>
                        <th className="px-3 py-2">Month Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(storageReport?.locations||[]).map((location:any,index:number)=>(
                        <tr key={`${location.track_type}-${location.zone}-${location.shelf}-${location.folder}-${index}`} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-bold text-xs">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${location.track_type === 'Outbound' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                              {location.track_type}
                            </span>
                          </td>
                          <td className="px-3 py-2">{location.zone}</td>
                          <td className="px-3 py-2">{location.shelf}</td>
                          <td className="px-3 py-2 font-semibold text-slate-800">{location.folder}</td>
                          <td className="px-3 py-2 font-mono text-slate-700">{location.binCode}</td>
                          <td className="px-3 py-2">{location.max_capacity}</td>
                          <td className="px-3 py-2 font-bold text-slate-900">{location.occupied}</td>
                          <td className="px-3 py-2 text-emerald-700 font-medium">{location.remaining}</td>
                          <td className="px-3 py-2">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${location.status === 'Full' ? 'bg-rose-100 text-rose-700' : location.status === 'Partial' ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                              {location.status}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${location.occupancyPercent >= 85 ? 'bg-rose-100 text-rose-700' : location.occupancyPercent >= 70 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                              {location.occupancyPercent}%
                            </span>
                          </td>
                          {(() => {
                            const { startWeek, endWeek } = getMonthWeekRange(storageFilters.year, storageFilters.month);
                            return Array.from({ length: endWeek - startWeek + 1 }, (_, i) => (
                              <td key={`week-${startWeek + i}`} className="px-3 py-2 font-mono">{location.weekCounts?.[startWeek + i] || 0}</td>
                            ));
                          })()}
                          <td className="px-3 py-2 font-mono font-bold">{location.monthCount ?? 0} / {location.maxFilesPerMonth || 560}</td>
                          <td className="px-3 py-2">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${location.monthStatus==='Archived'?'bg-blue-100 text-blue-800':'bg-emerald-100 text-emerald-800'}`}>
                              {location.monthStatus || 'Open'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Retention Reduction Recommendations */}
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <h4 className="font-bold uppercase tracking-wider text-slate-800 mb-2">Retention Reduction Recommendations</h4>
                <p className="mb-3 text-xs text-slate-500">Review oldest semi-active and near-expiry files for retention reduction or approved disposal.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-700 uppercase font-bold">
                      <tr>
                        <th className="px-3 py-2">ARMS Ref.</th>
                        <th className="px-3 py-2">Location</th>
                        <th className="px-3 py-2">Track</th>
                        <th className="px-3 py-2">Transaction Type</th>
                        <th className="px-3 py-2">GR Date</th>
                        <th className="px-3 py-2">Review Reason</th>
                        <th className="px-3 py-2">Assigned Custodian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(storageReport?.recommendations||[]).map((record:any)=>(
                        <tr key={record.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-bold text-[#0A5C1D]">{record.armsRef}</td>
                          <td className="px-3 py-2">{record.locationDisplay || 'UNASSIGNED BIN'}</td>
                          <td className="px-3 py-2">
                            {record.location?.trackType ? (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${record.location.trackType === 'Outbound' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                {record.location.trackType}
                              </span>
                            ) : '—'}
                          </td>
                          <td className="px-3 py-2 text-slate-700">{record.transactionType}</td>
                          <td className="px-3 py-2">{record.grDate}</td>
                          <td className="px-3 py-2 text-amber-700 font-medium">{record.recommendationReason}</td>
                          <td className="px-3 py-2">{record.assignedCustodian||record.custodian}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
