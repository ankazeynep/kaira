// "Can I Afford This?" — deterministic baseline-vs-purchase simulation and rule-based verdicts.
import { addMonths, monthDiff, monthOf, type ISODate, type MonthKey } from './dates';
import { runForecast, type Flow, type Forecast } from './forecast';
import { analyse, type Picture } from './picture';
import { toPrimary } from './ledger';
import { splitInstallments, sum, formatMoney } from './money';
import { annuityRows } from './builders';
import type { FinanceState, Minor, PurchaseInput, ScenarioEvent, VerdictLevel } from './types';

export const VERDICT_ORDER: VerdictLevel[] = ['comfortable', 'affordable', 'stretch', 'high_risk', 'not_affordable', 'insufficient'];
export const VERDICT_LABEL: Record<VerdictLevel, string> = {
  comfortable: 'Comfortable',
  affordable: 'Affordable',
  stretch: 'Stretch',
  high_risk: 'High risk',
  not_affordable: 'Not affordable',
  insufficient: 'Insufficient data',
};
export const VERDICT_TONE: Record<VerdictLevel, 'pos' | 'neutral' | 'warn' | 'neg' | 'muted'> = {
  comfortable: 'pos', affordable: 'pos', stretch: 'warn', high_risk: 'neg', not_affordable: 'neg', insufficient: 'muted',
};

export function defaultPurchase(today: ISODate): PurchaseInput {
  return {
    name: '', description: '', categoryId: null, price: 0, currency: 'TRY', date: today, essential: false, urgency: 'medium',
    method: 'cash_now', accountId: null, cardId: null, downPayment: 0, count: 6, fees: 0, rate: null, firstPaymentMonth: null,
    customSchedule: [], extraOneOff: [], recurringCost: 0, maintenance: 0, savings: 0, horizonMonths: null,
  };
}

export interface PurchasePlan {
  flows: Flow[];
  totalCost: Minor; // everything paid, primary
  financingCost: Minor;
  immediate: Minor; // cash leaving on purchase date
  monthlyPayment: Minor; // typical recurring payment attributable to the purchase
  lastPaymentMonth: MonthKey;
  newCardDebt: Minor;
  missing: string[];
}

