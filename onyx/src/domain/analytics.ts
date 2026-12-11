// Health dimensions, ratios, insights, budgets, goals and reports — all derived from Picture/state.
import { addMonths, firstOfMonth, fmtMonth, lastOfMonth, monthDiff, monthOf, monthParts, type ISODate, type MonthKey } from './dates';
import { categoryMap, descendants, effects, incomeIn, rootCategory, spendLines, toPrimary } from './ledger';
import { listObligations } from './obligations';
import { formatMoney, sum } from './money';
import type { Picture } from './picture';
import type { Budget, FinanceState, Goal, ID, Minor, MonthlyReportSnap } from './types';

export type HealthStatus = 'strong' | 'stable' | 'caution' | 'vulnerable' | 'critical' | 'insufficient';
export const HEALTH_LABEL: Record<HealthStatus, string> = { strong: 'Strong', stable: 'Stable', caution: 'Caution', vulnerable: 'Vulnerable', critical: 'Critical', insufficient: 'Insufficient data' };
export const HEALTH_SCORE: Record<HealthStatus, number | null> = { strong: 100, stable: 75, caution: 50, vulnerable: 25, critical: 0, insufficient: null };

export interface HealthDim {
  key: string;
  name: string;
  question: string;
  status: HealthStatus;
  value: string;
  calc: string[];
  trend: 'improving' | 'flat' | 'worsening' | 'unknown';
  risk: string;
  improve: string;
}

const fm = (x: Minor) => formatMoney(x, { decimals: false });
const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);

