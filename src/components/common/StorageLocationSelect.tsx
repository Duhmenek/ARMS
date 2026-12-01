import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

export interface StorageLocationOption {
  id: string; zone: string; shelf: string; folder: string; max_capacity: number;
  monthCount: number; monthStatus: 'Open' | 'Archived'; available: boolean;
}
interface Props {
  value: string;
  onChange: (id: string, location?: StorageLocationOption) => void;
  label?: string;
  className?: string;
  includeAll?: boolean;
  availableOnly?: boolean;
}

export const StorageLocationSelect: React.FC<Props> = ({ value, onChange, label = 'BIN', className = '', includeAll = false, availableOnly = false }) => {
  const [locations, setLocations] = useState<StorageLocationOption[]>([]);
  useEffect(() => { api<StorageLocationOption[]>('/storage-locations').then(setLocations).catch(() => setLocations([])); }, []);
  const choices = availableOnly ? locations.filter(location => location.available || location.id === value) : locations;
  return <select aria-label={label} value={value} onChange={event => { const id=event.target.value; onChange(id,locations.find(location=>location.id===id)); }} className={className} required={!includeAll}>
    {includeAll ? <option value="">All BINs</option> : <option value="" disabled={locations.length===0}>{locations.length?'Select BIN':'No BINs configured — add one in Storage'}</option>}
    {choices.map(location => <option key={location.id} value={location.id} disabled={availableOnly && !location.available && location.id!==value}>
      {location.zone} / {location.shelf} / {location.folder} ({location.monthCount}/28{location.monthStatus==='Archived'?' · Archived':''})
    </option>)}
  </select>;
};
