import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { TransactionType, LineItem, FileRecord, LogEntry } from '../../types';
import { PublishConfirmationModal } from './PublishConfirmationModal';
import { LogCountModal } from './LogCountModal';
import { LogEntryPrintModal } from './LogEntryPrintModal';
import { MasterOptionInput } from '../common/MasterOptionInput';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import {
  Plus,
  Trash2,
  Calendar,
  Layers,
  MapPin,
  CheckCircle,
  ClipboardList,
  Info,
  Printer,
  Save,
  Search,
  X
} from 'lucide-react';

export const LogBookView: React.FC = () => {
  const { addFileRecord, currentUser, setActiveTab, logEntries, createLogEntry, archiveLogEntry, storageLocations, showToast } = useApp();

  // Modals state
  const [isLogCountOpen, setIsLogCountOpen] = useState(false);
  const [prePrintEntry, setPrePrintEntry] = useState<LogEntry | null>(null);
  const [savedEntryPendingPrint, setSavedEntryPendingPrint] = useState<LogEntry | null>(null);
  const [entrySearch, setEntrySearch] = useState('');
  const [entryFilter, setEntryFilter] = useState('');
  const [entryPage, setEntryPage] = useState(1);
  const [entryRowsPerPage, setEntryRowsPerPage] = useState(10);
  const [publishedRecord, setPublishedRecord] = useState<FileRecord | null>(null);

  // Form State
  const [transactionType, setTransactionType] = useState<TransactionType>('Inbound');
  const [materialDoc, setMaterialDoc] = useState('');
  const [deliveryPo, setDeliveryPo] = useState('');
  const [proNumber, setProNumber] = useState('');
  const [grDate, setGrDate] = useState('');
  const [materialNumber, setMaterialNumber] = useState('');
  const [materialDescription, setMaterialDescription] = useState('');
  const [vendorSiteNumber, setVendorSiteNumber] = useState('');
  const [vamNumber, setVamNumber] = useState('');
  const [freightOrder, setFreightOrder] = useState('');
  const [numPackages, setNumPackages] = useState<number | string>(0);
  const [operator, setOperator] = useState('');
  const [encoder, setEncoder] = useState(currentUser?.name || '');
  const [assignedCustodian, setAssignedCustodian] = useState(currentUser?.name || '');
  const [checker, setChecker] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [locationId, setLocationId] = useState('');
  const [archiveWeek, setArchiveWeek] = useState<number | ''>('');
  const [publishError, setPublishError] = useState('');
  const [entryError, setEntryError] = useState('');
  const [savingEntry, setSavingEntry] = useState(false);

  // Storage Location Mapping: Zone -> Shelf -> Folder -> Code
  const [zone, setZone] = useState('');
  const [shelf, setShelf] = useState('');
  const [folder, setFolder] = useState('');
  const [folderCapacity, setFolderCapacity] = useState(28);

  // Retention Period / Disposal Date
  const [retentionDate, setRetentionDate] = useState('');
  const [retentionStatus, setRetentionStatus] = useState<'Active'|'Semi-Active'|'Near Expiry'|'Disposal Due'>('Active');
  const [remarks, setRemarks] = useState('');

  // Dynamic Repeatable Line Items
  const [lineItems, setLineItems] = useState<LineItem[]>([]);

  // Compact storage location label derived from the configured hierarchy.
  const selectedLocation = storageLocations.find(loc => loc.id === locationId);
  const selectedWeekCounts = selectedLocation?.weekCounts || { 1: 0, 2: 0, 3: 0, 4: 0 };
  const locationCode = zone && shelf && folder ? `${zone}-${shelf}-${folder}` : '';
  const filteredLogEntries = logEntries.filter(entry => {
    const query = entryFilter.trim().toLocaleLowerCase();
    if (!query) return true;
    const code = (entry.uniqueCode || '').toLocaleLowerCase();
    return code.includes(query);
  });
  const entryPageCount = Math.max(1, Math.ceil(filteredLogEntries.length / entryRowsPerPage));
  const pageLogEntries = filteredLogEntries.slice((entryPage - 1) * entryRowsPerPage, entryPage * entryRowsPerPage);

  const submitEntrySearch = (event: React.FormEvent) => {
    event.preventDefault();
    const query = entrySearch.trim();
    setEntrySearch(query);
    setEntryFilter(query);
    setEntryPage(1);
  };

  const clearEntrySearch = () => {
    setEntrySearch('');
    setEntryFilter('');
    setEntryPage(1);
  };

  // Add line item row
  const addLineItem = () => {
    const newItem: LineItem = {
      id: `li-${Date.now()}-${Math.random()}`,
      batchCode: '',
      prodDate: '',
      expDate: '',
      quantity: ''
    };
    setLineItems(prev => [...prev, newItem]);
  };

  // Remove line item row
  const removeLineItem = (id: string) => {
    setLineItems(prev => prev.filter(item => item.id !== id));
  };

  // Update line item field
  const updateLineItem = (id: string, field: keyof LineItem, val: string) => {
    setLineItems(prev =>
      prev.map(item => (item.id === id ? { ...item, [field]: val } : item))
    );
  };

  const handleSaveEntry = async () => {
    setEntryError('');
    const payload = {
      transactionType,
      materialNumber: materialNumber.trim(),
      materialDescription: materialDescription.trim(),
      date: grDate.trim(),
      po: deliveryPo.trim(),
      drInvNumber: materialDoc.trim(),
      proNumber: proNumber.trim(),
      vamNumber: vamNumber.trim(),
      plateNumber: plateNumber.trim(),
      operator: operator.trim(),
      locationId,
    };
    const missing = transactionType === 'Inbound' ? [
      ['MATERIAL No.', payload.materialNumber],
      ['MATERIAL DESCRIPTION', payload.materialDescription],
      ['DATE', payload.date],
      ['DR/INV No.', payload.drInvNumber],
      ['VAM No.', payload.vamNumber],
      ['PO / OBD No.', payload.po],
      ['PRO No.', payload.proNumber],
      ['PL/CV No.', payload.plateNumber],
    ].filter(([, value]) => !value).map(([label]) => label as string)
    : [
      ['MATERIAL No.', payload.materialNumber],
      ['MATERIAL DESCRIPTION', payload.materialDescription],
      ['DATE', payload.date],
      ['DR/INV No.', payload.drInvNumber],
      ['VAM No.', payload.vamNumber],
      ['Operator', payload.operator],
      ['PO / OBD No.', payload.po],
      ['PRO No. (PRD No.)', payload.proNumber],
      ['PL/CV No.', payload.plateNumber],
    ].filter(([, value]) => !value).map(([label]) => label as string);
    if (missing.length) {
      const msg = `Complete all required fields: ${missing.join(', ')}`;
      setEntryError(msg);
      showToast(msg);
      return;
    }
    setSavingEntry(true);
    try {
      const saved = await createLogEntry(payload);
      setSavedEntryPendingPrint(saved);
      setPrePrintEntry(saved);
      setEntrySearch('');
      setEntryFilter('');
      setEntryPage(1);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not save the log entry.';
      setEntryError(msg);
      showToast(msg);
    } finally {
      setSavingEntry(false);
    }
  };

  // Submit and Publish Form
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setPublishError('');
    if (!locationId) {
      const msg = 'Select a configured BIN in Storage Location Mapping before publishing.';
      setPublishError(msg);
      showToast(msg);
      return;
    }
    if (selectedLocation && !selectedLocation.available) {
      const msg = 'Selected Month Year BIN is Archived (28 / 28 files) and sealed against new insertions.';
      setPublishError(msg);
      showToast(msg);
      return;
    }
    if (archiveWeek && (selectedWeekCounts[archiveWeek] || 0) >= 7) {
      const msg = `Week ${archiveWeek} is full (7 / 7 files). Maximum 7 files allowed per Week folder.`;
      setPublishError(msg);
      showToast(msg);
      return;
    }

    const recordData = {
      transactionType,
      materialDoc,
      deliveryPo,
      grDate,
      materialNumber,
      materialDescription,
      vendorSiteNumber,
      vamNumber,
      freightOrder,
      numPackages: Number(numPackages) || 0,
      operator,
      encoder,
      assignedCustodian,
      checker,
      plateNumber,
      locationId,
      archiveWeek: archiveWeek || undefined,
      location: {
        zone,
        shelf,
        folder,
        code: locationCode
      },
      folderCapacity,
      retentionDate,
      retentionStatus,
      remarks,
      lineItems
    };

    try {
      const newRecord = await addFileRecord(recordData);
      setPublishedRecord(newRecord);
      setArchiveWeek('');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not publish record to archive.';
      setPublishError(msg);
      showToast(msg);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Action Bar */}
      <div className="bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-heading text-xl font-bold uppercase tracking-wider text-slate-900">
            PUBLICATION LOG BOOK
          </h2>
          <p className="text-xs text-slate-500">
            Encode and index new physical warehouse records into the archive
          </p>
        </div>

        {/* Action Buttons: daily count and archive publication */}
        <div className="flex flex-wrap items-center gap-3">
          {/* "Log Count" (dark button) */}
          <button
            type="button"
            onClick={() => setIsLogCountOpen(true)}
            className="px-4 py-2.5 rounded-lg bg-[#222222] hover:bg-black text-white font-heading text-sm font-bold uppercase tracking-wider flex items-center space-x-2 transition-colors shadow-sm"
          >
            <ClipboardList className="w-4 h-4 text-[#A8E0A8]" />
            <span>Log Count</span>
          </button>

          {/* "+ Publish Form" (dark button) */}
          <button
            type="button"
            onClick={handleSubmitForm}
            className="px-5 py-2.5 rounded-lg bg-[#222222] hover:bg-black text-white font-heading text-sm font-bold uppercase tracking-wider flex items-center space-x-2 transition-colors shadow-sm ring-2 ring-[#0A5C1D]/20"
          >
            <Plus className="w-4 h-4 text-[#A8E0A8]" />
            <span>+ Publish Form</span>
          </button>
        </div>
      </div>

      {/* Main Encoding Form Card */}
      <div className="space-y-6">
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center space-x-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#0A5C1D]/10 text-[#0A5C1D] flex items-center justify-center font-bold text-xs">
                1
              </span>
              <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                Primary Transaction & Document Details
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              ARMS Reference will be auto-generated
            </span>
          </div>

          {/* Select Transaction dropdown */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="md:col-span-1">
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                Select Transaction <span className="text-rose-500">*</span>
              </label>
              <select
                value={transactionType}
                onChange={e => setTransactionType(e.target.value as TransactionType)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
              >
                <option value="Inbound">Inbound</option>
                <option value="Outbound">Outbound</option>
              </select>
            </div>
            {transactionType === 'Inbound' && (
              <>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Material No. <span className="text-rose-500">*</span></label>
                  <MasterOptionInput category="material_number" label="Material number" value={materialNumber} onChange={setMaterialNumber} pairedValue={materialDescription} onPair={setMaterialDescription} placeholder="Material number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div><label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Material Description <span className="text-rose-500">*</span></label><MasterOptionInput category="material_description" label="Material description" value={materialDescription} onChange={setMaterialDescription} pairedValue={materialNumber} onPair={setMaterialNumber} placeholder="Material description" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" /></div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Date <span className="text-rose-500">*</span></label>
                  <input type="date" value={grDate} onChange={e => setGrDate(e.target.value)} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">DR/INV No. <span className="text-rose-500">*</span></label>
                  <input type="text" value={materialDoc} onChange={e => setMaterialDoc(e.target.value)} placeholder="DR/INV number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">VAM No. <span className="text-rose-500">*</span></label>
                  <MasterOptionInput category="vam_number" label="VAM number" value={vamNumber} onChange={setVamNumber} placeholder="VAM number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">PO/OBD No. <span className="text-rose-500">*</span></label>
                  <input type="text" value={deliveryPo} onChange={e => setDeliveryPo(e.target.value)} placeholder="PO / OBD number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">PRO No. <span className="text-rose-500">*</span></label>
                  <input type="text" value={proNumber} onChange={e => setProNumber(e.target.value)} placeholder="PRO number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">PL/CV No. <span className="text-rose-500">*</span></label>
                  <MasterOptionInput category="plate_number" label="Plate number" value={plateNumber} onChange={setPlateNumber} placeholder="Plate number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
              </>
            )}
            {transactionType === 'Outbound' && (
              <>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Material Document (DR/INV No.) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={materialDoc}
                    onChange={e => setMaterialDoc(e.target.value)}
                    placeholder="Material document"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Outbound Delivery / Purchase Order <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={deliveryPo}
                    onChange={e => setDeliveryPo(e.target.value)}
                    placeholder="Purchase or delivery order"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>
              </>
            )}
          </div>
          {transactionType === 'Outbound' && (
            <>
              {/* Grid row 2 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    GR Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={grDate}
                    onChange={e => setGrDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Material Number <span className="text-rose-500">*</span>
                  </label>
                  <MasterOptionInput category="material_number" label="Material number" value={materialNumber} onChange={setMaterialNumber} pairedValue={materialDescription} onPair={setMaterialDescription} placeholder="Material number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>

                <div><label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Material Description <span className="text-rose-500">*</span></label><MasterOptionInput category="material_description" label="Material description" value={materialDescription} onChange={setMaterialDescription} pairedValue={materialNumber} onPair={setMaterialNumber} placeholder="Material description" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" /></div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Vendor Site Number
                  </label>
                  <MasterOptionInput category="vendor_site_number" label="Vendor site number" value={vendorSiteNumber} onChange={setVendorSiteNumber} placeholder="Vendor site number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    VAM Number <span className="text-rose-500">*</span>
                  </label>
                  <MasterOptionInput category="vam_number" label="VAM number" value={vamNumber} onChange={setVamNumber} placeholder="VAM number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>
              </div>

              {/* Grid row 3 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-5">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    PRO No. (PRD No.) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={proNumber}
                    onChange={e => setProNumber(e.target.value)}
                    placeholder="PRO / PRD number"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Freight Order
                  </label>
                  <input
                    type="text"
                    value={freightOrder}
                    onChange={e => setFreightOrder(e.target.value)}
                    placeholder="Freight order"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    No. of Pallets / Packages
                  </label>
                  <MasterOptionInput category="pallet_count" label="Number of pallets" value={String(numPackages)} onChange={value => setNumPackages(value)} placeholder="Number of pallets" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Plate Number (PL/CV No.) <span className="text-rose-500">*</span>
                  </label>
                  <MasterOptionInput category="plate_number" label="Plate number" value={plateNumber} onChange={setPlateNumber} placeholder="Plate number" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Retention / Disposal Date
                  </label>
                  <input
                    type="date"
                    value={retentionDate}
                    onChange={e => setRetentionDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Retention Status</label>
                  <select value={retentionStatus} onChange={e=>setRetentionStatus(e.target.value as typeof retentionStatus)} className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm">
                    <option value="Active">Active</option><option value="Semi-Active">Semi-Active</option><option value="Near Expiry">Near Expiry</option><option value="Disposal Due">Disposal Due</option>
                  </select>
                </div>
              </div>

              {/* Personnel Row: Operator, Encoder, Checker */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Operator / MHE Driver <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={operator}
                    onChange={e => setOperator(e.target.value)}
                    placeholder="Operator name"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Encoder
                  </label>
                  <input
                    type="text"
                    value={encoder}
                    onChange={e => setEncoder(e.target.value)}
                    placeholder="Encoder name"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                    Checker / Floor Verifier
                  </label>
                  <input
                    type="text"
                    value={checker}
                    onChange={e => setChecker(e.target.value)}
                    placeholder="Checker name"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
                  />
                </div>
              </div>
            </>
          )}

          {entryError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
              {entryError}
            </div>
          )}
          <div className="flex items-center justify-end border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={handleSaveEntry}
              disabled={savingEntry}
              className="px-8 py-3 rounded-xl bg-[#0A5C1D] hover:bg-[#084917] text-white font-heading text-base font-bold uppercase tracking-wider flex items-center space-x-2 transition-all shadow-md active:scale-95 disabled:cursor-wait disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{savingEntry ? 'Saving…' : 'Save Entry'}</span>
            </button>
          </div>
        </div>

        </div>
        <form onSubmit={handleSubmitForm} className="space-y-6">

        {/* 2. Storage Location Mapping: Zone -> Shelf -> Folder */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center space-x-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#0A5C1D]/10 text-[#0A5C1D] flex items-center justify-center font-bold text-xs">
                2
              </span>
              <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                Storage Location Mapping (Zone → Shelf → Folder)
              </h3>
            </div>
            <div className="flex items-center space-x-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Computed Tag:</span>
              <span className="px-2.5 py-1 rounded-md bg-[#0A5C1D] text-[#A8E0A8] font-heading font-black text-sm tracking-wider">
                {locationCode}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">Select BIN (Synced from Storage Locations)
              <StorageLocationSelect value={locationId} availableOnly onChange={(id,location)=>{setLocationId(id);setZone(location?.zone||'');setShelf(location?.shelf||'');setFolder(location?.folder||'');setPublishError('');}} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]" />
            </label>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">Target Week Folder (Max 7 files / week)
              <select
                value={archiveWeek}
                onChange={e => { setArchiveWeek(e.target.value ? Number(e.target.value) : ''); setPublishError(''); }}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
              >
                <option value="">Auto-assign next open week slot</option>
                {[1, 2, 3, 4].map(week => {
                  const count = selectedWeekCounts[week] || 0;
                  const isFull = count >= 7;
                  return (
                    <option key={week} value={week} disabled={isFull}>
                      Week {week} ({count}/7 files{isFull ? ' · Full' : ''})
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
          {selectedLocation && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
              <span>
                Month BIN Capacity: <strong className="text-slate-900">{selectedLocation.monthCount} / 28 files</strong>{' '}
                <span className={`ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${selectedLocation.monthStatus === 'Archived' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'}`}>
                  {selectedLocation.monthStatus}
                </span>
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                W1: {selectedWeekCounts[1]}/7 · W2: {selectedWeekCounts[2]}/7 · W3: {selectedWeekCounts[3]}/7 · W4: {selectedWeekCounts[4]}/7
              </span>
            </div>
          )}
          {publishError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
              {publishError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div><label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">Assigned custodian</label><input value={assignedCustodian} onChange={e=>setAssignedCustodian(e.target.value)} placeholder="Custodian name" className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-sm" /></div>
          </div>
        </div>

        {/* 3. Dynamic Repeatable Line Items */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center space-x-2.5">
              <span className="w-7 h-7 rounded-lg bg-[#0A5C1D]/10 text-[#0A5C1D] flex items-center justify-center font-bold text-xs">
                3
              </span>
              <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
                Dynamic Line Items (Batches, Dates & Quantity)
              </h3>
            </div>
            <button
              type="button"
              onClick={addLineItem}
              className="px-3 py-1.5 rounded-lg bg-[#0A5C1D] hover:bg-[#147426] text-white text-xs font-bold uppercase tracking-wider flex items-center space-x-1.5 transition-colors shadow-xs"
            >
              <Plus className="w-3.5 h-3.5 text-[#A8E0A8]" />
              <span>+ Add Line Item</span>
            </button>
          </div>

          <div className="space-y-3">
            {lineItems.map((item, index) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
              >
                <div className="sm:col-span-1 text-center font-heading font-bold text-xs text-slate-400">
                  #{index + 1}
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Batch Code
                  </label>
                  <input
                    type="text"
                    value={item.batchCode}
                    onChange={e => updateLineItem(item.id, 'batchCode', e.target.value)}
                    placeholder="Batch code"
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Production Date
                  </label>
                  <input
                    type="date"
                    value={item.prodDate}
                    onChange={e => updateLineItem(item.id, 'prodDate', e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Exp Date / SLED
                  </label>
                  <input
                    type="date"
                    value={item.expDate}
                    onChange={e => updateLineItem(item.id, 'expDate', e.target.value)}
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="block text-[10px] uppercase font-bold text-slate-500 mb-1">
                    Quantity
                  </label>
                  <input
                    type="text"
                    value={item.quantity}
                    onChange={e => updateLineItem(item.id, 'quantity', e.target.value)}
                    placeholder="Quantity and unit"
                    className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-[#0A5C1D]"
                  />
                </div>

                {/* Green trash delete icon button */}
                <div className="sm:col-span-1 flex justify-center pt-3 sm:pt-0">
                  <button
                    type="button"
                    onClick={() => removeLineItem(item.id)}
                    className="p-1.5 rounded-lg text-[#0A5C1D] hover:bg-emerald-100 active:bg-emerald-200 disabled:opacity-30 disabled:pointer-events-none transition-colors"
                    title="Delete row"
                  >
                    <Trash2 className="w-4 h-4 text-[#0A5C1D]" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 4. Remarks */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-4">
          <div className="flex items-center space-x-2.5 border-b border-slate-100 pb-3">
            <span className="w-7 h-7 rounded-lg bg-[#0A5C1D]/10 text-[#0A5C1D] flex items-center justify-center font-bold text-xs">
              4
            </span>
            <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">
              Remarks & Deviations (if found)
            </h3>
          </div>

          <div>
            <textarea
              rows={3}
              value={remarks}
              onChange={e => setRemarks(e.target.value)}
              placeholder="Add record remarks"
              className="w-full p-3.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
            />
          </div>

          {/* Form Bottom Publish Action (Dark button `#222222`) */}
          <div className="flex items-center justify-end pt-4 border-t border-slate-100">
            <button
              type="submit"
              className="px-8 py-3 rounded-xl bg-[#222222] hover:bg-black text-white font-heading text-base font-bold uppercase tracking-wider flex items-center space-x-2 transition-all shadow-md active:scale-95"
            >
              <Plus className="w-4 h-4 text-[#A8E0A8]" />
              <span>+ Publish Form to Archive</span>
            </button>
          </div>
        </div>
      </form>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="font-heading text-lg font-bold uppercase tracking-wider text-slate-900">Saved Pre-Print Entries</h3>
            <p className="text-xs text-slate-500">Open any saved unique code to view or print its form again.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:flex-1 lg:justify-end">
            <form onSubmit={submitEntrySearch} role="search" className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row lg:max-w-2xl">
              <input
                type="search"
                value={entrySearch}
                onChange={event => { setEntrySearch(event.target.value); setEntryFilter(event.target.value); setEntryPage(1); }}
                placeholder="Search Unique Code..."
                aria-label="Search saved pre-print entries"
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0A5C1D] focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]/20"
              />
              <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#222222] px-4 py-2 text-sm font-semibold text-white hover:bg-black"><Search className="h-4 w-4" />Search</button>
              {entrySearch.length > 0 && <button type="button" onClick={clearEntrySearch} className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><X className="h-4 w-4" />Clear</button>}
            </form>
            <span className="w-fit shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
              {entryFilter.trim() ? `${filteredLogEntries.length} of ${logEntries.length} entries` : `${logEntries.length} entries`}
            </span>
          </div>
        </div>
        {logEntries.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No pre-print log entries have been saved.</p>
        ) : filteredLogEntries.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No matching pre-print entries found</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
                <tr><th className="px-5 py-3 font-bold">Unique Code</th><th className="px-5 py-3 font-bold">Transaction</th><th className="px-5 py-3 font-bold">DR/INV No.</th><th className="px-5 py-3 font-bold">Created</th><th className="px-5 py-3 text-right font-bold">Form</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pageLogEntries.map(entry => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3"><button type="button" onClick={() => setPrePrintEntry(entry)} className="font-mono font-bold text-[#0A5C1D] hover:underline">{entry.uniqueCode}</button></td>
                    <td className="px-5 py-3 text-slate-700">{entry.transactionType}</td>
                    <td className="px-5 py-3 text-slate-600">{entry.drInvNumber || '—'}</td>
                    <td className="px-5 py-3 text-slate-500">{new Date(entry.createdAt.replace(' ', 'T') + 'Z').toLocaleString()}</td>
                    <td className="px-5 py-3 text-right"><button type="button" onClick={() => setPrePrintEntry(entry)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#0A5C1D] hover:text-[#0A5C1D]"><Printer className="h-3.5 w-3.5" />Open / Print</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Rows per page
            <select value={entryRowsPerPage} onChange={event => { setEntryRowsPerPage(Number(event.target.value)); setEntryPage(1); }} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800">
              {[5,10,20,50].map(count => <option key={count} value={count}>{count}</option>)}
            </select>
          </label>
          <nav aria-label="Saved pre-print entries pages" className="flex flex-wrap items-center justify-center gap-1">
            <button type="button" disabled={entryPage<=1} onClick={() => setEntryPage(page => Math.max(1,page-1))} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Prev</button>
            {Array.from({length:entryPageCount},(_,index)=>index+1).map(page => <button type="button" key={page} aria-current={page===entryPage?'page':undefined} onClick={() => setEntryPage(page)} className={`min-w-8 rounded-md border px-2.5 py-1.5 text-xs font-semibold ${page===entryPage?'border-[#0A5C1D] bg-[#0A5C1D] text-white':'border-slate-300 text-slate-700 hover:bg-slate-50'}`}>{page}</button>)}
            <button type="button" disabled={entryPage>=entryPageCount} onClick={() => setEntryPage(page => Math.min(entryPageCount,page+1))} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Next</button>
          </nav>
          <span className="text-center text-xs text-slate-500">Page {entryPage} of {entryPageCount}</span>
        </div>
      </section>

      {savedEntryPendingPrint && (
        <div role="status" className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-emerald-900">Log entry saved successfully</p>
            <p className="mt-1 text-xs text-emerald-800">Unique Code: <span className="font-mono font-bold">{savedEntryPendingPrint.uniqueCode}</span>. Open its preview before printing.</p>
          </div>
          <button type="button" onClick={() => setPrePrintEntry(savedEntryPendingPrint)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0A5C1D] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#084917]"><Printer className="h-4 w-4" />Print</button>
        </div>
      )}

      {/* Confirmation Modal */}
      <PublishConfirmationModal
        isOpen={!!publishedRecord}
        record={publishedRecord}
        onClose={() => setPublishedRecord(null)}
        onViewInFindFile={() => {
          setActiveTab('findfile');
        }}
      />

      {/* Log Count Modal */}
      <LogCountModal
        isOpen={isLogCountOpen}
        onClose={() => setIsLogCountOpen(false)}
      />
      <LogEntryPrintModal entry={prePrintEntry} onClose={() => setPrePrintEntry(null)} onSaveArchive={archiveLogEntry} />
    </div>
  );
};
