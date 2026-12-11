import { addDays, addMonths, lastOfMonth, monthOf, type ISODate, type MonthKey } from './dates';
import { expand } from './schedule';
import { splitInstallments, sum } from './money';
import type { FinanceState, ID, Minor, ObligationState } from './types';

export type ObligationStatus = 'upcoming' | 'due_soon' | 'due' | 'partial' | 'paid' | 'overdue' | 'cancelled' | 'waived';
export type ObligationGroup = 'card' | 'loan' | 'essential' | 'discretionary' | 'oneoff_mandatory' | 'oneoff_discretionary' | 'tax' | 'insurance';

export interface Obligation {
  key: string;
  sourceType: 'card' | 'loan' | 'bill' | 'planned';
  sourceId: ID;
  rowId?: ID;
  label: string;
  sublabel: string;
  month: MonthKey;
  date: ISODate | null; // effective due date (override applied); null = day unknown
  amount: Minor; // scheduled amount in `currency` (override applied)
  currency: string;
  categoryId: ID | null;
  group: ObligationGroup;
  mandatory: boolean;
  unquantified: boolean;
  inBaseline: boolean;
  interest?: Minor | null;
  principal?: Minor | null;
  state?: ObligationState;
  paid: Minor;
  remaining: Minor;
  status: ObligationStatus;
  installment?: { n: number; of: number };
}

export interface ObligationOptions {
  from: MonthKey;
  to: MonthKey;
  today: ISODate;
  dueSoonDays?: number;
}

export function obligationStatus(o: Pick<Obligation, 'date' | 'month' | 'paid' | 'amount' | 'state' | 'unquantified'>, today: ISODate, dueSoonDays = 7): ObligationStatus {
  if (o.state?.status === 'cancelled') return 'cancelled';
  if (o.state?.status === 'waived') return 'waived';
  if (!o.unquantified && o.paid >= o.amount && o.amount > 0) return 'paid';
  const due = o.date ?? lastOfMonth(o.month);
  if (due < today) return 'overdue';
  if (o.paid > 0) return 'partial';
  if (!o.date) return o.month === monthOf(today) ? 'due' : 'upcoming';
  if (o.date === today) return 'due';
  if (o.date <= addDays(today, dueSoonDays)) return 'due_soon';
  return 'upcoming';
}

export function isOpen(s: ObligationStatus) {
  return s !== 'paid' && s !== 'cancelled' && s !== 'waived';
}

/**
 * All scheduled obligations in [from, to]. Overdue items from before `from` are included
 * when they are still open (so nothing silently disappears when months pass).
 */
