// Shared helpers for the month-based continuous week scheme (W01-W52).
// Week numbering follows a strict distribution per month (4 or 5 weeks),
// guaranteeing all dates map to W01-W52 within the same year.

export const MAX_FILES_PER_WEEK = 140; // 140 files per week folder

// Weeks in each month for a non-leap year: exactly 52 weeks total
// Jan: 4, Feb: 4, Mar: 5, Apr: 4, May: 5, Jun: 4, Jul: 4, Aug: 5, Sep: 4, Oct: 4, Nov: 5, Dec: 4
const WEEKS_PER_MONTH = [4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5, 4];

// Start week for each month (1-indexed months)
// Jan=1, Feb=5, Mar=9, Apr=14, May=18, Jun=23, Jul=27, Aug=31, Sep=36, Oct=40, Nov=44, Dec=49
const START_WEEK_PER_MONTH = [1, 5, 9, 14, 18, 23, 27, 31, 36, 40, 44, 49];

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysInMonthOf = (year: number, month: number): number =>
  month === 2 ? (isLeapYear(year) ? 29 : 28) : DAYS_IN_MONTH[month - 1];

/**
 * Returns the continuous week number (01-52) for a given date in Asia/Manila timezone.
 * Uses strict month-based distribution: Jan W01-W04, Feb W05-W08, Mar W09-W13,
 * Apr W14-W17, May W18-W22, Jun W23-W26, Jul W27-W30, Aug W31-W35,
 * Sep W36-W39, Oct W40-W43, Nov W44-W48, Dec W49-W52.
 *
 * Never produces week 53; always returns 01-52 within the same year.
 */
export function getContinuousWeek(date: Date, yearOverride?: number, monthOverride?: number): number {
  const year = yearOverride ?? date.getFullYear();
  const month = monthOverride ?? (date.getMonth() + 1);
  const day = date.getDate();

  // Start week for this month
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const daysInMonth = daysInMonthOf(year, month);

  // Calculate week offset within the month (0-indexed)
  // Distribute days evenly across the month's weeks
  const weeksInMonth = WEEKS_PER_MONTH[month - 1];
  const weeksBefore = weeksInMonth - 1;
  const weekOffset = Math.min(weeksBefore, Math.floor((day - 1) * weeksInMonth / daysInMonth));

  return startWeek + weekOffset;
}

/**
 * Returns the continuous week range [startWeek, endWeek] for a month in a year.
 * Week folders belong to the calendar year (W01-W52), NOT ISO weeks.
 */
export function getMonthWeekRange(year: number, month: number): { startWeek: number; endWeek: number; weeksInMonth: number } {
  const startWeek = START_WEEK_PER_MONTH[month - 1];
  const endWeek = startWeek + WEEKS_PER_MONTH[month - 1] - 1;
  return { startWeek, endWeek, weeksInMonth: WEEKS_PER_MONTH[month - 1] };
}

/**
 * Convert continuous week (1-53) to month-relative week (1..weeksInMonth).
 * Used to normalize stored month-relative archive_week to continuous week for display grouping.
 */
export function monthWeekToContinuous(monthWeek: number, year: number, month: number): number {
  const { startWeek, weeksInMonth } = getMonthWeekRange(year, month);
  // continuousWeek = startWeek + (monthWeek - 1), clamped to valid range
  return Math.min(startWeek + weeksInMonth - 1, Math.max(startWeek, startWeek + (monthWeek - 1)));
}

/**
 * Returns YYYY-MM-DD date parts for a given year, month, and continuous week number.
 * Useful for reconstructing the filing date from a unique code.
 */
export function getYearMonthWeek(week: number, year: number): { year: number; month: number; week: number } {
  // Find which month contains this week
  for (let month = 1; month <= 12; month++) {
    const { startWeek, endWeek } = getMonthWeekRange(year, month);
    if (week >= startWeek && week <= endWeek) {
      return { year, month, week };
    }
  }
  // Fallback: shouldn't happen with valid week 01-52
  return { year, month: 12, week };
}

/**
 * Parse a unique code into its year/week/sequence parts.
 * 9-digit YYWWSSSSS (e.g. 265100016 -> 2026 / W51 / seq 16), or
 * 8-digit legacy YYMMWWSS (e.g. 26124904 -> 2026 / month 12 / W49 / seq 4).
 */
export function parseUniqueCode(value: string | null | undefined): { year: number; week: number; sequence: number; month?: number } | null {
  const text = String(value ?? '').trim();
  if (/^\d{9}$/.test(text)) {
    const year = 2000 + Number(text.slice(0, 2));
    const week = Number(text.slice(2, 4));
    const sequence = Number(text.slice(4));
    if (week < 1 || week > 52) return null;
    return { year, week, sequence };
  }
  if (/^\d{8}$/.test(text)) {
    const year = 2000 + Number(text.slice(0, 2));
    const month = Number(text.slice(2, 4));
    const week = Number(text.slice(4, 6));
    const sequence = Number(text.slice(6));
    if (month < 1 || month > 12 || week < 1 || week > 52) return null;
    return { year, week, sequence, month };
  }
  return null;
}

/** Week-bin code for a track, e.g. INB2612W50. */
export function formatBinCode(trackType: 'Inbound' | 'Outbound', year: number, month: number, week: number): string {
  const prefix = trackType === 'Outbound' ? 'OUT' : 'INB';
  return `${prefix}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(week).padStart(2, '0')}`;
}

/** Month folder code for a track, e.g. INB2612W49-W52. */
export function formatBinCodeRange(trackType: 'Inbound' | 'Outbound', year: number, month: number): string {
  const prefix = trackType === 'Outbound' ? 'OUT' : 'INB';
  const { startWeek, endWeek } = getMonthWeekRange(year, month);
  return `${prefix}${String(year).slice(-2)}${String(month).padStart(2, '0')}W${String(startWeek).padStart(2, '0')}-W${String(endWeek).padStart(2, '0')}`;
}

/**
 * Resolve the designated BIN folder code from a 9-digit unique code and
 * transaction type. Falls back to saved archive fields when the code is not
 * a valid YYWWSSSSS. Returns null when neither source is usable.
 */
export function resolveDesignatedBinCode(
  file: {
    archivedLogEntry?: { uniqueCode?: string | null } | null;
    armsRef?: string | null;
    transactionType?: string | null;
    archiveYear?: number | null;
    archiveMonth?: number | null;
    archiveWeek?: number | null;
  }
): string | null {
  const code = file.archivedLogEntry?.uniqueCode || file.armsRef || '';
  const parsed = parseUniqueCode(code);
  const trackType: 'Inbound' | 'Outbound' = file.transactionType === 'Outbound' ? 'Outbound' : 'Inbound';
  if (parsed) {
    const { year, week } = parsed;
    // 8-digit legacy codes carry their month explicitly; 9-digit codes derive it from the week.
    const month = parsed.month ?? getYearMonthWeek(week, year).month;
    return formatBinCodeRange(trackType, year, month);
  }
  if (file.archiveYear != null && file.archiveMonth != null && file.archiveWeek != null) {
    return formatBinCodeRange(trackType, file.archiveYear, file.archiveMonth);
  }
  return null;
}

/**
 * Formats a BIN slot label, e.g. "INB2703W09 -> Slot 007".
 */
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