export function health(state: FinanceState, p: Picture): { dims: HealthDim[]; score: number | null; worst: HealthStatus } {
  const f = p.forecast;
  const T = state.settings.thresholds;
  const dims: HealthDim[] = [];
  const first3 = f.rows.slice(0, 4);

  // Liquidity
  {
    const obl = -sum(f.rows[0].flows.filter((x) => x.amount < 0).map((x) => x.amount));
    const cover = obl > 0 ? (p.liq.total + Math.max(0, f.rows[0].inflows)) / obl : null;
    const dailyShort = f.minDaily && f.minDaily.balance < 0;
    let status: HealthStatus = p.liq.byAccount.length === 0 ? 'insufficient' : f.rows[0].closing < 0 ? 'critical' : dailyShort ? 'vulnerable' : f.rows[0].aboveReserve < 0 ? 'caution' : cover !== null && cover > 2 ? 'strong' : 'stable';
    dims.push({
      key: 'liquidity', name: 'Liquidity', question: 'Can you meet immediate obligations?', status,
      value: fm(p.liq.total),
      calc: [`Accessible cash ${fm(p.liq.total)}`, `Remaining outflows this month ${fm(obl)}`, `Expected inflows this month ${fm(f.rows[0].inflows)}`, `Lowest daily balance ${f.minDaily ? fm(f.minDaily.balance) + ' on ' + f.minDaily.date : '—'} (${f.timing === 'conservative' ? 'conservative timing' : 'undated items at month end'})`],
      trend: 'unknown',
      risk: dailyShort ? 'Payment timing can push the balance below zero before income lands.' : f.undated ? `${f.undated} mandatory payments have no confirmed day.` : 'None material this month.',
      improve: f.undated ? 'Confirm payment due dates so daily cash can be verified.' : 'Keep a buffer above the reserve before the next income.',
    });
  }
  // Cash flow
  {
    const full = f.rows.filter((r) => !r.partial).slice(0, 3);
    const avg = full.length ? sum(full.map((r) => r.net)) / full.length : f.rows[0].net;
    const inflow = full.length ? sum(full.map((r) => r.inflows)) / full.length : 0;
    const margin = inflow > 0 ? avg / inflow : null;
    const status: HealthStatus = !inflow && !p.reliableMonthlyIncome ? 'insufficient' : avg < 0 ? 'critical' : margin !== null && margin < 0.05 ? 'vulnerable' : margin !== null && margin < 0.15 ? 'caution' : margin !== null && margin < 0.3 ? 'stable' : 'strong';
    const later = f.rows.slice(-3);
    const lateAvg = later.length ? sum(later.map((r) => r.net)) / later.length : avg;
    dims.push({
      key: 'cashflow', name: 'Cash flow', question: 'Do inflows cover outflows?', status, value: `${fm(Math.round(avg))}/mo`,
      calc: [`Average net cash flow, next ${full.length} full months: ${fm(Math.round(avg))}`, `Average inflows ${fm(Math.round(inflow))}`, `Net margin ${pct(margin)}`],
      trend: lateAvg > avg * 1.1 ? 'improving' : lateAvg < avg * 0.9 ? 'worsening' : 'flat',
      risk: avg < 0 ? 'Outflows exceed inflows.' : 'A thin margin leaves little room for surprises.',
      improve: 'Trim discretionary allowances or wait for scheduled debt to fall away.',
    });
  }
  // Debt burden
  {
    const d = p.dti;
    const status: HealthStatus = d === null ? (p.requiredDebtMonthly ? 'insufficient' : 'strong') : d > T.dti[2] ? 'critical' : d > T.dti[1] ? 'vulnerable' : d > T.dti[0] ? 'caution' : d > 0.1 ? 'stable' : 'strong';
    const later = f.rows[f.rows.length - 1]?.debt ?? 0;
    dims.push({
      key: 'debt', name: 'Debt burden', question: 'How much pressure do required repayments create?', status, value: pct(d),
      calc: [`Required debt payments next month ${fm(p.requiredDebtMonthly)}`, `Reliable monthly income ${fm(p.reliableMonthlyIncome)}`, 'Debt payment-to-income (cash-flow ratio, net income — not a lender DTI)', `Remaining scheduled repayments ${fm(p.scheduledCommitments)}`],
      trend: later < p.requiredDebtMonthly * 0.9 ? 'improving' : later > p.requiredDebtMonthly * 1.1 ? 'worsening' : 'flat',
      risk: d !== null && d > T.dti[1] ? 'Repayments take a large share of income.' : 'Manageable at current income.',
      improve: 'Avoid new financing until scheduled obligations step down.',
    });
  }
  // Emergency resilience
  {
    const r = p.runwayMonths;
    const status: HealthStatus = r === null ? 'insufficient' : r < 0.5 ? 'critical' : r < 1 ? 'vulnerable' : r < 3 ? 'caution' : r < 6 ? 'stable' : 'strong';
    dims.push({
      key: 'resilience', name: 'Emergency resilience', question: 'Could you absorb a shock or income gap?', status,
      value: r === null ? '—' : `${r.toFixed(1)} months`,
      calc: [`Unrestricted liquid cash ${fm(p.unrestricted)}`, `Emergency fund ${fm(p.emergencyFund)}`, `Unavoidable monthly outflow ${fm(p.unavoidableMonthly)} (essentials + required debt)`, `Reserve target ${fm(p.reserveTarget)}`, `1 / 3 / 6-month benchmarks: ${fm(p.unavoidableMonthly)} / ${fm(p.unavoidableMonthly * 3)} / ${fm(p.unavoidableMonthly * 6)}`],
      trend: 'unknown',
      risk: r !== null && r < 1 ? 'Reserves cover less than one month of unavoidable outflows.' : 'A long income gap would still strain cash.',
      improve: 'Direct part of each month’s surplus into an emergency fund.',
    });
  }
  // Income stability
  {
    const c = p.concentration;
    const uncertain = state.incomeSources.filter((x) => x.status === 'active' && (x.reliability === 'uncertain' || x.reliability === 'hypothetical')).length;
    const status: HealthStatus = c === null ? 'insufficient' : c > 0.9 ? 'vulnerable' : c > 0.75 ? 'caution' : c > 0.5 ? 'stable' : 'strong';
    dims.push({
      key: 'income', name: 'Income stability', question: 'How reliable and diversified is income?', status, value: c === null ? '—' : `${(c * 100).toFixed(0)}% from one source`,
      calc: p.incomeShares.map((x) => `${x.name}: ${fm(x.monthly)}/mo (${(x.share * 100).toFixed(0)}%, ${x.reliability.replace('_', ' ')})`).concat(uncertain ? [`${uncertain} uncertain source(s) excluded from reliable income`] : []),
      trend: 'unknown', risk: c !== null && c > 0.9 ? 'Almost all income depends on one payer.' : 'Moderate concentration.',
      improve: 'Each additional reliable source reduces single-point-of-failure risk.',
    });
  }
  // Savings capacity
  {
    const full = f.rows.filter((r) => !r.partial);
    const avg = full.length ? sum(full.map((r) => r.net)) / full.length : 0;
    const rate = p.reliableMonthlyIncome > 0 ? avg / p.reliableMonthlyIncome : null;
    const status: HealthStatus = rate === null ? 'insufficient' : rate < 0 ? 'critical' : rate < 0.05 ? 'vulnerable' : rate < 0.1 ? 'caution' : rate < 0.2 ? 'stable' : 'strong';
    dims.push({
      key: 'savings', name: 'Savings capacity', question: 'How much cash can you retain each month?', status, value: pct(rate),
      calc: [`Projected cash retention rate = average net cash flow ÷ reliable income`, `Average net ${fm(Math.round(avg))} over ${full.length} months`, 'Principal reduction and savings transfers are not double counted'],
      trend: 'unknown', risk: 'Low retention slows reserve building.', improve: 'Automate a fixed transfer to a fund on salary day.',
    });
  }
  // Spending discipline
  {
    const perf = budgetPerformance(state, monthOf(p.today), p.today);
    const over = perf.filter((b) => b.actual > b.budget);
    const status: HealthStatus = !perf.length ? 'insufficient' : over.length === 0 ? 'strong' : over.length / perf.length < 0.25 ? 'stable' : over.length / perf.length < 0.5 ? 'caution' : 'vulnerable';
    dims.push({
      key: 'discipline', name: 'Spending discipline', question: 'Is spending within plan?', status, value: perf.length ? `${perf.length - over.length}/${perf.length} on budget` : 'No budgets',
      calc: perf.length ? perf.map((b) => `${b.name}: ${fm(b.actual)} of ${fm(b.budget)}`) : ['Create budgets to evaluate spending discipline.'],
      trend: 'unknown', risk: over.length ? `${over.length} budget(s) exceeded this period.` : 'None.', improve: 'Review overspent categories weekly.',
    });
  }
  // Trajectory
  {
    const start = f.rows[0]?.closing ?? 0;
    const end = f.rows[f.rows.length - 1]?.closing ?? 0;
    const status: HealthStatus = f.rows.length < 3 ? 'insufficient' : end < 0 ? 'critical' : end < start ? 'vulnerable' : end < start * 1.1 ? 'caution' : end > start * 2 ? 'strong' : 'stable';
    dims.push({
      key: 'trajectory', name: 'Financial trajectory', question: 'Is your position improving?', status, value: `${fm(end - start)} over ${f.rows.length} months`,
      calc: [`Projected cash ${fm(start)} → ${fm(end)}`, `Scheduled commitments remaining ${fm(p.scheduledCommitments)}`],
      trend: end > start ? 'improving' : end < start ? 'worsening' : 'flat', risk: end < start ? 'Projected cash declines.' : 'Projection depends on income continuing.', improve: 'Hold the plan; avoid new commitments.',
    });
  }
  // Goals
  {
    const gp = state.goals.filter((g) => g.status === 'active').map((g) => goalProgress(state, g, p.today));
    const behind = gp.filter((g) => g.onTrack === false);
    const status: HealthStatus = !gp.length ? 'insufficient' : behind.length === 0 ? 'strong' : behind.length < gp.length / 2 ? 'caution' : 'vulnerable';
    dims.push({
      key: 'goals', name: 'Goal progress', question: 'Can you fund your priorities?', status, value: gp.length ? `${gp.length - behind.length}/${gp.length} on track` : 'No goals',
      calc: gp.length ? gp.map((g) => `${g.goal.name}: ${fm(g.current)} of ${g.goal.target === null ? '—' : fm(g.goal.target)}`) : ['Add a goal to track progress.'],
      trend: 'unknown', risk: behind.length ? `${behind.length} goal(s) behind schedule.` : 'None.', improve: 'Match monthly contributions to required contributions.',
    });
  }
  const scored = dims.map((d) => HEALTH_SCORE[d.status]).filter((x): x is number => x !== null);
  const order: HealthStatus[] = ['critical', 'vulnerable', 'caution', 'stable', 'strong', 'insufficient'];
  const worst = order.find((o) => dims.some((d) => d.status === o)) ?? 'insufficient';
  return { dims, score: scored.length ? Math.round(sum(scored) / scored.length) : null, worst };
}

