// Pure state transitions for every financial workflow. Each returns a new FinanceState.
import { addMonths, monthOf, type ISODate, type MonthKey } from './dates';
import { convertMinor, splitInstallments } from './money';
import { nowIso, uid } from './defaults';
import { annuityRows, makeLoan, makePlanned, makeTx } from './builders';
import { balances, fxRate, toPrimary } from './ledger';
import type { Obligation } from './obligations';
import { planPurchase } from './affordability';
import { runForecast } from './forecast';
import { analyse } from './picture';
import { health, monthReport } from './analytics';
import type { Account, FinanceState, ID, IncomeSource, Minor, MonthClose, PurchaseSim, ScheduleRow, Statement, Transaction } from './types';

export type Kind =
  | 'accounts' | 'transactions' | 'categories' | 'incomeSources' | 'recurring' | 'planned' | 'loans' | 'statements' | 'funds'
  | 'goals' | 'assets' | 'budgets' | 'scenarios' | 'simulations' | 'monthCloses' | 'rates' | 'openQuestions' | 'forecastSnapshots' | 'netWorthSnapshots';

export class ActionError extends Error {}

export function audit(s: FinanceState, action: string, entity: string, entityId: string, summary: string): FinanceState {
  const rec = { id: uid('au'), ts: nowIso(), action, entity, entityId, summary };
  return { ...s, audit: [...s.audit.slice(-2000), rec] };
}

export function upsert<K extends Kind>(s: FinanceState, kind: K, item: FinanceState[K][number]): FinanceState {
  const list = s[kind] as any[];
  const it = { ...(item as any), updatedAt: nowIso() };
  const i = list.findIndex((x) => x.id === it.id);
  const next = i >= 0 ? list.map((x, j) => (j === i ? it : x)) : [...list, { createdAt: nowIso(), ...it }];
  return { ...s, [kind]: next };
}

export function remove<K extends Kind>(s: FinanceState, kind: K, id: ID): FinanceState {
  return { ...s, [kind]: (s[kind] as any[]).filter((x) => x.id !== id) };
}

// ───────────────────────── Transactions ─────────────────────────
export interface TxDraft extends Partial<Transaction> {
  date: ISODate;
  kind: Transaction['kind'];
  amount: Minor;
  accountId: ID;
  description: string;
}

/** Fill currency conversions using the transaction-specific or current rate; validate relationships. */
export function normalizeTx(s: FinanceState, d: TxDraft): Transaction {
  const acc = s.accounts.find((a) => a.id === d.accountId);
  if (!acc) throw new ActionError('Choose an account');
  if (!d.date) throw new ActionError('Enter a date');
  if (!Number.isFinite(d.amount) || (d.kind !== 'adjustment' && d.amount <= 0)) throw new ActionError('Amount must be greater than zero');
  if (d.kind === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId)) throw new ActionError('Choose a different destination account');
  const cur = d.currency ?? acc.currency;
  const rate = d.fxRate && cur !== s.settings.primaryCurrency ? d.fxRate : fxRate(s.settings, cur);
  if (!Number.isFinite(rate)) throw new ActionError(`No exchange rate for ${cur}. Add one in Settings → Currencies.`);
  const primaryAmount = Math.abs(convertMinor(d.amount, cur, s.settings.primaryCurrency, rate));
  const accRate = acc.currency === cur ? 1 : fxRate(s.settings, cur) / fxRate(s.settings, acc.currency);
  const accountAmount = d.accountAmount ?? (acc.currency === cur ? d.amount : convertMinor(d.amount, cur, acc.currency, accRate));
  let toAmount = d.toAmount;
  if (d.kind === 'transfer' && d.toAccountId && toAmount === undefined) {
    const to = s.accounts.find((a) => a.id === d.toAccountId)!;
    toAmount = to.currency === cur ? Math.abs(d.amount) : convertMinor(Math.abs(d.amount), cur, to.currency, fxRate(s.settings, cur) / fxRate(s.settings, to.currency));
  }
  if (d.splits?.length) {
    const total = d.splits.reduce((a, b) => a + b.amount, 0);
    if (total !== d.amount) throw new ActionError('Split amounts must add up to the transaction amount');
  }
  return makeTx({ ...d, currency: cur, fxRate: rate, primaryAmount, accountAmount, toAmount, scope: d.scope ?? acc.scope, id: d.id ?? uid('tx') });
}

