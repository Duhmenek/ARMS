
import React, { useState } from "react";
import { useApp } from "../../context/AppContext";
import { LogEntry, TransactionType } from "../../types";
import { LogEntryPrintModal } from "./LogEntryPrintModal";
import { MasterOptionInput } from "../common/MasterOptionInput";
import { StorageLocationSelect } from "../common/StorageLocationSelect";
import { ClipboardPenLine, Printer, Trash2, FileText, CheckCircle2 } from "lucide-react";

const today = () => new Date().toISOString().slice(0, 10);

export const LogBookView: React.FC = () => {
  const { logEntries, createLogEntry, deleteLogEntry } = useApp();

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

  // Outbound specific fields
  const [outboundTo, setOutboundTo] = useState("");
  const [trucker, setTrucker] = useState("");
  const [driver, setDriver] = useState("");
  const [helper, setHelper] = useState("");
  const [siNumber, setSiNumber] = useState("");
  const [sealNumber, setSealNumber] = useState("");
  const [outboundNumber, setOutboundNumber] = useState("");
  const [typeOfMovement, setTypeOfMovement] = useState("OUTBOUND");
  const [startingTime, setStartingTime] = useState("");
  const [timeFinished, setTimeFinished] = useState("");
  const [cargoType, setCargoType] = useState("");
  const [checkedBy, setCheckedBy] = useState("");
  const [verifiedBy, setVerifiedBy] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [operator, setOperator] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedEntry, setSelectedEntry] = useState<LogEntry | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload: any = {
        transactionType,
        date,
        materialNumber,
        materialDescription,
        po,
        drInvNumber,
        proNumber,
        vamNumber,
        plateNumber,
        locationId,
      };

      if (transactionType === "Outbound") {
        payload.outboundTo = outboundTo;
        payload.trucker = trucker;
        payload.driver = driver;
        payload.helper = helper;
        payload.siNumber = siNumber;
        payload.sealNumber = sealNumber;
        payload.outboundNumber = outboundNumber;
        payload.typeOfMovement = typeOfMovement;
        payload.startingTime = startingTime;
        payload.timeFinished = timeFinished;
        payload.cargoType = cargoType;
        payload.checkedBy = checkedBy;
        payload.verifiedBy = verifiedBy;
        payload.receivedBy = receivedBy;
        payload.operator = operator;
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
      setOutboundTo("");
      setTrucker("");
      setDriver("");
      setHelper("");
      setSiNumber("");
      setSealNumber("");
      setOutboundNumber("");
      setStartingTime("");
      setTimeFinished("");
      setCargoType("");
      setCheckedBy("");
      setVerifiedBy("");
      setReceivedBy("");
      setOperator("");
    } catch (err: any) {
      setError(err instanceof Error ? err.message : "Could not save log entry.");
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = "mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-normal text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]";
  const labelClass = "block text-[11px] font-bold uppercase tracking-wider text-slate-700";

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
              Select Transaction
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
              Date
              <input required type="date" value={date} onChange={e => setDate(e.target.value)} className={fieldClass} />
            </label>

            <label className={`${labelClass} sm:col-span-2`}>
              Material No.
              <MasterOptionInput
                category="material_number"
                label="Material number"
                value={materialNumber}
                onChange={setMaterialNumber}
                pairedValue={materialDescription}
                onPair={setMaterialDescription}
                className={fieldClass}
              />
            </label>

            <label className={`${labelClass} sm:col-span-2`}>
              Material Description
              <MasterOptionInput
                category="material_description"
                label="Material description"
                value={materialDescription}
                onChange={setMaterialDescription}
                pairedValue={materialNumber}
                onPair={setMaterialNumber}
                className={fieldClass}
              />
            </label>

            {transactionType === "Inbound" ? (
              <>
                <label className={labelClass}>
                  DR/INV No.
                  <input required value={drInvNumber} onChange={e => setDrInvNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  VAM No.
                  <MasterOptionInput category="vam_number" label="VAM number" value={vamNumber} onChange={setVamNumber} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PO / OBD No.
                  <input required value={po} onChange={e => setPo(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PRO No.
                  <input required value={proNumber} onChange={e => setProNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  PL/CV No.
                  <MasterOptionInput category="plate_number" label="Plate number" value={plateNumber} onChange={setPlateNumber} className={fieldClass} />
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
                  />
                </label>
              </>
            ) : (
              <>
                <label className={labelClass}>
                  TO:
                  <input required value={outboundTo} onChange={e => setOutboundTo(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PRO #:
                  <input required value={proNumber} onChange={e => setProNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  TRUCKER:
                  <input required value={trucker} onChange={e => setTrucker(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  DRIVER:
                  <input required value={driver} onChange={e => setDriver(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  HELPER:
                  <input value={helper} onChange={e => setHelper(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PLATE #:
                  <MasterOptionInput category="plate_number" label="Plate number" value={plateNumber} onChange={setPlateNumber} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  DR #:
                  <input required value={drInvNumber} onChange={e => setDrInvNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  SI #:
                  <input value={siNumber} onChange={e => setSiNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  SEAL #:
                  <input value={sealNumber} onChange={e => setSealNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  OUTBOUND #:
                  <input required value={outboundNumber} onChange={e => setOutboundNumber(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  PO #:
                  <input required value={po} onChange={e => setPo(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  TYPE OF MOVEMENT:
                  <input value={typeOfMovement} onChange={e => setTypeOfMovement(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  WH LOCATION:
                  <StorageLocationSelect
                    allowEmpty
                    availableOnly
                    value={locationId}
                    onChange={setLocationId}
                    label="WH Location BIN"
                    className={fieldClass}
                  />
                </label>
                <label className={labelClass}>
                  STARTING TIME:
                  <input type="time" value={startingTime} onChange={e => setStartingTime(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  TIME FINISHED:
                  <input type="time" value={timeFinished} onChange={e => setTimeFinished(e.target.value)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  CARGO TYPE:
                  <input value={cargoType} onChange={e => setCargoType(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  CHECKED BY:
                  <input value={checkedBy} onChange={e => setCheckedBy(e.target.value)} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  VERIFIED BY:
                  <input value={verifiedBy} onChange={e => setVerifiedBy(e.target.value)} className={fieldClass} />
                </label>
                <label className={`${labelClass} sm:col-span-2`}>
                  RECEIVED BY:
                  <input value={receivedBy} onChange={e => setReceivedBy(e.target.value)} className={fieldClass} />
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
              {saving ? "Saving…" : "Save Entry"}
            </button>
          </div>
        </form>
      </section>

      {/* Saved Pre-Print Entries Table */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="font-heading text-lg font-bold uppercase tracking-wide text-slate-900">Saved Pre-Print Entries</h3>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{logEntries.length} total</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-700 uppercase font-heading font-bold tracking-wider text-[11px] border-b border-slate-200">
              <tr>
                <th className="px-4 py-3">Unique Code</th>
                <th className="px-4 py-3">Transaction</th>
                <th className="px-4 py-3">Material No. & Description</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logEntries.map(entry => (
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
              {logEntries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-slate-400">
                    No pre-print log entries created yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Print / Archive Modal */}
      <LogEntryPrintModal
        entry={selectedEntry}
        onClose={() => setSelectedEntry(null)}
        onSaveArchive={async (id, completion) => {
          // handled in context
          const saved = await useApp().archiveLogEntry(id, completion);
          setSelectedEntry(saved);
          return saved;
        }}
      />
    </div>
  );
};