// ───────────────────────── Insights ─────────────────────────
export interface Insight { id: string; priority: number; tone: 'neg' | 'warn' | 'pos' | 'neutral'; text: string; detail: string[]; link?: string }

export function insights(state: FinanceState, p: Picture): Insight[] {
  const out: Insight[] = [];
  const f = p.forecast;
  const neg = f.rows.find((r) => r.closing < 0);
  if (neg) out.push({ id: 'neg-cash', priority: 1, tone: 'neg', text: `Projected cash turns negative in ${fmtMonth(neg.month, true)} (${fm(neg.closing)}).`, detail: [`Opening ${fm(neg.opening)}, inflows ${fm(neg.inflows)}, outflows ${fm(neg.outflows)}`], link: 'cash-flow' });
  if (p.overdue.length) out.push({ id: 'overdue', priority: 2, tone: 'neg', text: `${p.overdue.length} obligation${p.overdue.length > 1 ? 's are' : ' is'} overdue, totalling ${fm(sum(p.overdue.map((o) => toPrimary(state.settings, o.remaining, o.currency))))}.`, detail: p.overdue.map((o) => `${o.label} — ${o.month}`), link: 'calendar' });
  if (!neg && f.minDaily && f.minDaily.balance < 0)
    out.push({ id: 'timing', priority: 3, tone: 'warn', text: `Your monthly income covers your obligations, but payment timing may create a temporary shortage of ${fm(-f.minDaily.balance)} around ${f.minDaily.date}.`, detail: [f.timing === 'conservative' ? 'Conservative test: undated mandatory payments assumed due before income.' : 'Based on known dates.'], link: 'calendar' });
  else if (!neg && f.undated > 0) {
    out.push({ id: 'undated', priority: 3, tone: 'warn', text: `${f.undated} mandatory payment${f.undated > 1 ? 's have' : ' has'} no confirmed due day, so daily cash is unverified.`, detail: ['Run the conservative timing test on the Calendar to see the worst case.'], link: 'calendar' });
  }
  if (p.runwayMonths !== null && p.runwayMonths < 1) out.push({ id: 'runway', priority: 4, tone: 'warn', text: `Your current reserves would cover less than one month of essential obligations (${p.runwayMonths.toFixed(1)} months).`, detail: [`Unavoidable monthly outflow ${fm(p.unavoidableMonthly)}`], link: 'health' });
  if (f.firstReserveBreach) out.push({ id: 'reserve', priority: 4, tone: 'warn', text: `Cash falls below your ${fm(f.reserveTarget)} reserve in ${fmtMonth(f.firstReserveBreach, true)}.`, detail: [`${f.monthsBelowReserve} month(s) below reserve in the horizon`], link: 'cash-flow' });
  // budgets
  for (const b of budgetPerformance(state, monthOf(p.today), p.today)) {
    if (b.actual > b.budget && b.budget > 0) out.push({ id: `bud-${b.id}`, priority: 5, tone: 'warn', text: `${b.name} spending exceeded its budget by ${Math.round((b.actual / b.budget - 1) * 100)}% this period.`, detail: [`${fm(b.actual)} of ${fm(b.budget)}`], link: 'budgets' });
  }
  // debt step-downs
  const debtNow = p.requiredDebtMonthly;
  const drop = f.rows.find((r, i) => i > 1 && r.debt < debtNow * 0.8);
  if (drop && debtNow > 0) out.push({ id: 'debt-drop', priority: 6, tone: 'pos', text: `Your required monthly debt payments are projected to fall to ${fm(drop.debt)} in ${fmtMonth(drop.month, true)}.`, detail: [`From ${fm(debtNow)} next month`], link: 'loans' });
  if (p.concentration !== null && p.concentration > 0.85) out.push({ id: 'conc', priority: 6, tone: 'neutral', text: `Your primary income source represents ${(p.concentration * 100).toFixed(0)}% of expected reliable income.`, detail: p.incomeShares.map((x) => `${x.name} ${(x.share * 100).toFixed(0)}%`), link: 'income' });
  // savings opportunity
  const avgNet = f.rows.length > 2 ? sum(f.rows.slice(1).map((r) => r.net)) / (f.rows.length - 1) : 0;
  if (avgNet > 0 && p.emergencyFund < p.reserveTarget) out.push({ id: 'save', priority: 7, tone: 'neutral', text: `You are projected to retain about ${fm(Math.round(avgNet))} a month — enough to build an emergency fund in ${Math.ceil((p.reserveTarget - p.emergencyFund) / avgNet)} months.`, detail: [], link: 'goals' });
  // spending growth vs income
  const cur = monthOf(p.today);
  const prev3 = [1, 2, 3].map((i) => addMonths(cur, -i));
  const prior3 = [4, 5, 6].map((i) => addMonths(cur, -i));
  const spend = (ms: MonthKey[]) => sum(ms.map((m) => sum(spendLines(state, firstOfMonth(m), lastOfMonth(m)).map((l) => l.amount))));
  const inc = (ms: MonthKey[]) => sum(ms.map((m) => incomeIn(state, firstOfMonth(m), lastOfMonth(m))));
  const s1 = spend(prev3), s0 = spend(prior3), i1 = inc(prev3), i0 = inc(prior3);
  if (s0 > 0 && i0 > 0 && s1 / s0 > i1 / i0 + 0.05) out.push({ id: 'growth', priority: 5, tone: 'warn', text: 'Your spending is growing faster than your income.', detail: [`Spending ${pct(s1 / s0 - 1)} vs income ${pct(i1 / i0 - 1)} (last 3 months vs prior 3)`], link: 'reports' });
  // forecast accuracy vs initial snapshot
  const snap = state.forecastSnapshots[0];
  const close = state.monthCloses.filter((c) => c.status === 'closed').slice(-1)[0];
  if (snap && close) {
    const row = snap.months.find((m) => m.month === close.month);
    if (row) {
      const diff = close.closingCash - row.closing;
      out.push({ id: 'accuracy', priority: 8, tone: diff >= 0 ? 'pos' : 'neutral', text: diff >= 0 ? `${fmtMonth(close.month, true)} closed ${fm(diff)} ahead of the original forecast.` : `${fmtMonth(close.month, true)} closed ${fm(-diff)} behind the original forecast.`, detail: [], link: 'reports' });
    }
  }
  const done = p.milestones.find((m) => m.kind === 'debt_end' && m.month === cur);
  if (done) out.push({ id: 'ms', priority: 8, tone: 'pos', text: `${done.label} is due this month.`, detail: [], link: 'loans' });
  return out.sort((a, b) => a.priority - b.priority);
}

