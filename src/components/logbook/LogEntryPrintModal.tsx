import React, { useEffect, useRef, useState } from 'react';
import { LogEntry, LogEntryBatchRow, LogEntryBreakdown, LogEntryBreakdownBox, LogEntryCompletionInput, LogEntryLineItem, OutboundChecklists } from '../../types';
import { Printer, X, Pencil, Save, Ban } from 'lucide-react';
import { StorageLocationSelect } from '../common/StorageLocationSelect';
import { useApp } from '../../context/AppContext';
import { fitSheetToPage, resetSheetFit, usePrintSheetFit } from '../../utils/printFit';

const CARGO_TYPES = ['PALLETIZED', 'LOOSE', 'CONTAINERIZED', 'DRUMMED', 'BAGGED', 'CRATED', 'BULK'];
const ACTIVITY_TYPES = ['STRIPPING/UNLOADING', 'PUTAWAY', 'ISSUANCE', 'DISPATCH'] as const;
const OUTBOUND_MOVEMENT_TYPES = ['OUTBOUND', 'TRANSFER', 'RETURN', 'DISPOSAL'] as const;

// ---------------------------------------------------------------------------
// Inbound Authority to Receive (ALI-LFS-OPS-25-003 REV 03) shared helpers
// ---------------------------------------------------------------------------
const ATR_FORM_NO = 'ALI-LFS-OPS-25-003';
const ATR_REV = 'REV 03';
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
const ATR_CONDITION_ROWS = [
  { label: 'MATERIAL CONDITION', field: 'materialCondition' as const },
  { label: 'TRUCK/CV CONDITION', field: 'truckCvCondition' as const },
  { label: 'NO INFESTATION', field: 'noInfestation' as const },
  { label: 'TRUCK/CV ODOR', field: 'truckCvOdor' as const },
  { label: 'TRUCK/CV SEAL', field: 'truckCvSeal' as const },
];

// "Correct Suffix for Sugar Vendor" reference table (REV 03, bottom of the form)
const SUGAR_VENDOR_SUFFIX_ROWS = [
  { materialNo: '39110732', description: 'Sugar White 45 IU MR1 30kg', vendorSiteNo: '100947193', vendor: 'Samyang Corporation Ulsan Plant', date: '12/24/2022', format: '', yn: 'N', suffix: '' },
  { materialNo: '43025585', description: 'Sugar Light Brown Standard 50kg', vendorSiteNo: '100804249', vendor: 'Hawaiian Philippine Company', date: '12/31/2022', format: '', yn: 'N', suffix: '' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100871150', vendor: 'Saraburi Sugar Co Ltd', date: '12/31/2023', format: 'DDMMYY', yn: 'Y', suffix: 'S' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100957452', vendor: 'Victorias Milling Company Inc.', date: '11/28/2022', format: '', yn: 'N', suffix: '' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100803008', vendor: 'United Farmer&Industry Co Ltd, Chaiyapum', date: '12/19/2022', format: 'DDMMYY', yn: 'Y', suffix: 'U' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '101023763', vendor: 'United Farmer&Industry Co Ltd, Khonkaen', date: '3/13/2023', format: 'DDMMYY', yn: 'Y', suffix: 'K' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100803009', vendor: 'Mitrphol Sugar Corp Ltd, Suphan Buri', date: '8/28/2023', format: 'DDMMYY', yn: 'Y', suffix: 'M' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100804225', vendor: 'Central Azucarera Don Pedro, Inc.', date: '5/13/2023', format: 'DDMMYY', yn: 'Y', suffix: 'C' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100957430', vendor: 'Lopez Sugar Corporation', date: '2/4/2023', format: 'DDMMYY', yn: 'Y', suffix: 'L' },
  { materialNo: '43037929', description: 'Sugar White Standard Dry Mix 50kg Halal', vendorSiteNo: '100006991', vendor: 'Central Sugars Refinery Sdn Bhd', date: '7/17/2023', format: '', yn: 'N', suffix: '' },
];

const sugarVendorSuffix = (materialNo: string, vendorSiteNo: string) => {
  const material = String(materialNo || '').trim();
  const site = String(vendorSiteNo || '').trim();
  if (!material || !site) return null;
  return SUGAR_VENDOR_SUFFIX_ROWS.find(row => row.materialNo === material && row.vendorSiteNo === site) || null;
};

// ---------------------------------------------------------------------------
// Outbound Activity Report (ALI-LFS-OPS-25-008 REV 00) constants
// ---------------------------------------------------------------------------
const AR_FORM_NO = 'ALI-LFS-OPS-25-008';
const AR_REV = 'REV 00';
/** Default empty line-item rows of the Activity Report table (numbered 1-25). */
const OUTBOUND_LINE_ROWS = 25;