export function listObligations(state: FinanceState, opt: ObligationOptions): Obligation[] {
  const out: Obligation[] = [];
  const st = state.obligationStates;
  const lookback = addMonths(opt.from, -60);
  const push = (o: Omit<Obligation, 'paid' | 'remaining' | 'status' | 'state'>) => {
    const s = st[o.key];
    const amount = s?.amountOverride ?? o.amount;
    const date = s?.dateOverride ?? o.date;
    const month = date ? monthOf(date) : o.month;
    const paid = sum((s?.payments ?? []).map((p) => p.amount));
    const full = { ...o, amount, date, month, state: s, paid, remaining: Math.max(0, amount - paid) };
    const status = obligationStatus(full, opt.today, opt.dueSoonDays);
    if (month > opt.to) return;
    if (month < opt.from && !(isOpen(status))) return;
    if (month < lookback) return;
    out.push({ ...full, status });
  };

  for (const a of state.accounts) {
    if (!a.card) continue;
    const rows = [...a.card.schedule].sort((x, y) => x.month.localeCompare(y.month));
    rows.forEach((r) =>
      push({
        key: `card:${a.id}:${r.id}`, sourceType: 'card', sourceId: a.id, rowId: r.id, label: a.name, sublabel: r.note || 'Card repayment',
        month: r.month, date: r.date, amount: r.amount, currency: a.currency, categoryId: null, group: 'card', mandatory: true, unquantified: false, inBaseline: true,
      }),
    );
  }
  for (const l of state.loans) {
    if (l.status === 'closed') continue;
    const rows = [...l.schedule].sort((x, y) => x.month.localeCompare(y.month));
    rows.forEach((r, i) =>
      push({
        key: `loan:${l.id}:${r.id}`, sourceType: 'loan', sourceId: l.id, rowId: r.id, label: l.name, sublabel: l.lender,
        month: r.month, date: r.date ?? (l.paymentDay ? clampDay(r.month, l.paymentDay) : null), amount: r.amount, currency: l.currency, categoryId: null,
        group: 'loan', mandatory: true, unquantified: false, inBaseline: true, interest: r.interest ?? null, principal: r.principal ?? null,
        installment: { n: l.paidBefore + i + 1, of: l.paidBefore + rows.length },
      }),
    );
  }
  for (const r of state.recurring) {
    if (r.mode !== 'bill') continue;
    const end = r.status === 'cancelled' ? r.cancelledOn ?? r.endDate : r.endDate;
    const occ = expand(r.frequency, r.startDate, end, r.day ? [r.day] : [], lookback, opt.to);
    const isIns = !!r.insurance || r.categoryId.startsWith('ins-') || r.categoryId === 'insurance';
    for (const o of occ)
      push({
        key: `bill:${r.id}:${o.key}`, sourceType: 'bill', sourceId: r.id, label: r.name, sublabel: r.isSubscription ? 'Subscription' : isIns ? 'Insurance premium' : r.autopay ? 'Automatic payment' : 'Bill',
        month: o.month, date: o.date, amount: r.monthOverrides[o.month] ?? r.amount, currency: r.currency, categoryId: r.categoryId,
        group: isIns ? 'insurance' : r.essential ? 'essential' : 'discretionary', mandatory: r.priority === 'mandatory' || r.essential, unquantified: false, inBaseline: true,
      });
  }
  for (const p of state.planned) {
    if (p.status === 'cancelled') continue;
    const unq = p.amount === null;
    const total = (p.amount ?? 0) + (p.financing.method === 'installments' ? p.financing.fee : 0);
    const mand = p.priority === 'mandatory' || p.priority === 'important';
    const group: ObligationGroup = p.kind === 'tax' ? 'tax' : mand ? 'oneoff_mandatory' : 'oneoff_discretionary';
    if (p.financing.method === 'installments' && p.financing.count > 1 && !unq) {
      const parts = splitInstallments(total, p.financing.count);
      const first = p.financing.firstMonth ?? p.month;
      parts.forEach((amt, i) =>
        push({
          key: `plan:${p.id}:${i}`, sourceType: 'planned', sourceId: p.id, label: p.name, sublabel: `Installment ${i + 1}/${parts.length}`,
          month: addMonths(first, i), date: null, amount: amt, currency: p.currency, categoryId: p.categoryId, group, mandatory: mand,
          unquantified: false, inBaseline: p.includeInBaseline, installment: { n: i + 1, of: parts.length },
        }),
      );
    } else {
      push({
        key: `plan:${p.id}:0`, sourceType: 'planned', sourceId: p.id, label: p.name, sublabel: unq ? 'Amount unknown' : p.kind === 'tax' ? 'Tax obligation' : 'Planned expense',
        month: p.month, date: p.date, amount: total, currency: p.currency, categoryId: p.categoryId, group, mandatory: mand, unquantified: unq, inBaseline: p.includeInBaseline && !unq,
      });
    }
  }
  out.sort((a, b) => (a.date ?? a.month + '-99').localeCompare(b.date ?? b.month + '-99') || a.label.localeCompare(b.label));
  return out;
}

function clampDay(mk: MonthKey, d: number): ISODate {
  const last = Number(lastOfMonth(mk).slice(8));
  return `${mk}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export const STATUS_LABEL: Record<ObligationStatus, string> = {
  upcoming: 'Upcoming',
  due_soon: 'Due soon',
  due: 'Due',
  partial: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
  cancelled: 'Cancelled',
  waived: 'Waived',
};

/** Remaining scheduled amount of a card or loan (all open rows). */
export function remainingScheduled(obls: Obligation[], sourceId: ID): Minor {
  return sum(obls.filter((o) => o.sourceId === sourceId && isOpen(o.status)).map((o) => o.remaining));
}
