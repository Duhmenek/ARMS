// Shared helpers for the month-based continuous week scheme (W01-W52).

export const MAX_FILES_PER_WEEK = 140; // 140 files per week folder

/**
 * Returns the continuous week range [startWeek, endWeek] for a month in a
 * year. Week folders belong to the calendar year (W01-W52), NOT ISO weeks:
 * January always starts at W01 (never spills into the previous year's W53)
 * and December always ends at W52. Each month covers 4 or 5 weeks and the
 * 12 months total exactly 52. Must mirror api/_lib/core.js.
 */
const CUMULATIVE_DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const daysBeforeMonth = (year: number, month: number): number => {
  const days = CUMULATIVE_DAYS[month - 1];
  return month > 2 && isLeapYear(year) ? days + 1 : days;
};
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year: number, month: number): number =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

export function getMonthWeekRange(year: number, month: number): { startWeek: number; endWeek: number } {
  const daysBefore = daysBeforeMonth(year, month);
  const daysThrough = daysBefore + daysInMonthOf(year, month);
  const startWeek = Math.floor(daysBefore / 7) + 1;
  const endWeek = Math.max(startWeek, Math.floor(daysThrough / 7));
  return { startWeek, endWeek };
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
