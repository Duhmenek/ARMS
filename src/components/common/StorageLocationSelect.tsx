import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { StorageLocationOption } from '../../types';

export type { StorageLocationOption };

interface Props {
  value: string;
  onChange: (id: string, location?: StorageLocationOption) => void;
  label?: string;
  className?: string;
  includeAll?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  availableOnly?: boolean;
  trackType?: 'Inbound' | 'Outbound';
}

export const StorageLocationSelect: React.FC<Props> = ({
  value,
  onChange,
  label = 'BIN',
  className = '',
  includeAll = false,
  allowEmpty = false,
  emptyLabel = 'Assign BIN Later (Optional)',
  availableOnly = false,
  trackType,
}) => {
  const { storageLocations } = useApp();
  const [fallbackLocations, setFallbackLocations] = useState<StorageLocationOption[]>([]);

  useEffect(() => {
    if (storageLocations.length === 0) {
      const params = trackType ? `?trackType=${trackType}` : '';
      api<StorageLocationOption[]>(`/storage-locations${params}`)
        .then(setFallbackLocations)
        .catch(() => setFallbackLocations([]));
    }
  }, [storageLocations.length, trackType]);

  const locations = storageLocations.length > 0 ? storageLocations : fallbackLocations;
  const choices = availableOnly
    ? locations.filter(location => (location.available || location.id === value) && (!trackType || location.track_type === trackType))
    : locations.filter(location => !trackType || location.track_type === trackType);

  return (
    <select
      aria-label={label}
      value={value}
      onChange={event => {
        const id = event.target.value;
        onChange(id, locations.find(location => location.id === id));
      }}
      className={className}
      required={!includeAll && !allowEmpty}
    >
      {includeAll ? (
        <option value="">All BINs</option>
      ) : allowEmpty ? (
        <option value="">{locations.length ? emptyLabel : 'No BINs configured — add one in Reports > Storage'}</option>
      ) : (
        <option value="" disabled={locations.length === 0}>
          {locations.length ? 'Select BIN' : 'No BINs configured — add one in Storage'}
        </option>
      )}
      {choices.map(location => (
        <option
          key={location.id}
          value={location.id}
          disabled={availableOnly && !location.available && location.id !== value}
        >
          {location.zone} / {location.shelf} / W{String(location.startWeek || 1).padStart(2, '0')}-W{String(location.endWeek || 4).padStart(2, '0')} ({location.monthCount}/{location.maxFilesPerMonth || 560}
          {location.monthStatus === 'Archived' ? ' · Archived' : ''})
        </option>
      ))}
    </select>
  );
};
