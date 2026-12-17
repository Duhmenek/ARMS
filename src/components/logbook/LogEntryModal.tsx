import React, { useState } from 'react';
import { ClipboardPenLine } from 'lucide-react';
import { LogEntry, LogEntryCreateInput, TransactionType } from '../../types';
import { MasterOptionInput } from '../common/MasterOptionInput';
import { StorageLocationSelect } from '../common/StorageLocationSelect';

interface LogEntryFormProps {
  onSave: (entry: LogEntryCreateInput) => Promise<LogEntry>;
  onSaved: (entry: LogEntry) => void;
}

const today = () => new Date().toISOString().slice(0, 10);
const emptyEntry = (): LogEntryCreateInput => ({
  transactionType: 'Inbound', materialNumber: '', materialDescription: '', date: today(), drInvNumber: '',
  vamNumber: '', operator: '', po: '', proNumber: '', plateNumber: '', locationId: '',
  plant: '', vendorSiteNo: '', vamChecking: '', trucking: '',
});
const fieldClass = 'mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5C1D]';
const labelClass = 'block text-[11px] font-bold uppercase tracking-wider text-slate-700';

export const LogEntryModal: React.FC<LogEntryFormProps> = ({ onSave, onSaved }) => {
  const [form, setForm] = useState<LogEntryCreateInput>(emptyEntry);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const setField = <K extends keyof LogEntryCreateInput,>(field: K, value: LogEntryCreateInput[K]) => setForm(current => ({ ...current, [field]: value }));
  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError('');
    try { const saved = await onSave(form); onSaved(saved); setForm(emptyEntry()); }
    catch (saveError) { setError(saveError instanceof Error ? saveError.message : 'Could not save the log entry.'); }
    finally { setSaving(false); }
  };

  return <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
    <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0A5C1D]/10 text-[#0A5C1D]"><ClipboardPenLine className="h-5 w-5" /></div>
      <div><h3 className="font-heading text-xl font-bold uppercase tracking-wide text-slate-900">New Log Entry</h3><p className="mt-1 text-xs text-slate-500">Enter the required details for the Authority to Receive form.</p></div>
    </div>
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className={labelClass}>Select Transaction<select required value={form.transactionType} onChange={event => setField('transactionType', event.target.value as TransactionType)} className={fieldClass}><option value="Inbound">Inbound</option><option value="Outbound">Outbound</option></select></label>
        <label className={labelClass}>Date<input required type="date" value={form.date} onChange={event => setField('date', event.target.value)} className={fieldClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>Material No.<MasterOptionInput category="material_number" label="Material number" value={form.materialNumber} onChange={value=>setField('materialNumber',value)} pairedValue={form.materialDescription} onPair={value=>setField('materialDescription',value)} className={fieldClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>Material Description<MasterOptionInput category="material_description" label="Material description" value={form.materialDescription} onChange={value=>setField('materialDescription',value)} pairedValue={form.materialNumber} onPair={value=>setField('materialNumber',value)} className={fieldClass} /></label>
        <label className={labelClass}>DR/INV No.<input required value={form.drInvNumber} onChange={event => setField('drInvNumber', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>VAM No.<MasterOptionInput category="vam_number" label="VAM number" value={form.vamNumber} onChange={value=>setField('vamNumber',value)} className={fieldClass} /></label>
        <label className={labelClass}>Operator<input required value={form.operator} onChange={event => setField('operator', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>PO / OBD No.<input required value={form.po} onChange={event => setField('po', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>PRO No.<input required value={form.proNumber} onChange={event => setField('proNumber', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>PL/CV No.<MasterOptionInput category="plate_number" label="Plate number" value={form.plateNumber} onChange={value=>setField('plateNumber',value)} className={fieldClass} /></label>
        <label className={labelClass}>Plant<input value={form.plant || ''} onChange={event => setField('plant', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>Vendor Site No.<input value={form.vendorSiteNo || ''} onChange={event => setField('vendorSiteNo', event.target.value)} className={fieldClass} /></label>
        <label className={labelClass}>VAM Checking<select value={form.vamChecking || ''} onChange={event => setField('vamChecking', event.target.value as 'YES' | 'NO' | '')} className={fieldClass}><option value="">Select</option><option value="YES">YES</option><option value="NO">NO</option></select></label>
        <label className={labelClass}>Trucking<input value={form.trucking || ''} onChange={event => setField('trucking', event.target.value)} className={fieldClass} /></label>
        <label className={`${labelClass} sm:col-span-2`}>Storage BIN (Pre-Assign)<StorageLocationSelect allowEmpty availableOnly value={form.locationId || ''} onChange={id => setField('locationId', id)} label="Pre-Print Storage BIN" className={fieldClass} /></label>
      </div>
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
      <div className="flex justify-end border-t border-slate-100 pt-4"><button type="submit" disabled={saving} className="rounded-lg bg-[#0A5C1D] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#084917] disabled:cursor-wait disabled:opacity-60">{saving ? 'Saving…' : 'Save Entry'}</button></div>
    </form>
  </section>;
};
