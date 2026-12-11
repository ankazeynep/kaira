// Generic acceptance tests on synthetic fixtures (no personal data).
import { emptyState } from '../src/domain/defaults';
import { makeAccount, makeCard, makeIncome, makeLoan, makeRecurring, equalRows } from '../src/domain/builders';
import { toMinor, parseAmount, splitInstallments, sum, convertMinor } from '../src/domain/money';
import { balances } from '../src/domain/ledger';
import { listObligations } from '../src/domain/obligations';
import { runForecast } from '../src/domain/forecast';
import { analyse } from '../src/domain/picture';
import * as A from '../src/domain/actions';
import { simulate, defaultPurchase, maxAffordable, variants } from '../src/domain/affordability';
import { stateToDocs, docsToState } from '../src/store/serialize';
import { expand } from '../src/domain/schedule';
import { dupKey, spendingByCategory } from '../src/domain/ledger';
import type { FinanceState } from '../src/domain/types';

const M = toMinor;
const TODAY = '2030-03-10';

function fixture(): FinanceState {
  const s = emptyState('demo');
  s.settings.fx.rates = { TRY: 1, USD: 40 };
  s.settings.fx.rateDate = '2030-03-01';
  s.settings.reserve.fixedAmount = M(20000);
  s.accounts = [
    makeAccount({ id: 'bank', name: 'Bank', type: 'current', openingBalance: M(50000), openingDate: '2030-01-01' }),
    makeAccount({ id: 'sav', name: 'Savings', type: 'savings', openingBalance: M(10000), openingDate: '2030-01-01' }),
    makeAccount({ id: 'card', name: 'Card', type: 'credit_card', openingBalance: 0, openingDate: '2030-01-01', includeInLiquidity: false, card: makeCard({ limit: M(60000), schedule: [] }) }),
  ];
  s.incomeSources = [makeIncome({ id: 'sal', name: 'Salary', kind: 'employment', amount: 100000, currency: 'USD', frequency: 'twice_monthly', days: [15, 30], anchorDate: '2030-01-01', reliability: 'contracted', accountId: 'bank' })];
  s.recurring = [
    makeRecurring({ id: 'phone', name: 'Phone', categoryId: 'phone', amount: M(500), day: 5, startDate: '2030-01-01', mode: 'bill' }),
    makeRecurring({ id: 'food', name: 'Food', categoryId: 'food', amount: M(8000), startDate: '2030-01-01', mode: 'allowance' }),
  ];
  s.loans = [makeLoan({ id: 'loan', name: 'Loan', lender: 'L', schedule: equalRows('2030-03', 3, M(2000)), accountId: 'bank' })];
  return s;
}

describe('money & currency', () => {
  it('parses Turkish and international notation', () => {
    expect(parseAmount('9.837,89').value).toBe(9837.89);
    expect(parseAmount('9837.89').value).toBe(9837.89);
    expect(parseAmount('9,837.89').value).toBe(9837.89);
    expect(parseAmount('₺1.234.567,5').value).toBe(1234567.5);
    const amb = parseAmount('1.234');
    expect(amb.ambiguous).toBe(true);
    expect(amb.value).toBe(1234);
    expect(parseAmount('1.234', false).value).toBe(1.234);
  });
  it('installments reconcile exactly', () => {
    const parts = splitInstallments(1000001, 3);
    expect(sum(parts)).toBe(1000001);
    expect(parts[2]).toBe(333335);
  });
  it('USD converts using the stored rate', () => {
    expect(convertMinor(135000, 'USD', 'TRY', 51.2066666667)).toBe(6912900);
    expect(convertMinor(2400, 'USD', 'TRY', 51.2066666667)).toBe(122896);
  });
  it('historical rates stay unchanged when the current rate changes', () => {
    let s = fixture();
    s = A.saveTransaction(s, { date: '2030-02-01', kind: 'income', amount: 100000, currency: 'USD', accountId: 'bank', description: 'Old pay' });
    const before = s.transactions[0].primaryAmount;
    s = { ...s, settings: { ...s.settings, fx: { ...s.settings.fx, rates: { TRY: 1, USD: 55 } } } };
    expect(s.transactions[0].primaryAmount).toBe(before);
    expect(before).toBe(M(40000));
  });
});

