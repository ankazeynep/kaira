import { convertMinor, roundHalfAway } from './money';
import { monthDiff, monthOf, type ISODate, type MonthKey } from './dates';
import type { Account, Category, FinanceState, ID, Minor, Settings, Transaction } from './types';

// ───────────────────────── Exchange rates ─────────────────────────
/** Units of primary currency per 1 unit of `cur` for a given month (forecast assumption). */
export function fxRate(settings: Settings, cur: string, month?: MonthKey): number {
  if (cur === settings.primaryCurrency) return 1;
  const ov = month ? settings.fx.monthOverrides?.[cur]?.[month] : undefined;
  if (ov) return ov;
  const base = settings.fx.rates[cur];
  if (!base) return NaN;
  const drift = settings.fx.annualDriftPct?.[cur] ?? 0;
  if (!month || !drift) return base;
  const months = Math.max(0, monthDiff(monthOf(settings.fx.rateDate), month));
  return base * Math.pow(1 + drift / 100, months / 12);
}

export function toPrimary(settings: Settings, minor: Minor, cur: string, month?: MonthKey): Minor {
  if (cur === settings.primaryCurrency) return minor;
  const r = fxRate(settings, cur, month);
  if (!Number.isFinite(r)) return 0;
  return convertMinor(minor, cur, settings.primaryCurrency, r);
}

// ───────────────────────── Balances ─────────────────────────
export interface Effect { accountId: ID; delta: Minor }

/** Balance effects of one transaction, in each account's own currency. */
export function effects(tx: Transaction): Effect[] {
  if (tx.excludeFromBalance || tx.status === 'pending') return [];
  const a = tx.accountAmount;
  switch (tx.kind) {
    case 'income':
    case 'refund':
    case 'loan_proceeds':
    case 'investment_sell':
      return [{ accountId: tx.accountId, delta: a }];
    case 'expense':
    case 'debt_payment':
    case 'investment_buy':
      return [{ accountId: tx.accountId, delta: -a }];
    case 'adjustment':
      return [{ accountId: tx.accountId, delta: a }]; // signed
    case 'transfer': {
      const out: Effect[] = [{ accountId: tx.accountId, delta: -a }];
      if (tx.toAccountId) out.push({ accountId: tx.toAccountId, delta: tx.toAmount ?? a });
      return out;
    }
  }
}

export interface BalanceInfo {
  known: boolean; // opening balance known
  balance: Minor; // opening (or 0 if unknown) + activity
  activity: Minor;
}

export function balances(state: FinanceState, asOf?: ISODate): Map<ID, BalanceInfo> {
  const m = new Map<ID, BalanceInfo>();
  for (const a of state.accounts) m.set(a.id, { known: a.openingBalance !== null, balance: a.openingBalance ?? 0, activity: 0 });
  for (const tx of state.transactions) {
    if (asOf && tx.date > asOf) continue;
    for (const e of effects(tx)) {
      const b = m.get(e.accountId);
      if (!b) continue;
      b.balance += e.delta;
      b.activity += e.delta;
    }
  }
  return m;
}

export function isLiability(a: Account) {
  return a.type === 'credit_card';
}

export interface LiquidityInfo {
  total: Minor; // primary currency, known liquid accounts
  unknownAccounts: Account[];
  byAccount: { account: Account; balance: Minor; primary: Minor }[];
}

export function liquidity(state: FinanceState, bal = balances(state)): LiquidityInfo {
  const out: LiquidityInfo = { total: 0, unknownAccounts: [], byAccount: [] };
  for (const a of state.accounts) {
    if (a.status !== 'active' || !a.includeInLiquidity || isLiability(a)) continue;
    const b = bal.get(a.id)!;
    if (!b.known) {
      out.unknownAccounts.push(a);
      continue;
    }
    const p = toPrimary(state.settings, b.balance, a.currency);
    out.total += p;
    out.byAccount.push({ account: a, balance: b.balance, primary: p });
  }
  return out;
}