/** Short generated assessment for the dashboard. */
export function assessment(state: FinanceState, p: Picture): string {
  const f = p.forecast;
  const parts: string[] = [];
  const trendUp = f.rows.length > 2 && f.rows[f.rows.length - 1].closing > f.rows[0].closing;
  if (f.firstNegativeMonth) parts.push(`Your plan runs short in ${fmtMonth(f.firstNegativeMonth, true)} — that needs attention first.`);
  else parts.push(trendUp ? 'Your cash flow is improving' : 'Your cash flow is flat to declining');
  const vulnerable = (p.runwayMonths ?? 0) < 1 || (p.concentration ?? 0) > 0.85;
  if (!f.firstNegativeMonth) parts[0] += vulnerable ? ', but your position remains vulnerable to income interruption.' : p.reserveTarget > 0 && p.liq.total < p.reserveTarget ? ', though cash is still below your reserve target.' : ', and your reserves give reasonable cover.';
  const drop = f.rows.find((r, i) => i > 1 && r.debt < p.requiredDebtMonthly * 0.8);
  if (drop) parts.push(`Debt payments step down from ${fmtMonth(drop.month)}, which should improve monthly flexibility.`);
  if (f.minDaily && f.minDaily.balance < 0 && !f.firstNegativeMonth) parts.push('Watch payment timing before salary day.');
  else if (f.undated) parts.push('Several due dates are still unknown.');
  return parts.join(' ');
}