describe('ledger rules', () => {
  it('salary and cash expense update balance', () => {
    let s = fixture();
    s = A.saveTransaction(s, { date: '2030-03-01', kind: 'income', amount: M(1000), accountId: 'bank', description: 'pay' });
    s = A.saveTransaction(s, { date: '2030-03-02', kind: 'expense', amount: M(300), accountId: 'bank', categoryId: 'groceries', description: 'shop' });
    expect(balances(s).get('bank')!.balance).toBe(M(50700));
  });
  it('transfers do not change aggregate net worth', () => {
    let s = fixture();
    const nw0 = analyse(s, TODAY).assetsTotal;
    s = A.saveTransaction(s, { date: '2030-03-02', kind: 'transfer', amount: M(5000), accountId: 'bank', toAccountId: 'sav', description: 'move' });
    expect(analyse(s, TODAY).assetsTotal).toBe(nw0);
    expect(spendingByCategory(s, '2030-03-01', '2030-03-31').size).toBe(0);
  });
  it('card purchase: no cash deduction, category spending recognised; repayment not double counted', () => {
    let s = fixture();
    s = A.saveTransaction(s, { date: '2030-03-02', kind: 'expense', amount: M(1200), accountId: 'card', categoryId: 'electronics', description: 'gadget' });
    expect(balances(s).get('bank')!.balance).toBe(M(50000));
    expect(balances(s).get('card')!.balance).toBe(-M(1200));
    s = A.saveTransaction(s, { date: '2030-03-05', kind: 'transfer', amount: M(1200), accountId: 'bank', toAccountId: 'card', description: 'pay card' });
    expect(balances(s).get('card')!.balance).toBe(0);
    const spend = spendingByCategory(s, '2030-03-01', '2030-03-31');
    expect(spend.get('technology')).toBe(M(1200));
    expect([...spend.values()].reduce((a, b) => a + b, 0)).toBe(M(1200));
  });
  it('refund reduces spending, not income', () => {
    let s = fixture();
    s = A.saveTransaction(s, { id: 't1', date: '2030-03-02', kind: 'expense', amount: M(1000), accountId: 'bank', categoryId: 'clothes', description: 'coat' });
    s = A.saveTransaction(s, { date: '2030-03-04', kind: 'refund', amount: M(400), accountId: 'bank', categoryId: 'clothes', refundOf: 't1', description: 'coat refund' });
    expect(spendingByCategory(s, '2030-03-01', '2030-03-31').get('clothing')).toBe(M(600));
    expect(analyse(s, TODAY).liq.total).toBe(M(59400));
  });
  it('reconciliation records an explained adjustment without repeating history', () => {
    let s = fixture();
    s = A.reconcile(s, 'bank', M(49000), '2030-03-09', 'unrecorded fees', true);
    expect(balances(s).get('bank')!.balance).toBe(M(49000));
    s = A.reconcile(s, 'bank', M(49000), '2030-03-10', '', true);
    expect(s.transactions.filter((t) => t.kind === 'adjustment').length).toBe(1);
  });
});

describe('obligations', () => {
  it('paying one period leaves the next unpaid', () => {
    let s = fixture();
    const obl = listObligations(s, { from: '2030-03', to: '2030-04', today: TODAY });
    const mar = obl.find((o) => o.key === 'bill:phone:2030-03')!;
    s = A.payObligation(s, mar, { amount: mar.amount, date: '2030-03-05', accountId: 'bank', external: false });
    const after = listObligations(s, { from: '2030-03', to: '2030-04', today: TODAY });
    expect(after.find((o) => o.key === 'bill:phone:2030-03')!.status).toBe('paid');
    expect(after.find((o) => o.key === 'bill:phone:2030-04')!.status).toBe('upcoming');
  });
  it('partial payments keep the remainder; unpaid past items become overdue, never auto-paid', () => {
    let s = fixture();
    const o = listObligations(s, { from: '2030-03', to: '2030-03', today: TODAY }).find((x) => x.sourceId === 'loan')!;
    s = A.payObligation(s, o, { amount: M(500), date: '2030-03-05', accountId: 'bank', external: false });
    const o2 = listObligations(s, { from: '2030-03', to: '2030-03', today: TODAY }).find((x) => x.key === o.key)!;
    expect(o2.status).toBe('partial');
    expect(o2.remaining).toBe(M(1500));
    const later = listObligations(s, { from: '2030-05', to: '2030-05', today: '2030-05-02' });
    expect(later.find((x) => x.key === o.key)!.status).toBe('overdue');
  });
  it('external (already reconciled) payments do not deduct twice', () => {
    let s = fixture();
    const o = listObligations(s, { from: '2030-03', to: '2030-03', today: TODAY }).find((x) => x.sourceId === 'loan')!;
    s = A.payObligation(s, o, { amount: o.amount, date: '2030-03-05', accountId: 'bank', external: true });
    expect(balances(s).get('bank')!.balance).toBe(M(50000));
    expect(listObligations(s, { from: '2030-03', to: '2030-03', today: TODAY }).find((x) => x.key === o.key)!.status).toBe('paid');
  });
  it('completing a loan removes future obligations, keeps history, undo restores', () => {
    let s = fixture();
    for (const o of listObligations(s, { from: '2030-03', to: '2030-06', today: TODAY }).filter((x) => x.sourceId === 'loan')) s = A.payObligation(s, o, { amount: o.amount, date: '2030-03-09', accountId: 'bank', external: false });
    expect(s.loans[0].status).toBe('completed');
    expect(s.loans[0].outstandingPrincipal).toBeNull();
    expect(analyse(s, TODAY).loanScheduledTotal).toBe(0);
    expect(s.transactions.filter((t) => t.loanId === 'loan').length).toBe(3);
    const key = Object.keys(s.obligationStates)[0];
    s = A.undoPayment(s, key, s.obligationStates[key].payments[0].id);
    expect(s.loans[0].status).toBe('active');
  });
  it('net worth is incomplete when loan principal is unknown', () => {
    const p = analyse(fixture(), TODAY);
    expect(p.netWorthComplete).toBe(false);
    expect(p.netWorth).toBeNull();
  });
});

