// Portfolio Demo dataset: entirely fictional, generated independently, relative to "today".
// Institution names are invented. It shares no code path with private storage.
import { addMonths, dayInMonth, firstOfMonth, lastOfMonth, monthOf, type ISODate } from './dates';
import { emptyState, uid } from './defaults';
import { annuityRows, makeAccount, makeCard, makeFund, makeGoal, makeIncome, makeLoan, makePlanned, makeRecurring } from './builders';
import { toMinor } from './money';
import * as A from './actions';
import { listObligations } from './obligations';
import { defaultPurchase } from './affordability';
import type { Asset, Budget, FinanceState, PurchaseSim } from './types';

const M = toMinor;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoState(today: ISODate): FinanceState {
  const r = rng(20261211);
  const between = (a: number, b: number) => Math.round((a + r() * (b - a)) * 100) / 100;
  let s = emptyState('demo');
  const cur = monthOf(today);
  const start = addMonths(cur, -11);
  const startDate = firstOfMonth(start);
  s.settings.productName = 'Onyx';
  s.settings.attribution = true;
  s.settings.fx = { rates: { TRY: 1, USD: 41.25, EUR: 47.8 }, rateDate: today, source: 'Demo assumption (fictional)', monthOverrides: {}, annualDriftPct: { USD: 12 } };
  s.settings.reserve = { method: 'months', fixedAmount: M(60000), months: 3 };
  s.settings.tone = 'direct';
  s.meta.seededAt = new Date().toISOString();

  s.accounts = [
    makeAccount({ id: 'd-current', name: 'Meridian Everyday', institution: 'Meridian Bank', type: 'current', openingBalance: M(22400), openingDate: startDate }),
    makeAccount({ id: 'd-savings', name: 'Meridian Saver', institution: 'Meridian Bank', type: 'savings', openingBalance: M(52000), openingDate: startDate }),
    makeAccount({ id: 'd-usd', name: 'Meridian USD', institution: 'Meridian Bank', type: 'fx', currency: 'USD', openingBalance: 60000, openingDate: startDate }),
    makeAccount({ id: 'd-cash', name: 'Cash wallet', institution: '—', type: 'cash', openingBalance: M(1500), openingDate: startDate }),
    makeAccount({ id: 'd-card', name: 'Harbor Platinum', institution: 'Harbor Card Co.', type: 'credit_card', openingBalance: -M(14320), openingDate: startDate, includeInLiquidity: false, card: makeCard({ limit: M(160000), statementDay: 1, dueDay: 10, apr: 52.8, minPaymentPct: 20, schedule: [] }) }),
    makeAccount({ id: 'd-broker', name: 'Atlas Brokerage', institution: 'Atlas Securities', type: 'brokerage', openingBalance: M(0), openingDate: startDate, includeInLiquidity: false }),
  ];
  s.settings.defaultAccountId = 'd-current';
  s.accounts[4].card!.schedule.push({ id: uid('row'), month: start, date: dayInMonth(start, 10), amount: M(14320), note: 'Statement' });

  s.incomeSources = [
    makeIncome({ id: 'd-salary', name: 'Northwind Studio salary', kind: 'employment', categoryId: 'inc-salary', amount: M(72000), frequency: 'monthly', days: [28], anchorDate: startDate, reliability: 'contracted', accountId: 'd-current', basis: 'net', taxConfirmed: true }),
    makeIncome({ id: 'd-freelance', name: 'Freelance illustration', kind: 'secondary', categoryId: 'inc-freelance', amount: 42000, currency: 'USD', frequency: 'monthly', days: [12], anchorDate: startDate, reliability: 'regular_variable', accountId: 'd-usd' }),
    makeIncome({ id: 'd-workshop', name: 'Weekend workshops', kind: 'secondary', categoryId: 'inc-side', amount: M(6000), frequency: 'monthly', days: [], anchorDate: startDate, reliability: 'uncertain', includeInBaseline: false, accountId: 'd-current', notes: 'Irregular; excluded from the baseline.' }),
  ];

  s.recurring = [
    makeRecurring({ id: 'd-rent', name: 'Rent', categoryId: 'rent', amount: M(28000), day: 3, startDate, mode: 'bill', confidence: 'confirmed', priority: 'mandatory', accountId: 'd-current', autopay: true }),
    makeRecurring({ id: 'd-power', name: 'Electricity', categoryId: 'electricity', amount: M(1350), day: 18, startDate, mode: 'bill', accountId: 'd-current' }),
    makeRecurring({ id: 'd-net', name: 'Fibre internet', categoryId: 'utilities-internet', amount: M(690), day: 12, startDate, mode: 'bill', confidence: 'confirmed', accountId: 'd-card' }),
    makeRecurring({ id: 'd-phone', name: 'Mobile plan', categoryId: 'phone', amount: M(540), day: 20, startDate, mode: 'bill', confidence: 'confirmed', accountId: 'd-card' }),
    makeRecurring({ id: 'd-health', name: 'Private health insurance', categoryId: 'ins-health', amount: M(1890), day: 5, startDate, mode: 'bill', confidence: 'confirmed', priority: 'mandatory', accountId: 'd-current', insurance: { provider: 'Aster Mutual', policyType: 'Health', coverage: 'Outpatient + inpatient, private network', deductible: M(2500), renewalDate: lastOfMonth(addMonths(cur, 4)) } }),
    makeRecurring({ id: 'd-stream', name: 'StreamBox', categoryId: 'streaming', amount: M(229.99), day: 14, startDate, mode: 'bill', essential: false, isSubscription: true, confidence: 'confirmed', priority: 'flexible', accountId: 'd-card' }),
    makeRecurring({ id: 'd-music', name: 'Tonal Music', categoryId: 'streaming', amount: M(99.99), day: 22, startDate, mode: 'bill', essential: false, isSubscription: true, confidence: 'confirmed', priority: 'flexible', accountId: 'd-card' }),
    makeRecurring({ id: 'd-gym', name: 'Gym membership', categoryId: 'memberships', amount: M(1450), day: 1, startDate, mode: 'bill', essential: false, isSubscription: true, confidence: 'confirmed', priority: 'flexible', accountId: 'd-card' }),
    makeRecurring({ id: 'd-design', name: 'Design software', categoryId: 'sub-software', amount: 2299, currency: 'USD', day: 7, startDate, mode: 'bill', essential: false, isSubscription: true, confidence: 'confirmed', priority: 'important', accountId: 'd-card' }),
    makeRecurring({ id: 'd-groc', name: 'Groceries', categoryId: 'groceries', amount: M(9500), startDate, mode: 'allowance', forecastMethod: 'avg3' }),
    makeRecurring({ id: 'd-eat', name: 'Restaurants & takeaway', categoryId: 'restaurants', amount: M(3800), startDate, mode: 'allowance', essential: false, priority: 'flexible' }),
    makeRecurring({ id: 'd-fuel', name: 'Fuel', categoryId: 'fuel', amount: M(3200), startDate, mode: 'allowance' }),
    makeRecurring({ id: 'd-misc', name: 'Everything else', categoryId: 'misc', amount: M(2500), startDate, mode: 'allowance', essential: false, priority: 'flexible' }),
    makeRecurring({ id: 'd-carins', name: 'Vehicle insurance', categoryId: 'ins-vehicle', amount: M(16800), frequency: 'annual', day: 15, startDate: dayInMonth(addMonths(cur, 2), 15), mode: 'bill', confidence: 'estimated', priority: 'mandatory', accountId: 'd-current', insurance: { provider: 'Keel Insurance', policyType: 'Comprehensive vehicle', coverage: 'Full kasko', deductible: M(5000), renewalDate: dayInMonth(addMonths(cur, 2), 15) } }),
  ];

  // Car loan with known principal and rate (so net worth is complete in the demo)
  const loanStart = addMonths(start, -2);
  const carRows = annuityRows(M(420000), 36, 36, loanStart);
  s.loans = [makeLoan({ id: 'd-car', name: 'Vehicle loan', lender: 'Northwind Credit', type: 'vehicle', originalPrincipal: M(420000), outstandingPrincipal: null, rate: 36, rateType: 'fixed', termInstallments: 36, paidBefore: 0, paymentDay: 6, startDate: firstOfMonth(loanStart), accountId: 'd-current', schedule: carRows, collateral: 'Vehicle', earlyRepaymentFeePct: 2 })];
  // rows before history start count as already paid (state recorded externally)
  for (const row of carRows.filter((x) => x.month < start)) {
    const key = `loan:d-car:${row.id}`;
    s.obligationStates[key] = { key, payments: [{ id: uid('pay'), amount: row.amount, date: dayInMonth(row.month, 6), accountId: null, txId: null, external: true, note: 'Paid before tracking' }] };
  }
  const principalLeftAt = (m: string) => carRows.filter((x) => x.month >= m).reduce((a, b) => a + (b.principal ?? 0), 0);
  s.loans[0].outstandingPrincipal = principalLeftAt(start);
  s.loans[0].outstandingAsOf = startDate;

  s.funds = [
    makeFund({ id: 'd-f-em', name: 'Emergency reserve', type: 'emergency', target: M(150000), priority: 'high', monthlyContribution: M(5000), accountId: 'd-savings', moves: [{ id: uid('mv'), date: startDate, amount: M(60000), note: 'Opening allocation' }] }),
    makeFund({ id: 'd-f-trip', name: 'Lisbon trip', type: 'travel', target: M(45000), targetDate: lastOfMonth(addMonths(cur, 7)), priority: 'medium', monthlyContribution: M(3000), accountId: 'd-savings', moves: [{ id: uid('mv'), date: startDate, amount: M(12000) }] }),
    makeFund({ id: 'd-f-tax', name: 'Tax reserve', type: 'tax', target: M(20000), priority: 'high', monthlyContribution: M(1500), accountId: 'd-savings', moves: [{ id: uid('mv'), date: startDate, amount: M(6000) }] }),
  ];
  s.goals = [
    makeGoal({ name: 'Six-month emergency fund', category: 'emergency', target: M(150000), fundId: 'd-f-em', monthlyContribution: M(5000), priority: 'high', targetDate: lastOfMonth(addMonths(cur, 18)) }),
    makeGoal({ name: 'Lisbon trip', category: 'travel', target: M(45000), fundId: 'd-f-trip', monthlyContribution: M(3000), priority: 'medium', targetDate: lastOfMonth(addMonths(cur, 7)) }),
    makeGoal({ name: 'Vehicle loan paid off', category: 'debt_free', target: M(420000), manualCurrent: M(420000) - principalLeftAt(cur), priority: 'medium', targetDate: lastOfMonth(carRows[carRows.length - 1].month) }),
  ];
  const asset = (p: Partial<Asset> & { name: string; value: number }): Asset => ({ id: uid('ast'), type: 'other', currency: 'TRY', quantity: null, costBasis: null, acquiredDate: null, valuationDate: today, valuationSource: 'Manual (demo)', accountId: null, liquidity: 'minor_delay', valuations: [], realizedGain: 0, income: [], status: 'held', createdAt: '', updatedAt: '', ...p });
  const hist = (from: number, to: number) => Array.from({ length: 12 }, (_, i) => ({ date: lastOfMonth(addMonths(start, i)), value: Math.round(from + ((to - from) * i) / 11 + (r() - 0.5) * from * 0.04), source: 'Manual (demo)' }));
  s.assets = [
    asset({ name: 'Global equity ETF', type: 'etf', quantity: 310, costBasis: M(118000), value: M(141600), accountId: 'd-broker', acquiredDate: startDate, liquidity: 'minor_delay', valuations: hist(M(112000), M(141600)), income: [{ id: uid('i'), date: dayInMonth(addMonths(cur, -3), 20), amount: M(1240), kind: 'dividend' }] }),
    asset({ name: 'Gold savings', type: 'gold', quantity: 22, costBasis: M(61000), value: M(86900), liquidity: 'minor_delay', valuations: hist(M(64000), M(86900)) }),
    asset({ name: 'Hatchback (2022)', type: 'vehicle', costBasis: M(640000), value: M(585000), liquidity: 'illiquid', valuationSource: 'Dealer estimate (demo)', valuations: hist(M(620000), M(585000)) }),
  ];
  s.budgets = [
    { id: uid('bud'), name: 'Food', target: 'category', categoryId: 'food', period: 'monthly', amount: M(13000), rollover: false, overrides: {}, startMonth: start, createdAt: '', updatedAt: '' },
    { id: uid('bud'), name: 'Transportation', target: 'category', categoryId: 'transport', period: 'monthly', amount: M(3500), rollover: true, overrides: {}, startMonth: start, createdAt: '', updatedAt: '' },
    { id: uid('bud'), name: 'Discretionary', target: 'discretionary', categoryId: null, period: 'monthly', amount: M(12000), rollover: false, overrides: {}, startMonth: start, createdAt: '', updatedAt: '' },
    { id: uid('bud'), name: 'Technology', target: 'category', categoryId: 'technology', period: 'annual', amount: M(40000), rollover: false, overrides: {}, startMonth: start, createdAt: '', updatedAt: '' },
  ] as Budget[];
  s.planned = [
    makePlanned({ name: 'Dentist — crown', categoryId: 'dental', month: addMonths(cur, 2), amount: M(14500), priority: 'important', confidence: 'quoted', accountId: 'd-current' }),
    makePlanned({ name: 'Annual tax filing (accountant)', categoryId: 'tax-accountant', month: addMonths(cur, 3), amount: M(4500), kind: 'tax', priority: 'mandatory', confidence: 'estimated' }),
    makePlanned({ name: 'Winter tyres', categoryId: 'vehicle-maintenance', month: addMonths(cur, 1), amount: M(11200), priority: 'flexible', essential: true, financing: { method: 'installments', count: 3, firstMonth: addMonths(cur, 1), fee: 0, viaCardId: 'd-card' } }),
  ];
  s.rates = [{ id: uid('fx'), date: today, currency: 'USD', rate: 41.25, source: 'Demo' }, { id: uid('fx'), date: today, currency: 'EUR', rate: 47.8, source: 'Demo' }];
  s.openQuestions = [{ id: uid('q'), label: 'Confirm vehicle insurance renewal premium', area: 'Insurance', resolved: false, resolvedAt: null }];

  // Original forecast, taken as of history start, for forecast-vs-actual
  s = A.takeForecastSnapshot(s, startDate, 'Original forecast', 'initial');

  // ── History ──
  const laptop = { month: addMonths(start, 6), amount: M(42000), n: 6 };
  for (let i = 0; i < 12; i++) {
    const m = addMonths(start, i);
    const isCur = m === cur;
    const lastDay = isCur ? today : lastOfMonth(m);
    const day = (d: number) => dayInMonth(m, d);
    const ok = (d: ISODate) => d < lastDay || (!isCur && d <= lastDay);
    const obl = listObligations(s, { from: m, to: m, today: lastDay });
    const pay = (key: string, d: number, acc: string | null = null) => {
      for (const o of obl.filter((x) => x.key === key || x.key.startsWith(key))) {
        if (o.status === 'paid' || !ok(day(d))) continue;
        const account = acc ?? (o.sourceType === 'bill' ? s.recurring.find((x) => x.id === o.sourceId)?.accountId ?? 'd-current' : 'd-current');
        s = A.payObligation(s, o, { amount: o.remaining, date: day(d), accountId: account, external: false });
      }
    };
    // income
    if (ok(day(28))) s = A.receiveIncome(s, s.incomeSources[0], m, { amount: M(72000), date: day(28), accountId: 'd-current' });
    if (ok(day(12))) s = A.receiveIncome(s, s.incomeSources[1], m, { amount: Math.round(42000 * between(0.7, 1.25)), date: day(12), accountId: 'd-usd', fxRate: 38 + i * 0.3 });
    if (r() > 0.45 && ok(day(24))) s = A.saveTransaction(s, { date: day(24), kind: 'income', amount: M(between(3500, 7000)), accountId: 'd-current', categoryId: 'inc-side', incomeSourceId: 'd-workshop', description: 'Weekend workshop' });
    // bills & debt
    pay(`bill:d-rent:${m}`, 3); pay(`bill:d-health:${m}`, 5); pay(`bill:d-power:${m}`, 18); pay(`bill:d-net:${m}`, 12); pay(`bill:d-phone:${m}`, 20);
    pay(`bill:d-stream:${m}`, 14); pay(`bill:d-music:${m}`, 22); pay(`bill:d-gym:${m}`, 1); pay(`bill:d-design:${m}`, 7);
    pay('loan:d-car', 6);
    pay('card:d-card', 10);
    // living spending
    const groceries = Math.round(between(5, 9));
    for (let g = 0; g < groceries; g++) {
      const d = day(1 + Math.floor(r() * 27));
      if (!ok(d)) continue;
      const onCard = r() > 0.4;
      s = A.saveTransaction(s, { date: d, kind: 'expense', amount: M(between(650, 2100)), accountId: onCard ? 'd-card' : 'd-current', categoryId: 'groceries', description: ['Greenleaf Market', 'Corner Grocer', 'Fresh Hall'][Math.floor(r() * 3)] });
    }
    for (let g = 0; g < Math.round(between(3, 7)); g++) {
      const d = day(1 + Math.floor(r() * 27));
      if (ok(d)) s = A.saveTransaction(s, { date: d, kind: 'expense', amount: M(between(280, 1150)), accountId: 'd-card', categoryId: r() > 0.5 ? 'restaurants' : 'takeaway', description: ['Olive & Ash', 'Night Noodle', 'Harbour Café', 'Pide House'][Math.floor(r() * 4)] });
    }
    for (let g = 0; g < 2; g++) {
      const d = day(5 + g * 12);
      if (ok(d)) s = A.saveTransaction(s, { date: d, kind: 'expense', amount: M(between(1250, 1900)), accountId: 'd-card', categoryId: 'fuel', description: 'Fuel station' });
    }
    if (ok(day(16))) s = A.saveTransaction(s, { date: day(16), kind: 'expense', amount: M(between(300, 2600)), accountId: 'd-cash', categoryId: ['clothes', 'household-items', 'books', 'hobbies', 'gifts'][Math.floor(r() * 5)], description: 'Miscellaneous purchase' });
    if (ok(day(15)) && r() > 0.3) s = A.saveTransaction(s, { date: day(15), kind: 'transfer', amount: M(2000), accountId: 'd-current', toAccountId: 'd-cash', description: 'ATM withdrawal' });
    if (ok(day(29))) s = A.saveTransaction(s, { date: day(29), kind: 'transfer', amount: M(6000), accountId: 'd-current', toAccountId: 'd-savings', description: 'Monthly savings transfer' });
    if (ok(day(25)) && i % 2 === 0) s = A.saveTransaction(s, { date: day(25), kind: 'investment_buy', amount: M(4000), accountId: 'd-current', assetId: s.assets[0].id, description: 'ETF purchase' });
    if (i === 4 && ok(day(9))) {
      const t = { date: day(9), kind: 'expense' as const, amount: M(3400), accountId: 'd-card', categoryId: 'shoes', description: 'Trail shoes' };
      s = A.saveTransaction(s, { ...t, id: 'd-shoes' });
      if (ok(day(19))) s = A.saveTransaction(s, { date: day(19), kind: 'refund', amount: M(3400), accountId: 'd-card', categoryId: 'shoes', refundOf: 'd-shoes', description: 'Trail shoes — returned' });
    }
    if (m === laptop.month && ok(day(8))) s = A.addInstallmentPurchase(s, { name: 'Laptop', price: laptop.amount, purchaseDate: day(8), downPayment: 0, count: laptop.n, fees: 0, firstMonth: addMonths(m, 1), cardId: 'd-card', lender: '', categoryId: 'electronics', accountId: null });
    if (i === 9 && ok(day(21))) s = A.saveTransaction(s, { date: day(21), kind: 'expense', amount: M(6800), accountId: 'd-current', categoryId: 'pet-vet', description: 'Vet — emergency visit', essential: true });
    if (i % 4 === 1) {
      const g = s.funds.find((f) => f.id === 'd-f-trip')!;
      if (ok(day(28))) s = A.moveFund(s, g.id, M(3000) * 4, day(28), 'Quarterly allocation');
    }
    if (ok(day(28))) {
      s = A.moveFund(s, 'd-f-em', M(5000), day(28), 'Monthly allocation');
      s = A.moveFund(s, 'd-f-tax', M(1500), day(28), 'Monthly allocation');
    }
    // card statement for this month's spending, due next month (only once the month is over)
    if (!isCur) {
      const spent = s.transactions.filter((t) => t.accountId === 'd-card' && monthOf(t.date) === m).reduce((a, t) => a + (t.kind === 'expense' ? t.accountAmount : t.kind === 'refund' ? -t.accountAmount : 0), 0);
      const plan = s.transactions.find((t) => t.description.startsWith('Laptop ('));
      const planPart = plan && monthOf(plan.date) === m ? plan.accountAmount : 0;
      const c = s.accounts.find((a) => a.id === 'd-card')!;
      c.card!.schedule.push({ id: uid('row'), month: addMonths(m, 1), date: dayInMonth(addMonths(m, 1), 10), amount: spent - planPart, note: 'Statement' });
      s = A.takeNetWorthSnapshot(s, lastOfMonth(m));
      const ln = s.loans[0];
      s = A.upsert(s, 'loans', { ...ln, outstandingPrincipal: principalLeftAt(addMonths(m, 1)), outstandingAsOf: lastOfMonth(m) });
    }
  }
  // Close the two most recent complete months
  for (const k of [2, 1]) {
    const m = addMonths(cur, -k);
    s = A.closeMonth(s, m, {}, 'Demo close', today);
  }
  const sim = (name: string, input: Partial<PurchaseSim['input']>, status: PurchaseSim['status']): PurchaseSim => ({ id: uid('sim'), input: { ...defaultPurchase(today), name, ...input }, status, result: null, confirmed: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  s.simulations = [
    sim('Noise-cancelling headphones', { price: M(11500), method: 'cash_now', accountId: 'd-current', categoryId: 'electronics', urgency: 'low' }, 'considering'),
    sim('Road bike', { price: M(68000), method: 'card_installments', count: 9, cardId: 'd-card', categoryId: 'hobbies', urgency: 'low' }, 'simulated'),
    sim('Home office desk', { price: M(23500), method: 'cash_later', date: dayInMonth(addMonths(cur, 2), 1), accountId: 'd-current', categoryId: 'furnishing', urgency: 'medium' }, 'planned'),
  ];
  s.audit = s.audit.slice(-200);
  return s;
}