// ───────────────────────── Budgets ─────────────────────────
export function periodOf(b: Budget, month: MonthKey): { key: string; from: MonthKey; to: MonthKey } {
  const [y, m] = monthParts(month);
  if (b.period === 'monthly') return { key: month, from: month, to: month };
  if (b.period === 'quarterly') {
    const q = Math.floor((m - 1) / 3);
    const from = `${y}-${String(q * 3 + 1).padStart(2, '0')}`;
    return { key: `${y}-Q${q + 1}`, from, to: addMonths(from, 2) };
  }
  return { key: String(y), from: `${y}-01`, to: `${y}-12` };
}

export interface BudgetPerf { id: ID; name: string; period: string; budget: Minor; actual: Minor; committed: Minor; remaining: Minor; consumed: number | null; projected: Minor; over: boolean; rolloverIn: Minor }

export function budgetPerformance(state: FinanceState, month: MonthKey, today: ISODate): BudgetPerf[] {
  const cats = categoryMap(state.categories);
  const out: BudgetPerf[] = [];
  for (const b of state.budgets) {
    if (b.startMonth > month) continue;
    const per = periodOf(b, month);
    const from = firstOfMonth(per.from);
    const to = lastOfMonth(per.to);
    const set = b.target === 'category' && b.categoryId ? descendants(state.categories, b.categoryId) : null;
    const match = (cid: ID, ess: boolean) => (b.target === 'overall' ? true : b.target === 'essential' ? ess : b.target === 'discretionary' ? !ess : !!set?.has(cid));
    const actual = sum(spendLines(state, from, to < today ? to : today).filter((l) => match(l.categoryId, l.essential)).map((l) => l.amount));
    const obls = listObligations(state, { from: per.from, to: per.to, today }).filter((o) => o.sourceType === 'bill' || o.sourceType === 'planned');
    const committed = sum(obls.filter((o) => o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived' && o.categoryId && match(o.categoryId, !!cats.get(o.categoryId)?.essential)).map((o) => toPrimary(state.settings, o.remaining, o.currency)));
    let rolloverIn = 0;
    if (b.rollover && b.period === 'monthly') {
      const prev = addMonths(month, -1);
      if (prev >= b.startMonth) {
        const pb = b.overrides[prev] ?? b.amount;
        const pa = sum(spendLines(state, firstOfMonth(prev), lastOfMonth(prev)).filter((l) => match(l.categoryId, l.essential)).map((l) => l.amount));
        rolloverIn = pb - pa;
      }
    }
    const budget = (b.overrides[per.key] ?? b.amount) + rolloverIn;
    const totalDays = (Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8))) / 864e5 + 1;
    const elapsed = today < from ? 0 : today > to ? totalDays : (Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8))) / 864e5 + 1;
    const projected = elapsed > 0 ? Math.max(actual + committed, Math.round((actual / elapsed) * totalDays)) : committed;
    const name = b.name || (b.target === 'category' ? cats.get(b.categoryId ?? '')?.name ?? 'Category' : b.target === 'overall' ? 'All spending' : b.target === 'essential' ? 'Essential spending' : 'Discretionary spending');
    out.push({ id: b.id, name, period: per.key, budget, actual, committed, remaining: budget - actual - committed, consumed: budget > 0 ? actual / budget : null, projected, over: actual > budget, rolloverIn });
  }
  return out;
}

