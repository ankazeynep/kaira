import { addDays, addMonths, dayDiff, dayInMonth, monthOf, monthParts, parts, type ISODate, type MonthKey } from './dates';
import type { Frequency } from './types';

export interface Occurrence {
  key: string; // stable per period
  date: ISODate | null; // null = day unknown within `month`
  month: MonthKey;
}

const MONTH_STEP: Partial<Record<Frequency, number>> = { monthly: 1, bimonthly: 2, quarterly: 3, semiannual: 6, annual: 12 };

/**
 * Expand a recurrence into dated occurrences inside [from, to] (inclusive months).
 * `days` = day(s) of month; empty = unknown day (occurrence keyed by month, date null).
 * twice_monthly ≠ biweekly: twice_monthly = fixed days of month (24/yr); biweekly = every 14 days (26/yr).
 */
export function expand(
  freq: Frequency,
  anchor: ISODate,
  end: ISODate | null,
  days: number[],
  fromMonth: MonthKey,
  toMonth: MonthKey,
): Occurrence[] {
  const out: Occurrence[] = [];
  const anchorMonth = monthOf(anchor);
  const endMonth = end ? monthOf(end) : null;
  const inRange = (o: Occurrence) =>
    o.month >= fromMonth && o.month <= toMonth && o.month >= anchorMonth && (!endMonth || o.month <= endMonth) &&
    (!o.date || ((o.date >= anchor || o.month > anchorMonth) && (!end || o.date <= end)));

  if (freq === 'irregular') return out;
  if (freq === 'one_off') {
    const o: Occurrence = { key: anchor, date: anchor, month: anchorMonth };
    if (o.month >= fromMonth && o.month <= toMonth) out.push(o);
    return out;
  }
  if (freq === 'weekly' || freq === 'biweekly') {
    const step = freq === 'weekly' ? 7 : 14;
    let d = anchor;
    const startBound = `${fromMonth}-01`;
    if (d < startBound) {
      const skip = Math.floor(dayDiff(d, startBound) / step);
      d = addDays(d, skip * step);
    }
    for (let i = 0; i < 600; i++) {
      const mk = monthOf(d);
      if (mk > toMonth || (end && d > end)) break;
      if (mk >= fromMonth && d >= anchor) out.push({ key: d, date: d, month: mk });
      d = addDays(d, step);
    }
    return out;
  }
  if (freq === 'twice_monthly') {
    const ds = days.length >= 2 ? days : [15, 31];
    for (let m = fromMonth; m <= toMonth; m = addMonths(m, 1)) {
      for (const day of ds) {
        const o = { key: `${m}#${day}`, date: dayInMonth(m, day), month: m };
        if (inRange(o)) out.push(o);
      }
    }
    return out;
  }
  const step = MONTH_STEP[freq] ?? 1;
  for (let m = anchorMonth; m <= toMonth; m = addMonths(m, step)) {
    if (m < fromMonth) continue;
    const day = days[0];
    const o: Occurrence = { key: m, date: day ? dayInMonth(m, day) : null, month: m };
    if (inRange(o)) out.push(o);
  }
  return out;
}

/** Occurrences per year, used for monthly-equivalent maths. */
export function perYear(freq: Frequency): number {
  switch (freq) {
    case 'weekly': return 52;
    case 'biweekly': return 26;
    case 'twice_monthly': return 24;
    case 'monthly': return 12;
    case 'bimonthly': return 6;
    case 'quarterly': return 4;
    case 'semiannual': return 2;
    case 'annual': return 1;
    default: return 0;
  }
}

export const FREQ_LABEL: Record<Frequency, string> = {
  weekly: 'Weekly',
  biweekly: 'Every two weeks',
  twice_monthly: 'Twice monthly',
  monthly: 'Monthly',
  bimonthly: 'Every two months',
  quarterly: 'Quarterly',
  semiannual: 'Semi-annually',
  annual: 'Annually',
  irregular: 'Irregular',
  one_off: 'One-off',
};

export function monthlyEquivalent(amount: number, freq: Frequency): number {
  const n = perYear(freq);
  return n ? Math.round((amount * n) / 12) : 0;
}

/** Sort key for an item that may lack a day: unknown days sort at end of month. */
export function sortKey(date: ISODate | null, month: MonthKey): string {
  return date ?? `${month}-99`;
}

export function monthIndex(mk: MonthKey): number {
  const [y, m] = monthParts(mk);
  return y * 12 + m - 1;
}

export function dayOf(date: ISODate): number {
  return parts(date)[2];
}
