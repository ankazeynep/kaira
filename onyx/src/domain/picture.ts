// The FinancialPicture: one derived view of the whole state that every screen, chart,
// insight and verdict reads from. Nothing here is stored; it is recomputed from records.
import { addMonths, fmtMonth, monthOf, type ISODate, type MonthKey } from './dates';
import { balances, liquidity, toPrimary, type BalanceInfo, type LiquidityInfo } from './ledger';
import { earmarkedNow, incomeIncluded, runForecast, type Forecast } from './forecast';
import { isOpen, listObligations, type Obligation } from './obligations';
import { monthlyEquivalent, perYear } from './schedule';
import { expand } from './schedule';
import { sum } from './money';
import type { Account, FinanceState, ID, Minor } from './types';

export interface Milestone { month: MonthKey; date: ISODate | null; label: string; detail: string; kind: 'debt_end' | 'debt_drop' | 'expense' | 'income' | 'goal' | 'bill_end' }
export interface MissingItem { id: string; label: string; area: string; source: 'manual' | 'detected' }

export interface Picture {
  today: ISODate;
  month: MonthKey;
  bal: Map<ID, BalanceInfo>;
  liq: LiquidityInfo;
  earmarked: Minor;
  emergencyFund: Minor;
  unrestricted: Minor;
  obligations: Obligation[];
  open: Obligation[];
  overdue: Obligation[];
  dueToday: Obligation[];
  due7: Obligation[];
  beforeNextIncome: Obligation[];
  thisMonthOpen: Obligation[];
  nextIncome: { date: ISODate | null; month: MonthKey; amount: Minor; label: string } | null;
  forecast: Forecast;
  reliableMonthlyIncome: Minor;
  incomeShares: { id: ID; name: string; monthly: Minor; share: number; reliability: string; currency: string }[];
  concentration: number | null;
  essentialMonthly: Minor; // essential living + bills, next full month
  requiredDebtMonthly: Minor; // next full month card + loan
  debtThisMonth: Minor;
  unavoidableMonthly: Minor;
  monthlySurplus: Minor; // next full month net
  reserveTarget: Minor;
  cards: { account: Account; balance: Minor; scheduled: Minor; discrepancy: Minor | null; available: Minor | null; utilisation: number | null }[];
  cardBalanceTotal: Minor;
  cardScheduledTotal: Minor;
  loanScheduledTotal: Minor;
  loanPrincipalKnown: Minor;
  loansMissingPrincipal: number;
  scheduledCommitments: Minor;
  assetsTotal: Minor;
  liquidAssets: Minor;
  liabilitiesKnown: Minor;
  netWorth: Minor | null;
  netWorthConservative: Minor;
  netWorthComplete: boolean;
  runwayMonths: number | null;
  dti: number | null;
  milestones: Milestone[];
  missing: MissingItem[];
}

export function effectiveToday(state: FinanceState, realToday: ISODate): ISODate {
  return state.settings.referenceDateOverride || realToday;
}

