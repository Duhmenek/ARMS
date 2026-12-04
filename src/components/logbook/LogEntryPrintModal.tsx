import React, { useEffect, useState } from 'react';
import { LogEntry, LogEntryBatchRow, LogEntryBreakdown, LogEntryCompletionInput } from '../../types';
import { Printer, X, Pencil, Save, Ban } from 'lucide-react';
import { MasterOptionInput } from '../common/MasterOptionInput';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import { useApp } from '../../context/AppContext';

const CARGO_TYPES = ['PALLETIZED', 'LOOSE', 'CONTAINERIZED', 'DRUMMED', 'BAGGED', 'CRATED', 'BULK'];
const ACTIVITY_TYPES = ['STRIPPING/UNLOADING', 'PUTAWAY', 'ISSUANCE', 'DISPATCH'] as const;
const VAN_TYPES = ['WV', 'CV'] as const;
const OUTBOUND_MOVEMENT_TYPES = ['OUTBOUND', 'TRANSFER', 'RETURN', 'DISPOSAL'] as const;

// ADSIA Activity Report - 14 column headers for item breakdown
const ITEM_COLUMNS = [
  { key: 'qty', label: 'QTY.', width: '5%' },
  { key: 'uom', label: 'UOM', width: '5%' },
  { key: 'itemCode', label: 'ITEM CODE', width: '8%' },
  { key: 'description', label: 'DESCRIPTION', width: '20%' },
  { key: 'batch', label: 'BATCH #', width: '8%' },
  { key: 'pd', label: 'PD', width: '5%' },
  { key: 'ed', label: 'ED', width: '5%' },
  { key: 'palletNo', label: 'PALLET NO.', width: '8%' },
  { key: 'totalCases', label: 'TOTAL CASES', width: '8%' },
  { key: 'totalWeight', label: 'TOTAL WEIGHT (KG)', width: '8%' },
  { key: 'volume', label: 'VOLUME (CBM)', width: '7%' },
  { key: 'remarks', label: 'REMARKS', width: '13%' },
];

interface LogEntryPrintModalProps {
  entry: LogEntry | null;
  isOpen?: boolean;
  onClose: () => void;
  onPrint?: (entry: LogEntry) => void;
  onSave?: (entry: LogEntryCompletionInput) => Promise<void>;
  onSaveArchive?: (id: string, completion: LogEntryCompletionInput) => Promise<LogEntry>;
}