/** Translate a purchase configuration into hypothetical cash flows (primary currency). */
export function planPurchase(state: FinanceState, p: PurchaseInput, today: ISODate): PurchasePlan {
  const s = state.settings;
  const date = p.date < today ? today : p.date;
  const m0 = monthOf(date);
  const conv = (x: Minor, m: MonthKey) => toPrimary(s, x, p.currency, m);
  const flows: Flow[] = [];
  const missing: string[] = [];
  let financingCost = 0;
  let newCardDebt = 0;
  let monthlyPayment = 0;
  const label = p.name || 'Proposed purchase';
  const f = (month: MonthKey, d: ISODate | null, amount: Minor, what: string) =>
    flows.push({ id: `sim:${flows.length}`, date: d, month, amount: -amount, line: 'commitment', label: `${label} — ${what}`, ref: 'sim', certainty: 'hypothetical', mandatory: true, currency: s.primaryCurrency });

  const price = p.price;
  const down = Math.min(p.downPayment, price);
  switch (p.method) {
    case 'cash_now':
    case 'cash_later':
      f(m0, date, conv(price, m0), 'payment');
      break;
    case 'card_full': {
      if (!p.cardId) missing.push('Choose the credit card');
      newCardDebt = conv(price, m0);
      const m1 = addMonths(m0, 1);
      f(m1, null, conv(price + p.fees, m1), 'card statement');
      financingCost += conv(p.fees, m0);
      monthlyPayment = conv(price, m1);
      break;
    }
    case 'card_installments': {
      if (!p.cardId) missing.push('Choose the credit card');
      if (p.count < 1) missing.push('Installment count');
      if (down) f(m0, date, conv(down, m0), 'down payment');
      const fin = price - down + p.fees;
      newCardDebt = conv(price - down, m0);
      const parts = splitInstallments(fin, Math.max(1, p.count));
      const first = p.firstPaymentMonth ?? addMonths(m0, 1);
      parts.forEach((a, i) => f(addMonths(first, i), null, conv(a, addMonths(first, i)), `installment ${i + 1}/${parts.length}`));
      financingCost += conv(p.fees, m0);
      monthlyPayment = conv(parts[0], first);
      break;
    }
    case 'loan': {
      if (p.rate === null) missing.push('Loan interest rate (or enter a custom repayment schedule)');
      if (p.count < 1) missing.push('Number of installments');
      if (down) f(m0, date, conv(down, m0), 'down payment');
      if (p.fees) f(m0, date, conv(p.fees, m0), 'financing fees');
      const first = p.firstPaymentMonth ?? addMonths(m0, 1);
      const rows = annuityRows(price - down, p.rate ?? 0, Math.max(1, p.count), first);
      rows.forEach((r, i) => f(r.month, null, conv(r.amount, r.month), `installment ${i + 1}/${rows.length}`));
      financingCost += conv(p.fees + sum(rows.map((r) => r.interest ?? 0)), m0);
      monthlyPayment = rows.length ? conv(rows[0].amount, first) : 0;
      break;
    }
    case 'custom': {
      if (!p.customSchedule.length) missing.push('Repayment schedule');
      if (down) f(m0, date, conv(down, m0), 'down payment');
      for (const r of p.customSchedule) f(r.month, null, conv(r.amount, r.month), 'scheduled payment');
      const scheduled = sum(p.customSchedule.map((r) => r.amount)) + down;
      financingCost += conv(Math.max(0, scheduled - price), m0);
      monthlyPayment = p.customSchedule.length ? conv(Math.max(...p.customSchedule.map((r) => r.amount)), m0) : 0;
      break;
    }
    case 'recurring':
      if (price) f(m0, date, conv(price, m0), 'upfront cost');
      break;
  }
  for (const x of p.extraOneOff) f(x.month < m0 ? m0 : x.month, null, conv(x.amount, x.month), x.label || 'additional cost');

  const horizonEnd = addMonths(monthOf(today), 71);
  const ongoing = p.recurringCost + p.maintenance - p.savings;
  if (ongoing !== 0) {
    const start = p.method === 'recurring' ? m0 : addMonths(m0, 1);
    for (let m = start; m <= horizonEnd; m = addMonths(m, 1)) {
      const amt = conv(ongoing, m);
      flows.push({ id: `sim:r:${m}`, date: null, month: m, amount: -amt, line: 'commitment', label: `${label} — ongoing costs`, ref: 'sim', certainty: 'hypothetical', mandatory: true, currency: s.primaryCurrency, spread: true });
    }
    monthlyPayment += conv(Math.max(0, ongoing), m0);
  }
  const finite = flows.filter((x) => !x.id.startsWith('sim:r:'));
  const lastPaymentMonth = finite.length ? finite.map((x) => x.month).sort().pop()! : m0;
  return {
    flows, totalCost: -sum(finite.map((x) => x.amount)), financingCost, immediate: -sum(flows.filter((x) => x.date === date).map((x) => x.amount)),
    monthlyPayment, lastPaymentMonth, newCardDebt, missing,
  };
}

export interface StressOutcome { label: string; baselineMin: Minor; purchaseMin: Minor; purchaseFails: boolean; baselineFails: boolean }

export interface SimResult {
  level: VerdictLevel;
  provisional: boolean;
  headline: string;
  explanation: string;
  reasons: string[];
  risks: string[];
  conditions: string[];
  plan: PurchasePlan;
  horizon: number;
  baseline: Forecast;
  purchase: Forecast;
  metrics: {
    price: Minor; totalCost: Minor; financingCost: Minor; monthlyPayment: Minor; immediate: Minor;
    unrestrictedNow: Minor; minCashBase: Minor; minCashPurchase: Minor; minDailyBase: Minor | null; minDailyPurchase: Minor | null;
    reserveTarget: Minor; reserveShortfall: Minor; monthsBelowReserveBase: number; monthsBelowReservePurchase: number;
    surplusBefore: Minor; surplusAfter: Minor; endCashBase: Minor; endCashPurchase: Minor; finalPaymentMonth: MonthKey;
    burden: number | null; burdenLevel: string; repaymentRatio: number | null; repaymentLevel: string;
    headroomBase: Minor; headroomPurchase: Minor; availableCredit: Minor | null; recoveryDelay: number | null;
  };
  stress: StressOutcome[];
}

