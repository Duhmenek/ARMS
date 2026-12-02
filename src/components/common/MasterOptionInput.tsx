import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api, json } from '../../services/api';

export type MasterOptionCategory = 'material_number' | 'material_description' | 'vam_number' | 'vendor_site_number' | 'plate_number' | 'pallet_count';
interface MasterOption { value: string; pairedValue: string }
interface Props {
  category: MasterOptionCategory;
  value: string;
  onChange: (value: string) => void;
  pairedValue?: string;
  onPair?: (value: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  required?: boolean;
}

export const MasterOptionInput: React.FC<Props> = ({ category, value, onChange, pairedValue = '', onPair, label, placeholder, className = '', required }) => {
  const [options, setOptions] = useState<MasterOption[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const endpoint = (category === 'material_number' || category === 'material_description')
      ? '/master-materials'
      : `/master-options?category=${encodeURIComponent(category)}`;
    api<MasterOption[]>(endpoint).then(data => {
      // Format options depending on category (material_description vs material_number)
      if (category === 'material_description') {
        setOptions(data.map(item => ({ value: item.pairedValue, pairedValue: item.value })));
      } else {
        setOptions(data);
      }
    }).catch(() => setOptions([]));
  }, [category]);

  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) {
        setOpen(false);
        setAdding(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const matches = useMemo(() => {
    const query = value.toLowerCase();
    const filtered = options.filter(option =>
      option.value.toLowerCase().includes(query) ||
      (option.pairedValue && option.pairedValue.toLowerCase().includes(query))
    );
    return (category === 'material_number' || category === 'material_description')
      ? filtered.slice(0, 50)
      : filtered;
  }, [options, value, category]);

  const select = (option: MasterOption) => {
    onChange(option.value);
    if (option.pairedValue) onPair?.(option.pairedValue);
    setOpen(false);
  };

  const addOption = async () => {
    const clean = value.trim();
    if (!clean) return;
    try {
      const result = await api<MasterOption[]>('/master-options', json('POST', { category, value: clean, pairedValue }));
      setOptions(result);
      onChange(clean);
      setOpen(false);
      setAdding(false);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not save this option.');
    }
  };

  return (
    <div ref={root} className="relative min-w-0">
      <input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={event => { onChange(event.target.value); setOpen(true); }}
        className={className}
        autoComplete="off"
        required={required}
      />
      {open && (
        <div className="absolute z-40 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-xl">
          {matches.map(option => (
            <button
              type="button"
              key={option.value}
              onMouseDown={event => event.preventDefault()}
              onClick={() => select(option)}
              className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-emerald-50"
            >
              <span className="font-semibold">{option.value}</span>
              {option.pairedValue && (
                <span className="ml-2 text-xs text-slate-500">({option.pairedValue})</span>
              )}
            </button>
          ))}
          {!adding ? (
            <button
              type="button"
              onMouseDown={event => event.preventDefault()}
              onClick={() => setAdding(true)}
              className="block w-full rounded-md px-3 py-2 text-left text-sm font-bold text-[#0A5C1D] hover:bg-emerald-50"
            >
              + Add New{value.trim() ? ` "${value.trim()}"` : ''}
            </button>
          ) : (
            <div className="flex gap-2 p-2">
              <button type="button" onClick={addOption} className="rounded bg-[#0A5C1D] px-3 py-1.5 text-xs font-bold text-white">
                Save option
              </button>
              <button type="button" onClick={() => setAdding(false)} className="rounded border px-3 py-1.5 text-xs">
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
