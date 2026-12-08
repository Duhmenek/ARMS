import React, { useEffect, useRef, useState } from 'react';
import { LogEntry, LogEntryBatchRow, LogEntryBreakdown, LogEntryBreakdownBox, LogEntryCompletionInput } from '../../types';
import { Printer, X, Pencil, Save, Ban } from 'lucide-react';
import { MasterOptionInput } from '../common/MasterOptionInput';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import { useApp } from '../../context/AppContext';

const CARGO_TYPES = ['PALLETIZED', 'LOOSE', 'CONTAINERIZED', 'DRUMMED', 'BAGGED', 'CRATED', 'BULK'];
const ACTIVITY_TYPES = ['STRIPPING/UNLOADING', 'PUTAWAY', 'ISSUANCE', 'DISPATCH'] as const;
const VAN_TYPES = ['WV', 'CV'] as const;
const OUTBOUND_MOVEMENT_TYPES = ['OUTBOUND', 'TRANSFER', 'RETURN', 'DISPOSAL'] as const;

// ---------------------------------------------------------------------------
// Inbound Authority to Receive (ALI-LFS-OPS-25-003 REV 00) shared helpers
// ---------------------------------------------------------------------------
const ATR_FORM_NO = 'ALI-LFS-OPS-25-003';
const ATR_REV = 'REV 00';
const ATR_GREEN = '#d9ead3';
const ATR_BLUE = '#1e40af';

const blankBreakdownBox = (): LogEntryBreakdownBox => ({ bagsPerPallet: '', palletsUsed: '', qtyPerBag: '', breakdownQty: '' });
const blankBatchRow = (): LogEntryBatchRow => ({ batchCode: '', mfgDate: '', sap: '', plCoi: '', sledExp: '' });

/**
 * Seed one side of the breakdown for the edit draft. Entries stored before the
 * ATR 4-box layout only carry the legacy single-box fields; project them onto
 * box 1 (mirroring the backend mapper) so Edit mode shows the same values the
 * view does instead of empty inputs.
 */
const seedSideBreakdown = (side?: Partial<LogEntryBreakdown>): LogEntryBreakdown => {
  const base: LogEntryBreakdown = { bagsPerPallet: '', palletsUsed: '', weightPerBag: '', totalQuantity: '', boxes: [], totalQty: '', ...side };
  base.boxes = (base.boxes || []).map(box => ({ ...blankBreakdownBox(), ...box }));
  if (!base.boxes.length) {
    base.boxes = [
      { bagsPerPallet: base.bagsPerPallet, palletsUsed: base.palletsUsed, qtyPerBag: base.weightPerBag, breakdownQty: base.totalQuantity },
      blankBreakdownBox(),
    ];
  }
  return base;
};

/** Digits with at most one decimal point - strips everything else. */
const numericOnly = (value: string) => {
  const cleaned = value.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  return parts.length > 1 ? `${parts[0]}.${parts.slice(1).join('')}` : parts[0];
};

/** bags/pallet × pallets × qty/bag - the per-box Breakdown Qty formula. */
const boxBreakdownQty = (box: LogEntryBreakdownBox): string => {
  if (box.breakdownQty) return box.breakdownQty;
  const { bagsPerPallet, palletsUsed, qtyPerBag } = box;
  if (bagsPerPallet !== '' && palletsUsed !== '' && qtyPerBag !== '') {
    return String(Number(bagsPerPallet) * Number(palletsUsed) * Number(qtyPerBag));
  }
  return '';
};

/** Dwell time in minutes from gate-in to end of unloading (+1440 past midnight). */
const computeDwellMinutes = (gateIn?: string | null, unloadingEnd?: string | null): number | null => {
  const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  if (!gateIn || !unloadingEnd || !/^(?:[01]\d|2[0-3]):[0-5]\d/.test(gateIn) || !/^(?:[01]\d|2[0-3]):[0-5]\d/.test(unloadingEnd)) return null;
  let dwell = toMinutes(unloadingEnd) - toMinutes(gateIn);
  if (dwell < 0) dwell += 1440;
  return dwell;
};

interface CharBoxesProps {
  value: string;
  length: number;
  editable: boolean;
  onChange: (next: string) => void;
}

/**
 * One row of single-character boxes (BATCH x10, (DD-MM-YY) x6, ...).
 * In Edit mode typing advances to the next box and Backspace on an empty box
 * steps back and clears the previous one; in view mode the boxes render
 * as non-interactive cells with the stored characters.
 */