export function suggestedBudgets(state: FinanceState, today: ISODate): { categoryId: ID; name: string; avg: Minor; months: number }[] {
  const cats = categoryMap(state.categories);
  const cur = monthOf(today);
  const from = firstOfMonth(addMonths(cur, -6));
  const to = lastOfMonth(addMonths(cur, -1));
  const lines = spendLines(state, from, to);
  const months = new Set(lines.map((l) => monthOf(l.tx.date))).size;
  if (months < 3) return [];
  const by = new Map<ID, Minor>();
  for (const l of lines) {
    const r = rootCategory(cats, l.categoryId) ?? l.categoryId;
    by.set(r, (by.get(r) ?? 0) + l.amount);
  }
  return [...by.entries()].map(([id, v]) => ({ categoryId: id, name: cats.get(id)?.name ?? id, avg: Math.round(v / months), months })).filter((x) => x.avg > 0).sort((a, b) => b.avg - a.avg);
}

// ───────────────────────── Goals ─────────────────────────
export function goalProgress(state: FinanceState, g: Goal, today: ISODate) {
  const fund = g.fundId ? state.funds.find((f) => f.id === g.fundId) : null;
  const current = fund ? sum(fund.moves.filter((m) => m.date <= today).map((m) => m.amount)) : g.manualCurrent;
  const target = g.target ?? 0;
  const remaining = Math.max(0, target - current);
  const monthsLeft = g.targetDate ? Math.max(1, monthDiff(monthOf(today), monthOf(g.targetDate))) : null;
  const required = monthsLeft ? Math.ceil(remaining / monthsLeft) : null;
  const projectedMonths = g.monthlyContribution > 0 ? Math.ceil(remaining / g.monthlyContribution) : null;
  const projectedDate = projectedMonths !== null ? addMonths(monthOf(today), projectedMonths) : null;
  const onTrack = g.target === null ? null : remaining === 0 ? true : required === null ? (projectedMonths !== null ? true : null) : g.monthlyContribution >= required;
  return { goal: g, current, remaining, progress: target > 0 ? Math.min(1, current / target) : null, monthsLeft, required, projectedDate, onTrack, shortfall: required !== null ? Math.max(0, required - g.monthlyContribution) : null };
}