// ───────────────────────── Categories ─────────────────────────
export function categoryMap(cats: Category[]) {
  return new Map(cats.map((c) => [c.id, c]));
}
export function rootCategory(cats: Map<ID, Category>, id: ID | null | undefined): ID | null {
  let c = id ? cats.get(id) : undefined;
  let guard = 0;
  while (c && c.parentId && guard++ < 10) c = cats.get(c.parentId);
  return c?.id ?? null;
}
export function isEssentialCategory(cats: Map<ID, Category>, id: ID | null | undefined): boolean {
  let c = id ? cats.get(id) : undefined;
  let guard = 0;
  while (c && guard++ < 10) {
    if (c.essential !== null) return c.essential;
    c = c.parentId ? cats.get(c.parentId) : undefined;
  }
  return false;
}

export interface SpendLine { categoryId: ID; amount: Minor; essential: boolean; tx: Transaction }

/**
 * Consumption spending lines (primary currency) for transactions in [from, to].
 * Counts: expenses (cash or card — card purchases count when incurred), minus refunds,
 * plus interest and fees embedded in debt payments. Never counts transfers, card
 * repayments, principal, savings allocations or investment purchases.
 */
export function spendLines(state: FinanceState, from: ISODate, to: ISODate): SpendLine[] {
  const cats = categoryMap(state.categories);
  const out: SpendLine[] = [];
  for (const tx of state.transactions) {
    if (tx.date < from || tx.date > to || tx.status === 'pending') continue;
    const ess = (cid: ID) => (tx.essential ?? null) !== null ? !!tx.essential : isEssentialCategory(cats, cid);
    const scale = (amt: Minor) => (tx.amount ? roundHalfAway((amt * tx.primaryAmount) / tx.amount) : 0);
    if (tx.kind === 'expense') {
      if (tx.splits?.length) for (const s of tx.splits) out.push({ categoryId: s.categoryId, amount: scale(s.amount), essential: ess(s.categoryId), tx });
      else out.push({ categoryId: tx.categoryId ?? 'misc-other', amount: tx.primaryAmount, essential: ess(tx.categoryId ?? 'misc-other'), tx });
    } else if (tx.kind === 'refund') {
      out.push({ categoryId: tx.categoryId ?? 'misc-other', amount: -tx.primaryAmount, essential: ess(tx.categoryId ?? 'misc-other'), tx });
    } else if (tx.kind === 'debt_payment') {
      if (tx.interest) out.push({ categoryId: 'interest', amount: scale(tx.interest), essential: true, tx });
      if (tx.fee) out.push({ categoryId: 'financing-charges', amount: scale(tx.fee), essential: true, tx });
    } else if ((tx.kind === 'transfer' || tx.kind === 'investment_buy') && tx.fee) {
      out.push({ categoryId: 'bank-fees', amount: scale(tx.fee), essential: true, tx });
    }
  }
  return out;
}

export function spendingByCategory(state: FinanceState, from: ISODate, to: ISODate, rollup = true): Map<ID, Minor> {
  const cats = categoryMap(state.categories);
  const m = new Map<ID, Minor>();
  for (const l of spendLines(state, from, to)) {
    const k = rollup ? rootCategory(cats, l.categoryId) ?? l.categoryId : l.categoryId;
    m.set(k, (m.get(k) ?? 0) + l.amount);
  }
  return m;
}

/** Earned income (primary) in range. Loan proceeds, refunds, transfers and opening balances are not income. */
export function incomeIn(state: FinanceState, from: ISODate, to: ISODate): Minor {
  let s = 0;
  for (const tx of state.transactions) if (tx.kind === 'income' && tx.status !== 'pending' && tx.date >= from && tx.date <= to) s += tx.primaryAmount;
  return s;
}

/** Category ids under (and including) a root. */
export function descendants(cats: Category[], rootId: ID): Set<ID> {
  const out = new Set<ID>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of cats) if (c.parentId && out.has(c.parentId) && !out.has(c.id)) { out.add(c.id); grew = true; }
  }
  return out;
}

/** Duplicate detection key. */
export function dupKey(t: Pick<Transaction, 'date' | 'amount' | 'accountId' | 'description'>): string {
  const norm = t.description.toLocaleLowerCase('tr').replace(/[şğüöçıİ]/g, (c) => ({ ş: 's', ğ: 'g', ü: 'u', ö: 'o', ç: 'c', ı: 'i', İ: 'i' })[c] ?? c).replace(/[^a-z0-9]/g, '');
  return `${t.date}|${t.amount}|${t.accountId}|${norm.slice(0, 16)}`;
}
