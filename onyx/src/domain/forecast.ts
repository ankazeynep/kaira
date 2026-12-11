import { addDays, addMonths, daysInMonth, firstOfMonth, lastOfMonth, monthDiff, monthOf, monthParts, monthsBetween, type ISODate, type MonthKey } from './dates';
import { expand } from './schedule';
import { balances, categoryMap, descendants, fxRate, liquidity, spendLines, toPrimary } from './ledger';
import { isOpen, listObligations, type Obligation } from './obligations';
import { roundHalfAway, sum } from './money';
import type { FinanceState, ID, IncomeSource, Minor, RecurringExpense, ScenarioEvent } from './types';

export type FlowLine =
  | 'employment' | 'secondary' | 'other_in'
  | 'card' | 'loan' | 'essential' | 'discretionary' | 'oneoff_mandatory' | 'oneoff_discretionary' | 'commitment';

export interface Flow {
  id: string;
  date: ISODate | null; // null = day unknown within month
  month: MonthKey;
  amount: Minor; // primary currency, signed (+ inflow, − outflow)
  line: FlowLine;
  label: string;
  ref: string;
  certainty: 'confirmed' | 'expected' | 'estimated' | 'hypothetical';
  mandatory: boolean;
  spread?: boolean; // allowance: spread evenly across the month's remaining days
  currency: string;
  sourceId?: ID;
  incomeKind?: IncomeSource['kind'];
  late?: boolean;
}

export interface ForecastRow {
  month: MonthKey;
  partial: boolean; // current month (from today only)
  opening: Minor;
  employment: Minor;
  secondary: Minor;
  otherIn: Minor;
  inflows: Minor;
  card: Minor;
  loan: Minor;
  essential: Minor;
  discretionary: Minor;
  oneoffMandatory: Minor;
  oneoffDiscretionary: Minor;
  commitment: Minor;
  outflows: Minor; // positive number
  debt: Minor; // card + loan
  net: Minor;
  closing: Minor;
  earmarked: Minor;
  unrestricted: Minor;
  reserveTarget: Minor;
  aboveReserve: Minor;
  outstandingCommitments: Minor;
  flows: Flow[];
}

export interface DailyPoint { date: ISODate; balance: Minor; events: Flow[] }

export interface Forecast {
  today: ISODate;
  startCash: Minor;
  rows: ForecastRow[];
  daily: DailyPoint[];
  minMonthly: { month: MonthKey; closing: Minor };
  minDaily: { date: ISODate; balance: Minor } | null;
  firstNegativeMonth: MonthKey | null;
  firstNegativeDay: ISODate | null;
  firstReserveBreach: MonthKey | null;
  monthsBelowReserve: number;
  lateIncome: Flow[];
  staleIncome: { label: string; date: ISODate | null; amount: Minor; key: string; sourceId: ID; occKey: string }[];
  undated: number; // undated mandatory outflows in horizon
  unknownAccounts: string[];
  reserveTarget: Minor;
  timing: 'monthEnd' | 'conservative';
}

export interface ForecastOptions {
  today: ISODate;
  months: number; // horizon length including current month
  events?: ScenarioEvent[];
  extraFlows?: Flow[];
  timing?: 'monthEnd' | 'conservative';
  startCash?: Minor;
  includeHypothetical?: boolean;
}

const INCLUDED_RELIABILITY = new Set(['contracted', 'regular_variable', 'expected']);

export function incomeIncluded(s: IncomeSource) {
  return s.status === 'active' && s.reliability !== 'discontinued' && s.includeInBaseline;
}

/** Reserve target per settings. `essentialMonthly` = unavoidable monthly outflow (essentials + required debt). */
export function reserveTarget(state: FinanceState, essentialMonthly: Minor): Minor {
  const r = state.settings.reserve;
  return r.method === 'fixed' ? r.fixedAmount : Math.round(essentialMonthly * r.months);
}

export function earmarkedNow(state: FinanceState, asOf?: ISODate): { total: Minor; emergency: Minor } {
  let total = 0;
  let emergency = 0;
  for (const f of state.funds) {
    const v = sum(f.moves.filter((m) => !asOf || m.date <= asOf).map((m) => m.amount));
    total += v;
    if (f.type === 'emergency') emergency += v;
  }
  return { total, emergency };
}