const CharBoxes: React.FC<CharBoxesProps> = ({ value, length, editable, onChange }) => {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length }, (_, index) => value[index] || '');
  const setChar = (index: number, char: string) => {
    const next = chars.slice();
    next[index] = char;
    onChange(next.join('').slice(0, length));
  };
  const boxClass = 'border border-slate-800 text-center font-mono text-[9px] font-bold uppercase bg-transparent focus:bg-emerald-50 focus:outline-none';
  if (!editable) {
    return (
      <div className='log-entry-character-row grid' style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {chars.map((char, index) => (
          <div key={index} className={`${boxClass} h-[18px] leading-[16px]`}>{char}</div>
        ))}
      </div>
    );
  }
  return (
    <div className='log-entry-character-row grid' style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
      {chars.map((char, index) => (
        <input
          key={index}
          ref={element => { inputsRef.current[index] = element; }}
          value={char}
          maxLength={2}
          aria-label={`Character ${index + 1} of ${length}`}
          onChange={event => {
            const typed = event.target.value.slice(-1);
            setChar(index, typed);
            if (typed && index < length - 1) inputsRef.current[index + 1]?.focus();
          }}
          onKeyDown={event => {
            if (event.key === 'Backspace') {
              event.preventDefault();
              if (!char && index > 0) {
                setChar(index - 1, '');
                inputsRef.current[index - 1]?.focus();
              } else {
                setChar(index, '');
              }
            } else if (event.key === 'ArrowLeft' && index > 0) {
              event.preventDefault();
              inputsRef.current[index - 1]?.focus();
            } else if (event.key === 'ArrowRight' && index < length - 1) {
              event.preventDefault();
              inputsRef.current[index + 1]?.focus();
            }
          }}
          className={`${boxClass} h-[18px] leading-[16px]`}
        />
      ))}
    </div>
  );
};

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

const ATR_CONDITION_ROWS = [
  { label: 'MATERIAL CONDITION', field: 'materialCondition' as const },
  { label: 'TRUCK/CV CONDITION', field: 'truckCvCondition' as const },
  { label: 'NO INFESTATION', field: 'noInfestation' as const },
  { label: 'TRUCK/CV ODOR', field: 'truckCvOdor' as const },
  { label: 'TRUCK/CV SEAL', field: 'truckCvSeal' as const },
];

