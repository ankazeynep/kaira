// Maps the in-memory FinanceState onto storage documents and back.
// Layout (one private collection per user):
//   meta~0                  settings, meta, schema version, dismissed notifications
//   <kind>~<n>              list-type entities, chunked under ~180 KB per document
//   tx.<YYYY-MM>~<n>        transactions bucketed by month (keeps documents small for years of history)
//   au.<YYYY-MM>~<n>        audit records by month
//   obl~<n>                 obligation payment states
import { migrate } from '../domain/defaults';
import type { FinanceState } from '../domain/types';

export const LIST_KINDS = [
  'accounts', 'categories', 'incomeSources', 'recurring', 'planned', 'loans', 'statements', 'funds', 'goals', 'assets',
  'budgets', 'scenarios', 'simulations', 'monthCloses', 'forecastSnapshots', 'netWorthSnapshots', 'healthHistory', 'rates', 'openQuestions',
] as const;

const CHUNK = 180_000;

export type Docs = Record<string, Record<string, unknown>>;

function chunk(bucket: string, items: unknown[], out: Docs) {
  let cur: unknown[] = [];
  let size = 0;
  let n = 0;
  for (const it of items) {
    const len = JSON.stringify(it).length + 1;
    if (cur.length && size + len > CHUNK) {
      out[`${bucket}~${n++}`] = { items: cur };
      cur = [];
      size = 0;
    }
    cur.push(it);
    size += len;
  }
  out[`${bucket}~${n}`] = { items: cur };
}

export function stateToDocs(s: FinanceState): Docs {
  const out: Docs = {};
  out['meta~0'] = {
    schemaVersion: s.schemaVersion,
    dataset: s.dataset,
    meta: s.meta,
    settings: s.settings,
    dismissedNotifications: s.dismissedNotifications,
  };
  for (const k of LIST_KINDS) chunk(k, s[k] as unknown[], out);
  chunk('obl', Object.values(s.obligationStates), out);
  const byMonth = new Map<string, unknown[]>();
  for (const t of s.transactions) {
    const m = t.date.slice(0, 7);
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(t);
  }
  for (const [m, items] of byMonth) chunk(`tx.${m}`, items, out);
  const auByMonth = new Map<string, unknown[]>();
  for (const a of s.audit) {
    const m = a.ts.slice(0, 7);
    if (!auByMonth.has(m)) auByMonth.set(m, []);
    auByMonth.get(m)!.push(a);
  }
  for (const [m, items] of auByMonth) chunk(`au.${m}`, items.slice(-400), out);
  return out;
}

export function docsToState(docs: Docs): FinanceState | null {
  const meta = docs['meta~0'];
  if (!meta) return null;
  const buckets = new Map<string, { n: number; items: unknown[] }[]>();
  for (const [id, body] of Object.entries(docs)) {
    const i = id.lastIndexOf('~');
    if (i < 0) continue;
    const bucket = id.slice(0, i);
    const n = Number(id.slice(i + 1));
    if (!Array.isArray((body as any).items)) continue;
    if (!buckets.has(bucket)) buckets.set(bucket, []);
    buckets.get(bucket)!.push({ n, items: (body as any).items });
  }
  const collect = (b: string) => (buckets.get(b) ?? []).sort((x, y) => x.n - y.n).flatMap((x) => x.items);
  const raw: any = { ...meta };
  for (const k of LIST_KINDS) raw[k] = collect(k);
  raw.obligationStates = Object.fromEntries(collect('obl').map((o: any) => [o.key, o]));
  raw.transactions = [...buckets.keys()].filter((b) => b.startsWith('tx.')).sort().flatMap(collect);
  raw.audit = [...buckets.keys()].filter((b) => b.startsWith('au.')).sort().flatMap(collect);
  if (!raw.categories.length) delete raw.categories;
  if (!raw.scenarios.length) delete raw.scenarios;
  return migrate(raw);
}

/** Stable serialisation used to detect which documents changed. */
export function docHash(body: unknown): string {
  return JSON.stringify(body);
}