export function saveTransaction(s: FinanceState, d: TxDraft): FinanceState {
  const tx = normalizeTx(s, d);
  const exists = s.transactions.some((t) => t.id === tx.id);
  let n = upsert(s, 'transactions', tx);
  n = { ...n, settings: { ...n.settings, lastUsed: { accountId: tx.accountId, categoryId: tx.categoryId ?? undefined, currency: tx.currency, recentCategories: [tx.categoryId ?? '', ...(n.settings.lastUsed.recentCategories ?? []).filter((c) => c !== tx.categoryId)].filter(Boolean).slice(0, 6) } } };
  return audit(n, exists ? 'update' : 'create', 'transaction', tx.id, `${tx.description} ${tx.amount / 100} ${tx.currency}`);
}

/** Deleting a transaction also releases any obligation payment that pointed at it. */
export function deleteTransaction(s: FinanceState, id: ID): FinanceState {
  const tx = s.transactions.find((t) => t.id === id);
  if (!tx) return s;
  const states = { ...s.obligationStates };
  for (const [k, st] of Object.entries(states)) {
    if (st.payments.some((p) => p.txId === id)) states[k] = { ...st, payments: st.payments.filter((p) => p.txId !== id) };
  }
  return audit({ ...s, transactions: s.transactions.filter((t) => t.id !== id), obligationStates: states }, 'delete', 'transaction', id, tx.description);
}

// ───────────────────────── Obligations ─────────────────────────
export interface PayInput { amount: Minor; date: ISODate; accountId: ID | null; external: boolean; principal?: Minor | null; interest?: Minor | null; note?: string }

export function payObligation(s: FinanceState, o: Obligation, p: PayInput): FinanceState {
  if (p.amount <= 0) throw new ActionError('Payment amount must be positive');
  if (!p.external && !p.accountId) throw new ActionError('Choose the paying account');
  let n = s;
  let txId: ID | null = null;
  if (p.accountId) {
    const base: TxDraft = { date: p.date, amount: p.amount, currency: o.currency, accountId: p.accountId, description: `${o.label}${o.installment ? ` ${o.installment.n}/${o.installment.of}` : ''}`, kind: 'expense', obligationKey: o.key, excludeFromBalance: p.external, recurring: o.sourceType !== 'planned', notes: p.note };
    let draft: TxDraft;
    if (o.sourceType === 'card') draft = { ...base, kind: 'transfer', toAccountId: o.sourceId, description: `${o.label} repayment` };
    else if (o.sourceType === 'loan') draft = { ...base, kind: 'debt_payment', loanId: o.sourceId, principal: p.principal ?? o.principal ?? null, interest: p.interest ?? o.interest ?? null };
    else draft = { ...base, kind: 'expense', categoryId: o.categoryId };
    const tx = normalizeTx(n, draft);
    txId = tx.id;
    n = { ...n, transactions: [...n.transactions, tx] };
  }
  const st = n.obligationStates[o.key] ?? { key: o.key, payments: [] };
  const rec = { id: uid('pay'), amount: p.amount, date: p.date, accountId: p.accountId, txId, external: p.external, note: p.note };
  n = { ...n, obligationStates: { ...n.obligationStates, [o.key]: { ...st, payments: [...st.payments, rec] } } };
  // Loan bookkeeping: reduce known outstanding principal; complete when nothing remains.
  if (o.sourceType === 'loan') {
    const loan = n.loans.find((l) => l.id === o.sourceId);
    if (loan) {
      const princ = p.principal ?? o.principal ?? null;
      let upd = { ...loan };
      if (loan.outstandingPrincipal !== null && princ) upd.outstandingPrincipal = Math.max(0, loan.outstandingPrincipal - princ);
      const allPaid = loan.schedule.every((r) => {
        const k = `loan:${loan.id}:${r.id}`;
        const ps = n.obligationStates[k]?.payments ?? [];
        return ps.reduce((a, b) => a + b.amount, 0) >= (n.obligationStates[k]?.amountOverride ?? r.amount) || n.obligationStates[k]?.status;
      });
      if (allPaid) upd = { ...upd, status: 'completed', outstandingPrincipal: upd.outstandingPrincipal !== null ? 0 : null };
      n = upsert(n, 'loans', upd);
    }
  }
  if (o.sourceType === 'planned') {
    const pl = n.planned.find((x) => x.id === o.sourceId);
    if (pl && pl.financing.method === 'full' && p.amount >= o.remaining) n = upsert(n, 'planned', { ...pl, status: 'paid' });
  }
  return audit(n, 'pay', 'obligation', o.key, `${o.label} ${p.amount / 100} on ${p.date}${p.external ? ' (already in balance)' : ''}`);
}