/** YYYY-MM-DD -> DD-MM-YYYY for the printed form (pass through other shapes). */
const formatDateDisplay = (value: string) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-');
    return `${day}-${month}-${year}`;
  }
  return value;
};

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
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (initialEntry) {
      setCurrentEntry(initialEntry);
      setDraft({});
      setEditing(false);
      setSaveError('');
    } else {
      setCurrentEntry(null);
    }
  }, [initialEntry]);

  if (!currentEntry || !effectiveIsOpen) return null;

  // Helper to set nested value in draft using dot-notation path
  const setNestedValue = (obj: any, path: string, value: any): any => {
    const keys = path.split('.');
    if (keys.length === 1) {
      return { ...obj, [path]: value };
    }
    const [key, ...rest] = keys;
    // Preserve arrays when descending through indexed paths such as
    // "batchDetails.left.0.batchCode" - spreading an array into an object
    // literal would silently convert it and the backend would drop the rows.
    if (Array.isArray(obj)) {
      const index = Number(key);
      const copy = obj.slice();
      copy[index] = setNestedValue(obj[index] || {}, rest.join('.'), value);
      return copy;
    }
    return {
      ...obj,
      [key]: setNestedValue(obj[key] || {}, rest.join('.'), value),
    };
  };

  const handleInputChange = (field: string, value: string) => {
    setDraft(prev => setNestedValue(prev, field, value.toUpperCase()));
  };

  const handleCheckboxChange = (field: string, checked: boolean) => {
    setDraft(prev => setNestedValue(prev, field, checked));
  };

  /** Full seed of the draft from the stored entry so Edit mode shows every
   *  existing value and Save merges over it instead of clearing anything. */
  const buildDraft = (entry: LogEntry): Partial<LogEntryCompletionInput> => ({
    locationId: entry.locationId || '',
    // Inbound fields
    date: entry.date || '',
    vamNumber: entry.vamNumber || '',
    materialNumber: entry.materialNumber || '',
    materialDescription: entry.materialDescription || '',
    drInvNumber: entry.drInvNumber || '',
    proNumber: entry.proNumber || '',
    plateNumber: entry.plateNumber || '',
    po: entry.po || '',
    operator: entry.operator || '',
    plant: entry.plant || '',
    testWeight: entry.testWeight || '',
    materialDoc: entry.materialDoc || '',
    deliveryBy: entry.deliveryBy || '',
    postedBy: entry.postedBy || '',
    materialCondition: (entry.materialCondition || '') as 'OK' | 'NOT OK' | '',
    truckCvCondition: (entry.truckCvCondition || '') as 'OK' | 'NOT OK' | '',
    noInfestation: (entry.noInfestation || '') as 'OK' | 'NOT OK' | '',
    truckCvOdor: (entry.truckCvOdor || '') as 'OK' | 'NOT OK' | '',
    truckCvSeal: (entry.truckCvSeal || '') as 'OK' | 'NOT OK' | '',
    gateIn: entry.gateIn || '',
    unloadingStart: entry.unloadingStart || '',
    unloadingEnd: entry.unloadingEnd || '',
    batchDetails: {
      left: (entry.batchDetails?.left || []).map(row => ({ ...blankBatchRow(), ...row })),
      right: (entry.batchDetails?.right || []).map(row => ({ ...blankBatchRow(), ...row })),
    },
    breakdown: {
      left: seedSideBreakdown(entry.breakdown?.left),
      right: seedSideBreakdown(entry.breakdown?.right),
    },
    remarks: entry.remarks || '',
    checkedBy: entry.checkedBy || '',
    // Outbound fields (so Edit mode also preserves the Activity Report values)
    destination: entry.destination || '',
    shippingLine: entry.shippingLine || '',
    trucker: entry.trucker || '',
    vanPlateNumber: entry.vanPlateNumber || '',
    cyLocation: entry.cyLocation || '',
    vanType: entry.vanType,
    sealNumber: entry.sealNumber || '',
    foNumber: entry.foNumber || '',
    activityType: entry.activityType,
    cargoType: entry.cargoType || '',
    preparedBy: entry.preparedBy || '',
    approvedBy: entry.approvedBy || '',
    correctiveAction: entry.correctiveAction || '',
    loadingTimeS: entry.loadingTimeS || '',
    loadingTimeF: entry.loadingTimeF || '',
    truckerRep: entry.truckerRep || '',
    truckerRepDate: entry.truckerRepDate || '',
    truckerRepTime: entry.truckerRepTime || '',
    pickedBy: entry.pickedBy || '',
    countedCheckedBy: entry.countedCheckedBy || '',
    loadedBy: entry.loadedBy || '',
    validatedBy: entry.validatedBy || '',
  });

  const handleSave = async () => {
    if (!currentEntry) return;
    const completionInput = {
      ...currentEntry,
      uniqueCode: currentEntry.uniqueCode,
      ...draft,
    } as unknown as LogEntryCompletionInput;
    try {
      if (onSaveArchive) {
        await onSaveArchive(currentEntry.id, completionInput);
      } else {
        await onSave?.(completionInput);
      }
      setSaveError('');
      setEditing(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Save failed');
    }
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

  // Helper to get nested value from draft or currentEntry using dot-notation path
  const getFieldValue = (field: string) => {
    // Try to get from draft first (if editing)
    if (editing && draft[field as keyof LogEntryCompletionInput] !== undefined) {
      return draft[field as keyof LogEntryCompletionInput];
    }
    // Check if field is a nested path in draft
    const keys = field.split('.');
    if (keys.length > 1) {
      let draftVal = draft;
      for (const key of keys) {
        if (typeof draftVal !== 'object' || draftVal === null) return currentEntry?.[field as keyof LogEntry] ?? '';
        draftVal = (draftVal as any)[key];
      }
      if (draftVal !== undefined) return draftVal;
    }
    return currentEntry?.[field as keyof LogEntry] ?? '';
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

      {/* ADDITIONAL SIGNATORY FIELDS - LOADING TIMES, TRUCKER REP, PICKED/COUNTED/LOADED/VALIDATED */}
      <section className='grid grid-cols-4 gap-2 border-t border-slate-900 px-3 py-2 text-[7px]'>
        {/* LOADING TIME S */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>LOADING TIME S</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Start)</div>
          </div>
          {editing ? (
            <input type='time' value={draft.loadingTimeS || ''} onChange={e => handleInputChange('loadingTimeS', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.loadingTimeS || '\u2014'}</div>
          )}
        </div>
        {/* LOADING TIME F */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>LOADING TIME F</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Finish)</div>
          </div>
          {editing ? (
            <input type='time' value={draft.loadingTimeF || ''} onChange={e => handleInputChange('loadingTimeF', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.loadingTimeF || '\u2014'}</div>
          )}
        </div>
        {/* TRUCKER REP */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>TRUCKER REP</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Name)</div>
          </div>
          {editing ? (
            <input value={draft.truckerRep || ''} onChange={e => handleInputChange('truckerRep', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.truckerRep || '\u2014'}</div>
          )}
        </div>
        {/* TRUCKER REP DATE */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>TRUCKER REP DATE</div>
          </div>
          {editing ? (
            <input type='date' value={draft.truckerRepDate || ''} onChange={e => handleInputChange('truckerRepDate', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.truckerRepDate || '\u2014'}</div>
          )}
        </div>
      </section>

      <section className='grid grid-cols-4 gap-2 border-t border-slate-900 px-3 py-2 text-[7px]'>
        {/* TRUCKER REP TIME */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>TRUCKER REP TIME</div>
          </div>
          {editing ? (
            <input type='time' value={draft.truckerRepTime || ''} onChange={e => handleInputChange('truckerRepTime', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.truckerRepTime || '\u2014'}</div>
          )}
        </div>
        {/* PICKED BY */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>PICKED BY</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Warehouse Staff)</div>
          </div>
          {editing ? (
            <input value={draft.pickedBy || ''} onChange={e => handleInputChange('pickedBy', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.pickedBy || '\u2014'}</div>
          )}
        </div>
        {/* COUNTED/CHECKED BY */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>COUNTED/CHECKED BY</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Checker)</div>
          </div>
          {editing ? (
            <input value={draft.countedCheckedBy || ''} onChange={e => handleInputChange('countedCheckedBy', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.countedCheckedBy || '\u2014'}</div>
          )}
        </div>
        {/* LOADED BY */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>LOADED BY</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Loader)</div>
          </div>
          {editing ? (
            <input value={draft.loadedBy || ''} onChange={e => handleInputChange('loadedBy', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.loadedBy || '\u2014'}</div>
          )}
        </div>
      </section>

      <section className='grid grid-cols-4 gap-2 border-t border-slate-900 px-3 py-2 text-[7px]'>
        {/* VALIDATED BY */}
        <div className='border border-slate-800 p-2 h-[50px] flex flex-col justify-between'>
          <div>
            <div className='font-bold uppercase text-[6px] text-slate-600'>VALIDATED BY</div>
            <div className='text-[5px] text-slate-500 uppercase tracking-tiny'>(Supervisor)</div>
          </div>
          {editing ? (
            <input value={draft.validatedBy || ''} onChange={e => handleInputChange('validatedBy', e.target.value)} className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 bg-transparent focus:outline-none' />
          ) : (
            <div className='border-t border-slate-800 pt-1 text-[8px] font-bold text-slate-900 min-h-[20px]'>{currentEntry.validatedBy || '\u2014'}</div>
          )}
        </div>
      </section>

      <footer className='border-t border-slate-900 px-2 py-1 text-right text-[6px] font-bold mt-2'>1 of 1</footer>
    </>
  );

  // Inbound: Authority to Receive — ALI-LFS-OPS-25-003 REV 00
  const renderInboundForm = () => {
    type AtrConditionField = typeof ATR_CONDITION_ROWS[number]['field'];
    const condValue = (field: AtrConditionField) => {
      const raw = editing
        ? draft[field as keyof LogEntryCompletionInput]
        : (currentEntry[field as keyof LogEntry] as string | null | undefined);
      return String(raw || '');
    };
    const setCondition = (field: AtrConditionField, target: 'OK' | 'NOT OK') => {
      handleInputChange(field, condValue(field) === target ? '' : target);
    };
    const dwellMinutes = computeDwellMinutes(String(getFieldValue('gateIn') || ''), String(getFieldValue('unloadingEnd') || ''));
    const sideBoxes = (side: 'left' | 'right'): LogEntryBreakdownBox[] => {
      const source: Partial<LogEntryBreakdown> | undefined = editing ? draft.breakdown?.[side] : currentEntry.breakdown?.[side];
      return Array.from({ length: 2 }, (_, index) => ({ ...blankBreakdownBox(), ...(source?.boxes?.[index] || {}) }));
    };
    const sideTotalQty = (side: 'left' | 'right') => {
      const sum = sideBoxes(side).reduce((acc, box) => acc + (Number(boxBreakdownQty(box)) || 0), 0);
      return sum ? String(sum) : '';
    };
    const grandTotal = (Number(sideTotalQty('left')) || 0) + (Number(sideTotalQty('right')) || 0);
    // Edit mode resolves through the seeded draft; view mode reads the entry
    // directly (getFieldValue cannot resolve dotted paths against currentEntry).
    const batchCellValue = (side: 'left' | 'right', row: number, field: keyof LogEntryBatchRow) => {
      if (editing) return String(getFieldValue(`batchDetails.${side}.${row}.${field}`) || '');
      return String(currentEntry.batchDetails?.[side]?.[row]?.[field] || '');
    };
    const dateValue = () => {
      const raw = editing ? String(draft.date || '') : String(currentEntry.date || '');
      return editing ? raw : formatDateDisplay(raw);
    };
    const checkCell = (checked: boolean, onToggle: () => void) => (
      <button
        type='button'
        onClick={editing ? onToggle : undefined}
        disabled={!editing}
        aria-pressed={checked}
        className='mx-auto flex h-[11px] w-[11px] items-center justify-center border border-slate-800 text-[8px] font-black leading-none text-slate-900'
      >
        {checked ? '\u2713' : ''}
      </button>
    );
    const inlineInput = (field: string, extra?: string) => editing ? (
      <input
        value={String(getFieldValue(field) || '')}
        onChange={e => handleInputChange(field, e.target.value)}
        className={`w-full min-w-0 bg-transparent font-bold text-slate-900 focus:outline-none ${extra || 'text-[8px]'}`}
      />
    ) : (
      <span className='block truncate font-bold text-slate-900'>{String(getFieldValue(field) || '') || '\u00A0'}</span>
    );

    return (
      <>
        {/* ── LETTERHEAD ─────────────────────────────────────────────────── */}
        <header className='flex items-stretch border-b-2 border-slate-900'>
          <div className='flex w-1/2 items-center gap-2 px-2 py-1.5'>
            <svg viewBox='0 0 48 48' className='h-8 w-8 shrink-0' aria-hidden='true'>
              <polygon points='24,2 44,12 44,36 24,46 4,36 4,12' fill='none' stroke='#1e40af' strokeWidth='3.5' />
              <polygon points='24,11 33,35 27.5,35 24,25.5 20.5,35 15,35' fill='#1e40af' />
              <rect x='18' y='27.5' width='12' height='3' fill='#1e40af' />
            </svg>
            <div className='leading-none'>
              <div className='text-[15px] font-black tracking-wide' style={{ color: ATR_BLUE }}>ADSIA</div>
              <div className='mt-0.5 text-[8.5px] font-bold tracking-[0.08em]' style={{ color: ATR_BLUE }}>LOGISTICS, INC.</div>
            </div>
          </div>
          <div className='relative flex w-1/2 items-center justify-center border-l border-slate-800 px-3 py-2' style={{ background: ATR_GREEN }}>
            <div className='absolute right-1.5 top-1 text-right leading-none'>
              <div className='text-[5px] font-bold uppercase text-slate-600'>Document No.</div>
              <div className='mt-px font-mono text-[8px] font-black text-slate-900'>{currentEntry.uniqueCode}</div>
            </div>
            <h1 className='text-center text-[15px] font-black uppercase tracking-[0.06em] text-slate-900'>Authority to Receive</h1>
          </div>
        </header>

        {/* ── FORM CONTROL BAR ───────────────────────────────────────────── */}
        <section className='grid grid-cols-[70px_1fr_52px_1.4fr_64px] border-b border-slate-800 text-center text-[7px] font-bold uppercase'>
          <div className='border-r border-slate-800 px-1 py-[3px]'>ALI FORM</div>
          <div className='border-r border-slate-800 px-1 py-[3px]'>{ATR_FORM_NO}</div>
          <div className='border-r border-slate-800 px-1 py-[3px]'>{ATR_REV}</div>
          <div className='flex items-center border-r border-slate-800 px-1 py-[2px] text-left'>
            <span className='shrink-0 pr-1'>Plant:</span>
            {editing ? (
              <input value={String(getFieldValue('plant') || '')} onChange={e => handleInputChange('plant', e.target.value)} className='min-w-0 flex-1 bg-transparent font-bold text-slate-900 focus:outline-none' />
            ) : (
              <span className='min-w-0 flex-1 truncate font-bold text-slate-900'>{String(getFieldValue('plant') || '') || '\u00A0'}</span>
            )}
          </div>
          <div className='px-1 py-[3px]'>Page 1 of 1</div>
        </section>

        {/* ── MATERIAL No. / DESCRIPTION (synced pre-print) ──────────────── */}
        <section className='text-[8px]'>
          <div className='grid grid-cols-[110px_1fr] border-b border-slate-800'>
            <div className='border-r border-slate-800 px-1.5 py-[3px] font-bold uppercase'>Material No.</div>
            <div className='px-1.5 py-[1px]'>{inlineInput('materialNumber')}</div>
          </div>
          <div className='grid grid-cols-[110px_1fr] border-b border-slate-800'>
            <div className='border-r border-slate-800 px-1.5 py-[3px] font-bold uppercase'>Material Description</div>
            <div className='px-1.5 py-[1px]'>{inlineInput('materialDescription')}</div>
          </div>
        </section>

        {/* ── REFERENCES | CONDITIONS + DELIVERY TRUCK ───────────────────── */}
        <section className='flex items-stretch border-b border-slate-800'>
          <div className='w-[56%] border-r border-slate-800'>
            <table className='w-full table-fixed border-collapse text-[7.5px]'>
              <tbody>
                <tr className='border-b border-slate-800'>
                  <th className='w-[64px] border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>Date</th>
                  <td className='border-r border-slate-800 px-1 py-[1px]'>
                    {editing ? (
                      <input type='date' value={dateValue()} onChange={e => handleInputChange('date', e.target.value)} className='w-full bg-transparent font-bold text-slate-900 focus:outline-none' />
                    ) : (
                      <span className='block truncate font-bold text-slate-900'>{dateValue() || '\u00A0'}</span>
                    )}
                  </td>
                  <th className='w-[74px] border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>PO/OBD No.</th>
                  <td className='px-1 py-[1px]'>{inlineInput('po')}</td>
                </tr>
                <tr className='border-b border-slate-800'>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>DR/INV No.</th>
                  <td className='border-r border-slate-800 px-1 py-[1px]'>{inlineInput('drInvNumber')}</td>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>PRO No.</th>
                  <td className='px-1 py-[1px]'>{inlineInput('proNumber')}</td>
                </tr>
                <tr className='border-b border-slate-800'>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>VAM No.</th>
                  <td className='border-r border-slate-800 px-1 py-[1px]'>{inlineInput('vamNumber')}</td>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>PL/CV No.</th>
                  <td className='px-1 py-[1px]'>{inlineInput('plateNumber')}</td>
                </tr>
                <tr>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>Bin/Slot</th>
                  <td className='px-1 py-[1px]' colSpan={3}>
                    {editing ? (
                      <StorageLocationSelect
                        value={draft.locationId || currentEntry.locationId || ''}
                        onChange={(id: string) => handleInputChange('locationId', id)}
                        className='w-full bg-transparent text-[8px] font-bold focus:outline-none'
                      />
                    ) : (
                      <span className='block truncate font-bold text-slate-900'>{currentEntry.locationId || '\u00A0'}</span>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className='flex-1'>
            <table className='w-full table-fixed border-collapse text-[7px]'>
              <thead>
                <tr className='border-b border-slate-800 text-center font-bold uppercase'>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left'>Condition</th>
                  <th className='w-[42px] border-r border-slate-800 px-1 py-[2px]'>OK</th>
                  <th className='w-[52px] px-1 py-[2px]'>Not OK</th>
                </tr>
              </thead>
              <tbody>
                {ATR_CONDITION_ROWS.map(({ label, field }) => (
                  <tr key={field} className='border-b border-slate-800'>
                    <td className='border-r border-slate-800 px-1 py-[2px] font-bold uppercase'>{label}</td>
                    <td className='border-r border-slate-800 px-1 py-[2px]'>
                      {checkCell(condValue(field) === 'OK', () => setCondition(field, 'OK'))}
                    </td>
                    <td className='px-1 py-[2px]'>
                      {checkCell(condValue(field) === 'NOT OK', () => setCondition(field, 'NOT OK'))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className='w-full table-fixed border-collapse text-[7px]'>
              <tbody>
                <tr className='border-b border-slate-800'>
                  <th colSpan={2} className='px-1 py-[2px] text-left font-bold uppercase'>Delivery Truck</th>
                </tr>
                {([
                  { label: 'Gate In', field: 'gateIn' },
                  { label: 'Unloading Start', field: 'unloadingStart' },
                  { label: 'Unloading End', field: 'unloadingEnd' },
                ] as const).map(({ label, field }) => (
                  <tr key={field} className='border-b border-slate-800'>
                    <th className='w-[92px] border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>{label}</th>
                    <td className='px-1 py-[1px]'>
                      {editing ? (
                        <input type='time' value={String(getFieldValue(field) || '')} onChange={e => handleInputChange(field, e.target.value)} className='w-full bg-transparent font-bold text-slate-900 focus:outline-none' />
                      ) : (
                        <span className='font-bold text-slate-900'>{String(getFieldValue(field) || '') || '\u00A0'}</span>
                      )}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th className='border-r border-slate-800 px-1 py-[2px] text-left font-bold uppercase'>Dwell Time</th>
                  <td className='px-1 py-[2px] font-bold text-slate-900'>
                    {dwellMinutes !== null ? `${Math.floor(dwellMinutes / 60)}H ${String(dwellMinutes % 60).padStart(2, '0')}M (${dwellMinutes} MIN)` : '\u00A0'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* ── BATCH COLUMNS (symmetric left/right) ───────────────────────── */}
        <section className='grid grid-cols-2 border-b border-slate-800'>
          {(['left', 'right'] as const).map(side => (
            <div key={side} className={`px-1.5 py-1 ${side === 'left' ? 'border-r border-slate-800' : ''}`}>
              <div className='mb-0.5 flex items-baseline justify-between'>
                <span className='text-[7px] font-bold uppercase'>Batch</span>
                <span className='text-[5px] text-slate-500'>(max 10 characters)</span>
              </div>
              {[0, 1, 2].map(row => (
                <div key={`batch-${side}-${row}`} className='mb-[3px]'>
                  <CharBoxes
                    value={batchCellValue(side, row, 'batchCode')}
                    length={10}
                    editable={editing}
                    onChange={next => handleInputChange(`batchDetails.${side}.${row}.batchCode`, next)}
                  />
                </div>
              ))}
              <div className='mt-1 grid grid-cols-3 gap-1.5'>
                {([
                  { label: 'MFG DATE (DD-MM-YY)', field: 'mfgDate' as const },
                  { label: 'SAP', field: 'sap' as const },
                  { label: 'PL/COI', field: 'plCoi' as const },
                ]).map(({ label, field }) => (
                  <div key={`${side}-${field}`}>
                    <div className='mb-0.5 text-[6px] font-bold uppercase leading-tight'>{label}</div>
                    {[0, 1, 2].map(row => (
                      <div key={`bd-${side}-${field}-${row}`} className='mb-[3px]'>
                        <CharBoxes
                          value={batchCellValue(side, row, field)}
                          length={6}
                          editable={editing}
                          onChange={next => handleInputChange(`batchDetails.${side}.${row}.${field}`, next)}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
              <div className='mt-1'>
                <div className='mb-0.5 text-[6px] font-bold uppercase'>SLED/EXP (DD-MM-YY)</div>
                {[0, 1, 2].map(row => (
                  <div key={`sled-${side}-${row}`} className='mb-[3px]'>
                    <CharBoxes
                      value={batchCellValue(side, row, 'sledExp')}
                      length={6}
                      editable={editing}
                      onChange={next => handleInputChange(`batchDetails.${side}.${row}.sledExp`, next)}
                    />
                  </div>
                ))}
              </div>
              <div className='mt-1.5 grid grid-cols-2 gap-1.5'>
                {[0, 1].map(boxIndex => {
                  const box = sideBoxes(side)[boxIndex];
                  const boxPath = `breakdown.${side}.boxes.${boxIndex}`;
                  return (
                    <div key={`bx-${side}-${boxIndex}`} className='border border-slate-800 px-1 py-0.5'>
                      <div className='text-[5.5px] font-bold uppercase text-slate-600'>Breakdown Qty Box {boxIndex + 1}</div>
                      <div className='mt-0.5 grid grid-cols-3 gap-1'>
                        {([
                          { label: 'BAGS/PALLET', field: 'bagsPerPallet' as const },
                          { label: 'PALLETS USED', field: 'palletsUsed' as const },
                          { label: 'QTY/BAG', field: 'qtyPerBag' as const },
                        ]).map(({ label, field }) => (
                          <label key={`${side}-${boxIndex}-${field}`} className='block'>
                            <span className='block text-[5px] font-bold uppercase text-slate-600'>{label}</span>
                            {editing ? (
                              <input
                                value={box[field]}
                                inputMode='decimal'
                                onChange={e => handleInputChange(`${boxPath}.${field}`, numericOnly(e.target.value))}
                                className='w-full border-b border-slate-800 bg-transparent text-center text-[8px] font-bold text-slate-900 focus:outline-none'
                              />
                            ) : (
                              <span className='block text-center text-[8px] font-bold text-slate-900'>{box[field] || '\u00A0'}</span>
                            )}
                          </label>
                        ))}
                      </div>
                      <div className='mt-0.5 flex items-center justify-between border-t border-slate-800 pt-0.5 text-[6px] font-bold uppercase'>
                        <span>Breakdown Qty</span>
                        <span className='font-mono text-[8px]'>{boxBreakdownQty(box) || '\u2014'}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className='mt-1 flex items-center justify-between border border-slate-800 bg-slate-50 px-1 py-[2px] text-[7px] font-bold uppercase print:bg-slate-50'>
                <span>Total Qty</span>
                <span className='font-mono text-[9px]'>{sideTotalQty(side) || '\u2014'}</span>
              </div>
            </div>
          ))}
        </section>
        {grandTotal > 0 && (
          <div className='flex items-center justify-between border-b border-slate-800 px-2 py-[2px] text-[8px] font-black uppercase'>
            <span>Grand Total Quantity</span>
            <span className='font-mono'>{grandTotal}</span>
          </div>
        )}

        {/* ── REMARKS ────────────────────────────────────────────────────── */}
        <section className='border-b border-slate-800 px-1.5 py-1'>
          <div className='mb-0.5 text-[7px] font-bold uppercase'>Remarks</div>
          {editing ? (
            <textarea value={String(getFieldValue('remarks') || '')} onChange={e => handleInputChange('remarks', e.target.value)} rows={2} className='w-full resize-none border border-slate-800 px-1 py-0.5 text-[8px] font-bold text-slate-900 focus:outline-none' />
          ) : (
            <div className='min-h-[26px] whitespace-pre-wrap border border-slate-800 px-1 py-0.5 text-[8px] font-bold text-slate-900'>{String(getFieldValue('remarks') || '') || '\u00A0'}</div>
          )}
        </section>

        {/* ── SIGNATORIES ────────────────────────────────────────────────── */}
        <section className='grid grid-cols-5 text-center'>
          {([
            { label: 'TEST WEIGHT', sub: '', field: 'testWeight' as const },
            { label: 'MATERIAL DOC', sub: '', field: 'materialDoc' as const },
            { label: 'DELIVERY BY', sub: 'TRUCKERS REPRESENTATIVE / SIGNATURE OVER PRINTED NAME', field: 'deliveryBy' as const },
            { label: 'CHECKED BY', sub: 'SIGNATURE OVER PRINTED NAME', field: 'checkedBy' as const },
            { label: 'POSTED BY', sub: 'SIGNATURE OVER PRINTED NAME', field: 'postedBy' as const },
          ]).map(sign => (
            <div key={sign.field} className={`flex h-[54px] flex-col justify-between px-1 py-0.5 ${sign.field === 'postedBy' ? '' : 'border-r border-slate-800'}`}>
              <div>
                <div className='text-[6.5px] font-bold uppercase'>{sign.label}</div>
                {sign.sub && <div className='text-[4.5px] uppercase leading-tight text-slate-500'>{sign.sub}</div>}
              </div>
              {editing ? (
                <input value={String(getFieldValue(sign.field) || '')} onChange={e => handleInputChange(sign.field, e.target.value)} className='border-t border-slate-800 bg-transparent pt-0.5 text-[8px] font-bold text-slate-900 focus:outline-none' />
              ) : (
                <div className='min-h-[16px] border-t border-slate-800 pt-0.5 text-[8px] font-bold text-slate-900'>{String(getFieldValue(sign.field) || '') || '\u00A0'}</div>
              )}
            </div>
          ))}
        </section>

        <div className='mx-1.5 my-1 border-t-2 border-dashed border-slate-800' />

        {/* ── BATCH TRACEABILITY NOTES ───────────────────────────────────── */}
        <section className='mx-1.5 mb-1.5 border border-slate-800 px-2 py-1 text-[5.5px] leading-[1.35] text-slate-800'>
          <p><span className='font-bold'>NOTE: </span><span className='font-normal'>&#9679; For batch codes with more than 10 characters, encode only the first 10 characters in the BATCH boxes and write the complete code in the Remarks section.</span></p>
          <p><span className='font-bold'>Important: </span><span className='font-normal'>There are local and imported packaging materials. Always indicate the source by writing &quot;LOCAL&quot; or &quot;IMPORTED&quot; before the batch code.</span></p>
          <p><span className='font-bold'>Note: </span><span className='font-normal'>if the batch characters is not more than 6, just add CP19 or LF19 (CP = local packaging, LF = laminated imported packaging) after the batch code.</span></p>
          <p><span className='font-bold'>Capturing of batch code for imported laminates: </span><span className='font-normal'>capture the complete code printed on the laminate, including the plant code and production line number, to ensure full batch traceability.</span></p>
        </section>

        <footer className='border-t border-slate-900 px-2 py-1 text-right text-[6px] font-bold'>1 of 1</footer>
      </>
    );
  };

  return (
    <div className='arms-print-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
      <article id='arms-print-sheet' className={`m-4 border-2 border-slate-900 bg-white text-slate-900 sm:m-7 max-h-[92vh] overflow-y-auto ${currentEntry.transactionType === 'Outbound' ? 'arms-print-outbound' : 'arms-print-inbound'}`}>
        {currentEntry.transactionType === 'Outbound' ? (
          renderOutboundForm()
        ) : (
          // Inbound form - full Authority to Receive
          renderInboundForm()
        )}
      </article>

      {/* Toolbar */}
      <div className='arms-print-toolbar print:hidden fixed bottom-4 right-4 flex gap-2 z-50'>
        {editing ? (
          <>
            {saveError && <span className='max-w-[320px] self-center rounded bg-red-100 px-3 py-2 text-xs font-bold text-red-700'>{saveError}</span>}
            <button onClick={handleSave} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition flex items-center gap-2'>
              <Save className='w-4 h-4' /> Save
            </button>
            <button onClick={() => { setEditing(false); setSaveError(''); }} className='px-4 py-2 bg-slate-200 text-slate-900 text-sm font-bold rounded shadow hover:bg-slate-300 transition'>Cancel</button>
          </>
        ) : (
          <>
            <button onClick={handlePrint} disabled={printing} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition flex items-center gap-2'>
              <Printer className='w-4 h-4' />
              {printing ? 'Printing...' : 'Print'}
            </button>
            <button onClick={() => { setDraft(buildDraft(currentEntry)); setSaveError(''); setEditing(true); }} className='px-4 py-2 bg-slate-900 text-white text-sm font-bold rounded shadow hover:bg-slate-800 transition flex items-center gap-2'>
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