// ───────────────────────── Reports ─────────────────────────
export interface PeriodReport extends MonthlyReportSnap {
  from: ISODate;
  to: ISODate;
  label: string;
  byIncomeSource: Record<string, Minor>;
  principal: Minor;
  savingsTransfers: Minor;
  investments: Minor;
  cardRepayments: Minor;
  netRetained: Minor;
  txCount: number;
}

export function periodReport(state: FinanceState, from: ISODate, to: ISODate, label: string): PeriodReport {
  const cats = categoryMap(state.categories);
  const lines = spendLines(state, from, to);
  const byCategory: Record<ID, Minor> = {};
  for (const l of lines) {
    const r = rootCategory(cats, l.categoryId) ?? l.categoryId;
    byCategory[r] = (byCategory[r] ?? 0) + l.amount;
  }
  const txs = state.transactions.filter((t) => t.date >= from && t.date <= to && t.status !== 'pending');
  const byIncomeSource: Record<string, Minor> = {};
  let income = 0, debtPayments = 0, principal = 0, savingsTransfers = 0, investments = 0, cardRepayments = 0;
  const acc = new Map(state.accounts.map((a) => [a.id, a]));
  for (const t of txs) {
    if (t.kind === 'income') {
      income += t.primaryAmount;
      const k = t.incomeSourceId ? state.incomeSources.find((s) => s.id === t.incomeSourceId)?.name ?? 'Other' : cats.get(t.categoryId ?? '')?.name ?? 'Other';
      byIncomeSource[k] = (byIncomeSource[k] ?? 0) + t.primaryAmount;
    }
    if (t.kind === 'debt_payment') {
      debtPayments += t.primaryAmount;
      principal += t.principal ?? 0;
    }
    if (t.kind === 'transfer' && t.toAccountId && acc.get(t.toAccountId)?.type === 'credit_card') {
      cardRepayments += t.primaryAmount;
      debtPayments += t.primaryAmount;
    }
    if (t.kind === 'transfer' && t.toAccountId && acc.get(t.toAccountId)?.type === 'savings') savingsTransfers += t.primaryAmount;
    if (t.kind === 'investment_buy') investments += t.primaryAmount;
  }
  const expenses = sum(lines.map((l) => l.amount));
  const essential = sum(lines.filter((l) => l.essential).map((l) => l.amount));
  const interestFees = sum(lines.filter((l) => ['interest', 'financing-charges', 'bank-fees'].includes(l.categoryId)).map((l) => l.amount));
  return {
    from, to, label, income, expenses, essential, discretionary: expenses - essential, debtPayments, interestFees, byCategory, byIncomeSource,
    principal, savingsTransfers, investments, cardRepayments, netRetained: liquidChange(state, txs), txCount: txs.length,
  };
}

/** Net change in liquid accounts from activity (internal transfers between liquid accounts cancel out). */
function liquidChange(state: FinanceState, txs: FinanceState['transactions']): Minor {
  const liquidIds = new Set(state.accounts.filter((a) => a.includeInLiquidity && a.type !== 'credit_card').map((a) => a.id));
  const acc = new Map(state.accounts.map((a) => [a.id, a]));
  let s = 0;
  for (const t of txs) {
    for (const e of effects(t)) {
      if (!liquidIds.has(e.accountId)) continue;
      const a = acc.get(e.accountId)!;
      s += toPrimary(state.settings, e.delta, a.currency);
    }
  }
  return s;
}

export function monthReport(state: FinanceState, m: MonthKey) {
  return periodReport(state, firstOfMonth(m), lastOfMonth(m), fmtMonth(m, true));
}