function headroomFrom(fc: Forecast, from: MonthKey): Minor {
  const rows = fc.rows.filter((r) => r.month >= from);
  return rows.length ? Math.min(...rows.map((r) => r.aboveReserve)) : 0;
}
function minClosing(fc: Forecast): Minor {
  return Math.min(...fc.rows.map((r) => r.closing));
}
function avgNet(fc: Forecast, from: MonthKey): Minor {
  const rows = fc.rows.filter((r) => r.month > from && !r.partial);
  return rows.length ? Math.round(sum(rows.map((r) => r.net)) / rows.length) : 0;
}
function firstAtReserve(fc: Forecast): number | null {
  const i = fc.rows.findIndex((r) => r.aboveReserve >= 0);
  return i < 0 ? null : i;
}
function band(x: number | null, t: [number, number, number], labels: [string, string, string, string]): string {
  if (x === null) return 'n/a';
  return x <= t[0] ? labels[0] : x <= t[1] ? labels[1] : x <= t[2] ? labels[2] : labels[3];
}

export interface SimOptions { events?: ScenarioEvent[]; picture?: Picture }

export function simulate(state: FinanceState, p: PurchaseInput, today: ISODate, opt: SimOptions = {}): SimResult {
  const s = state.settings;
  const pic = opt.picture ?? analyse(state, today);
  const plan = planPurchase(state, p, today);
  const cur = monthOf(today);
  const pm = monthOf(p.date < today ? today : p.date);
  const isOngoing = p.recurringCost + p.maintenance > 0 || p.method === 'recurring';
  const minH = Math.max(12, monthDiff(cur, plan.lastPaymentMonth) + 4);
  const horizon = Math.min(72, Math.max(minH, isOngoing ? p.horizonMonths ?? 12 : 0, monthDiff(cur, pm) + 4));
  const events = opt.events ?? [];
  const run = (extra: Flow[], ev: ScenarioEvent[] = [], timing: 'monthEnd' | 'conservative' = 'monthEnd') =>
    runForecast(state, { today, months: horizon, events: [...events, ...ev], extraFlows: extra, timing });
  const baseline = run([]);
  const purchase = run(plan.flows);
  const baseCons = run([], [], 'conservative');
  const purchCons = run(plan.flows, [], 'conservative');

  // Stress tests (identical assumptions on both sides)
  const stressMonth = pm < addMonths(cur, 1) ? addMonths(cur, 1) : pm;
  const mk = (type: ScenarioEvent['type'], label: string, extra: Partial<ScenarioEvent>): ScenarioEvent => ({
    id: `st-${type}`, type, label, start: stressMonth, end: null, amount: null, pct: null, days: null, count: null, targetId: null, enabled: true, ...extra,
  });
  const stressDefs: [string, ScenarioEvent][] = [
    ['One month of employment income missed', mk('income_skip', 'Missed salary month', { targetId: 'employment', start: stressMonth })],
    [`Unexpected ${formatMoney(s.stress.smallShock, { decimals: false })} expense`, mk('one_off_expense', 'Shock', { amount: s.stress.smallShock, start: pm })],
    ['Salary delayed by 15 days', mk('income_delay', 'Delay', { targetId: 'employment', days: 15, count: 1 })],
  ];
  const stress: StressOutcome[] = stressDefs.map(([label, ev]) => {
    const b = run([], [ev]);
    const q = run(plan.flows, [ev]);
    const bm = Math.min(minClosing(b), b.minDaily?.balance ?? Infinity);
    const qm = Math.min(minClosing(q), q.minDaily?.balance ?? Infinity);
    return { label, baselineMin: bm, purchaseMin: qm, purchaseFails: qm < 0, baselineFails: bm < 0 };
  });

  const minCashBase = minClosing(baseline);
  const minCashPurchase = minClosing(purchase);
  const minDailyBase = baseline.minDaily?.balance ?? null;
  const minDailyPurchase = purchase.minDaily?.balance ?? null;
  const headroomBase = headroomFrom(baseline, pm);
  const headroomPurchase = headroomFrom(purchase, pm);
  const burden = headroomBase > 0 ? (headroomBase - headroomPurchase) / headroomBase : plan.totalCost > 0 || plan.monthlyPayment > 0 ? null : 0;
  const recurringAdd = p.method === 'cash_now' || p.method === 'cash_later' ? Math.max(0, toPrimary(s, p.recurringCost + p.maintenance - p.savings, p.currency)) : plan.monthlyPayment;
  const repaymentRatio = pic.reliableMonthlyIncome > 0 ? recurringAdd / pic.reliableMonthlyIncome : recurringAdd > 0 ? null : 0;
  const T = s.thresholds;
  const burdenLevel = burden === null ? 'no headroom' : band(burden, T.burden, ['low', 'moderate', 'significant', 'high']);
  const repaymentLevel = band(repaymentRatio, T.repayment, ['low', 'moderate', 'high', 'very high']);
  const reserveTarget = baseline.reserveTarget;
  const lowestAbovePurchase = Math.min(...purchase.rows.filter((r) => r.month >= pm).map((r) => r.aboveReserve));
  const reserveShortfall = Math.max(0, -lowestAbovePurchase);
  const minProtected = Math.min(...purchase.rows.filter((r) => r.month >= pm).map((r) => r.aboveReserve + r.reserveTarget));
  const surplusBefore = avgNet(baseline, pm);
  const surplusAfter = avgNet(purchase, pm);
  const endCashBase = baseline.rows[baseline.rows.length - 1].closing;
  const endCashPurchase = purchase.rows[purchase.rows.length - 1].closing;
  const rb = firstAtReserve(baseline);
  const rp = firstAtReserve(purchase);
  const recoveryDelay = rb !== null && rb > 0 ? (rp === null ? null : rp - rb) : null;

  // available credit
  const card = p.cardId ? pic.cards.find((c) => c.account.id === p.cardId) : undefined;
  const availableCredit = card ? card.available : null;

  const reasons: string[] = [];
  const risks: string[] = [];
  const conditions: string[] = [];
  let level = 'comfortable' as VerdictLevel;
  let provisional = false;
  const lower = (l: VerdictLevel) => {
    if (VERDICT_ORDER.indexOf(l) > VERDICT_ORDER.indexOf(level)) level = l;
  };
  const fm = (x: Minor) => formatMoney(x, { decimals: false });

  // 1. Data sufficiency
  const insufficient: string[] = [...plan.missing];
  if (p.price <= 0 && p.recurringCost <= 0) insufficient.push('Purchase price');
  if (!pic.liq.byAccount.length) insufficient.push('Current available cash (no liquid account with a known balance)');
  if (!state.incomeSources.length) insufficient.push('Income estimates');
  if (!Number.isFinite(toPrimary(s, 100, p.currency)) || (p.currency !== s.primaryCurrency && !s.fx.rates[p.currency])) insufficient.push(`Exchange rate for ${p.currency}`);
  if (insufficient.length) {
    return finish('insufficient', [`Missing: ${insufficient.join('; ')}.`]);
  }
  const undatedInWindow = baseline.undated > 0;
  if (undatedInWindow) {
    provisional = true;
    risks.push(`${baseline.undated} mandatory payments in the analysis window have no confirmed day, so daily liquidity is unverified.`);
  }

  // 2–3. Payment feasibility & mandatory obligation coverage
  if ((p.method === 'cash_now' || p.method === 'cash_later') && p.date <= today && toPrimary(s, p.price, p.currency) > pic.liq.total) {
    lower('not_affordable');
    reasons.push(`It costs ${fm(toPrimary(s, p.price, p.currency))} today; you hold ${fm(pic.liq.total)} in accessible cash.`);
  }
  if (card && availableCredit !== null && plan.newCardDebt > availableCredit) {
    lower('not_affordable');
    reasons.push(`The card has about ${fm(availableCredit)} of reported available credit — less than the ${fm(plan.newCardDebt)} needed.`);
  }
  if (card && availableCredit === null) risks.push('Available credit on this card is unknown, so card capacity is unverified.');
  if (minCashPurchase < 0) {
    lower('not_affordable');
    const m = purchase.rows.find((r) => r.closing < 0)!;
    reasons.push(minCashBase < 0 ? `Your plan is already short before this purchase; with it, cash bottoms out at ${fm(minCashPurchase)}.` : `Projected cash turns negative in ${monthLabel(m.month)} (${fm(m.closing)}) — a known obligation could not be paid.`);
  } else if (minDailyPurchase !== null && minDailyPurchase < 0 && (minDailyBase ?? 0) >= 0) {
    lower('not_affordable');
    reasons.push(`Month-end totals look fine, but on ${purchase.minDaily!.date} your balance would dip to ${fm(minDailyPurchase)} before income arrives.`);
  }
  if (purchCons.minDaily && purchCons.minDaily.balance < 0 && !(baseCons.minDaily && baseCons.minDaily.balance < 0)) {
    provisional = true;
    risks.push('If undated payments fall due before your salary, this purchase would create a temporary cash shortfall.');
  }

  // 4–6. Vulnerability, reserves, stress
  const halfReserve = reserveTarget * 0.5;
  const baselineReserveOk = Math.min(...baseline.rows.filter((r) => r.month >= pm).map((r) => r.aboveReserve + r.reserveTarget)) >= reserveTarget;
  if (level !== 'not_affordable') {
    if (minProtected < halfReserve && reserveTarget > 0) {
      lower('high_risk');
      reasons.push(`Cash would fall to ${fm(Math.max(0, minProtected))} — under half of your ${fm(reserveTarget)} reserve.`);
    } else if (lowestAbovePurchase < 0) {
      lower('stretch');
      reasons.push(`Cash dips ${fm(reserveShortfall)} below your ${fm(reserveTarget)} reserve at its lowest point.`);
    }
    if (!baselineReserveOk) {
      if (recoveryDelay !== null && recoveryDelay > 0) reasons.push(`Your reserve is already below target; this delays its recovery by ${recoveryDelay} month${recoveryDelay > 1 ? 's' : ''}.`);
      else if (rp === null && rb !== null) {
        lower('high_risk');
        reasons.push('Your reserve is already below target, and with this purchase it does not recover within the horizon.');
      }
    }
    const newFails = stress.filter((x) => x.purchaseFails && !x.baselineFails);
    if (newFails.length) {
      lower('high_risk');
      risks.push(...newFails.map((x) => `${x.label}: cash would reach ${fm(x.purchaseMin)}.`));
    }
    const bothFail = stress.filter((x) => x.purchaseFails && x.baselineFails);
    if (bothFail.length) risks.push(...bothFail.map((x) => `${x.label} already causes a shortfall without this purchase; it gets worse by ${fm(x.baselineMin - x.purchaseMin)}.`));
    if (pic.dti !== null && pic.dti > T.dti[2] && plan.monthlyPayment > 0) {
      lower('high_risk');
      reasons.push(`Required debt payments already take ${(pic.dti * 100).toFixed(0)}% of reliable income; this adds another monthly payment.`);
    }
    const ending = state.incomeSources.find((x) => x.kind === 'employment' && x.endDate && x.status === 'active' && monthOf(x.endDate) < plan.lastPaymentMonth);
    if (ending && plan.lastPaymentMonth > pm) {
      lower('high_risk');
      reasons.push(`Repayments run past the known end of ${ending.name} (${ending.endDate}).`);
    }
    // repayment pressure
    if (repaymentRatio !== null && repaymentRatio > T.repayment[2]) lower('high_risk');
    else if (repaymentRatio !== null && repaymentRatio > T.repayment[1]) lower('stretch');
    else if (repaymentRatio !== null && repaymentRatio > T.repayment[0]) lower('affordable');
    if (repaymentRatio !== null && repaymentRatio > T.repayment[0]) reasons.push(`Adds ${fm(recurringAdd)}/month — ${(repaymentRatio * 100).toFixed(1)}% of reliable income (${repaymentLevel}).`);
    // burden
    if (burden === null) {
      lower('stretch');
      reasons.push('There is no surplus above your reserve to absorb this; it would come out of protected money.');
    } else if (burden > T.burden[2]) {
      lower('stretch');
      reasons.push(`It consumes ${(burden * 100).toFixed(0)}% of your financial headroom above the reserve (${burdenLevel}).`);
    } else if (burden > T.burden[1]) {
      lower('stretch');
      reasons.push(`It uses ${(burden * 100).toFixed(0)}% of your headroom above the reserve (${burdenLevel}).`);
    } else if (burden > T.burden[0]) {
      lower('affordable');
      reasons.push(`It uses ${(burden * 100).toFixed(0)}% of your headroom above the reserve (${burdenLevel}).`);
    } else {
      reasons.push(`It uses ${(Math.max(0, burden) * 100).toFixed(0)}% of your headroom above the reserve.`);
    }
    // income reliability
    const reliable = state.incomeSources.filter((x) => x.includeInBaseline && x.status === 'active');
    if (reliable.some((x) => x.reliability === 'uncertain' || x.reliability === 'hypothetical')) {
      lower('affordable');
      risks.push('Part of the income in this forecast is marked uncertain.');
    }
    if (pic.concentration !== null && pic.concentration > 0.9) risks.push(`${(pic.concentration * 100).toFixed(0)}% of reliable income comes from one source; an interruption hits everything at once.`);
    if (provisional) {
      if (level === 'comfortable') level = 'affordable';
    }
    if (pm > cur && p.essential === false && p.urgency === 'low' && level === 'stretch') conditions.push('Nothing about this is urgent — waiting costs you nothing.');
  }
  return finish(level, reasons);

  function finish(l: VerdictLevel, rs: string[]): SimResult {
    const metrics: SimResult['metrics'] = {
      price: toPrimary(s, p.price, p.currency), totalCost: plan.totalCost, financingCost: plan.financingCost, monthlyPayment: plan.monthlyPayment,
      immediate: plan.immediate, unrestrictedNow: pic.unrestricted, minCashBase, minCashPurchase, minDailyBase, minDailyPurchase, reserveTarget,
      reserveShortfall, monthsBelowReserveBase: baseline.monthsBelowReserve, monthsBelowReservePurchase: purchase.monthsBelowReserve,
      surplusBefore, surplusAfter, endCashBase, endCashPurchase, finalPaymentMonth: plan.lastPaymentMonth, burden, burdenLevel,
      repaymentRatio, repaymentLevel, headroomBase, headroomPurchase, availableCredit, recoveryDelay,
    };
    const conds = l === 'insufficient' ? [] : [...conditions, ...suggestConditions(l, metrics, p, plan)];
    const { headline, explanation } = phrase(l, metrics, rs, s.tone, s.humour, p, provisional);
    return { level: l, provisional, headline, explanation, reasons: rs, risks, conditions: conds, plan, horizon, baseline, purchase, metrics, stress };
  }
}