export function analyse(state: FinanceState, today: ISODate, horizon?: number): Picture {
  const s = state.settings;
  const month = monthOf(today);
  const bal = balances(state, today);
  const liq = liquidity(state, bal);
  const ear = earmarkedNow(state, today);
  const H = Math.max(horizon ?? s.forecastHorizon, 1);
  const obligations = listObligations(state, { from: month, to: addMonths(month, 120), today, dueSoonDays: 7 });
  const open = obligations.filter((o) => isOpen(o.status));
  const forecast = runForecast(state, { today, months: H, timing: s.dailyTiming });

  // next income occurrence (forecast flows are already net of received income)
  const incFlows = forecast.rows.flatMap((r) => r.flows).filter((f) => f.amount > 0 && (f.line === 'employment' || f.line === 'secondary' || f.line === 'other_in'));
  incFlows.sort((a, b) => (a.date ?? a.month + '-99').localeCompare(b.date ?? b.month + '-99'));
  const ni = incFlows[0];
  const nextIncome = ni ? { date: ni.date, month: ni.month, amount: ni.amount, label: ni.label } : null;
  const nextIncomeDate = ni ? ni.date ?? `${ni.month}-31` : '9999-12-31';

  // reliable income (monthly equivalent of recurring included sources)
  const incomeShares = state.incomeSources
    .filter((src) => incomeIncluded(src) && perYear(src.frequency) > 0 && (!src.endDate || src.endDate >= today) && ['contracted', 'regular_variable', 'expected'].includes(src.reliability))
    .map((src) => ({ id: src.id, name: src.name, monthly: toPrimary(s, monthlyEquivalent(src.amount, src.frequency), src.currency), share: 0, reliability: src.reliability, currency: src.currency }));
  const reliableMonthlyIncome = sum(incomeShares.map((x) => x.monthly));
  for (const x of incomeShares) x.share = reliableMonthlyIncome ? x.monthly / reliableMonthlyIncome : 0;
  const concentration = incomeShares.length ? Math.max(...incomeShares.map((x) => x.share)) : null;

  const next = forecast.rows[1] ?? forecast.rows[0];
  const essentialMonthly = next.essential; // recurring essentials (bills + allowances)
  const requiredDebtMonthly = next.debt;
  const debtThisMonth = sum(obligations.filter((o) => o.month === month && (o.sourceType === 'card' || o.sourceType === 'loan')).map((o) => toPrimary(s, o.amount, o.currency)));
  const unavoidableMonthly = essentialMonthly + requiredDebtMonthly;

  // cards
  const cards = state.accounts.filter((a) => a.type === 'credit_card' && a.status === 'active').map((a) => {
    const b = bal.get(a.id)!;
    const balance = -b.balance; // owed, positive
    const scheduled = sum(open.filter((o) => o.sourceId === a.id).map((o) => o.remaining));
    const rep = a.card?.reportedBalance ?? null;
    const schedTotal = sum(obligations.filter((o) => o.sourceId === a.id).map((o) => o.amount));
    const discrepancy = rep !== null ? schedTotal - rep : null;
    const limit = a.card?.limit ?? null;
    const available = limit !== null ? limit - balance : a.card?.reportedAvailable ?? null;
    return { account: a, balance, scheduled, discrepancy, available, utilisation: limit ? balance / limit : null };
  });
  const cardBalanceTotal = sum(cards.map((c) => toPrimary(s, c.balance, c.account.currency)));
  const cardScheduledTotal = sum(cards.map((c) => toPrimary(s, c.scheduled, c.account.currency)));
  const activeLoans = state.loans.filter((l) => l.status === 'active');
  const loanScheduledTotal = sum(open.filter((o) => o.sourceType === 'loan').map((o) => toPrimary(s, o.remaining, o.currency)));
  const loanPrincipalKnown = sum(activeLoans.filter((l) => l.outstandingPrincipal !== null).map((l) => toPrimary(s, l.outstandingPrincipal!, l.currency)));
  const loansMissingPrincipal = activeLoans.filter((l) => l.outstandingPrincipal === null && open.some((o) => o.sourceId === l.id)).length;
  const scheduledCommitments = cardScheduledTotal + loanScheduledTotal;

  // assets & net worth
  let accountAssets = 0;
  for (const a of state.accounts) {
    if (a.status !== 'active' || !a.includeInNetWorth || a.type === 'credit_card') continue;
    const b = bal.get(a.id)!;
    if (!b.known) continue;
    accountAssets += toPrimary(s, b.balance, a.currency);
  }
  const held = state.assets.filter((x) => x.status === 'held');
  const assetValues = sum(held.map((x) => toPrimary(s, x.value, x.currency)));
  const liquidAssets = liq.total + sum(held.filter((x) => x.liquidity === 'immediate' || x.liquidity === 'minor_delay').map((x) => toPrimary(s, x.value, x.currency)));
  const assetsTotal = accountAssets + assetValues;
  const liabilitiesKnown = cardBalanceTotal + loanPrincipalKnown;
  const unknownBalances = state.accounts.some((a) => a.status === 'active' && a.includeInNetWorth && a.openingBalance === null);
  const netWorthComplete = loansMissingPrincipal === 0 && !unknownBalances;
  const unknownLoanScheduled = sum(open.filter((o) => o.sourceType === 'loan' && activeLoans.find((l) => l.id === o.sourceId)?.outstandingPrincipal === null).map((o) => toPrimary(s, o.remaining, o.currency)));
  const netWorth = netWorthComplete ? assetsTotal - liabilitiesKnown : null;
  const netWorthConservative = assetsTotal - liabilitiesKnown - unknownLoanScheduled;

  const unrestricted = liq.total - ear.total;
  const runwayMonths = unavoidableMonthly > 0 ? Math.max(0, unrestricted + ear.emergency) / unavoidableMonthly : null;
  const dti = reliableMonthlyIncome > 0 ? requiredDebtMonthly / reliableMonthlyIncome : null;

  return {
    today, month, bal, liq, earmarked: ear.total, emergencyFund: ear.emergency, unrestricted,
    obligations, open,
    overdue: open.filter((o) => o.status === 'overdue'),
    dueToday: open.filter((o) => o.date === today),
    due7: open.filter((o) => o.status === 'due_soon' || o.status === 'due'),
    // Undated obligations in or before the income month could fall before it: counted conservatively.
    beforeNextIncome: open.filter((o) => (o.date === null ? true : o.date <= nextIncomeDate) && o.month <= (ni?.month ?? month)),
    thisMonthOpen: open.filter((o) => o.month <= month),
    nextIncome, forecast, reliableMonthlyIncome, incomeShares, concentration,
    essentialMonthly, requiredDebtMonthly, debtThisMonth, unavoidableMonthly, monthlySurplus: next.net, reserveTarget: forecast.reserveTarget,
    cards, cardBalanceTotal, cardScheduledTotal, loanScheduledTotal, loanPrincipalKnown, loansMissingPrincipal, scheduledCommitments,
    assetsTotal, liquidAssets, liabilitiesKnown, netWorth, netWorthConservative, netWorthComplete, runwayMonths, dti,
    milestones: milestones(state, obligations, today),
    missing: missingInfo(state),
  };
}