describe('forecast', () => {
  it('twice-monthly ≠ biweekly and clamps to month end', () => {
    expect(expand('twice_monthly', '2030-01-01', null, [15, 30], '2030-02', '2030-02').map((o) => o.date)).toEqual(['2030-02-15', '2030-02-28']);
    expect(expand('biweekly', '2030-01-02', null, [], '2030-01', '2030-12').length).toBe(26);
    expect(expand('twice_monthly', '2030-01-01', null, [15, 30], '2030-01', '2030-12').length).toBe(24);
  });
  it('opening = previous closing; negatives are not clamped', () => {
    const s = fixture();
    s.recurring.push(makeRecurring({ name: 'Huge', categoryId: 'misc', amount: M(200000), mode: 'allowance', startDate: '2030-04-01' }));
    const f = runForecast(s, { today: TODAY, months: 6 });
    for (let i = 1; i < f.rows.length; i++) expect(f.rows[i].opening).toBe(f.rows[i - 1].closing);
    expect(f.firstNegativeMonth).not.toBeNull();
    expect(Math.min(...f.rows.map((r) => r.closing))).toBeLessThan(0);
  });
  it('a delayed salary can create a daily shortfall with positive monthly totals', () => {
    const s = fixture();
    s.accounts[0].openingBalance = M(3000);
    s.loans[0].schedule = equalRows('2030-03', 1, M(30000), undefined, 20);
    const f = runForecast(s, { today: TODAY, months: 3, events: [{ id: 'd', type: 'income_delay', label: 'delay', start: '2030-03', end: null, amount: null, pct: null, days: 20, count: 1, targetId: 'employment', enabled: true }] });
    for (const r of f.rows) expect(r.closing).toBeGreaterThan(0);
    expect(f.minDaily!.balance).toBeLessThan(0);
  });
  it('received income is not forecast again', () => {
    let s = fixture();
    const before = runForecast(s, { today: TODAY, months: 1 }).rows[0].inflows;
    s = A.receiveIncome(s, s.incomeSources[0], '2030-03#15', { amount: 100000, date: '2030-03-10', accountId: 'bank' });
    expect(runForecast(s, { today: TODAY, months: 1 }).rows[0].inflows).toBe(before - M(40000));
  });
});

