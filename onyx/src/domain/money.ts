// Money is always stored as integer minor units (kuruş for TRY, cents for USD/EUR/GBP).
// Floating point is only used transiently for exchange-rate multiplication and is
// rounded back to integer minor units immediately (half away from zero).

export type Currency = string; // ISO 4217 code

export const CURRENCY_META: Record<string, { symbol: string; decimals: number; name: string }> = {
  TRY: { symbol: '₺', decimals: 2, name: 'Turkish lira' },
  USD: { symbol: '$', decimals: 2, name: 'US dollar' },
  EUR: { symbol: '€', decimals: 2, name: 'Euro' },
  GBP: { symbol: '£', decimals: 2, name: 'Pound sterling' },
  CHF: { symbol: 'CHF ', decimals: 2, name: 'Swiss franc' },
  JPY: { symbol: '¥', decimals: 0, name: 'Japanese yen' },
  XAU: { symbol: 'g ', decimals: 3, name: 'Gold (gram)' },
};

export function decimalsOf(c: Currency): number {
  return CURRENCY_META[c]?.decimals ?? 2;
}

export function roundHalfAway(x: number): number {
  const r = Math.round(Math.abs(x));
  // Correct for binary representation noise (e.g. 1228.9599999 -> 1228.96)
  const fixed = Math.round(Math.abs(x) * 1e6) / 1e6;
  const r2 = Math.floor(fixed + 0.5);
  return Math.sign(x) * (Number.isFinite(r2) ? r2 : r);
}

/** major (e.g. 9837.89) -> minor (983789) */
export function toMinor(major: number, c: Currency = 'TRY'): number {
  return roundHalfAway(major * 10 ** decimalsOf(c));
}

export function toMajor(minor: number, c: Currency = 'TRY'): number {
  return minor / 10 ** decimalsOf(c);
}

/** Convert minor units of `from` currency to minor units of `to` using rate = units of `to` per 1 unit of `from`. */
export function convertMinor(minor: number, from: Currency, to: Currency, rate: number): number {
  if (from === to) return minor;
  const major = minor / 10 ** decimalsOf(from);
  return roundHalfAway(major * rate * 10 ** decimalsOf(to));
}

export interface FormatOpts {
  currency?: Currency;
  signed?: boolean; // always show + for positive
  compact?: boolean;
  decimals?: boolean; // show minor digits (default true)
  locale?: string;
}

let defaultLocale = 'en-GB';
export function setNumberLocale(l: string) {
  defaultLocale = l;
}
export function getNumberLocale() {
  return defaultLocale;
}

export function formatMoney(minor: number | null | undefined, opts: FormatOpts = {}): string {
  if (minor === null || minor === undefined || Number.isNaN(minor)) return '—';
  const c = opts.currency ?? 'TRY';
  const d = decimalsOf(c);
  const major = Math.abs(minor) / 10 ** d;
  const showDec = opts.decimals !== false;
  let body: string;
  if (opts.compact && major >= 1000) {
    const units: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    const [div, suf] = units.find(([v]) => major >= v)!;
    const v = major / div;
    body = new Intl.NumberFormat(opts.locale ?? defaultLocale, { maximumFractionDigits: v >= 100 ? 0 : 1 }).format(v) + suf;
  } else {
    body = new Intl.NumberFormat(opts.locale ?? defaultLocale, {
      minimumFractionDigits: showDec ? d : 0,
      maximumFractionDigits: showDec ? d : 0,
    }).format(major);
  }
  const sym = CURRENCY_META[c]?.symbol ?? c + ' ';
  const sign = minor < 0 ? '−' : opts.signed && minor > 0 ? '+' : '';
  return `${sign}${sym}${body}`;
}

export function formatPct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  return `${(x * 100).toFixed(digits)}%`;
}

/** Safe ratio: returns null when denominator is zero / negative-meaningless. */
export function ratio(n: number, d: number): number | null {
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  return n / d;
}

export interface ParsedAmount {
  value: number | null; // major units
  ambiguous: boolean;
  interpretation?: string;
  error?: string;
}

/**
 * Parse user-typed amounts in Turkish or international notation.
 *  "9.837,89" -> 9837.89   "9837.89" -> 9837.89   "9,837.89" -> 9837.89
 *  "1.234" -> ambiguous (1234 in TR notation, 1.234 in EN) — resolved by `preferTurkish`.
 */
export function parseAmount(raw: string, preferTurkish = true): ParsedAmount {
  let s = (raw ?? '').trim().replace(/[₺$€£\s]|TL|TRY|USD|EUR|GBP/gi, '').replace(/[−–]/g, '-');
  if (!s) return { value: null, ambiguous: false, error: 'Enter an amount' };
  let neg = false;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  }
  if (s.startsWith('(') && s.endsWith(')')) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (!/^[0-9.,']+$/.test(s)) return { value: null, ambiguous: false, error: 'Not a number' };
  s = s.replace(/'/g, '');
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  let normalized: string;
  let ambiguous = false;
  if (dots && commas) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastComma > lastDot) normalized = s.replace(/\./g, '').replace(',', '.');
    else normalized = s.replace(/,/g, '');
  } else if (dots || commas) {
    const sep = dots ? '.' : ',';
    const count = dots || commas;
    const parts = s.split(sep);
    if (count > 1) {
      normalized = parts.join(''); // repeated separator = thousands
    } else {
      const after = parts[1];
      if (after.length === 3 && parts[0].length > 0 && parts[0] !== '0') {
        ambiguous = true;
        // Turkish uses '.' for thousands, ',' for decimals; English the reverse.
        const thousands = sep === '.' ? preferTurkish : !preferTurkish;
        normalized = thousands ? parts.join('') : parts[0] + '.' + after;
      } else {
        normalized = parts[0] + '.' + after;
      }
    }
  } else normalized = s;
  const v = Number(normalized);
  if (!Number.isFinite(v)) return { value: null, ambiguous: false, error: 'Not a number' };
  const value = neg ? -v : v;
  return { value, ambiguous, interpretation: ambiguous ? `Interpreted as ${value.toLocaleString('en-GB', { maximumFractionDigits: 6 })}` : undefined };
}

/**
 * Split `total` minor units into `n` installments that sum exactly to total.
 * Equal parts; the rounding remainder is applied to the final installment.
 */
export function splitInstallments(total: number, n: number): number[] {
  if (n <= 0 || !Number.isInteger(n)) throw new Error('Installment count must be a positive integer');
  const base = Math.trunc(total / n);
  const out = Array(n).fill(base);
  out[n - 1] = total - base * (n - 1);
  return out;
}

export function sum(xs: number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return s;
}