export function LogEntryPrintModal({ entry: initialEntry, isOpen, onClose, onPrint, onSave, onSaveArchive }: LogEntryPrintModalProps) {
  // Derive isOpen from entry if not explicitly provided
  const derivedIsOpen = isOpen ?? (initialEntry !== null);
  const effectiveIsOpen = derivedIsOpen;
  const { storageLocations } = useApp();
  const [currentEntry, setCurrentEntry] = useState<LogEntry | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<LogEntryCompletionInput>>({});
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (initialEntry) {
      setCurrentEntry(initialEntry);
      setDraft({});
      setEditing(false);
    } else {
      setCurrentEntry(null);
    }
  }, [initialEntry]);

  if (!currentEntry || !effectiveIsOpen) return null;

  const handleInputChange = (field: string, value: string) => {
    setDraft(prev => ({ ...prev, [field]: value.toUpperCase() }));
  };

  const handleCheckboxChange = (field: string, checked: boolean) => {
    setDraft(prev => ({ ...prev, [field]: checked }));
  };

  const handleSave = async () => {
    const completionInput: LogEntryCompletionInput = {
      uniqueCode: currentEntry.uniqueCode,
      ...draft,
    } as LogEntryCompletionInput;
    await onSave?.(completionInput);
    setEditing(false);
  };

  const handlePrint = () => {
    setPrinting(true);
    // Tag <body> so the @media print rules in index.css can isolate
    // #arms-print-sheet even in engines without :has() selector support.
    document.body.classList.add('arms-printing-log');
    setTimeout(() => {
      try {
        window.print();
        onPrint?.(currentEntry);
      } finally {
        document.body.classList.remove('arms-printing-log');
        setPrinting(false);
      }
    }, 100);
  };

  const getFieldValue = (field: keyof LogEntryCompletionInput) => {
    if (editing && draft[field] !== undefined) return draft[field];
    return currentEntry[field as keyof LogEntry] ?? '';
  };

  const renderOutboundForm = () => (
    <>
      {/* TOP BANNER */}
      <header className='flex items-center justify-between gap-4 border-b-2 border-slate-900 bg-[#0A5C1D] px-4 py-3 text-white print:bg-[#0A5C1D]'>
        <div>
          <p className='text-[7px] font-bold uppercase tracking-[0.2em] text-white/80'>ADSIA LOGISTICS, INC. · ACTIVITY REPORT</p>
          <h1 className='mt-0.5 font-heading text-xl font-extrabold uppercase tracking-wide'>ACTIVITY REPORT</h1>
          <p className='text-[8px] font-bold uppercase tracking-[0.1em] text-white/70 mt-0.5'>ALI-LFS-OPS-25-008 REV 00</p>
        </div>
        <div className='shrink-0 text-right'>
          <p className='text-[7px] font-bold uppercase tracking-[0.15em] text-white/80'>Document No.</p>
          <p className='mt-0.5 font-mono text-lg font-black tracking-wider'>{currentEntry.uniqueCode}</p>
        </div>
      </header>

      {/* 4-COLUMN DISPATCH HEADER */}
      <section className='grid grid-cols-4 gap-2 border-b border-slate-900 px-3 py-2 text-[9px]'>
        {/* Col 1 */}
        <div className='space-y-1 border-r border-slate-800 pr-2'>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>DESTINATION:</span>
            {editing ? (
              <input value={draft.destination || ''} onChange={e => handleInputChange('destination', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.destination || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>SHIPPING LINE:</span>
            {editing ? (
              <input value={draft.shippingLine || ''} onChange={e => handleInputChange('shippingLine', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.shippingLine || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>DATE:</span>
            {editing ? (
              <input type='date' value={draft.date || ''} onChange={e => handleInputChange('date', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.date || '\u2014'}</span>
            )}
          </div>
        </div>
        {/* Col 2 */}
        <div className='space-y-1 border-r border-slate-800 pr-2'>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>TRUCKER:</span>
            {editing ? (
              <input value={draft.trucker || ''} onChange={e => handleInputChange('trucker', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.trucker || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>VAN/PLATE #:</span>
            {editing ? (
              <input value={draft.vanPlateNumber || ''} onChange={e => handleInputChange('vanPlateNumber', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.vanPlateNumber || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>CY LOCATION:</span>
            {editing ? (
              <input value={draft.cyLocation || ''} onChange={e => handleInputChange('cyLocation', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.cyLocation || '\u2014'}</span>
            )}
          </div>
        </div>
        {/* Col 3 */}
        <div className='space-y-1 border-r border-slate-800 pr-2'>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>TYPE:</span>
            {editing ? (
              <select value={draft.vanType || ''} onChange={e => handleInputChange('vanType', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none'>
                <option value=''>SELECT</option>
                {VAN_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.vanType || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>SEAL #:</span>
            {editing ? (
              <input value={draft.sealNumber || ''} onChange={e => handleInputChange('sealNumber', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.sealNumber || '\u2014'}</span>
            )}
          </div>
          <div className='flex items-baseline gap-1'>
            <span className='font-bold uppercase text-[7px] text-slate-600'>FO #:</span>
            {editing ? (
              <input value={draft.foNumber || ''} onChange={e => handleInputChange('foNumber', e.target.value)} className='flex-1 border-b border-slate-800 px-0.5 text-[9px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.foNumber || '\u2014'}</span>
            )}
          </div>
        </div>
        {/* Col 4 */}
        <div className='space-y-1'>
          <div>
            <span className='font-bold uppercase text-[7px] text-slate-600 block'>ACTIVITY:</span>
            {editing ? (
              <div className='flex flex-wrap gap-1 mt-0.5'>
                {ACTIVITY_TYPES.map(type => (
                  <label key={type} className='inline-flex items-center gap-1 cursor-pointer'>
                    <input
                      type='radio'
                      name='activityType'
                      value={type}
                      checked={draft.activityType === type}
                      onChange={e => handleInputChange('activityType', e.target.value)}
                      className='w-3 h-3 text-[#0A5C1D] border-slate-800 focus:ring-[#0A5C1D]'
                    />
                    <span className='text-[7px] font-bold text-slate-900'>{type}</span>
                  </label>
                ))}
              </div>
            ) : (
              <span className='text-[9px] font-bold text-slate-900'>{currentEntry.activityType || '\u2014'}</span>
            )}
          </div>
        </div>
      </section>

      {/* 14-COLUMN ITEM BREAKDOWN TABLE */}
      <section className='border-b border-slate-900 px-3 py-1.5 overflow-x-auto'>
        <table className='w-full border-collapse text-[7px] min-w-[1100px]'>
          <thead>
            <tr className='bg-slate-100 text-[6px] font-extrabold uppercase tracking-wider text-slate-700'>
              {ITEM_COLUMNS.map(col => (
                <th key={col.key} className='border border-slate-900 px-1 py-1 text-center' style={{ width: col.width }}>
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className='text-[8px] font-bold text-slate-900'>
            {[...Array(12).keys()].map((idx) => (
              <tr key={'item-' + idx}>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : '\u2014'}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
                <td className='border border-slate-800 px-1 py-1 text-center'>{editing ? <input type='text' value={''} onChange={e=>{}} className='w-full text-center text-[8px] font-bold border-none focus:outline-none bg-transparent' /> : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* BOTTOM CHECKLISTS */}
      <section className='grid grid-cols-3 gap-2 border-b border-slate-900 px-3 py-2 text-[8px]'>
        {/* VAN/TRUCK CHECKLIST */}
        <div className='border-r border-slate-800 pr-2 space-y-1'>
          <div className='font-bold uppercase text-[7px] text-slate-600 border-b border-slate-800 pb-1'>VAN / TRUCK CONDITION</div>
          <div className='grid grid-cols-2 gap-1 text-[7px]'>
            <span className='font-bold text-slate-700'>BEFORE LOADING</span>
            <span className='font-bold text-slate-700'>AFTER LOADING</span>
            {['BODY', 'FLOOR', 'ROOF', 'DOORS', 'LIGHTS', 'TIRES', 'BRAKES', 'MIRRORS'].map(item => (
              <React.Fragment key={item}>
                <label className='flex items-center gap-1 cursor-pointer'>
                  <input type='checkbox' className='w-3 h-3 text-[#0A5C1D] border-slate-800' />
                  <span className='text-slate-900'>{item}</span>
                </label>
                {editing ? (
                  <label className='flex items-center gap-1 cursor-pointer'>
                    <input type='checkbox' className='w-3 h-3 text-[#0A5C1D] border-slate-800' />
                    <span className='text-slate-900'>{item}</span>
                  </label>
                ) : (
                  <span className='text-slate-400'>{item}</span>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
        {/* MATERIAL CONDITION */}
        <div className='border-r border-slate-800 pr-2 space-y-1'>
          <div className='font-bold uppercase text-[7px] text-slate-600 border-b border-slate-800 pb-1'>MATERIAL CONDITION</div>
          <div className='space-y-1 text-[7px]'>
            {['PACKAGING INTACT', 'NO VISIBLE DAMAGE', 'LABELS LEGIBLE', 'SEALS INTACT', 'QUANTITY MATCHES', 'WEIGHT VERIFIED'].map(item => (
              <label key={item} className='flex items-center gap-1 cursor-pointer'>
                <input type='checkbox' className='w-3 h-3 text-[#0A5C1D] border-slate-800' />
                <span className='text-slate-900'>{item}</span>
              </label>
            ))}
          </div>
        </div>
        {/* PALLET TRUCK */}
        <div className='space-y-1'>
          <div className='font-bold uppercase text-[7px] text-slate-600 border-b border-slate-800 pb-1'>PALLET TRUCK CONDITION</div>
          <div className='space-y-1 text-[7px]'>
            {['FORKS OK', 'HYDRAULICS OK', 'WHEELS OK', 'LOAD CAPACITY OK', 'SAFETY LATCH OK'].map(item => (
              <label key={item} className='flex items-center gap-1 cursor-pointer'>
                <input type='checkbox' className='w-3 h-3 text-[#0A5C1D] border-slate-800' />
                <span className='text-slate-900'>{item}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* TAGALOG ATTESTATION */}
      <section className='border-b border-slate-900 px-3 py-2 text-[7px] leading-relaxed'>
        <p className='font-bold uppercase text-slate-600 mb-1'>ATTESTATION / PATUNAY</p>
        <p className='text-slate-900'>
          'AKO AY NAGPAPATUNAY NA ANG LAHAT NG NAKALAGAY SA ITAAS NA IMPORMASYON AY TUMPAK AT KUMPLETO AYON SA AKING ALAM. ANG PAGLABAG SA KATOTOHANAN AY MAARING MAGDULOT NG PARUSANG PAMBATAS.'
        </p>
        <p className='text-slate-900 mt-1'>
          'I ATTEST THAT ALL INFORMATION STATED ABOVE IS TRUE AND COMPLETE TO THE BEST OF MY KNOWLEDGE. ANY FALSIFICATION MAY RESULT IN LEGAL PENALTIES.'
        </p>
      </section>

      {/* CORRECTIVE ACTION / REMARKS */}
      <section className='border-b border-slate-900 px-3 py-2 text-[8px]'>
        <div className='grid grid-cols-2 gap-2'>
          <div className='border-r border-slate-800 pr-2'>
            <div className='font-bold uppercase text-[7px] text-slate-600 mb-1'>CORRECTIVE ACTION / KORAPTIBONG AKSYON</div>
            {editing ? (
              <textarea value={draft.correctiveAction || ''} onChange={e => handleInputChange('correctiveAction', e.target.value)} rows={3} className='w-full border border-slate-800 px-1 py-1 text-[8px] font-bold text-slate-900 focus:outline-none resize-none' />
            ) : (
              <div className='min-h-[60px] border border-slate-800 px-1 py-1 text-[8px] font-bold text-slate-900'>{currentEntry.correctiveAction || '\u2014'}</div>
            )}
          </div>
          <div>
            <div className='font-bold uppercase text-[7px] text-slate-600 mb-1'>REMARKS / TALA</div>
            {editing ? (
              <textarea value={draft.remarks || ''} onChange={e => handleInputChange('remarks', e.target.value)} rows={3} className='w-full border border-slate-800 px-1 py-1 text-[8px] font-bold text-slate-900 focus:outline-none resize-none' />
            ) : (
              <div className='min-h-[60px] border border-slate-800 px-1 py-1 text-[8px] font-bold text-slate-900'>{currentEntry.remarks || '\u2014'}</div>
            )}
          </div>
        </div>
      </section>

      {/* 4-COLUMN SIGN-OFF */}
      <section className='grid grid-cols-4 gap-2 px-3 py-2 text-[7px] text-center'>
        {[
          { label: 'PREPARED BY', sub: 'Checker / ADSIA Representative', field: 'preparedBy' as const },
          { label: 'CHECKED BY', sub: 'ADSIA Logistics Warehouse Supervisor', field: 'checkedBy' as const },
          { label: 'APPROVED BY', sub: 'ADSIA Logistics Operations Manager', field: 'approvedBy' as const },
          { label: 'RECEIVED BY', sub: 'Customer / Driver / Signature Over Printed Name', field: 'receivedBy' as const },
        ].map(sign => (
          <div key={sign.field} className='border border-slate-800 p-2 h-[70px] flex flex-col justify-between'>
            <div>
              <div className='font-bold uppercase text-[6px] text-slate-600'>{sign.label}</div>
              <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>{sign.sub}</div>
            </div>
            {editing ? (
              <input value={draft[sign.field] || ''} onChange={e => handleInputChange(sign.field, e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
            ) : (
              <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{String((currentEntry[sign.field] as string | undefined) ?? '\u2014')}</div>
            )}
          </div>
        ))}
      </section>

      <footer className='border-t border-slate-900 px-2 py-1 text-right text-[6px] font-bold mt-2'>1 of 1</footer>
    </>
  );

  return (
    <div className='arms-print-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
      <article id='arms-print-sheet' className={`m-4 border-2 border-slate-900 bg-white text-slate-900 sm:m-7 max-h-[95vh] overflow-y-auto ${currentEntry.transactionType === 'Outbound' ? 'arms-print-outbound' : ''}`}>
        {currentEntry.transactionType === 'Outbound' ? (
          renderOutboundForm()
        ) : (
          // Inbound form (existing)
          <>
            <header className='flex items-center justify-between gap-4 border-b-2 border-slate-900 bg-[#0A5C1D] px-4 py-3 text-white print:bg-[#0A5C1D]'>
              <div><p className='text-[7px] font-bold uppercase tracking-[0.2em] text-white/80'>ARMS · Authority to Receive</p><h1 className='mt-0.5 font-heading text-xl font-extrabold uppercase tracking-wide'>AUTHORITY TO RECEIVE</h1><p className='text-[8px] font-bold uppercase tracking-[0.1em] text-white/70 mt-0.5'>ALI-LFS-OPS-25-008 REV 00</p></div>
              <div className='shrink-0 text-right'><p className='text-[7px] font-bold uppercase tracking-[0.15em] text-white/80'>Document No.</p><p className='mt-0.5 font-mono text-lg font-black tracking-wider'>{currentEntry.uniqueCode}</p></div>
            </header>
          </>
        )}
      </article>

      {/* Toolbar */}
      <div className='arms-print-toolbar print:hidden fixed bottom-4 right-4 flex gap-2 z-50'>
        {editing ? (
          <>
            <button onClick={handleSave} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition'>Save</button>
            <button onClick={() => setEditing(false)} className='px-4 py-2 bg-slate-200 text-slate-900 text-sm font-bold rounded shadow hover:bg-slate-300 transition'>Cancel</button>
          </>
        ) : (
          <>
            <button onClick={handlePrint} disabled={printing} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition flex items-center gap-2'>
              <Printer className='w-4 h-4' />
              {printing ? 'Printing...' : 'Print'}
            </button>
            <button onClick={() => setEditing(true)} className='px-4 py-2 bg-slate-900 text-white text-sm font-bold rounded shadow hover:bg-slate-800 transition flex items-center gap-2'>
              <Pencil className='w-4 h-4' /> Edit
            </button>
            <button onClick={onClose} className='px-4 py-2 bg-slate-200 text-slate-900 text-sm font-bold rounded shadow hover:bg-slate-300 transition flex items-center gap-2'>
              <X className='w-4 h-4' /> Close
            </button>
          </>
        )}
      </div>
    </div>
  );
}