const blankLineItem = (): LogEntryLineItem => ({
  materialNumber: '', description: '', batch: '', qty: '', uom: '', palletBag: '',
  sled: '', sscc: '', loc: '', pckr: '', chkr: '', stockCondition: '', remarks: '',
});

/**
 * Line rows for the Activity Report table: 25 compact rows by default. A record
 * already holding more than 25 populated line items (legacy 44-row sheets; the
 * API grid is padded with blank rows) grows the table to its last populated row
 * so no stored data is cut off.
 */
const buildOutboundLineItems = (stored?: LogEntryLineItem[] | null): LogEntryLineItem[] => {
  const merged = Array.from(
    { length: Math.max(OUTBOUND_LINE_ROWS, stored?.length ?? 0) },
    (_, index) => ({ ...blankLineItem(), ...(stored?.[index] || {}) }),
  );
  const lastPopulated = merged.reduce(
    (last, item, index) => (Object.values(item).some(value => String(value ?? '').trim() !== '') ? index + 1 : last),
    0,
  );
  return merged.slice(0, Math.max(OUTBOUND_LINE_ROWS, lastPopulated));
};

const VAN_BEFORE_ITEMS = ['Tire choke/s', 'Drip Pan', 'A-frame', 'Keys surrendered to LP/Checker', 'CV/WVIC & VDIC conducted', 'OK for loading'];
const PALLET_TRUCK_ITEMS = ['Parts are clean and in good condition', 'Free from oil leak'];
const MATERIAL_CHECK_ITEMS = [
  'Material code indicated and readable', 'Free from defects', 'KDC/Bag free from dust', 'KDC/Bag free from bird droppings',
  'No infestation', 'Packaging condition', 'Seal/Tape condition', 'Stretch film condition (top to bottom for palletize loading)',
  'Correct tagging of SSCC',
];
const VAN_AFTER_ITEMS = ['Van/truck properly sealed'];

