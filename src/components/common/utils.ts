// Shared helpers for continuous 2027 calendar-week scheme (W01-W52).

export const MAX_FILES_PER_WEEK = 140; // 140 files per continuous calendar week

/** Returns ISO week number (1-52/53) for a date. */
export function getIsoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

/** Returns the continuous week range [startWeek, endWeek] for a month in a year. */
export function getMonthWeekRange(year: number, month: number): { startWeek: number; endWeek: number } {
  const firstOfMonth = new Date(year, month - 1, 1);
  const lastOfMonth = new Date(year, month, 0);
  return { startWeek: getIsoWeek(firstOfMonth), endWeek: getIsoWeek(lastOfMonth) };
}

/** Formats a BIN slot label, e.g. "INB2703W09 -> Slot 007". */
export function formatSlotLabel(
  location: { trackType?: string; track_type?: string } | null | undefined,
  year: number,
  month: number,
  week: number,
  sequence?: number
): string {
  if (!location) return 'Unassigned BIN';
  const prefix = (location.trackType || (location as any).track_type || 'Inbound') === 'Outbound' ? 'OUT' : 'INB';
  const binCode = `${prefix}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(week).padStart(2, '0')}`;
  return `${binCode} -> Slot ${String(sequence || 1).padStart(3, '0')}`;
}