export function undoPayment(s: FinanceState, key: string, paymentId: ID): FinanceState {
  const st = s.obligationStates[key];
  if (!st) return s;
  const pay = st.payments.find((p) => p.id === paymentId);
  if (!pay) return s;
  let n: FinanceState = { ...s, obligationStates: { ...s.obligationStates, [key]: { ...st, payments: st.payments.filter((p) => p.id !== paymentId) } } };
  if (pay.txId) n = { ...n, transactions: n.transactions.filter((t) => t.id !== pay.txId) };
  if (key.startsWith('loan:')) {
    const loanId = key.split(':')[1];
    const loan = n.loans.find((l) => l.id === loanId);
    if (loan && loan.status === 'completed') n = upsert(n, 'loans', { ...loan, status: 'active' });
  }
  if (key.startsWith('plan:')) {
    const pl = n.planned.find((x) => x.id === key.split(':')[1]);
    if (pl && pl.status === 'paid') n = upsert(n, 'planned', { ...pl, status: 'planned' });
  }
  return audit(n, 'undo', 'obligation', key, `Payment ${pay.amount / 100} removed`);
}

export function setObligationState(s: FinanceState, key: string, patch: { status?: 'cancelled' | 'waived' | null; amountOverride?: Minor | null; dateOverride?: ISODate | null; notes?: string }): FinanceState {
  const st = s.obligationStates[key] ?? { key, payments: [] };
  return audit({ ...s, obligationStates: { ...s.obligationStates, [key]: { ...st, ...patch } } }, 'edit', 'obligation', key, JSON.stringify(patch));
}

// ───────────────────────── Income ─────────────────────────
export function receiveIncome(s: FinanceState, src: IncomeSource, occKey: string, p: { amount: Minor; date: ISODate; accountId: ID; fxRate?: number }): FinanceState {
  const key = `${src.id}:${occKey}`;
  if (s.transactions.some((t) => t.incomeKey === key)) throw new ActionError('This payment is already recorded as received');
  const tx = normalizeTx(s, { date: p.date, amount: p.amount, currency: src.currency, fxRate: p.fxRate, accountId: p.accountId, kind: 'income', description: src.name, categoryId: src.categoryId, incomeSourceId: src.id, incomeKey: key, recurring: src.frequency !== 'one_off' });
  return audit({ ...s, transactions: [...s.transactions, tx] }, 'receive', 'income', key, `${src.name} ${p.amount / 100} ${src.currency}`);
}

// ───────────────────────── Reconciliation ─────────────────────────
export function reconcile(s: FinanceState, accountId: ID, actual: Minor, date: ISODate, reason: string, adjust: boolean): FinanceState {
  const acc = s.accounts.find((a) => a.id === accountId);
  if (!acc) throw new ActionError('Account not found');
  const bal = balances(s, date).get(accountId)!;
  let n = s;
  if (!bal.known) {
    // First known balance: set opening so that ledger = actual on `date`.
    n = upsert(n, 'accounts', { ...acc, openingBalance: actual - bal.activity, openingDate: date, lastReconciled: { date, balance: actual } });
    return audit(n, 'reconcile', 'account', accountId, `Initial balance established ${actual / 100}`);
  }
  const diff = actual - bal.balance;
  if (diff !== 0 && adjust) {
    const tx = normalizeTx(n, { date, kind: 'adjustment', amount: diff, accountAmount: diff, currency: acc.currency, accountId, description: `Balance adjustment — ${reason || 'reconciliation'}`, notes: reason });
    n = { ...n, transactions: [...n.transactions, tx] };
  }
  n = upsert(n, 'accounts', { ...(n.accounts.find((a) => a.id === accountId) as Account), lastReconciled: { date, balance: actual } });
  return audit(n, 'reconcile', 'account', accountId, `Actual ${actual / 100}, difference ${diff / 100}${adjust ? ' adjusted' : ''}`);
}