export function milestones(state: FinanceState, obligations: Obligation[], today: ISODate): Milestone[] {
  const s = state.settings;
  const out: Milestone[] = [];
  const cur = monthOf(today);
  const debtBy = new Map<MonthKey, Minor>();
  const bySource = new Map<ID, Obligation[]>();
  for (const o of obligations) {
    if (o.sourceType !== 'card' && o.sourceType !== 'loan') continue;
    if (o.status === 'cancelled' || o.status === 'waived') continue;
    debtBy.set(o.month, (debtBy.get(o.month) ?? 0) + toPrimary(s, o.amount, o.currency));
    if (!bySource.has(o.sourceId)) bySource.set(o.sourceId, []);
    bySource.get(o.sourceId)!.push(o);
  }
  for (const [, list] of bySource) {
    list.sort((a, b) => a.month.localeCompare(b.month));
    const first = list[0];
    const last = list[list.length - 1];
    if (first.month > cur) out.push({ month: first.month, date: first.date, label: `${first.label} payments begin`, detail: `First scheduled payment`, kind: 'debt_drop' });
    out.push({ month: last.month, date: last.date, label: `Final ${first.label} payment`, detail: `${first.sourceType === 'card' ? 'Last reported card installment' : 'Last installment'}`, kind: 'debt_end' });
    for (let i = 1; i < list.length; i++) {
      if (list[i].amount < list[i - 1].amount * 0.8 && list[i].month > cur)
        out.push({ month: list[i].month, date: null, label: `${first.label} obligations decrease`, detail: `From ${list[i - 1].amount / 100} to ${list[i].amount / 100}`, kind: 'debt_drop' });
    }
  }
  const months = [...debtBy.keys()].sort();
  for (let i = 1; i < months.length; i++) {
    const drop = (debtBy.get(months[i - 1]) ?? 0) - (debtBy.get(months[i]) ?? 0);
    if (drop > 0 && months[i] > cur && drop >= 0.15 * (debtBy.get(months[i - 1]) ?? 1))
      out.push({ month: months[i], date: null, label: 'Required debt payments fall', detail: String(drop), kind: 'debt_drop' });
  }
  for (const p of state.planned) if (p.status !== 'cancelled' && p.status !== 'paid' && p.month >= cur) out.push({ month: p.month, date: p.date, label: p.name, detail: p.priority, kind: 'expense' });
  for (const r of state.recurring) if (r.endDate && r.status === 'active' && monthOf(r.endDate) >= cur && r.frequency !== 'one_off') out.push({ month: monthOf(r.endDate), date: r.endDate, label: `Final ${r.name} bill`, detail: '', kind: 'bill_end' });
  for (const src of state.incomeSources) if (src.endDate && src.status === 'active' && src.endDate >= today) out.push({ month: monthOf(src.endDate), date: src.endDate, label: `${src.name} ends`, detail: '', kind: 'income' });
  for (const g of state.goals) if (g.targetDate && g.status === 'active' && g.targetDate >= today) out.push({ month: monthOf(g.targetDate), date: g.targetDate, label: `Goal target: ${g.name}`, detail: '', kind: 'goal' });
  // de-duplicate (same label & month)
  const seen = new Set<string>();
  return out
    .filter((m) => (seen.has(m.label + m.month) ? false : (seen.add(m.label + m.month), true)))
    .sort((a, b) => a.month.localeCompare(b.month) || a.kind.localeCompare(b.kind));
}

export function missingInfo(state: FinanceState): MissingItem[] {
  const out: MissingItem[] = state.openQuestions.filter((q) => !q.resolved).map((q) => ({ id: q.id, label: q.label, area: q.area, source: 'manual' as const }));
  const have = new Set(out.map((x) => x.label.toLowerCase()));
  const add = (id: string, label: string, area: string) => {
    if (!have.has(label.toLowerCase())) out.push({ id, label, area, source: 'detected' });
  };
  for (const a of state.accounts) if (a.status === 'active' && a.openingBalance === null) add(`d-bal-${a.id}`, `${a.name}: balance unknown`, 'Accounts');
  return out;
}

export function describeMonth(mk: MonthKey) {
  return fmtMonth(mk, true);
}

export { expand };
