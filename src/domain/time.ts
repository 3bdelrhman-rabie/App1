import type { NumeralsMode, PeriodPreset } from './types';
import { formatDigitsForDisplay } from './money';

const MS_PER_DAY = 86_400_000;

/**
 * Returns local calendar date parts (year, month 1..12, day 1..31) in the given IANA time zone.
 */
export function getLocalDateParts(
  isoOrDate: string | Date,
  timeZone: string
): { year: number; month: number; day: number } {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(safeDate);
    const y = Number(parts.find((p) => p.type === 'year')?.value ?? safeDate.getUTCFullYear());
    const m = Number(parts.find((p) => p.type === 'month')?.value ?? safeDate.getUTCMonth() + 1);
    const d = Number(parts.find((p) => p.type === 'day')?.value ?? safeDate.getUTCDate());
    return { year: y, month: m, day: d };
  } catch {
    return {
      year: safeDate.getUTCFullYear(),
      month: safeDate.getUTCMonth() + 1,
      day: safeDate.getUTCDate(),
    };
  }
}

export function calendarPartsToEpochDay(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function epochDayToCalendarParts(epochDay: number): { year: number; month: number; day: number } {
  const d = new Date(epochDay * MS_PER_DAY);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

export function epochDayToIsoDate(epochDay: number): string {
  const { year, month, day } = epochDayToCalendarParts(epochDay);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function isoDateToEpochDay(isoDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return Math.floor(utc / MS_PER_DAY);
}

export function toLocalDateDay(isoOrDate: string | Date, timeZone: string): number {
  const { year, month, day } = getLocalDateParts(isoOrDate, timeZone);
  return calendarPartsToEpochDay(year, month, day);
}

export function addMonthsToEpochDay(epochDay: number, deltaMonths: number): number {
  const { year, month, day } = epochDayToCalendarParts(epochDay);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const newYear = Math.floor(totalMonths / 12);
  const newMonth0 = ((totalMonths % 12) + 12) % 12; // 0..11
  const lastDayOfTargetMonth = new Date(Date.UTC(newYear, newMonth0 + 1, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  return calendarPartsToEpochDay(newYear, newMonth0 + 1, clampedDay);
}

export function computePeriodBounds(
  preset: PeriodPreset,
  todayEpochDay: number,
  options: {
    xDays?: number;
    xMonths?: number;
    customStart?: number;
    customEnd?: number;
  } = {}
): { start: number; end: number } {
  switch (preset) {
    case 'TODAY':
      return { start: todayEpochDay, end: todayEpochDay };
    case 'CURRENT_MONTH': {
      const { year, month } = epochDayToCalendarParts(todayEpochDay);
      return {
        start: calendarPartsToEpochDay(year, month, 1),
        end: todayEpochDay,
      };
    }
    case 'LAST_X_DAYS': {
      const days = Math.max(1, Math.trunc(options.xDays ?? 7));
      return {
        start: todayEpochDay - (days - 1),
        end: todayEpochDay,
      };
    }
    case 'LAST_X_MONTHS': {
      const months = Math.max(1, Math.trunc(options.xMonths ?? 3));
      return {
        start: addMonthsToEpochDay(todayEpochDay, -months) + 1,
        end: todayEpochDay,
      };
    }
    case 'CUSTOM': {
      const s = options.customStart ?? todayEpochDay;
      const e = options.customEnd ?? todayEpochDay;
      return s <= e ? { start: s, end: e } : { start: e, end: s };
    }
  }
}

export function formatEpochDay(
  epochDay: number,
  numerals: NumeralsMode = 'WESTERN'
): string {
  return formatDigitsForDisplay(epochDayToIsoDate(epochDay), numerals);
}

export function formatInstantDisplay(
  iso: string,
  timeZone: string,
  numerals: NumeralsMode = 'WESTERN'
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
    const formatted = `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
    return formatDigitsForDisplay(formatted, numerals);
  } catch {
    return formatDigitsForDisplay(iso.slice(0, 16).replace('T', ' '), numerals);
  }
}

/**
 * Computes a UTC ISO instant corresponding to approximately local noon on `epochDay`
 * in `timeZone`, guaranteed to satisfy `toLocalDateDay(iso, timeZone) === epochDay`.
 */
export function epochDayNoonInTimeZoneIso(epochDay: number, timeZone: string): string {
  const utcNoonMs = epochDay * MS_PER_DAY + 12 * 3_600_000;
  let candidateMs = utcNoonMs;
  for (let i = 0; i < 3; i++) {
    const dayInTz = toLocalDateDay(new Date(candidateMs), timeZone);
    const diffDays = epochDay - dayInTz;
    if (diffDays === 0) break;
    candidateMs += diffDays * MS_PER_DAY;
  }
  return new Date(candidateMs).toISOString();
}