// ───────────────────────── Card statements ─────────────────────────
export interface StatementInput { cardId: ID; periodStart: ISODate | null; closingDate: ISODate; dueDate: ISODate | null; balance: Minor; minimumPayment: Minor | null; interest: Minor; fees: Minor; createObligation: boolean; recordUnrecorded: Minor; notes?: string }

export function enterStatement(s: FinanceState, inp: StatementInput): FinanceState {
  const card = s.accounts.find((a) => a.id === inp.cardId);
  if (!card?.card) throw new ActionError('Card not found');
  let n = s;
  const charge = (amt: Minor, cat: string, desc: string) => {
    if (amt <= 0) return;
    n = { ...n, transactions: [...n.transactions, normalizeTx(n, { date: inp.closingDate, kind: 'expense', amount: amt, accountId: card.id, categoryId: cat, description: desc })] };
  };
  charge(inp.interest, 'interest', `${card.name} statement interest`);
  charge(inp.fees, 'bank-fees', `${card.name} statement fees`);
  charge(inp.recordUnrecorded, 'misc-other', `${card.name} — unrecorded spending (statement reconciliation)`);
  const dueMonth = inp.dueDate ? monthOf(inp.dueDate) : addMonths(monthOf(inp.closingDate), 1);
  let rowId: ID | null = null;
  const sched = [...card.card.schedule];
  const existing = sched.find((r) => r.month === dueMonth);
  if (existing) {
    rowId = existing.id;
    if (inp.dueDate) existing.date = inp.dueDate;
  } else if (inp.createObligation) {
    const row: ScheduleRow = { id: uid('row'), month: dueMonth, date: inp.dueDate, amount: inp.balance, note: 'Statement balance' };
    sched.push(row);
    rowId = row.id;
  }
  const cardNext: Account = { ...(n.accounts.find((a) => a.id === card.id) as Account) };
  cardNext.card = { ...cardNext.card!, schedule: sched.map((r) => ({ ...r })) };
  n = upsert(n, 'accounts', cardNext);
  const st: Statement = { id: uid('stm'), cardId: card.id, periodStart: inp.periodStart, closingDate: inp.closingDate, dueDate: inp.dueDate, balance: inp.balance, minimumPayment: inp.minimumPayment, interestCharged: inp.interest, feesCharged: inp.fees, scheduleRowId: rowId, notes: inp.notes, createdAt: nowIso(), updatedAt: nowIso() };
  n = upsert(n, 'statements', st);
  return audit(n, 'create', 'statement', st.id, `${card.name} ${inp.closingDate} balance ${inp.balance / 100}`);
}

// ───────────────────────── Installment purchases ─────────────────────────
export interface InstallmentInput { name: string; price: Minor; purchaseDate: ISODate; downPayment: Minor; count: number; fees: Minor; firstMonth: MonthKey; cardId: ID | null; lender: string; categoryId: ID | null; accountId: ID | null }