function growth(pct: number, monthsAhead: number) {
  return pct ? Math.pow(1 + pct / 100, monthsAhead / 12) : 1;
}

/** Historical monthly average of category spend (excluding obligation-linked bill payments). */
export function categoryAverage(state: FinanceState, categoryId: ID, months: number, before: MonthKey): { avg: Minor; monthsWithData: number } {
  const set = categoryId === '*' ? null : descendants(state.categories, categoryId);
  const from = addMonths(before, -months);
  const lines = spendLines(state, firstOfMonth(from), lastOfMonth(addMonths(before, -1))).filter((l) => (!set || set.has(l.categoryId)) && !l.tx.obligationKey);
  const perMonth = new Map<MonthKey, Minor>();
  for (const l of lines) perMonth.set(monthOf(l.tx.date), (perMonth.get(monthOf(l.tx.date)) ?? 0) + l.amount);
  const n = perMonth.size;
  if (!n) return { avg: 0, monthsWithData: 0 };
  return { avg: Math.round(sum([...perMonth.values()]) / months), monthsWithData: n };
}

export function allowanceAmount(state: FinanceState, r: RecurringExpense, month: MonthKey, currentMonth: MonthKey): Minor {
  if (r.monthOverrides[month] !== undefined) return r.monthOverrides[month];
  if (r.forecastMethod === 'avg3' || r.forecastMethod === 'avg6') {
    const n = r.forecastMethod === 'avg3' ? 3 : 6;
    const { avg, monthsWithData } = categoryAverage(state, r.categoryId, n, currentMonth);
    if (monthsWithData >= Math.min(n, 2)) return avg;
  }
  return r.amount;
}

/** Spend so far in `month` matched to an allowance's category (bill payments excluded). */
export function allowanceSpent(state: FinanceState, r: RecurringExpense, month: MonthKey, upTo: ISODate): Minor {
  const set = r.categoryId === '*' ? null : descendants(state.categories, r.categoryId);
  const from = r.startDate > firstOfMonth(month) ? r.startDate : firstOfMonth(month);
  const lines = spendLines(state, from, upTo).filter((l) => (!set || set.has(l.categoryId)) && !l.tx.obligationKey);
  return sum(lines.map((l) => l.amount));
}