/** Attestation printed inside the trucker's representative box (italic, Tagalog). */
const AR_ATTESTATION = "Sa pamamagitan ng paglagda ay pinatutunayan ko na maayos ang kondisyon ng produkto at truck ng ito ay lumabas sa planta anumang depekto na makikita sa destinasyon ay sa amin ng pananagutan";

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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveSuccess, setSaveSuccess] = useState('');

  // Fit guard for Ctrl+P / browser-native prints; handlePrint applies its own.
  usePrintSheetFit('arms-print-sheet');

  useEffect(() => {
    if (initialEntry) {
      setCurrentEntry(initialEntry);
      setDraft({});
      setEditing(false);
      setSaveError('');
      setSaveSuccess('');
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
    // locationId is a storage_locations id (case-sensitive UUID): never uppercase it.
    setDraft(prev => setNestedValue(prev, field, field === 'locationId' ? value : value.toUpperCase()));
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
    vendorSiteNo: entry.vendorSiteNo || '',
    vamChecking: entry.vamChecking || '',
    trucking: entry.trucking || '',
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
    // Activity Report line items + checklists (batch_details.meta.outbound)
    lineItems: buildOutboundLineItems(entry.lineItems),
    outboundChecklists: {
      vanBefore: { ...(entry.outboundChecklists?.vanBefore || {}) },
      palletTruck: { ...(entry.outboundChecklists?.palletTruck || {}) },
      material: { ...(entry.outboundChecklists?.material || {}) },
      vanAfter: { ...(entry.outboundChecklists?.vanAfter || {}) },
    },
  });

  const handleSave = async () => {
    if (!currentEntry || saving) return;
    setSaving(true);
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
      setSaveSuccess('Saved');
      setEditing(false);
    } catch (error) {
      setSaveSuccess('');
      setSaveError(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    setPrinting(true);
    // Tag <body> so the @media print rules in index.css can isolate
    // #arms-print-sheet even in engines without :has() selector support.
    document.body.classList.add('arms-printing-log');
    setTimeout(() => {
      try {
        // Fit guard: scale the sheet down to the 287mm x 200mm printable box
        // so window.print() can never emit a second page.
        fitSheetToPage('arms-print-sheet');
        window.print();
        onPrint?.(currentEntry);
      } finally {
        resetSheetFit('arms-print-sheet');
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

  // Shared form helpers (used by both the Authority to Receive and the
  // Activity Report sheets). Edit mode resolves through the seeded draft;
  // view mode reads the entry directly.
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

  // Outbound: Activity Report — ALI-LFS-OPS-25-008 REV 00
  const renderOutboundForm = () => {
    const lineItems: LogEntryLineItem[] = editing && draft.lineItems
      ? draft.lineItems
      : buildOutboundLineItems(currentEntry.lineItems);
    const qtyTotal = lineItems.reduce((acc, item) => {
      const parsed = parseFloat(String(item.qty || '').replace(/[^0-9.-]/g, ''));
      return Number.isFinite(parsed) ? acc + parsed : acc;
    }, 0);
    const qtyTotalDisplay = Number.isInteger(qtyTotal) ? String(qtyTotal) : String(Number(qtyTotal.toFixed(3)));
    const checklistValue = (group: keyof OutboundChecklists, index: number) => {
      if (editing) {
        const record = draft.outboundChecklists?.[group] as Record<string, string> | undefined;
        return String(record?.[String(index)] || '');
      }
      const record = currentEntry.outboundChecklists?.[group] as Record<string, string> | undefined;
      return String(record?.[String(index)] || '');
    };
    const toggleChecklist = (group: keyof OutboundChecklists, index: number, value: string) => {
      handleInputChange(`outboundChecklists.${group}.${index}`, checklistValue(group, index) === value ? '' : value);
    };
    const activityValue = String((editing ? draft.activityType : currentEntry.activityType) || '');
    const optionBox = (selected: boolean, label: string, width: string, onPick: () => void) => (
      <button
        type='button'
        onClick={editing ? onPick : undefined}
        disabled={!editing}
        aria-pressed={selected}
        className={`flex h-[10px] items-center justify-center border border-slate-800 px-px text-[5.5px] font-black leading-none ${width} ${selected ? 'bg-slate-900 text-white' : 'bg-white text-slate-500'}`}
      >
        {label}
      </button>
    );
    const ynCell = (group: keyof OutboundChecklists, index: number) => {
      const value = checklistValue(group, index);
      return (
        <td className='border-l border-slate-300 px-1 text-center align-middle'>
          <span className='inline-flex items-center justify-center gap-[3px]'>
            {optionBox(value === 'Y', 'Y', 'w-[10px]', () => toggleChecklist(group, index, 'Y'))}
            {optionBox(value === 'N', 'N', 'w-[10px]', () => toggleChecklist(group, index, 'N'))}
          </span>
        </td>
      );
    };
    const okCell = (index: number) => {
      const value = checklistValue('material', index);
      return (
        <td className='border-l border-slate-300 px-1 text-center align-middle'>
          <span className='inline-flex items-center justify-center gap-[3px]'>
            {optionBox(value === 'OK', 'OK', 'w-[13px]', () => toggleChecklist('material', index, 'OK'))}
            {optionBox(value === 'NOT OK', 'NOT OK', 'w-[22px]', () => toggleChecklist('material', index, 'NOT OK'))}
          </span>
        </td>
      );
    };
    const checklistHeader = (label: string) => (
      <p className='border-b border-slate-800 bg-slate-100 px-1 py-[2px] text-center text-[6px] font-black uppercase tracking-[0.04em] text-slate-900'>{label}</p>
    );
    const lineCell = (row: number, key: keyof LogEntryLineItem, center?: boolean) => editing ? (
      <input
        value={String(lineItems[row]?.[key] || '')}
        onChange={e => handleInputChange(`lineItems.${row}.${key}`, e.target.value)}
        className={`w-full min-w-0 bg-transparent text-[9px] leading-[11px] text-slate-900 focus:outline-none ${center ? 'text-center' : ''}`}
      />
    ) : (
      <span className={`block truncate text-[9px] leading-[11px] text-slate-900 ${center ? 'text-center' : ''}`}>{String(lineItems[row]?.[key] || '') || '\u00A0'}</span>
    );
    const refRow = (label: string, field: string, last?: boolean) => (
      <div className={`flex items-center gap-1 px-1.5 py-[2px] ${last ? '' : 'border-b border-slate-300'}`}>
        <span className='shrink-0 text-[6px] font-black uppercase text-slate-800'>{label}:</span>
        {inlineInput(field, 'text-[8px]')}
      </div>
    );
    const signatoryBox = (label: string, field: string) => (
      <div className='ar-signatory flex flex-col px-2 pt-1'>
        <p className='text-center text-[6.5px] font-black uppercase text-slate-900'>{label}</p>
        <div className='ar-signature-gap mt-[14px] border-t border-slate-800 pt-px'>
          {editing ? (
            <input value={String(getFieldValue(field) || '')} onChange={e => handleInputChange(field, e.target.value)} className='w-full bg-transparent text-center text-[7.5px] font-bold text-slate-900 focus:outline-none' />
          ) : (
            <span className='block text-center text-[7.5px] font-bold text-slate-900'>{String(getFieldValue(field) || '') || '\u00A0'}</span>
          )}
          <p className='text-center text-[4.5px] font-semibold uppercase tracking-[0.08em] text-slate-500'>Signature over Printed Name</p>
        </div>
      </div>
    );

    return (
    <>
      {/* ── HEADER — left: logo + company (black); right: green title block ── */}
      <header className='flex items-stretch border-b-2 border-slate-900'>
        <div className='flex w-1/2 flex-col'>
          <div className='flex items-center gap-2 px-2 pt-1.5 pb-1'>
            <div className='leading-none'>
              <div className='text-[13px] font-black tracking-wide text-slate-900'>ADSIA</div>
              <div className='mt-0.5 text-[7.5px] font-bold tracking-[0.08em] text-slate-900'>LOGISTICS, INC.</div>
            </div>
          </div>
          {/* Sub-header bar — under LEFT half only */}
          <div className='mx-2 mb-1.5 grid grid-cols-[56px_1fr_46px] border border-slate-800 text-center text-[6px] font-black uppercase text-slate-900'>
            <div className='border-r border-slate-800 bg-slate-100 px-1 py-[2px]'>ALI FORM</div>
            <div className='border-r border-slate-800 px-1 py-[2px]'>{AR_FORM_NO}</div>
            <div className='bg-slate-100 px-1 py-[2px]'>{AR_REV}</div>
          </div>
        </div>
        <div className='relative flex w-1/2 items-center justify-center border-l border-slate-800 bg-[#d9ead3] px-3 py-2 print:bg-[#d9ead3]'>
          <div className='absolute right-1.5 top-1 text-right leading-none'>
            <div className='text-[5px] font-bold uppercase text-slate-700'>Document No.</div>
            <div className='mt-px font-mono text-[8px] font-black text-slate-900'>{currentEntry.uniqueCode}</div>
          </div>
          <h1 className='text-center text-[16px] font-black uppercase tracking-[0.06em] text-slate-900'>Activity Report</h1>
        </div>
      </header>

      {/* ── 4-COLUMN REFERENCE GRID (col 4 spans 3 rows) ── */}
      <section className='grid grid-cols-[1.15fr_1fr_1fr_1.05fr] border-b border-slate-900 text-slate-900'>
        <div className='border-r border-slate-800 py-[2px]'>
          {refRow('Destination', 'destination')}
          {refRow('Trucker', 'trucker')}
          <div className='flex items-center gap-1 px-1.5 py-[2px]'>
            <span className='shrink-0 text-[6px] font-black uppercase text-slate-800'>Type:</span>
            {inlineInput('vanType', 'text-[7.5px]')}
            <span className="shrink-0 text-[5px] font-semibold text-slate-500">WV (45', 40', 10W) CV (45', 40', 20')</span>
          </div>
        </div>
        <div className='border-r border-slate-800 py-[2px]'>
          {refRow('Shipping Line', 'shippingLine')}
          {refRow('Van-Plate Number', 'vanPlateNumber')}
          {refRow('Seal Number', 'sealNumber', true)}
        </div>
        <div className='border-r border-slate-800 py-[2px]'>
          <div className='flex items-center gap-1 px-1.5 py-[2px] border-b border-slate-300'>
            <span className='shrink-0 text-[6px] font-black uppercase text-slate-800'>Date:</span>
            <span className='min-w-0 flex-1 truncate text-[8px] font-bold text-slate-900'>{dateValue() || '\u00A0'}</span>
          </div>
          {refRow('CY Location', 'cyLocation')}
          {refRow('FO Number', 'foNumber', true)}
        </div>
        <div className='flex flex-col justify-center gap-[2px] px-2 py-[3px]'>
          {ACTIVITY_TYPES.map(type => (
            <button
              key={type}
              type='button'
              onClick={editing ? () => handleInputChange('activityType', activityValue === type ? '' : type) : undefined}
              disabled={!editing}
              className='flex items-center gap-1.5 text-left'
            >
              <span className={`flex h-[8px] w-[8px] shrink-0 items-center justify-center rounded-full border border-slate-800 ${activityValue === type ? 'bg-slate-900' : 'bg-white'}`}>
                {activityValue === type ? <span className='h-[3px] w-[3px] rounded-full bg-white' /> : null}
              </span>
              <span className='text-[6px] font-bold uppercase text-slate-900'>{type}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ── LINE ITEMS — 14 columns × 25 rows (grows for populated records) + TOTAL ── */}
      <table className='ar-line-items w-full border-collapse text-[9px] text-slate-900'>
        <colgroup>
          <col className='w-[2.5%]' />
          <col className='w-[8%]' />
          <col className='w-[16%]' />
          <col className='w-[6%]' />
          <col className='w-[4.5%]' />
          <col className='w-[4%]' />
          <col className='w-[7%]' />
          <col className='w-[5%]' />
          <col className='w-[8%]' />
          <col className='w-[5%]' />
          <col className='w-[5%]' />
          <col className='w-[5%]' />
          <col className='w-[10%]' />
          <col className='w-[14%]' />
        </colgroup>
        <thead>
          <tr className='bg-slate-100 print:bg-slate-100'>
            {['#', 'MATERIAL #', 'MATERIAL DESCRIPTION', 'BATCH', 'QTY', 'UoM', 'PALLET/BAG #', 'SLED', 'SSCC #', 'LOC', 'PCKR', 'CHKR', 'STOCK CONDITION', 'REMARKS'].map(label => (
              <th key={label} className='border border-slate-800 px-[2px] py-[1.5px] text-center text-[7px] font-black uppercase leading-[1.1] text-slate-900'>{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lineItems.map((_, row) => (
            <tr key={row} className='h-[16px] border-b border-slate-300'>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px] text-center text-[7px] font-bold text-slate-700'>{row + 1}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'materialNumber', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'description')}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'batch', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'qty', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'uom', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'palletBag', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'sled', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'sscc', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'loc', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'pckr', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'chkr', true)}</td>
              <td className='border-r border-slate-300 px-[2px] py-[1.5px]'>{lineCell(row, 'stockCondition')}</td>
              <td className='px-[2px] py-[1.5px]'>{lineCell(row, 'remarks')}</td>
            </tr>
          ))}
          <tr className='bg-slate-100 font-black print:bg-slate-100'>
            <td colSpan={4} className='border border-slate-800 px-[2px] text-center text-[9px] uppercase text-slate-900'>Total</td>
            <td className='border border-slate-800 px-[2px] text-center text-[9px] text-slate-900'>{qtyTotalDisplay}</td>
            <td colSpan={9} className='border border-slate-800 px-[2px]'>&nbsp;</td>
          </tr>
        </tbody>
      </table>

      {/* ── BOTTOM CHECKLISTS — 3 columns ── */}
      <section className='ar-checklists grid grid-cols-3 border-b border-slate-900 text-slate-900'>
        {/* LEFT — van/truck before loading + pallet truck */}
        <div className='border-r border-slate-800'>
          {checklistHeader('Van/Truck Checklist Before Loading')}
          <table className='w-full border-collapse text-[6px]'>
            <tbody>
              {VAN_BEFORE_ITEMS.map((label, index) => (
                <tr key={label} className='border-b border-slate-200 last:border-b-0'>
                  <td className='px-1 py-[1.5px]'>{label}</td>
                  {ynCell('vanBefore', index)}
                </tr>
              ))}
            </tbody>
          </table>
          {checklistHeader('Pallet Truck Pre Operational Checklist')}
          <table className='w-full border-collapse text-[6px]'>
            <tbody>
              {PALLET_TRUCK_ITEMS.map((label, index) => (
                <tr key={label} className='border-b border-slate-200 last:border-b-0'>
                  <td className='px-1 py-[1.5px]'>{label}</td>
                  {ynCell('palletTruck', index)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* MIDDLE — material checklist */}
        <div className='border-r border-slate-800'>
          {checklistHeader('Material Checklist (Loading / Put Away)')}
          <table className='w-full border-collapse text-[6px]'>
            <tbody>
              {MATERIAL_CHECK_ITEMS.map((label, index) => (
                <tr key={label} className='border-b border-slate-200 last:border-b-0'>
                  <td className='px-1 py-[1.5px]'>{label}</td>
                  {okCell(index)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* RIGHT — after loading + loading time + trucker attestation */}
        <div className='flex flex-col'>
          {checklistHeader('Van/Truck Checklist After Loading')}
          <table className='w-full border-collapse text-[6px]'>
            <tbody>
              {VAN_AFTER_ITEMS.map((label, index) => (
                <tr key={label} className='border-b border-slate-200'>
                  <td className='px-1 py-[1.5px]'>{label}</td>
                  {ynCell('vanAfter', index)}
                </tr>
              ))}
            </tbody>
          </table>
          <div className='flex items-center gap-2 border-b border-slate-300 px-1.5 py-[2px]'>
            <span className='text-[6px] font-black uppercase text-slate-900'>Loading Time:</span>
            <span className='flex items-center gap-1'>
              <span className='text-[6px] font-bold text-slate-800'>S</span>
              {editing ? (
                <input type='time' value={String(getFieldValue('loadingTimeS') || '')} onChange={e => handleInputChange('loadingTimeS', e.target.value)} className='w-[58px] border border-slate-400 bg-transparent px-[2px] text-[6.5px] font-bold text-slate-900 focus:outline-none' />
              ) : (
                <span className='inline-block w-[58px] border-b border-slate-500 text-center text-[6.5px] font-bold text-slate-900'>{String(getFieldValue('loadingTimeS') || '') || '\u00A0'}</span>
              )}
            </span>
            <span className='flex items-center gap-1'>
              <span className='text-[6px] font-bold text-slate-800'>F</span>
              {editing ? (
                <input type='time' value={String(getFieldValue('loadingTimeF') || '')} onChange={e => handleInputChange('loadingTimeF', e.target.value)} className='w-[58px] border border-slate-400 bg-transparent px-[2px] text-[6.5px] font-bold text-slate-900 focus:outline-none' />
              ) : (
                <span className='inline-block w-[58px] border-b border-slate-500 text-center text-[6.5px] font-bold text-slate-900'>{String(getFieldValue('loadingTimeF') || '') || '\u00A0'}</span>
              )}
            </span>
          </div>
          <p className='px-1.5 py-[2px] text-[5px] italic leading-[1.25] text-slate-800'>{AR_ATTESTATION}</p>
          <div className='mt-auto px-1.5 pb-1'>
            <div className='border-t border-slate-800 pt-px'>
              {editing ? (
                <input value={String(getFieldValue('truckerRep') || '')} onChange={e => handleInputChange('truckerRep', e.target.value)} className='w-full bg-transparent text-center text-[7.5px] font-bold text-slate-900 focus:outline-none' />
              ) : (
                <span className='block text-center text-[7.5px] font-bold text-slate-900'>{String(getFieldValue('truckerRep') || '') || '\u00A0'}</span>
              )}
              <p className='text-center text-[4.5px] font-semibold uppercase tracking-[0.08em] text-slate-500'>Truckers Representative: · Signature over Printed Name</p>
            </div>
            <div className='mt-[2px] flex gap-2'>
              <span className='flex flex-1 items-center gap-1'>
                <span className='text-[6px] font-bold text-slate-900'>Date:</span>
                {editing ? (
                  <input value={String(getFieldValue('truckerRepDate') || '')} onChange={e => handleInputChange('truckerRepDate', e.target.value)} className='min-w-0 flex-1 border-b border-slate-500 bg-transparent text-[7px] font-bold text-slate-900 focus:outline-none' />
                ) : (
                  <span className='min-w-0 flex-1 border-b border-slate-500 text-center text-[7px] font-bold text-slate-900'>{String(getFieldValue('truckerRepDate') || '') || '\u00A0'}</span>
                )}
              </span>
              <span className='flex flex-1 items-center gap-1'>
                <span className='text-[6px] font-bold text-slate-900'>Time:</span>
                {editing ? (
                  <input value={String(getFieldValue('truckerRepTime') || '')} onChange={e => handleInputChange('truckerRepTime', e.target.value)} className='min-w-0 flex-1 border-b border-slate-500 bg-transparent text-[7px] font-bold text-slate-900 focus:outline-none' />
                ) : (
                  <span className='min-w-0 flex-1 border-b border-slate-500 text-center text-[7px] font-bold text-slate-900'>{String(getFieldValue('truckerRepTime') || '') || '\u00A0'}</span>
                )}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* ── CORRECTIVE ACTION / REMARKS (full-width split) ── */}
      <section className='grid grid-cols-2 border-b border-slate-900'>
        <div className='ar-corrective border-r border-slate-800 p-1'>
          <p className='text-[6px] font-black uppercase text-slate-900'>Corrective Action:</p>
          {editing ? (
            <textarea value={String(draft.correctiveAction || '')} onChange={e => handleInputChange('correctiveAction', e.target.value)} rows={2} className='w-full resize-none bg-transparent text-[7px] leading-[1.3] text-slate-900 focus:outline-none' />
          ) : (
            <p className='min-h-[18px] whitespace-pre-wrap text-[7px] leading-[1.3] text-slate-900'>{currentEntry.correctiveAction || '\u00A0'}</p>
          )}
        </div>
        <div className='ar-remarks p-1'>
          <p className='text-[6px] font-black uppercase text-slate-900'>Remarks:</p>
          {editing ? (
            <textarea value={String(draft.remarks || '')} onChange={e => handleInputChange('remarks', e.target.value)} rows={2} className='w-full resize-none bg-transparent text-[7px] leading-[1.3] text-slate-900 focus:outline-none' />
          ) : (
            <p className='min-h-[18px] whitespace-pre-wrap text-[7px] leading-[1.3] text-slate-900'>{currentEntry.remarks || '\u00A0'}</p>
          )}
        </div>
      </section>

      {/* ── SIGNATORIES ── */}
      <section className='grid grid-cols-4 divide-x divide-slate-800 border-b border-slate-900'>
        {signatoryBox('Picked by:', 'pickedBy')}
        {signatoryBox('Counted-Checked by:', 'countedCheckedBy')}
        {signatoryBox('Loaded by:', 'loadedBy')}
        {signatoryBox('Validated by:', 'validatedBy')}
      </section>

      <footer className='px-2 py-1 text-right text-[6px] font-bold text-slate-900'>1 of 1</footer>
    </>
    );
  };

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

    return (
      <>
        {/* ── LETTERHEAD ─────────────────────────────────────────────────── */}
        <header className='flex items-stretch border-b-2 border-slate-900'>
          <div className='flex w-1/2 items-center gap-2 px-2 py-1.5'>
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

        {/* ── SECTION 1: INBOUND LOAD PLANNER / ENCODER ──────────────────── */}
        <div className='border-b border-slate-800 bg-slate-100 px-1.5 py-[2px] text-[5.5px] font-bold uppercase leading-tight print:bg-slate-100'>
          INSTRUCTION: The first section must be completed by the Inbound Load Planner/Encoder. DO NOT PROCEED WITH UNLOADING UNTIL ALL REQUIRED INFORMATION HAS BEEN COMPLETED AND VERIFIED.
        </div>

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
          <div className='grid grid-cols-3 border-b border-slate-800 text-[8px]'>
            <div className='border-r border-slate-800'>
              <div className='border-b border-slate-800 px-1.5 py-[2px] text-[6.5px] font-bold uppercase'>Vendor Site No.</div>
              <div className='px-1.5 py-[1px]'>{inlineInput('vendorSiteNo')}</div>
            </div>
            <div className='border-r border-slate-800'>
              <div className='border-b border-slate-800 px-1.5 py-[2px] text-[6.5px] font-bold uppercase'>VAM Checking</div>
              <div className='flex items-center gap-2 px-1.5 py-[1px]'>
                {(['YES', 'NO'] as const).map(option => {
                  const current = String(getFieldValue('vamChecking') || '').toUpperCase();
                  const checked = current === option;
                  return (
                    <button
                      key={option}
                      type='button'
                      onClick={editing ? () => handleInputChange('vamChecking', checked ? '' : option) : undefined}
                      disabled={!editing}
                      aria-pressed={checked}
                      className='flex items-center gap-1 text-[7px] font-bold uppercase text-slate-900'
                    >
                      <span className='flex h-[10px] w-[10px] items-center justify-center border border-slate-800 text-[7px] font-black leading-none'>{checked ? '✓' : ''}</span>
                      {option}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className='border-b border-slate-800 px-1.5 py-[2px] text-[6.5px] font-bold uppercase'>Trucking</div>
              <div className='px-1.5 py-[1px]'>{inlineInput('trucking')}</div>
            </div>
          </div>
        </section>

        {/* ── SECTION 2: FORKLIFT OPERATOR & WAREHOUSE ASSOCIATES ────────── */}
        <div className='border-b border-slate-800 bg-slate-100 px-1.5 py-[2px] text-[5.5px] font-bold uppercase leading-tight print:bg-slate-100'>
          INSTRUCTION: The second section must be completed by the Forklift Operator and Warehouse Associates. Do not accept the ATR if any required details are incomplete or missing on first Section. The ATR must be fully completed, validated, and signed before being returned to the Inbound Load Planner/Encoder.
        </div>

        {/* Mirrored read-only header row synced from Section 1 */}
        <section className='grid grid-cols-2 text-[8px]'>
          <div className='grid grid-cols-[110px_1fr] border-b border-r border-slate-800'>
            <div className='border-r border-slate-800 px-1.5 py-[2px] text-[6.5px] font-bold uppercase'>Material No.</div>
            <div className='px-1.5 py-[1px] font-bold text-slate-900'>{String(getFieldValue('materialNumber') || '') || ' '}</div>
          </div>
          <div className='grid grid-cols-[110px_1fr] border-b border-slate-800'>
            <div className='border-r border-slate-800 px-1.5 py-[2px] text-[6.5px] font-bold uppercase'>Material Description</div>
            <div className='px-1.5 py-[1px] font-bold text-slate-900'>{String(getFieldValue('materialDescription') || '') || ' '}</div>
          </div>
        </section>

        {/* ── REFERENCES | CONDITIONS + DELIVERY TRUCK ───────────────────── */}
        <section className='flex items-stretch border-b border-slate-800'>
          <div className='w-[56%] border-r border-slate-800'>
            {/* h-full spreads the leftover column height evenly across the four
                reference rows so the Bin/Slot cell does not stretch on its own
                with a blank gap underneath. */}
            <table className='h-full w-full table-fixed border-collapse text-[7.5px]'>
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
                        allowEmpty
                        value={draft.locationId || currentEntry.locationId || ''}
                        onChange={(id: string) => handleInputChange('locationId', id)}
                        className='h-full w-full bg-transparent text-[8px] font-bold focus:outline-none'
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
                      <div className='text-[5.5px] font-bold uppercase text-slate-600'>Breakdown Qty {boxIndex + 1}</div>
                      <div className='mt-0.5 grid grid-cols-3 gap-1'>
                        {([
                          { label: 'PALLET', field: 'palletsUsed' as const },
                          { label: 'BAGS', field: 'bagsPerPallet' as const },
                          { label: 'WEIGHT', field: 'qtyPerBag' as const },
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

        {/* ── SUFFIX HINT (non-blocking, Material No. + Vendor Site No. match) ── */}
        {(() => {
          const hint = sugarVendorSuffix(String(getFieldValue('materialNumber') || ''), String(getFieldValue('vendorSiteNo') || ''));
          if (!hint || !hint.suffix) return null;
          return (
            <div className='mx-1.5 mt-1 flex items-center gap-1.5 border border-emerald-700 bg-emerald-50 px-1.5 py-[2px] text-[6.5px] font-bold uppercase text-emerald-900 print:bg-emerald-50'>
              Suffix: {hint.suffix}{hint.format ? ` (${hint.format})` : ''}
            </div>
          );
        })()}

        {/* ── CORRECT SUFFIX FOR SUGAR VENDOR REFERENCE TABLE ────────────── */}
        <section className='mx-1.5 mt-1 mb-1 border border-slate-800 text-[4.5px] leading-[1.3]'>
          <table className='w-full table-fixed border-collapse'>
            <thead>
              <tr className='bg-slate-100 text-center font-bold uppercase print:bg-slate-100'>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Material No.</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Description</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Vendor Site No.</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Vendor</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Date</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Format</th>
                <th className='border-r border-b border-slate-800 px-0.5 py-[1px]'>Y/N</th>
                <th className='border-b border-slate-800 px-0.5 py-[1px]'>Suffix</th>
              </tr>
            </thead>
            <tbody>
              {SUGAR_VENDOR_SUFFIX_ROWS.map((row, index) => (
                <tr key={`${row.vendorSiteNo}-${index}`} className='text-center'>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px] font-mono'>{row.materialNo}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px] text-left'>{row.description}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px] font-mono'>{row.vendorSiteNo}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px] text-left'>{row.vendor}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px]'>{row.date}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px]'>{row.format}</td>
                  <td className='border-r border-b border-slate-800 px-0.5 py-[1px]'>{row.yn}</td>
                  <td className='border-b border-slate-800 px-0.5 py-[1px] font-bold'>{row.suffix}</td>
                </tr>
              ))}
              <tr className='font-bold uppercase'>
                <td colSpan={8} className='px-0.5 py-[1px] text-left'>Note: if batch characters is not more than 6, just add CP19 or LF19 after the batch code.</td>
              </tr>
            </tbody>
          </table>
        </section>

        <footer className='border-t border-slate-900 px-2 py-1 text-right text-[6px] font-bold'>1 of 1</footer>
      </>
    );
  };

  return (
    <div className='arms-print-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4'>
      {/* Print: fill the A4 landscape page (6mm margins) at compact 9px/leading-tight. */}
      <article id='arms-print-sheet' className={`m-4 border-2 border-slate-900 bg-white text-slate-900 sm:m-7 max-h-[92vh] overflow-y-auto print:w-full print:max-w-none print:text-[9px] print:leading-tight ${currentEntry.transactionType === 'Outbound' ? 'arms-print-outbound' : 'arms-print-inbound'}`}>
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
            <button onClick={handleSave} disabled={saving} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed'>
              <Save className='w-4 h-4' /> {saving ? 'Saving...' : 'Save'}
            </button>
            <button onClick={() => { setEditing(false); setSaveError(''); }} disabled={saving} className='px-4 py-2 bg-slate-200 text-slate-900 text-sm font-bold rounded shadow hover:bg-slate-300 transition disabled:opacity-60'>Cancel</button>
          </>
        ) : (
          <>
            {saveSuccess && <span className='max-w-[320px] self-center rounded bg-green-100 px-3 py-2 text-xs font-bold text-green-700'>{saveSuccess}</span>}
            <button onClick={handlePrint} disabled={printing} className='px-4 py-2 bg-[#0A5C1D] text-white text-sm font-bold rounded shadow hover:bg-[#084a18] transition flex items-center gap-2'>
              <Printer className='w-4 h-4' />
              {printing ? 'Printing...' : 'Print'}
            </button>
            <button onClick={() => { setDraft(buildDraft(currentEntry)); setSaveError(''); setSaveSuccess(''); setEditing(true); }} className='px-4 py-2 bg-slate-900 text-white text-sm font-bold rounded shadow hover:bg-slate-800 transition flex items-center gap-2'>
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