/** Records a financed purchase. On a card: purchase hits the card now; rows are added to its schedule. Otherwise a loan-type liability. */
export function addInstallmentPurchase(s: FinanceState, inp: InstallmentInput): FinanceState {
  if (inp.count < 1) throw new ActionError('Installment count must be at least 1');
  const financed = inp.price - inp.downPayment + inp.fees;
  if (financed <= 0) throw new ActionError('Nothing left to finance');
  const parts = splitInstallments(financed, inp.count);
  let n = s;
  const planId = uid('plan');
  if (inp.downPayment > 0) {
    if (!inp.accountId) throw new ActionError('Choose the account for the down payment');
    n = { ...n, transactions: [...n.transactions, normalizeTx(n, { date: inp.purchaseDate, kind: 'expense', amount: inp.downPayment, accountId: inp.accountId, categoryId: inp.categoryId, description: `${inp.name} — down payment` })] };
  }
  if (inp.cardId) {
    const card = n.accounts.find((a) => a.id === inp.cardId)!;
    n = { ...n, transactions: [...n.transactions, normalizeTx(n, { date: inp.purchaseDate, kind: 'expense', amount: inp.price - inp.downPayment, accountId: card.id, categoryId: inp.categoryId, description: `${inp.name} (${inp.count} installments)` })] };
    if (inp.fees) n = { ...n, transactions: [...n.transactions, normalizeTx(n, { date: inp.purchaseDate, kind: 'expense', amount: inp.fees, accountId: card.id, categoryId: 'financing-charges', description: `${inp.name} — financing fees` })] };
    const rows: ScheduleRow[] = parts.map((amount, i) => ({ id: uid('row'), month: addMonths(inp.firstMonth, i), date: null, amount, planId, note: `${inp.name} ${i + 1}/${inp.count}` }));
    const c = n.accounts.find((a) => a.id === inp.cardId)!;
    n = upsert(n, 'accounts', { ...c, card: { ...c.card!, schedule: [...c.card!.schedule, ...rows] } });
  } else {
    if (!inp.accountId) throw new ActionError('Choose the paying account');
    const loan = makeLoan({
      name: inp.name, lender: inp.lender || 'Merchant financing', type: 'installment_purchase', originalPrincipal: financed, outstandingPrincipal: financed, outstandingAsOf: inp.purchaseDate,
      rate: inp.fees ? null : 0, termInstallments: inp.count, accountId: inp.accountId, startDate: inp.purchaseDate,
      schedule: parts.map((amount, i) => ({ id: uid('row'), month: addMonths(inp.firstMonth, i), date: null, amount, principal: amount, interest: 0 })),
      purchase: { price: inp.price, downPayment: inp.downPayment, purchaseDate: inp.purchaseDate, fees: inp.fees, categoryId: inp.categoryId },
    });
    // Financed part: consumption recognised now, matched by a liability (no cash movement beyond the down payment).
    n = { ...n, transactions: [...n.transactions,
      normalizeTx(n, { date: inp.purchaseDate, kind: 'loan_proceeds', amount: inp.price - inp.downPayment, accountId: inp.accountId, loanId: loan.id, description: `${inp.name} — financed amount` }),
      normalizeTx(n, { date: inp.purchaseDate, kind: 'expense', amount: inp.price - inp.downPayment, accountId: inp.accountId, categoryId: inp.categoryId, loanId: loan.id, description: `${inp.name} — purchase (financed)` }),
    ] };
    n = upsert(n, 'loans', loan);
  }
  return audit(n, 'create', 'installment', planId, `${inp.name} ${inp.price / 100} in ${inp.count}`);
}