// ───────────────────────── Flow generation ─────────────────────────
export function baselineFlows(state: FinanceState, today: ISODate, toMonth: MonthKey, obligations?: Obligation[], includeHypothetical = false): { flows: Flow[]; stale: Forecast['staleIncome'] } {
  const s = state.settings;
  const cur = monthOf(today);
  const flows: Flow[] = [];
  const stale: Forecast['staleIncome'] = [];
  const received = new Set(state.transactions.filter((t) => t.kind === 'income' && t.incomeKey).map((t) => t.incomeKey!));
  const lateWindow = addDays(today, -45);

  // Income
  for (const src of state.incomeSources) {
    const included = incomeIncluded(src) || (includeHypothetical && src.status === 'active' && src.reliability !== 'discontinued');
    if (!included) continue;
    const occ = expand(src.frequency, src.anchorDate, src.endDate, src.days, addMonths(cur, -3), toMonth);
    const g = src.kind === 'employment' ? s.assumptions.salaryGrowthPct : s.assumptions.secondaryGrowthPct;
    for (const o of occ) {
      const key = `${src.id}:${o.key}`;
      if (received.has(key)) continue;
      const ov = src.overrides[o.key];
      if (ov?.skipped) continue;
      const date = ov?.date ?? o.date;
      const month = date ? monthOf(date) : o.month;
      let amt = ov?.amount ?? src.amount;
      const isPast = date ? date < today : month < cur;
      // Past, unconfirmed income is NOT forecast (it may already be in a reconciled balance, or may never come).
      // It is surfaced for confirmation instead — conservative and free of double counting.
      if (isPast) {
        if ((date ?? lastOfMonth(month)) >= lateWindow) stale.push({ label: src.name, date, amount: toPrimary(s, amt, src.currency, month), key, sourceId: src.id, occKey: o.key });
        continue;
      }
      const fDate = date;
      const fMonth = month;
      const late = false;
      if (s.assumptions.enabled) amt = Math.round(amt * growth(g, Math.max(0, monthDiff(cur, fMonth))));
      flows.push({
        id: `inc:${key}`, date: fDate, month: fMonth, amount: toPrimary(s, amt, src.currency, fMonth),
        line: src.kind === 'employment' ? 'employment' : src.kind === 'secondary' ? 'secondary' : 'other_in',
        label: src.name, ref: key, certainty: INCLUDED_RELIABILITY.has(src.reliability) ? (src.reliability === 'contracted' ? 'confirmed' : 'expected') : 'hypothetical',
        mandatory: false, currency: src.currency, sourceId: src.id, incomeKind: src.kind, late,
      });
    }
  }

  // Scheduled obligations (cards, loans, bills, planned)
  const obls = obligations ?? listObligations(state, { from: cur, to: toMonth, today });
  for (const o of obls) {
    if (!isOpen(o.status) || o.remaining <= 0 || !o.inBaseline) continue;
    const overdue = o.status === 'overdue';
    const month = overdue ? cur : o.month;
    if (month > toMonth) continue;
    let amt = o.remaining;
    if (s.assumptions.enabled && o.sourceType === 'bill') {
      const inf = s.assumptions.categoryInflation[o.categoryId ?? ''] ?? s.assumptions.inflationPct;
      amt = Math.round(amt * growth(inf, Math.max(0, monthDiff(cur, month))));
    }
    const line: FlowLine =
      o.group === 'card' ? 'card' : o.group === 'loan' ? 'loan' : o.group === 'essential' || o.group === 'insurance' ? 'essential' : o.group === 'discretionary' ? 'discretionary' : o.group === 'oneoff_discretionary' ? 'oneoff_discretionary' : 'oneoff_mandatory';
    flows.push({
      id: `obl:${o.key}`, date: overdue ? today : o.date, month, amount: -toPrimary(s, amt, o.currency, month), line, label: o.label, ref: o.key,
      certainty: o.sourceType === 'planned' ? 'estimated' : 'confirmed', mandatory: o.mandatory, currency: o.currency, sourceId: o.sourceId,
    });
  }

  // Allowances (variable living costs)
  for (const r of state.recurring) {
    if (r.mode !== 'allowance' || r.status !== 'active') continue;
    const occ = expand(r.frequency, r.startDate, r.endDate, [], cur, toMonth);
    for (const o of occ) {
      let amt = allowanceAmount(state, r, o.month, cur);
      if (o.month === cur) amt = Math.max(0, amt - allowanceSpent(state, r, cur, today));
      if (s.assumptions.enabled) {
        const inf = s.assumptions.categoryInflation[r.categoryId] ?? s.assumptions.inflationPct;
        amt = Math.round(amt * growth(inf, Math.max(0, monthDiff(cur, o.month))));
      }
      if (amt <= 0) continue;
      flows.push({
        id: `alw:${r.id}:${o.key}`, date: null, month: o.month, amount: -toPrimary(s, amt, r.currency, o.month),
        line: r.essential ? 'essential' : 'discretionary', label: r.name, ref: `alw:${r.id}:${o.month}`, certainty: 'estimated',
        mandatory: r.essential, spread: true, currency: r.currency, sourceId: r.id,
      });
    }
  }
  return { flows, stale };
}

// ───────────────────────── Scenario events ─────────────────────────
function matchesIncome(f: Flow, target: ID | null) {
  if (f.amount <= 0 || !f.line.match(/employment|secondary|other_in/)) return false;
  if (!target || target === 'all') return true;
  if (target === 'employment') return f.line === 'employment';
  if (target === 'secondary') return f.line === 'secondary' || f.line === 'other_in';
  return f.sourceId === target;
}

