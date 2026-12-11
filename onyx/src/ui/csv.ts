// CSV parsing/serialisation for transaction import & export.
import { parseAmount, toMinor } from '../domain/money';
import { isValidDate } from '../domain/dates';

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  const first = t.split(/\r?\n/)[0] ?? '';
  const delim = [';', '\t', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return /[",\n;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
}

export type DateOrder = 'dmy' | 'mdy' | 'ymd';
export function parseDate(raw: string, order: DateOrder): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return isValidDate(s.slice(0, 10)) ? s.slice(0, 10) : null;
  const m = s.match(/^(\d{1,4})[./-](\d{1,2})[./-](\d{1,4})/);
  if (!m) return null;
  let y: number, mo: number, d: number;
  const [a, b, c] = [+m[1], +m[2], +m[3]];
  if (order === 'ymd' || m[1].length === 4) [y, mo, d] = [a, b, c];
  else if (order === 'mdy') [mo, d, y] = [a, b, c];
  else [d, mo, y] = [a, b, c];
  if (y < 100) y += 2000;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidDate(iso) ? iso : null;
}

export function parseMoney(raw: string, turkish: boolean, currency: string): number | null {
  if (!raw || !raw.trim()) return null;
  const p = parseAmount(raw, turkish);
  return p.value === null ? null : toMinor(p.value, currency);
}

/** Guess column roles from header names (Turkish and English bank exports). */
export function guessMapping(header: string[]) {
  const h = header.map((x) => x.toLocaleLowerCase('tr').trim());
  const find = (...keys: string[]) => h.findIndex((x) => keys.some((k) => x.includes(k)));
  return {
    date: find('tarih', 'date', 'işlem tarihi'),
    description: find('açıklama', 'aciklama', 'description', 'details', 'memo', 'işlem'),
    amount: find('tutar', 'amount', 'miktar'),
    debit: find('borç', 'borc', 'debit', 'çıkış', 'withdrawal'),
    credit: find('alacak', 'credit', 'giriş', 'deposit'),
    category: find('kategori', 'category'),
  };
}