// ───────────────────────── Purchase confirmation ─────────────────────────
export function confirmPurchase(s: FinanceState, simId: ID, today: ISODate): FinanceState {
  const sim = s.simulations.find((x) => x.id === simId);
  if (!sim) throw new ActionError('Simulation not found');
  if (sim.confirmed) throw new ActionError('This purchase was already confirmed — commitments exist');
  const p = sim.input;
  let n = s;
  const txIds: ID[] = [];
  let loanId: ID | null = null;
  const cardRowIds: ID[] = [];
  let plannedId: ID | null = null;
  const addTx = (d: TxDraft) => {
    const t = normalizeTx(n, { ...d, simulationId: simId });
    txIds.push(t.id);
    n = { ...n, transactions: [...n.transactions, t] };
  };
  const cat = p.categoryId ?? 'misc-other';
  const future = p.date > today;
  switch (p.method) {
    case 'cash_now':
    case 'cash_later':
    case 'recurring': {
      if (future || p.method === 'recurring') {
        const pl = makePlanned({ name: p.name, categoryId: cat, month: monthOf(p.date), date: p.date, amount: p.price || null, currency: p.currency, priority: p.essential ? 'mandatory' : 'discretionary', essential: p.essential, status: 'confirmed', confidence: 'confirmed', accountId: p.accountId, notes: `Confirmed from simulation` });
        if (pl.amount) {
          n = upsert(n, 'planned', pl);
          plannedId = pl.id;
        }
      } else {
        if (!p.accountId) throw new ActionError('Choose the paying account before confirming');
        addTx({ date: p.date, kind: 'expense', amount: p.price, currency: p.currency, accountId: p.accountId, categoryId: cat, description: p.name });
      }
      break;
    }
    case 'card_full':
    case 'card_installments': {
      if (!p.cardId) throw new ActionError('Choose the card before confirming');
      const count = p.method === 'card_full' ? 1 : p.count;
      if (p.downPayment && p.accountId) addTx({ date: p.date, kind: 'expense', amount: p.downPayment, currency: p.currency, accountId: p.accountId, categoryId: cat, description: `${p.name} — down payment` });
      addTx({ date: p.date, kind: 'expense', amount: p.price - p.downPayment, currency: p.currency, accountId: p.cardId, categoryId: cat, description: p.name });
      if (p.fees) addTx({ date: p.date, kind: 'expense', amount: p.fees, currency: p.currency, accountId: p.cardId, categoryId: 'financing-charges', description: `${p.name} — fees` });
      const parts = splitInstallments(p.price - p.downPayment + p.fees, Math.max(1, count));
      const first = p.firstPaymentMonth ?? addMonths(monthOf(p.date), 1);
      const card = n.accounts.find((a) => a.id === p.cardId)!;
      const rows: ScheduleRow[] = parts.map((amount, i) => ({ id: uid('row'), month: addMonths(first, i), date: null, amount: card.currency === p.currency ? amount : convertMinor(amount, p.currency, card.currency, fxRate(n.settings, p.currency)), planId: simId, note: `${p.name}${count > 1 ? ` ${i + 1}/${count}` : ''}` }));
      rows.forEach((r) => cardRowIds.push(r.id));
      n = upsert(n, 'accounts', { ...card, card: { ...card.card!, schedule: [...card.card!.schedule, ...rows] } });
      break;
    }
    case 'loan':
    case 'custom': {
      if (!p.accountId) throw new ActionError('Choose the account before confirming');
      const first = p.firstPaymentMonth ?? addMonths(monthOf(p.date), 1);
      const rows = p.method === 'loan' ? annuityRows(p.price - p.downPayment, p.rate ?? 0, p.count, first) : p.customSchedule.map((r) => ({ id: uid('row'), month: r.month, date: null, amount: r.amount }));
      const loan = makeLoan({ name: p.name, lender: 'Purchase financing', type: 'installment_purchase', currency: p.currency, originalPrincipal: p.price - p.downPayment, outstandingPrincipal: p.price - p.downPayment, outstandingAsOf: p.date, rate: p.rate, termInstallments: rows.length, accountId: p.accountId, schedule: rows, startDate: p.date, purchase: { price: p.price, downPayment: p.downPayment, purchaseDate: p.date, fees: p.fees, categoryId: cat } });
      loanId = loan.id;
      n = upsert(n, 'loans', loan);
      if (p.downPayment) addTx({ date: p.date, kind: 'expense', amount: p.downPayment, currency: p.currency, accountId: p.accountId, categoryId: cat, description: `${p.name} — down payment` });
      if (p.fees) addTx({ date: p.date, kind: 'expense', amount: p.fees, currency: p.currency, accountId: p.accountId, categoryId: 'financing-charges', description: `${p.name} — financing fees` });
      addTx({ date: p.date, kind: 'loan_proceeds', amount: p.price - p.downPayment, currency: p.currency, accountId: p.accountId, loanId, description: `${p.name} — financed amount` });
      addTx({ date: p.date, kind: 'expense', amount: p.price - p.downPayment, currency: p.currency, accountId: p.accountId, categoryId: cat, loanId, description: `${p.name} — purchase (financed)` });
      break;
    }
  }
  if (p.recurringCost || p.maintenance) {
    const rec = { id: uid('rec'), name: `${p.name} — running costs`, categoryId: cat, amount: p.recurringCost + p.maintenance, currency: p.currency, frequency: 'monthly' as const, day: null, startDate: `${addMonths(monthOf(p.date), p.method === 'recurring' ? 0 : 1)}-01`, endDate: null, paymentMethod: 'Card', accountId: p.accountId, autopay: false, essential: p.essential, confidence: 'estimated' as const, priority: 'important' as const, mode: 'bill' as const, forecastMethod: 'fixed' as const, monthOverrides: {}, status: 'active' as const, isSubscription: p.method === 'recurring', createdAt: nowIso(), updatedAt: nowIso() };
    n = upsert(n, 'recurring', rec);
  }
  const updated: PurchaseSim = { ...sim, status: future ? 'confirmed' : 'purchased', confirmed: { at: nowIso(), txIds, loanId, cardRowIds, plannedId } };
  n = upsert(n, 'simulations', updated);
  return audit(n, 'confirm', 'simulation', simId, `${p.name} committed`);
}

