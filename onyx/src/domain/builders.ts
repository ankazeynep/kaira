import { addMonths, monthOf, type ISODate, type MonthKey } from './dates';
import { splitInstallments } from './money';
import { nowIso, uid } from './defaults';
import type { Account, AccountType, CardInfo, Fund, Goal, IncomeSource, Loan, PlannedExpense, RecurringExpense, ScheduleRow, Transaction, TxKind } from './types';

const stamp = () => ({ createdAt: nowIso(), updatedAt: nowIso() });

export function makeAccount(p: Partial<Account> & { name: string; type: AccountType; currency?: string }): Account {
  const liability = p.type === 'credit_card';
  return {
    id: p.id ?? uid('acc'),
    institution: '',
    currency: 'TRY',
    openingBalance: 0,
    openingDate: p.openingDate ?? '2026-01-01',
    status: 'active',
    scope: 'personal',
    includeInNetWorth: true,
    includeInLiquidity: !liability && !['investment', 'brokerage', 'retirement'].includes(p.type),
    lastReconciled: null,
    ...stamp(),
    ...p,
  } as Account;
}

export function makeCard(p: Partial<CardInfo> = {}): CardInfo {
  return {
    limit: null, reportedAvailable: null, reportedAvailableDate: null, reportedBalance: null, reportedBalanceDate: null,
    statementDay: null, dueDay: null, apr: null, lateFee: null, minPaymentPct: null, activeForSpending: true, schedule: [], ...p,
  };
}

/** Schedule rows from explicit (month, amount) pairs. */
export function rows(pairs: [MonthKey, number][], date: (m: MonthKey) => ISODate | null = () => null): ScheduleRow[] {
  return pairs.map(([month, amount]) => ({ id: uid('row'), month, date: date(month), amount }));
}

/** `count` equal monthly rows from `first`. With `total`, rows sum exactly to it (remainder on the last row). */
export function equalRows(first: MonthKey, count: number, each: number, total?: number, day: number | null = null): ScheduleRow[] {
  const amounts = total !== undefined ? splitInstallments(total, count) : Array(count).fill(each);
  return amounts.map((amount, i) => {
    const month = addMonths(first, i);
    return { id: uid('row'), month, date: day ? `${month}-${String(day).padStart(2, '0')}` : null, amount };
  });
}

/** Standard annuity schedule with principal/interest split (only when rate & principal are known). */
export function annuityRows(principal: number, annualRatePct: number, count: number, first: MonthKey): ScheduleRow[] {
  const r = annualRatePct / 100 / 12;
  const pay = r === 0 ? principal / count : (principal * r) / (1 - Math.pow(1 + r, -count));
  const out: ScheduleRow[] = [];
  let bal = principal;
  for (let i = 0; i < count; i++) {
    const interest = Math.round(bal * r);
    let amount = Math.round(pay);
    let princ = amount - interest;
    if (i === count - 1) {
      princ = bal;
      amount = princ + interest;
    }
    bal -= princ;
    out.push({ id: uid('row'), month: addMonths(first, i), date: null, amount, principal: princ, interest });
  }
  return out;
}

export function makeLoan(p: Partial<Loan> & { name: string; lender: string }): Loan {
  return {
    id: p.id ?? uid('loan'), type: 'personal', currency: 'TRY', originalPrincipal: null, outstandingPrincipal: null, outstandingAsOf: null,
    rate: null, rateType: null, termInstallments: null, paidBefore: 0, paymentDay: null, startDate: null, frequency: 'monthly',
    settlementQuote: null, earlyRepaymentFeePct: null, collateral: '', status: 'active', scope: 'personal', accountId: null, schedule: [], purchase: null,
    ...stamp(), ...p,
  } as Loan;
}

export function makeIncome(p: Partial<IncomeSource> & { name: string; amount: number }): IncomeSource {
  return {
    id: p.id ?? uid('inc'), categoryId: 'inc-other', kind: 'secondary', currency: 'TRY', basis: 'net', estTaxPct: null, taxConfirmed: false,
    accountId: null, frequency: 'monthly', days: [], weekday: null, anchorDate: '2026-01-01', endDate: null, reliability: 'expected',
    status: 'active', includeInBaseline: true, overrides: {}, ...stamp(), ...p,
  } as IncomeSource;
}

export function makeRecurring(p: Partial<RecurringExpense> & { name: string; amount: number; categoryId: string }): RecurringExpense {
  return {
    id: p.id ?? uid('rec'), currency: 'TRY', frequency: 'monthly', day: null, startDate: '2026-01-01', endDate: null, paymentMethod: 'Card',
    accountId: null, autopay: false, essential: true, confidence: 'estimated', priority: 'important', mode: 'bill', forecastMethod: 'fixed',
    monthOverrides: {}, status: 'active', isSubscription: false, cancelledOn: null, insurance: null, ...stamp(), ...p,
  } as RecurringExpense;
}

export function makePlanned(p: Partial<PlannedExpense> & { name: string; month: MonthKey; categoryId: string }): PlannedExpense {
  return {
    id: p.id ?? uid('pln'), amount: null, currency: 'TRY', date: null, priority: 'important', essential: true, status: 'planned',
    confidence: 'estimated', kind: 'expense', financing: { method: 'full', count: 1, firstMonth: null, fee: 0, viaCardId: null },
    accountId: null, includeInBaseline: true, ...stamp(), ...p,
  } as PlannedExpense;
}

export function makeFund(p: Partial<Fund> & { name: string }): Fund {
  return { id: p.id ?? uid('fund'), type: 'general', target: null, targetDate: null, priority: 'medium', monthlyContribution: 0, accountId: null, moves: [], ...stamp(), ...p } as Fund;
}

export function makeGoal(p: Partial<Goal> & { name: string }): Goal {
  return { id: p.id ?? uid('goal'), category: 'custom', target: null, currency: 'TRY', targetDate: null, priority: 'medium', monthlyContribution: 0, fundId: null, manualCurrent: 0, status: 'active', ...stamp(), ...p } as Goal;
}

export function makeTx(p: Partial<Transaction> & { date: ISODate; kind: TxKind; amount: number; accountId: string; description: string }): Transaction {
  const amount = p.amount;
  return {
    id: p.id ?? uid('tx'), currency: 'TRY', accountAmount: p.accountAmount ?? Math.abs(amount), fxRate: 1, primaryAmount: p.primaryAmount ?? Math.abs(amount),
    recurring: false, essential: null, scope: 'personal', status: 'confirmed', tags: [], ...stamp(), ...p,
  } as Transaction;
}

export function monthOfRow(r: ScheduleRow) {
  return r.date ? monthOf(r.date) : r.month;
}