export function applyEvents(flows: Flow[], events: ScenarioEvent[], state: FinanceState, cur: MonthKey, toMonth: MonthKey): { flows: Flow[]; extraEarmark: Map<MonthKey, Minor> } {
  let out = flows.map((f) => ({ ...f }));
  const extraEarmark = new Map<MonthKey, Minor>();
  const s = state.settings;
  for (const e of events) {
    if (!e.enabled) continue;
    const start = e.start || cur;
    const end = e.end || null;
    const within = (m: MonthKey) => m >= start && (!end || m <= end);
    const months = monthsBetween(start < cur ? cur : start, end && end < toMonth ? end : toMonth);
    const add = (f: Omit<Flow, 'id' | 'certainty' | 'currency'>) => out.push({ ...f, id: `ev:${e.id}:${f.month}:${out.length}`, certainty: 'hypothetical', currency: s.primaryCurrency });
    switch (e.type) {
      case 'income_change_pct':
        out = out.map((f) => (matchesIncome(f, e.targetId) && within(f.month) ? { ...f, amount: Math.round(f.amount * (1 + (e.pct ?? 0) / 100)) } : f));
        break;
      case 'income_stop':
        out = out.filter((f) => !(matchesIncome(f, e.targetId) && within(f.month)));
        break;
      case 'income_skip': {
        const targets = out.filter((f) => matchesIncome(f, e.targetId) && f.month === start).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
        const drop = new Set((e.count ? targets.slice(0, e.count) : targets).map((f) => f.id));
        out = out.filter((f) => !drop.has(f.id));
        break;
      }
      case 'income_delay': {
        const targets = out.filter((f) => matchesIncome(f, e.targetId) && f.month === start).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
        const pick = new Set((e.count ? targets.slice(0, e.count) : targets).map((f) => f.id));
        out = out.map((f) => {
          if (!pick.has(f.id)) return f;
          const d = addDays(f.date ?? lastOfMonth(f.month), e.days ?? 15);
          return { ...f, date: d, month: monthOf(d), label: `${f.label} (delayed ${e.days ?? 15}d)` };
        });
        break;
      }
      case 'new_income':
        for (const m of months) add({ date: null, month: m, amount: e.amount ?? 0, line: 'other_in', label: e.label, ref: e.id, mandatory: false });
        break;
      case 'one_off_income':
        if (start >= cur && start <= toMonth) add({ date: null, month: start, amount: e.amount ?? 0, line: 'other_in', label: e.label, ref: e.id, mandatory: false });
        break;
      case 'fx_change_pct':
        out = out.map((f) => (f.currency !== s.primaryCurrency && within(f.month) ? { ...f, amount: Math.round(f.amount * (1 + (e.pct ?? 0) / 100)) } : f));
        break;
      case 'expense_change':
        for (const m of months) add({ date: null, month: m, amount: -(e.amount ?? 0), line: e.essential === false ? 'discretionary' : 'essential', label: e.label, ref: e.id, mandatory: e.essential !== false, spread: true });
        break;
      case 'expense_inflation_pct':
        out = out.map((f) => ((f.line === 'essential' || f.line === 'discretionary') && within(f.month) ? { ...f, amount: Math.round(f.amount * (1 + (e.pct ?? 0) / 100)) } : f));
        break;
      case 'discretionary_cut_pct':
        out = out.map((f) => ((f.line === 'discretionary' || f.line === 'oneoff_discretionary') && within(f.month) ? { ...f, amount: Math.round(f.amount * (1 - (e.pct ?? 0) / 100)) } : f));
        break;
      case 'one_off_expense':
        if (start <= toMonth) add({ date: null, month: start < cur ? cur : start, amount: -(e.amount ?? 0), line: e.essential === false ? 'oneoff_discretionary' : 'oneoff_mandatory', label: e.label, ref: e.id, mandatory: e.essential !== false });
        break;
      case 'debt_settlement': {
        const m = start < cur ? cur : start;
        out = out.filter((f) => !(f.sourceId === e.targetId && (f.line === 'loan' || f.line === 'card') && f.month >= m));
        add({ date: null, month: m, amount: -(e.amount ?? 0), line: 'loan', label: e.label, ref: e.id, mandatory: true });
        break;
      }
      case 'new_financing': {
        const n = e.count ?? 1;
        for (let i = 0; i < n; i++) {
          const m = addMonths(start < cur ? cur : start, i);
          if (m > toMonth) break;
          add({ date: null, month: m, amount: -(e.amount ?? 0), line: 'commitment', label: `${e.label} ${i + 1}/${n}`, ref: e.id, mandatory: true });
        }
        break;
      }
      case 'savings_change':
        for (const m of months) extraEarmark.set(m, (extraEarmark.get(m) ?? 0) + (e.amount ?? 0));
        break;
    }
  }
  return { flows: out, extraEarmark };
}