// ───────────────────────── Month close ─────────────────────────
export function closeMonth(s: FinanceState, month: MonthKey, reconciled: Record<ID, Minor | null>, notes: string, today: ISODate): FinanceState {
  if (s.monthCloses.some((c) => c.month === month && c.status === 'closed')) throw new ActionError('This month is already closed');
  const end = `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
  const bal = balances(s, end);
  const liquid = s.accounts.filter((a) => a.includeInLiquidity && a.type !== 'credit_card');
  let closingCash = 0;
  const rows = s.accounts.map((a) => {
    const b = bal.get(a.id)!;
    const rec = reconciled[a.id] ?? null;
    const ledger = b.known ? b.balance : null;
    if (liquid.includes(a)) closingCash += toPrimary(s.settings, rec ?? ledger ?? 0, a.currency);
    return { accountId: a.id, ledger, reconciled: rec };
  });
  const r = monthReport(s, month);
  const snap = s.forecastSnapshots.find((f) => f.reason === 'initial') ?? s.forecastSnapshots[0];
  const fRow = snap?.months.find((m) => m.month === month);
  const pic = analyse(s, today);
  const unpaid = pic.obligations.filter((o) => o.month <= month && o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived').map((o) => o.key);
  const close: MonthClose = {
    id: month, month, closedAt: nowIso(), balances: rows, closingCash,
    report: { income: r.income, expenses: r.expenses, essential: r.essential, discretionary: r.discretionary, debtPayments: r.debtPayments, interestFees: r.interestFees, byCategory: r.byCategory },
    forecastClosing: fRow?.closing ?? null, unpaid, notes, corrections: [], status: 'closed',
  };
  let n = { ...s, monthCloses: [...s.monthCloses.filter((c) => c.month !== month), close].sort((a, b) => a.month.localeCompare(b.month)) };
  n = takeForecastSnapshot(n, today, `After closing ${month}`, 'month_close');
  n = takeNetWorthSnapshot(n, end);
  const h = health(n, analyse(n, today));
  n = { ...n, healthHistory: [...n.healthHistory, { id: uid('hh'), date: end, dims: Object.fromEntries(h.dims.map((d) => [d.key, d.status])), score: h.score }] };
  return audit(n, 'close', 'month', month, `Closed with cash ${closingCash / 100}`);
}

export function reopenMonth(s: FinanceState, month: MonthKey, note: string): FinanceState {
  const c = s.monthCloses.find((x) => x.month === month);
  if (!c) return s;
  const upd = { ...c, status: 'reopened' as const, corrections: [...c.corrections, { at: nowIso(), note: note || 'Reopened for correction' }] };
  return audit({ ...s, monthCloses: s.monthCloses.map((x) => (x.month === month ? upd : x)) }, 'reopen', 'month', month, note);
}

export function takeForecastSnapshot(s: FinanceState, today: ISODate, label: string, reason: 'initial' | 'month_close' | 'manual'): FinanceState {
  const f = runForecast(s, { today, months: Math.max(24, s.settings.forecastHorizon) });
  const snap = { id: uid('fs'), createdAt: nowIso(), label, reason, asOf: today, months: f.rows.map((r) => ({ month: r.month, opening: r.opening, inflows: r.inflows, outflows: r.outflows, closing: r.closing, debt: r.debt })) };
  const keep = s.forecastSnapshots.filter((x) => x.reason === 'initial').slice(0, 1);
  const rest = s.forecastSnapshots.filter((x) => x.reason !== 'initial').slice(-29);
  return { ...s, forecastSnapshots: [...keep, ...rest, snap] };
}

export function takeNetWorthSnapshot(s: FinanceState, date: ISODate): FinanceState {
  const p = analyse(s, date);
  const snap = { id: uid('nw'), date, assets: p.assetsTotal, liabilities: p.liabilitiesKnown, netWorth: p.netWorth ?? p.netWorthConservative, complete: p.netWorthComplete, liquid: p.liq.total, scheduledUnrecognised: p.loanScheduledTotal };
  return { ...s, netWorthSnapshots: [...s.netWorthSnapshots.filter((x) => x.date !== date), snap].sort((a, b) => a.date.localeCompare(b.date)) };
}

// ───────────────────────── Funds ─────────────────────────
export function moveFund(s: FinanceState, fundId: ID, amount: Minor, date: ISODate, note: string): FinanceState {
  const f = s.funds.find((x) => x.id === fundId);
  if (!f) throw new ActionError('Fund not found');
  const bal = f.moves.reduce((a, b) => a + b.amount, 0);
  if (bal + amount < 0) throw new ActionError('Cannot withdraw more than the fund holds');
  return audit(upsert(s, 'funds', { ...f, moves: [...f.moves, { id: uid('mv'), date, amount, note }] }), amount >= 0 ? 'allocate' : 'withdraw', 'fund', fundId, `${amount / 100}`);
}

// ───────────────────────── Loans ─────────────────────────
export function regenerateLoanSchedule(s: FinanceState, loanId: ID, opts: { first: MonthKey; count: number; amount?: Minor; principal?: Minor; rate?: number }): FinanceState {
  const loan = s.loans.find((l) => l.id === loanId);
  if (!loan) throw new ActionError('Loan not found');
  // keep paid/partially paid rows; replace open future rows
  const keep = loan.schedule.filter((r) => (s.obligationStates[`loan:${loan.id}:${r.id}`]?.payments.length ?? 0) > 0);
  let rows: ScheduleRow[];
  if (opts.principal && opts.rate !== undefined) rows = annuityRows(opts.principal, opts.rate, opts.count, opts.first);
  else rows = Array.from({ length: opts.count }, (_, i) => ({ id: uid('row'), month: addMonths(opts.first, i), date: null, amount: opts.amount ?? 0 }));
  return audit(upsert(s, 'loans', { ...loan, schedule: [...keep, ...rows] }), 'reschedule', 'loan', loanId, `${opts.count} rows from ${opts.first}`);
}

export function settleLoan(s: FinanceState, loanId: ID, amount: Minor, date: ISODate, accountId: ID): FinanceState {
  const loan = s.loans.find((l) => l.id === loanId);
  if (!loan) throw new ActionError('Loan not found');
  let n = s;
  const tx = normalizeTx(n, { date, kind: 'debt_payment', amount, currency: loan.currency, accountId, loanId, description: `${loan.name} — early settlement`, principal: loan.outstandingPrincipal ?? null });
  n = { ...n, transactions: [...n.transactions, tx] };
  const states = { ...n.obligationStates };
  for (const r of loan.schedule) {
    const k = `loan:${loan.id}:${r.id}`;
    const st = states[k];
    const paid = (st?.payments ?? []).reduce((a, b) => a + b.amount, 0);
    if (paid < r.amount && !st?.status) states[k] = { ...(st ?? { key: k, payments: [] }), status: 'waived', notes: `Settled early on ${date}` };
  }
  n = { ...n, obligationStates: states };
  n = upsert(n, 'loans', { ...loan, status: 'completed', outstandingPrincipal: 0, outstandingAsOf: date });
  return audit(n, 'settle', 'loan', loanId, `Settled for ${amount / 100}`);
}
