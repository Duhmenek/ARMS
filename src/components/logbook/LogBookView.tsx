import React, { useState, useMemo } from "react";
import { useApp } from "../../context/AppContext";
import { LogEntry, TransactionType } from "../../types";
import { LogEntryPrintModal } from "./LogEntryPrintModal";
import { MasterOptionInput } from "../common/MasterOptionInput";
import { StorageLocationSelect } from "../common/StorageLocationSelect";
import { ClipboardPenLine, Printer, Trash2, FileText, CheckCircle2, Search, ChevronLeft, ChevronRight } from "lucide-react";

const today = () => new Date().toISOString().slice(0, 10);

const CARGO_TYPES = ["PALLETIZED", "LOOSE", "CONTAINERIZED", "DRUMMED", "BAGGED", "CRATED", "BULK"];
const ACTIVITY_TYPES = ["STRIPPING/UNLOADING", "PUTAWAY", "ISSUANCE", "DISPATCH"] as const;
const VAN_TYPES = ["WV", "CV"] as const;

export const LogBookView: React.FC = () => {
  const { logEntries, createLogEntry, deleteLogEntry, archiveLogEntry } = useApp();

  const [transactionType, setTransactionType] = useState<TransactionType>("Inbound");
  const [date, setDate] = useState(today());
  const [materialNumber, setMaterialNumber] = useState("");
  const [materialDescription, setMaterialDescription] = useState("");

  // Inbound specific fields
  const [drInvNumber, setDrInvNumber] = useState("");
  const [vamNumber, setVamNumber] = useState("");
  const [po, setPo] = useState("");
  const [proNumber, setProNumber] = useState("");
  const [plateNumber, setPlateNumber] = useState("");
  const [locationId, setLocationId] = useState("");

  // Outbound specific fields (ADSIA Activity Report ALI-LFS-OPS-25-008 REV 00)
  const [destination, setDestination] = useState("");
  const [shippingLine, setShippingLine] = useState("");
  const [trucker, setTrucker] = useState("");
  const [vanPlateNumber, setVanPlateNumber] = useState("");
  const [cyLocation, setCyLocation] = useState("");
  const [vanType, setVanType] = useState<"WV" | "CV">("WV");
  const [sealNumber, setSealNumber] = useState("");
  const [foNumber, setFoNumber] = useState("");
  const [activityType, setActivityType] = useState<"STRIPPING/UNLOADING" | "PUTAWAY" | "ISSUANCE" | "DISPATCH">("STRIPPING/UNLOADING");
  const [cargoType, setCargoType] = useState("");
  const [checkedBy, setCheckedBy] = useState("");
  const [verifiedBy, setVerifiedBy] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  // Legacy fields (for backward compatibility with existing data)
  const [outboundTo, setOutboundTo] = useState("");
  const [driver, setDriver] = useState("");
  const [helper, setHelper] = useState("");
  const [siNumber, setSiNumber] = useState("");
  const [outboundNumber, setOutboundNumber] = useState("");
  const [typeOfMovement, setTypeOfMovement] = useState("OUTBOUND");
  const [startingTime, setStartingTime] = useState("");
  const [timeFinished, setTimeFinished] = useState("");
  const [operator, setOperator] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<LogEntry | null>(null);

  // Search and pagination for Saved Pre-Print Entries
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const ENTRIES_PER_PAGE = 10;

  const filteredEntries = useMemo(() => {
    if (!searchQuery.trim()) return logEntries;
    const query = searchQuery.toLowerCase().trim();
    return logEntries.filter(entry =>
      entry.uniqueCode.toLowerCase().includes(query) ||
      entry.materialNumber.toLowerCase().includes(query) ||
      entry.materialDescription.toLowerCase().includes(query) ||
      entry.date.toLowerCase().includes(query) ||
      entry.transactionType.toLowerCase().includes(query) ||
      // Outbound ADSIA fields
      (entry.destination && entry.destination.toLowerCase().includes(query)) ||
      (entry.shippingLine && entry.shippingLine.toLowerCase().includes(query)) ||
      (entry.trucker && entry.trucker.toLowerCase().includes(query)) ||
      (entry.vanPlateNumber && entry.vanPlateNumber.toLowerCase().includes(query)) ||
      (entry.cyLocation && entry.cyLocation.toLowerCase().includes(query)) ||
      (entry.sealNumber && entry.sealNumber.toLowerCase().includes(query)) ||
      (entry.foNumber && entry.foNumber.toLowerCase().includes(query)) ||
      (entry.activityType && entry.activityType.toLowerCase().includes(query)) ||
      (entry.cargoType && entry.cargoType.toLowerCase().includes(query)) ||
      // Legacy outbound fields
      (entry.outboundTo && entry.outboundTo.toLowerCase().includes(query)) ||
      (entry.driver && entry.driver.toLowerCase().includes(query)) ||
      (entry.proNumber && entry.proNumber.toLowerCase().includes(query)) ||
      (entry.drInvNumber && entry.drInvNumber.toLowerCase().includes(query)) ||
      (entry.po && entry.po.toLowerCase().includes(query)) ||
      (entry.vamNumber && entry.vamNumber.toLowerCase().includes(query)) ||
      (entry.plateNumber && entry.plateNumber.toLowerCase().includes(query))
    );
  }, [logEntries, searchQuery]);

  const totalPages = Math.ceil(filteredEntries.length / ENTRIES_PER_PAGE);
  const paginatedEntries = useMemo(() => {
    const start = (currentPage - 1) * ENTRIES_PER_PAGE;
    return filteredEntries.slice(start, start + ENTRIES_PER_PAGE);
  }, [filteredEntries, currentPage]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    
    // Outbound-specific validation for required fields
    if (transactionType === "Outbound") {
      const missingFields = [];
      if (!checkedBy.trim()) missingFields.push("CHECKED BY");
      if (!verifiedBy.trim()) missingFields.push("VERIFIED BY");
      if (!receivedBy.trim()) missingFields.push("RECEIVED BY");
      if (missingFields.length > 0) {
        setError(`Complete all required fields: ${missingFields.join(", ")}`);
        setSaving(false);
        return;
      }
    }
    
    try {
      const payload: any = {
        transactionType,
        date,
        materialNumber: transactionType === "Inbound" ? materialNumber.toUpperCase() : "",
        materialDescription: transactionType === "Inbound" ? materialDescription.toUpperCase() : "",
        po,
        drInvNumber,
        proNumber,
        vamNumber,
        plateNumber,
        locationId,
      };

      if (transactionType === "Outbound") {
        // ADSIA Activity Report fields (ALI-LFS-OPS-25-008 REV 00)
        payload.destination = destination.toUpperCase();
        payload.shippingLine = shippingLine.toUpperCase();
        payload.trucker = trucker.toUpperCase();
        payload.vanPlateNumber = vanPlateNumber.toUpperCase();
        payload.cyLocation = cyLocation.toUpperCase();
        payload.vanType = vanType;
        payload.sealNumber = sealNumber.toUpperCase();
        payload.foNumber = foNumber.toUpperCase();
        payload.activityType = activityType;
        payload.cargoType = cargoType;
        payload.checkedBy = checkedBy.toUpperCase();
        payload.verifiedBy = verifiedBy.toUpperCase();
        payload.receivedBy = receivedBy.toUpperCase();
        // Legacy fields for backward compatibility
        payload.outboundTo = destination.toUpperCase(); // Map destination to legacy outboundTo
        payload.driver = driver.toUpperCase();
        payload.helper = helper.toUpperCase();
        payload.siNumber = siNumber.toUpperCase();
        payload.outboundNumber = outboundNumber.toUpperCase();
        payload.typeOfMovement = typeOfMovement.toUpperCase();
        payload.startingTime = startingTime;
        payload.timeFinished = timeFinished;
        payload.operator = operator.toUpperCase();
      } else {
        payload.operator = "";
      }

      const saved = await createLogEntry(payload);
      setSelectedEntry(saved);
      // Reset form
      setMaterialNumber("");
      setMaterialDescription("");
      setDrInvNumber("");
      setVamNumber("");
      setPo("");
      setProNumber("");
      setPlateNumber("");
      setLocationId("");
      // Outbound fields reset
      setDestination("");
      setShippingLine("");
      setTrucker("");
      setVanPlateNumber("");
      setCyLocation("");
      setVanType("WV");
      setSealNumber("");
      setFoNumber("");
      setActivityType("STRIPPING/UNLOADING");
      setCargoType("");
      setCheckedBy("");
      setVerifiedBy("");
      setReceivedBy("");
      // Legacy fields reset
      setOutboundTo("");
      setDriver("");
      setHelper("");
      setSiNumber("");
      setOutboundNumber("");
      setTypeOfMovement("OUTBOUND");
      setStartingTime("");
      setTimeFinished("");
      setOperator("");
    } catch (err: any) {
      setError(err instanceof Error ? err.message : "Could not save log entry.");
    } finally {
      setSaving(false);
    }
  };

  const handleInputChange = (setter: (value: string) => void, value: string, isEmailOrPassword: boolean = false) => {
    setter(isEmailOrPassword ? value : value.toUpperCase());
  };

  const fieldClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-normal text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D] uppercase";
  const labelClass = "block text-[11px] font-bold uppercase tracking-wider text-slate-700";
  const requiredMark = <span className="text-rose-600 ml-0.5" aria-hidden="true">*</span>;

  return (
    <div className="space-y-8">
      {/* Form Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0A5C1D]/10 text-[#0A5C1D]">
            <ClipboardPenLine className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-heading text-xl font-bold uppercase tracking-wide text-slate-900">New Log Entry</h3>
            <p className="mt-1 text-xs text-slate-500">
              {transactionType === "Inbound" ? "Enter the required details for the Authority to Receive form." : "Enter the exact Activity Report details for Outbound dispatch."}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className={labelClass}>
              Select Transaction {requiredMark}
              <select
                required
                value={transactionType}
                onChange={e => setTransactionType(e.target.value as TransactionType)}
                className={fieldClass}
              >
                <option value="Inbound">Inbound</option>
                <option value="Outbound">Outbound</option>
              </select>
            </label>

            <label className={labelClass}>
              Date {requiredMark}
              <input required type="date" value={date} onChange={e => setDate(e.target.value)} className={fieldClass.replace("uppercase", "")} />
            </label>

            {transactionType === "Inbound" && (
              <>
                <label className={`${labelClass} sm:col-span-2`}>
                  Material No. {requiredMark}
                  <MasterOptionInput
                    category="material_number"
                    label="Material number"
                    value={materialNumber}
                    onChange={v => handleInputChange(setMaterialNumber, v)}
                    pairedValue={materialDescription}
                    onPair={v => handleInputChange(setMaterialDescription, v)}
                    className={fieldClass}
                    required
                  />
                </label>

                <label className={`${labelClass} sm:col-span-2`}>
                  Material Description {requiredMark}
                  <MasterOptionInput
                    category="material_description"
                    label="Material description"
                    value={materialDescription}
                    onChange={v => handleInputChange(setMaterialDescription, v)}
                    pairedValue={materialNumber}
                    onPair={v => handleInputChange(setMaterialNumber, v)}
                    className={fieldClass}
                    required
                  />
                </label>
              </>
            )}

            {transactionType === "Inbound" ? (
              <>
                <label className={labelClass}>
                  DR/INV No. {requiredMark}
                  <input required value={drInvNumber} onChange={e => handleInputChange(setDrInvNumber, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  VAM No.
                  <MasterOptionInput category="vam_number" label="VAM number" value={vamNumber} onChange={v => handleInputChange(setVamNumber, v)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PO / OBD No. {requiredMark}
                  <input required value={po} onChange={e => handleInputChange(setPo, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PRO No. {requiredMark}
                  <input required value={proNumber} onChange={e => handleInputChange(setProNumber, e.target.value)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  PL/CV No.
                  <MasterOptionInput category="plate_number" label="Plate number" value={plateNumber} onChange={v => handleInputChange(setPlateNumber, v)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  Storage BIN (Pre-Assign)
                  <StorageLocationSelect
                    allowEmpty
                    availableOnly
                    value={locationId}
                    onChange={setLocationId}
                    label="Pre-Print Storage BIN"
                    className={fieldClass}
                    trackType={transactionType}
                  />
                </label>
              </>
            ) : (
              <>
                {/* 4-Column Dispatch Header matching ADSIA Activity Report */}
                <label className={labelClass}>
                  DESTINATION {requiredMark}
                  <input required value={destination} onChange={e => handleInputChange(setDestination, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  SHIPPING LINE {requiredMark}
                  <input required value={shippingLine} onChange={e => handleInputChange(setShippingLine, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  TRUCKER {requiredMark}
                  <input required value={trucker} onChange={e => handleInputChange(setTrucker, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  VAN/PLATE NUMBER {requiredMark}
                  <input required value={vanPlateNumber} onChange={e => handleInputChange(setVanPlateNumber, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  CY LOCATION {requiredMark}
                  <input required value={cyLocation} onChange={e => handleInputChange(setCyLocation, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  TYPE (WV/CV) {requiredMark}
                  <select
                    required
                    value={vanType}
                    onChange={e => setVanType(e.target.value as "WV" | "CV")}
                    className={fieldClass}
                  >
                    <option value="WV">WV</option>
                    <option value="CV">CV</option>
                  </select>
                </label>
                <label className={labelClass}>
                  SEAL NUMBER {requiredMark}
                  <input required value={sealNumber} onChange={e => handleInputChange(setSealNumber, e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  FO NUMBER {requiredMark}
                  <input required value={foNumber} onChange={e => handleInputChange(setFoNumber, e.target.value)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  ACTIVITY TYPE {requiredMark}
                  <div className="flex flex-wrap gap-3">
                    {ACTIVITY_TYPES.map((activity) => (
                      <label key={activity} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="radio"
                          value={activity}
                          checked={activityType === activity}
                          onChange={() => setActivityType(activity)}
                          className="accent-[#0A5C1D] h-4 w-4"
                        />
                        <span className="text-sm font-medium text-slate-700">{activity}</span>
                      </label>
                    ))}
                  </div>
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  CARGO TYPE {requiredMark}
                  <select
                    required
                    value={cargoType}
                    onChange={e => setCargoType(e.target.value)}
                    className={fieldClass}
                  >
                    <option value="">Select Cargo Type</option>
                    {CARGO_TYPES.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  CHECKED BY: {transactionType === "Outbound" && requiredMark}
                  <input 
                    required={transactionType === "Outbound"}
                    value={checkedBy} 
                    onChange={e => handleInputChange(setCheckedBy, e.target.value)} 
                    className={fieldClass} 
                  />
                </label>
                <label className={labelClass}>
                  VERIFIED BY: {transactionType === "Outbound" && requiredMark}
                  <input 
                    required={transactionType === "Outbound"}
                    value={verifiedBy} 
                    onChange={e => handleInputChange(setVerifiedBy, e.target.value)} 
                    className={fieldClass} 
                  />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  RECEIVED BY: {transactionType === "Outbound" && requiredMark}
                  <input 
                    required={transactionType === "Outbound"}
                    value={receivedBy} 
                    onChange={e => handleInputChange(setReceivedBy, e.target.value)} 
                    className={fieldClass} 
                  />
                </label>
                {/* WH Location for storage assignment */}
                <label className={`${labelClass} sm:col-span-2`}>
                  STORAGE BIN (Pre-Assign)
                  <StorageLocationSelect
                    allowEmpty
                    availableOnly
                    value={locationId}
                    onChange={setLocationId}
                    label="Storage BIN"
                    className={fieldClass}
                  />
                </label>
              </>
            )}
          </div>

          {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

          <div className="flex justify-end border-t border-slate-100 pt-4">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#0A5C1D] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#084917] disabled:cursor-wait disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Entry"}
            </button>
          </div>
        </form>
      </section>

      {/* Saved Pre-Print Entries Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-heading text-lg font-bold uppercase tracking-wide text-slate-900">Saved Pre-Print Entries</h3>
          <div className="flex items-center gap-4">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{filteredEntries.length} total</span>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search entries..."
                value={searchQuery}
                onChange={e => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                className="w-64 pl-10 pr-4 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-700 uppercase font-heading font-bold tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Unique Code</th>
                <th className="px-4 py-3">Transaction</th>
                <th className="px-4 py-3">Material No. &amp; Description</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedEntries.map(entry => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono font-bold text-[#0A5C1D]">{entry.uniqueCode}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800">{entry.transactionType}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{entry.materialNumber}</div>
                    <div className="text-slate-500 truncate max-w-xs">{entry.materialDescription}</div>
                  </td>
                  <td className="px-4 py-3 font-mono">{entry.date}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                      entry.status === "Archived" ? "bg-blue-100 text-blue-800" : "bg-amber-100 text-amber-800"
                    }`}>
                      {entry.status === "Archived" ? <CheckCircle2 className="w-3 h-3" /> : <FileText className="w-3 h-3" />}
                      {entry.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedEntry(entry)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#0A5C1D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#084917]"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Print / Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteLogEntry(entry.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete Entry"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {paginatedEntries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-400">
                    {searchQuery ? "No matching pre-print log entries found." : "No pre-print log entries created yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between">
            <span className="text-sm text-slate-500">
              Page {currentPage} of {totalPages} ({filteredEntries.length} entries)
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="p-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="p-2 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Print / Archive Modal */}
      <LogEntryPrintModal
        entry={selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onSaveArchive={async (id, completion) => {
          const saved = await archiveLogEntry(id, completion);
          setSelectedEntry(saved);
          return saved;
        }}
      />
    </div>
  );
};