// ───────────────────────── Aggregation ─────────────────────────
export function runForecast(state: FinanceState, opt: ForecastOptions): Forecast {
  const today = opt.today;
  const cur = monthOf(today);
  const toMonth = addMonths(cur, Math.max(1, opt.months) - 1);
  const s = state.settings;
  const timing = opt.timing ?? s.dailyTiming;
  const bal = balances(state, today);
  const liq = liquidity(state, bal);
  const startCash = opt.startCash ?? liq.total;
  const obls = listObligations(state, { from: cur, to: toMonth, today });
  const base = baselineFlows(state, today, toMonth, obls, opt.includeHypothetical);
  const applied = applyEvents([...base.flows, ...(opt.extraFlows ?? [])], opt.events ?? [], state, cur, toMonth);
  const flows = applied.flows.filter((f) => f.month >= cur && f.month <= toMonth);

  // Reserve target: in "months" mode use average unavoidable monthly outflow of the next 3 full months.
  const unavoidable = (m: MonthKey) => -sum(flows.filter((f) => f.month === m && f.amount < 0 && (f.mandatory || f.line === 'card' || f.line === 'loan')).map((f) => f.amount));
  const next3 = [1, 2, 3].map((i) => addMonths(cur, i)).filter((m) => m <= toMonth);
  const essMonthly = next3.length ? Math.round(sum(next3.map(unavoidable)) / next3.length) : unavoidable(cur);
  const rTarget = reserveTarget(state, essMonthly);

  // Earmarked funds: current allocations + scheduled contributions (internal, not outflows).
  const ear = earmarkedNow(state, today);
  const fundBal = new Map(state.funds.map((f) => [f.id, sum(f.moves.filter((m) => m.date <= today).map((m) => m.amount))]));

  const rows: ForecastRow[] = [];
  let opening = startCash;
  let extraEarmarkCum = 0;
  const scheduledLater = (m: MonthKey) =>
    -sum(flows.filter((f) => f.month > m && (f.line === 'card' || f.line === 'loan' || f.line === 'commitment' || f.ref.startsWith('plan:'))).map((f) => f.amount)) +
    sum(obls.filter((o) => isOpen(o.status) && o.month > toMonth && (o.sourceType === 'card' || o.sourceType === 'loan')).map((o) => toPrimary(s, o.remaining, o.currency, o.month)));
  let nonEmergencyEarmark = ear.total - ear.emergency;
  for (const m of monthsBetween(cur, toMonth)) {
    const mf = flows.filter((f) => f.month === m);
    const by = (l: FlowLine) => sum(mf.filter((f) => f.line === l).map((f) => f.amount));
    const employment = by('employment');
    const secondary = by('secondary');
    const otherIn = by('other_in');
    const inflows = sum(mf.filter((f) => f.amount > 0).map((f) => f.amount));
    const outflows = -sum(mf.filter((f) => f.amount < 0).map((f) => f.amount));
    const net = inflows - outflows;
    const closing = opening + net;
    // fund contributions accrue from next month on, capped at target
    if (m > cur) {
      for (const f of state.funds) {
        if (!f.monthlyContribution) continue;
        const b = fundBal.get(f.id) ?? 0;
        const add = f.target !== null ? Math.max(0, Math.min(f.monthlyContribution, f.target - b)) : f.monthlyContribution;
        fundBal.set(f.id, b + add);
        if (f.type !== 'emergency') nonEmergencyEarmark += add;
      }
    }
    extraEarmarkCum += applied.extraEarmark.get(m) ?? 0;
    const earmarked = sum([...fundBal.values()]) + extraEarmarkCum;
    rows.push({
      month: m, partial: m === cur, opening, employment, secondary, otherIn, inflows,
      card: -by('card'), loan: -by('loan'), essential: -by('essential'), discretionary: -by('discretionary'),
      oneoffMandatory: -by('oneoff_mandatory'), oneoffDiscretionary: -by('oneoff_discretionary'), commitment: -by('commitment'),
      outflows, debt: -by('card') - by('loan'), net, closing, earmarked, unrestricted: closing - earmarked, reserveTarget: rTarget,
      aboveReserve: closing - nonEmergencyEarmark - extraEarmarkCum - rTarget, outstandingCommitments: scheduledLater(m), flows: mf,
    });
    opening = closing;
  }

  // Daily liquidity
  const daily: DailyPoint[] = [];
  const dayMap = new Map<ISODate, Flow[]>();
  const spreadDaily = new Map<ISODate, Minor>();
  const push = (d: ISODate, f: Flow) => {
    const arr = dayMap.get(d) ?? [];
    arr.push(f);
    dayMap.set(d, arr);
  };
  let undated = 0;
  for (const f of flows) {
    if (f.spread) {
      const startD = f.month === cur ? today : firstOfMonth(f.month);
      const [y, mo] = monthParts(f.month);
      const n = daysInMonth(y, mo) - Number(startD.slice(8)) + 1;
      const per = f.amount / n;
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const d = addDays(startD, i);
        const target = Math.round(per * (i + 1));
        spreadDaily.set(d, (spreadDaily.get(d) ?? 0) + (target - acc));
        acc = target;
      }
      continue;
    }
    if (f.date) {
      push(f.date < today ? today : f.date, f);
      continue;
    }
    if (f.amount < 0 && f.mandatory) undated++;
    const early = f.month === cur ? today : firstOfMonth(f.month);
    const d = timing === 'conservative' && f.amount < 0 && f.mandatory ? early : lastOfMonth(f.month);
    push(d < today ? today : d, f);
  }
  let bal2 = startCash;
  let minDaily: Forecast['minDaily'] = null;
  let firstNegativeDay: ISODate | null = null;
  for (let d = today; d <= lastOfMonth(toMonth); d = addDays(d, 1)) {
    const ev = dayMap.get(d) ?? [];
    // within a day, outflows before inflows (conservative)
    bal2 += sum(ev.filter((f) => f.amount < 0).map((f) => f.amount)) + (spreadDaily.get(d) ?? 0);
    const lowPoint = bal2;
    bal2 += sum(ev.filter((f) => f.amount > 0).map((f) => f.amount));
    daily.push({ date: d, balance: bal2, events: ev });
    if (!minDaily || lowPoint < minDaily.balance) minDaily = { date: d, balance: lowPoint };
    if (lowPoint < 0 && !firstNegativeDay) firstNegativeDay = d;
  }

  const minRow = rows.reduce((a, b) => (b.closing < a.closing ? b : a), rows[0]);
  return {
    today, startCash, rows, daily,
    minMonthly: { month: minRow.month, closing: minRow.closing },
    minDaily, firstNegativeMonth: rows.find((r) => r.closing < 0)?.month ?? null, firstNegativeDay,
    firstReserveBreach: rows.find((r) => r.aboveReserve < 0)?.month ?? null,
    monthsBelowReserve: rows.filter((r) => r.aboveReserve < 0).length,
    lateIncome: flows.filter((f) => f.late), staleIncome: base.stale, undated,
    unknownAccounts: liq.unknownAccounts.map((a) => a.name), reserveTarget: rTarget, timing,
  };
}

/** Effective "today": override (for testing / review) or real date in the configured zone. */
export function rateLabel(state: FinanceState, cur: string) {
  const r = fxRate(state.settings, cur);
  return `${cur}/${state.settings.primaryCurrency} ${r.toFixed(4)}`;
}

export function roundRate(x: number) {
  return roundHalfAway(x * 1e4) / 1e4;
}