function monthLabel(m: MonthKey) {
  const [y, mo] = m.split('-').map(Number);
  return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]} ${y}`;
}

function suggestConditions(l: VerdictLevel, m: SimResult['metrics'], p: PurchaseInput, plan: PurchasePlan): string[] {
  const out: string[] = [];
  if (l === 'comfortable') return out;
  if (m.reserveShortfall > 0) out.push(`Build roughly ${formatMoney(m.reserveShortfall, { decimals: false })} of extra cash first so the reserve stays intact.`);
  if (m.minCashBase < m.reserveTarget) out.push('Wait until existing debt payments step down — your baseline is tight before this purchase.');
  if (p.method === 'cash_now' || p.method === 'cash_later') out.push('Delay the purchase: compare the timing options below.');
  if (p.method === 'card_installments' || p.method === 'loan') out.push('Compare fewer installments: a longer plan lowers the monthly figure but stretches your exposure.');
  if (plan.financingCost > 0) out.push(`Look for cheaper financing — this plan costs ${formatMoney(plan.financingCost, { decimals: false })} in fees and interest.`);
  if (!p.essential) out.push('Lower the price or reduce unrelated discretionary spending for a few months.');
  if (p.downPayment > 0 && m.reserveShortfall > 0) out.push('A larger down payment only helps if it does not eat into the reserve.');
  out.push('Confirm uncertain income or payment dates before committing.');
  return out.slice(0, 5);
}

// ───────────────────────── Language ─────────────────────────
const LINES: Record<VerdictLevel, { neutral: string[]; direct: string[]; blunt: string[] }> = {
  comfortable: {
    neutral: ['Yes. This fits comfortably into your finances.'],
    direct: ['Yes. This fits comfortably into your finances.', 'Yes. Your bank account can survive this.'],
    blunt: ['Yes. Your bank account can survive this.', 'Yes. Go ahead — the numbers barely notice.'],
  },
  affordable: {
    neutral: ['Yes. You can afford this without significantly compromising your financial plans.'],
    direct: ['Yes. You can afford this without significantly compromising your plans.', 'You can buy it. Whether you should is another matter.'],
    blunt: ['You can buy it. Whether you should is another matter.', 'Yes — just don’t make a habit of it this month.'],
  },
  stretch: {
    neutral: ['Yes, but it’s a stretch.'],
    direct: ['Yes, but it’s a stretch.', 'Yes, but your financial breathing room just got considerably smaller.'],
    blunt: ['Yes, but your financial breathing room just got considerably smaller.', 'This works only if absolutely nothing goes wrong. That’s not a particularly good plan.'],
  },
  high_risk: {
    neutral: ['Technically possible. Financially questionable.'],
    direct: ['Technically possible. Financially questionable.', 'This works only if absolutely nothing goes wrong. That’s not a particularly good plan.'],
    blunt: ['Your future self may have a few objections.', 'This works only if absolutely nothing goes wrong. That’s not a particularly good plan.'],
  },
  not_affordable: {
    neutral: ['No. Your current finances cannot responsibly support this.'],
    direct: ['No. Your current finances cannot responsibly support this.', 'Your credit limit says yes. Your cash flow says no.'],
    blunt: ['No. Unless financial chaos is part of the purchase experience.', 'Congratulations, you’ve found a purchase your future income hasn’t agreed to yet.', 'Financially speaking, this is a very expensive way to create a problem.'],
  },
  insufficient: {
    neutral: ['Not enough information to give you a responsible answer.'],
    direct: ['Not enough information to give you a responsible answer.'],
    blunt: ['Not enough information to give you a responsible answer.'],
  },
};

function hash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function phrase(l: VerdictLevel, m: SimResult['metrics'], reasons: string[], tone: string, humour: boolean, p: PurchaseInput, provisional: boolean) {
  const t = (tone === 'neutral' || !humour ? 'neutral' : tone === 'blunt' ? 'blunt' : 'direct') as 'neutral' | 'direct' | 'blunt';
  let pool = LINES[l][t];
  // Specific situations get the sharper, more accurate line.
  if (l === 'not_affordable' && (p.method === 'card_full' || p.method === 'card_installments') && humour && t !== 'neutral') pool = ['Your credit limit says yes. Your cash flow says no.'];
  if ((l === 'stretch' || l === 'high_risk') && humour && t !== 'neutral' && (p.method === 'card_installments' || p.method === 'loan') && m.totalCost > m.monthlyPayment * 6) pool = [...pool, 'The installments look innocent. The total commitment does not.'];
  if (l === 'not_affordable' && p.essential) pool = ['This expense is necessary, but your current funding plan does not cover it.'];
  const headline = pool[hash(`${l}|${p.price}|${p.method}|${p.date}|${p.count}`) % pool.length];
  let explanation = reasons.slice(0, 2).join(' ');
  if (!explanation) explanation = l === 'comfortable' ? 'Every obligation stays covered, your reserve stays intact, and the stress tests pass.' : '';
  if (provisional && l !== 'insufficient') explanation += ' This is a provisional monthly assessment: some payment dates are unknown, so daily liquidity is unverified.';
  return { headline, explanation: explanation.trim() };
}

// ───────────────────────── Reverse calculations ─────────────────────────
export type Requirement = 'feasible' | 'reserve' | 'stress' | 'comfortable';
export const REQUIREMENT_LABEL: Record<Requirement, string> = {
  feasible: 'Technically feasible',
  reserve: 'Protects your reserve',
  stress: 'Survives stress tests',
  comfortable: 'Comfortable',
};

function meets(r: SimResult, req: Requirement): boolean {
  if (r.level === 'insufficient') return false;
  const m = r.metrics;
  const feasible = m.minCashPurchase >= 0 && (m.minDailyPurchase ?? 0) >= 0 && r.level !== 'not_affordable';
  if (req === 'feasible') return feasible;
  if (req === 'reserve') return feasible && m.reserveShortfall === 0;
  if (req === 'stress') return feasible && m.reserveShortfall === 0 && !r.stress.some((x) => x.purchaseFails && !x.baselineFails);
  return r.level === 'comfortable' || (r.level === 'affordable' && r.provisional && (m.burden ?? 1) <= 0.15);
}

export function maxAffordable(state: FinanceState, base: PurchaseInput, today: ISODate, req: Requirement, opt: SimOptions = {}): { amount: Minor; reason: string } {
  const pic = opt.picture ?? analyse(state, today);
  const probe = (price: Minor) => simulate(state, { ...base, price, recurringCost: base.recurringCost }, today, { ...opt, picture: pic });
  const zero = probe(1);
  if (!meets(zero, req)) return { amount: 0, reason: zero.level === 'insufficient' ? zero.explanation : zero.reasons[0] ?? 'Your baseline already fails this requirement before any purchase.' };
  let lo = 1;
  let hi = Math.max(pic.liq.total, 100) * 4 + sum(pic.forecast.rows.map((r) => Math.max(0, r.net))) * 2;
  if (meets(probe(hi), req)) return { amount: hi, reason: 'Upper search bound reached.' };
  for (let i = 0; i < 26 && hi - lo > 100; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (meets(probe(mid), req)) lo = mid;
    else hi = mid;
  }
  return { amount: Math.floor(lo / 100) * 100, reason: '' };
}

export function earliestDate(state: FinanceState, base: PurchaseInput, today: ISODate, req: Requirement, opt: SimOptions = {}): { month: MonthKey | null; result: SimResult | null } {
  const pic = opt.picture ?? analyse(state, today);
  const cur = monthOf(today);
  const H = Math.max(state.settings.forecastHorizon, 12);
  for (let i = 0; i < H; i++) {
    const m = addMonths(cur, i);
    const date = i === 0 ? today : `${m}-01`;
    const r = simulate(state, { ...base, date, firstPaymentMonth: null }, today, { ...opt, picture: pic });
    if (meets(r, req)) return { month: m, result: r };
  }
  return { month: null, result: null };
}

export function savingsPlan(state: FinanceState, price: Minor, targetMonth: MonthKey, today: ISODate, pic?: Picture) {
  const p = pic ?? analyse(state, today);
  const cur = monthOf(today);
  const n = Math.max(1, monthDiff(cur, targetMonth));
  const fc = p.forecast;
  const atTarget = fc.rows.find((r) => r.month === targetMonth) ?? fc.rows[fc.rows.length - 1];
  const projectedHeadroom = Math.max(0, atTarget.aboveReserve);
  const gap = Math.max(0, price - projectedHeadroom);
  const avgSurplus = fc.rows.length > 1 ? Math.round(sum(fc.rows.slice(1).map((r) => r.net)) / (fc.rows.length - 1)) : 0;
  return {
    months: n,
    projectedHeadroom,
    gap,
    requiredMonthly: Math.ceil(gap / n),
    requiredMonthlyFull: Math.ceil(price / n),
    avgSurplus,
    surplusShare: avgSurplus > 0 ? Math.ceil(price / n) / avgSurplus : null,
  };
}

export interface Variant { label: string; input: PurchaseInput }
export function variants(p: PurchaseInput, today: ISODate): Variant[] {
  const cur = monthOf(today);
  const at = (i: number) => (i === 0 ? today : `${addMonths(cur, i)}-01`);
  const out: Variant[] = [
    { label: 'Buy now', input: { ...p, date: today, firstPaymentMonth: null } },
    { label: 'Next month', input: { ...p, date: at(1), firstPaymentMonth: null } },
    { label: 'In 3 months', input: { ...p, date: at(3), firstPaymentMonth: null } },
    { label: 'In 6 months', input: { ...p, date: at(6), firstPaymentMonth: null } },
  ];
  if (p.method !== 'cash_now' && p.method !== 'cash_later') out.push({ label: 'Pay upfront instead', input: { ...p, method: 'cash_later', downPayment: 0 } });
  if (p.method === 'card_installments' || p.method === 'loan') {
    for (const n of [3, 6, 12].filter((n) => n !== p.count)) out.push({ label: `${n} installments`, input: { ...p, count: n } });
  }
  out.push({ label: '10% cheaper', input: { ...p, price: Math.round(p.price * 0.9) } });
  out.push({ label: '25% cheaper', input: { ...p, price: Math.round(p.price * 0.75) } });
  return out;
}