describe('affordability', () => {
  it('simulation does not modify records', () => {
    const s = fixture();
    const snapshot = JSON.stringify(s);
    simulate(s, { ...defaultPurchase(TODAY), name: 'TV', price: M(5000) }, TODAY);
    expect(JSON.stringify(s)).toBe(snapshot);
  });
  it('small purchase is comfortable; huge purchase is not affordable', () => {
    const s = fixture();
    s.loans = [];
    const small = simulate(s, { ...defaultPurchase(TODAY), name: 'Book', price: M(300), accountId: 'bank' }, TODAY);
    expect(['comfortable', 'affordable']).toContain(small.level);
    const big = simulate(s, { ...defaultPurchase(TODAY), name: 'Car', price: M(500000), accountId: 'bank' }, TODAY);
    expect(big.level).toBe('not_affordable');
  });
  it('reserve deterioration produces caution', () => {
    const s = fixture();
    s.loans = [];
    const r = simulate(s, { ...defaultPurchase(TODAY), name: 'Sofa', price: M(120000), method: 'cash_later', date: '2030-03-31', accountId: 'bank' }, TODAY);
    expect(r.metrics.minCashPurchase).toBeGreaterThan(0);
    expect(['stretch', 'high_risk']).toContain(r.level);
  });
  it('missing financing terms yields insufficient data', () => {
    const r = simulate(fixture(), { ...defaultPurchase(TODAY), name: 'Bike', price: M(9000), method: 'loan', rate: null, accountId: 'bank' }, TODAY);
    expect(r.level).toBe('insufficient');
  });
  it('horizon covers the full repayment plus three months', () => {
    const r = simulate(fixture(), { ...defaultPurchase(TODAY), name: 'Laptop', price: M(24000), method: 'card_installments', count: 18, cardId: 'card' }, TODAY);
    expect(r.horizon).toBeGreaterThanOrEqual(18 + 1 + 3);
    expect(sum(r.plan.flows.map((f) => -f.amount))).toBe(M(24000));
  });
  it('confirming creates commitments exactly once', () => {
    let s = fixture();
    s = A.upsert(s, 'simulations', { id: 'sim1', input: { ...defaultPurchase(TODAY), name: 'Phone', price: M(9000), method: 'card_installments', count: 3, cardId: 'card' }, status: 'simulated', result: null, confirmed: null, createdAt: '', updatedAt: '' });
    s = A.confirmPurchase(s, 'sim1', TODAY);
    const rows = s.accounts.find((a) => a.id === 'card')!.card!.schedule;
    expect(rows.length).toBe(3);
    expect(sum(rows.map((r) => r.amount))).toBe(M(9000));
    expect(() => A.confirmPurchase(s, 'sim1', TODAY)).toThrow();
  });
  it('maximum purchase respects constraints and ordering', () => {
    const s = fixture();
    s.loans = [];
    const base = { ...defaultPurchase(TODAY), name: 'X', price: 0, accountId: 'bank' };
    const feasible = maxAffordable(s, base, TODAY, 'feasible').amount;
    const reserve = maxAffordable(s, base, TODAY, 'reserve').amount;
    expect(feasible).toBeGreaterThan(0);
    expect(reserve).toBeLessThanOrEqual(feasible);
    const r = simulate(s, { ...base, price: reserve }, TODAY);
    expect(r.metrics.reserveShortfall).toBe(0);
  });
  it('timing alternatives share identical assumptions', () => {
    const v = variants({ ...defaultPurchase(TODAY), price: M(1000), method: 'cash_now' }, TODAY);
    expect(v.every((x) => x.input.price === M(1000) || x.label.includes('cheaper'))).toBe(true);
  });
});

describe('persistence & portability', () => {
  it('documents round-trip the full state', () => {
    let s = fixture();
    s = A.saveTransaction(s, { date: '2030-03-02', kind: 'expense', amount: M(300), accountId: 'bank', categoryId: 'groceries', description: 'shop' });
    const back = docsToState(JSON.parse(JSON.stringify(stateToDocs(s))))!;
    expect(back.transactions).toEqual(s.transactions);
    expect(back.settings).toEqual(s.settings);
    expect(back.loans).toEqual(s.loans);
  });
  it('duplicate key detects repeated imports', () => {
    const a = { date: '2030-03-02', amount: 1000, accountId: 'bank', description: 'Migros A.Ş.' };
    expect(dupKey(a)).toBe(dupKey({ ...a, description: 'MIGROS A.S.' }));
  });
  it('closing a month preserves records and later forecast changes do not alter it', () => {
    let s = fixture();
    s = A.saveTransaction(s, { date: '2030-02-10', kind: 'expense', amount: M(700), accountId: 'bank', categoryId: 'groceries', description: 'Feb shop' });
    s = A.closeMonth(s, '2030-02', { bank: M(49300) }, '', TODAY);
    const closed = JSON.stringify(s.monthCloses[0]);
    s = A.upsert(s, 'recurring', { ...s.recurring[1], amount: M(99999) });
    expect(JSON.stringify(s.monthCloses[0])).toBe(closed);
    expect(() => A.closeMonth(s, '2030-02', {}, '', TODAY)).toThrow();
    s = A.reopenMonth(s, '2030-02', 'fix category');
    expect(s.monthCloses[0].corrections.length).toBe(1);
  });
});
