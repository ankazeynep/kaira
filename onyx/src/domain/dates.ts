// Calendar helpers on plain strings: dates are 'YYYY-MM-DD', months are 'YYYY-MM'.
// Never parse date-only strings with `new Date(str)` (that is UTC); everything here is
// timezone-free arithmetic on calendar fields.

export type ISODate = string;
export type MonthKey = string;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function ymd(y: number, m: number, d: number): ISODate {
  return `${y}-${pad(m)}-${pad(d)}`;
}
export function parts(date: ISODate): [number, number, number] {
  const [y, m, d] = date.split('-').map(Number);
  return [y, m, d];
}
export function monthOf(date: ISODate): MonthKey {
  return date.slice(0, 7);
}
export function monthParts(mk: MonthKey): [number, number] {
  const [y, m] = mk.split('-').map(Number);
  return [y, m];
}
export function isLeap(y: number) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}
export function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}
export function addMonths(mk: MonthKey, n: number): MonthKey {
  const [y, m] = monthParts(mk);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}
export function monthDiff(a: MonthKey, b: MonthKey): number {
  const [ya, ma] = monthParts(a);
  const [yb, mb] = monthParts(b);
  return (yb - ya) * 12 + (mb - ma);
}
/** Day `d` of month, clamped to the last calendar day (e.g. 30 Feb -> 28/29 Feb). */
export function dayInMonth(mk: MonthKey, d: number): ISODate {
  const [y, m] = monthParts(mk);
  return ymd(y, m, Math.min(d, daysInMonth(y, m)));
}
export function firstOfMonth(mk: MonthKey): ISODate {
  return `${mk}-01`;
}
export function lastOfMonth(mk: MonthKey): ISODate {
  const [y, m] = monthParts(mk);
  return ymd(y, m, daysInMonth(y, m));
}
function toJulian(date: ISODate): number {
  const [y, m, d] = parts(date);
  return Date.UTC(y, m - 1, d) / 86400000;
}
function fromJulian(j: number): ISODate {
  const dt = new Date(j * 86400000);
  return ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}
export function addDays(date: ISODate, n: number): ISODate {
  return fromJulian(toJulian(date) + n);
}
export function dayDiff(a: ISODate, b: ISODate): number {
  return toJulian(b) - toJulian(a);
}
export function weekday(date: ISODate): number {
  // 0 = Monday … 6 = Sunday
  return (new Date(toJulian(date) * 86400000).getUTCDay() + 6) % 7;
}
export function monthsBetween(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
export function maxDate(a: ISODate, b: ISODate) {
  return a > b ? a : b;
}
export function minDate(a: ISODate, b: ISODate) {
  return a < b ? a : b;
}

/** Today's calendar date in the given IANA time zone. */
export function todayIn(tz: string): ISODate {
  try {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    return f.format(new Date());
  } catch {
    const d = new Date();
    return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function fmtMonth(mk: MonthKey, long = false): string {
  const [y, m] = monthParts(mk);
  return `${(long ? MONTHS_LONG : MONTHS)[m - 1]} ${y}`;
}
export function fmtMonthShort(mk: MonthKey): string {
  const [y, m] = monthParts(mk);
  return `${MONTHS[m - 1]} ’${String(y).slice(2)}`;
}
export type DateFormat = 'dmy' | 'mdy' | 'iso' | 'long';
let dateFormat: DateFormat = 'long';
export function setDateFormat(f: DateFormat) {
  dateFormat = f;
}
export function fmtDate(date: ISODate | null | undefined, withYear = true): string {
  if (!date) return '—';
  const [y, m, d] = parts(date);
  switch (dateFormat) {
    case 'iso':
      return date;
    case 'dmy':
      return withYear ? `${pad(d)}.${pad(m)}.${y}` : `${pad(d)}.${pad(m)}`;
    case 'mdy':
      return withYear ? `${pad(m)}/${pad(d)}/${y}` : `${pad(m)}/${pad(d)}`;
    default:
      return withYear ? `${d} ${MONTHS[m - 1]} ${y}` : `${d} ${MONTHS[m - 1]}`;
  }
}
export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = parts(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
export function isValidMonth(s: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}
