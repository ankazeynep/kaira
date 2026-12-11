// Entry forms shared across pages: transactions (incl. splits), obligation payments, income
// receipts, reconciliation, bills and planned expenses, and the global Quick Add.
import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Banner, Check, Field, Modal, MoneyInput, NumberInput, Select, Seg, Switch, Text, useConfirm, useFm, Badge, StatusBadge } from './kit';
import type { Account, FinanceState, ID, IncomeSource, Minor, PlannedExpense, RecurringExpense, Split, Transaction, TxKind } from '../domain/types';
import { deleteTransaction, payObligation, receiveIncome, reconcile, saveTransaction, upsert, audit, type TxDraft } from '../domain/actions';
import type { Obligation } from '../domain/obligations';
import { makePlanned, makeRecurring } from '../domain/builders';
import { fmtDate, fmtMonth, monthOf, isValidDate, addMonths } from '../domain/dates';
import { FREQ_LABEL } from '../domain/schedule';
import { fxRate } from '../domain/ledger';
import { roundRate } from '../domain/forecast';

// ───────────── option helpers ─────────────
export function accountOptions(s: FinanceState, filter: (a: Account) => boolean = () => true): [ID, string][] {
  return s.accounts.filter((a) => a.status === 'active' && filter(a)).map((a) => [a.id, `${a.name}${a.currency !== s.settings.primaryCurrency ? ` (${a.currency})` : ''}`]);
}
export function categoryOptions(s: FinanceState, kind: 'expense' | 'income') {
  const roots = s.categories.filter((c) => c.kind === kind && !c.parentId && !c.archived);
  if (kind === 'income') return roots.map((c) => [c.id, c.name] as [string, string]);
  return roots.map((r) => ({ group: r.name, items: [[r.id, `${r.name} (general)`] as [string, string], ...s.categories.filter((c) => c.parentId === r.id && !c.archived).map((c) => [c.id, c.name] as [string, string])] }));
}
export const catName = (s: FinanceState, id: ID | null | undefined) => (id ? s.categories.find((c) => c.id === id)?.name ?? '—' : '—');
export const accName = (s: FinanceState, id: ID | null | undefined) => (id ? s.accounts.find((a) => a.id === id)?.name ?? '—' : '—');
const currencyOptions = (s: FinanceState): [string, string][] => s.settings.currencies.map((c) => [c, c]);

export const KIND_LABEL: Record<TxKind, string> = {
  income: 'Income', expense: 'Expense', transfer: 'Transfer', refund: 'Refund', debt_payment: 'Loan payment', loan_proceeds: 'Loan received',
  adjustment: 'Adjustment', investment_buy: 'Investment purchase', investment_sell: 'Investment sale',
};

// ───────────── Transaction form ─────────────
export function TxForm({ initial, preset, onClose, cardOnly }: { initial?: Transaction; preset?: Partial<TxDraft>; onClose: () => void; cardOnly?: boolean }) {
  const { state, dispatch, today } = useApp();
  const s = state;
  const lu = s.settings.lastUsed;
  const defAcc = (cardOnly ? s.accounts.find((a) => a.type === 'credit_card' && a.status === 'active')?.id : lu.accountId && s.accounts.some((a) => a.id === lu.accountId && a.type !== 'credit_card') ? lu.accountId : s.settings.defaultAccountId ?? s.accounts.find((a) => a.status === 'active' && a.type !== 'credit_card')?.id) ?? '';
  const [d, setD] = useState<TxDraft>(() => initial ? { ...initial } : {
    date: today, kind: 'expense', amount: 0, accountId: defAcc, description: '', categoryId: null, status: 'confirmed', tags: [], ...preset,
  } as TxDraft);
  const set = (p: Partial<TxDraft>) => setD((x) => ({ ...x, ...p }));
  const [splitOn, setSplitOn] = useState(!!initial?.splits?.length);
  const [confirmEl, confirm] = useConfirm();
  const acc = s.accounts.find((a) => a.id === d.accountId);
  const cur = d.currency ?? acc?.currency ?? s.settings.primaryCurrency;
  const isCard = acc?.type === 'credit_card';
  const catKind = d.kind === 'income' ? 'income' : 'expense';
  const needsCat = ['expense', 'income', 'refund'].includes(d.kind);
  const splitsTotal = (d.splits ?? []).reduce((a, b) => a + b.amount, 0);
  const dup = useMemo(() => !initial && d.amount > 0 && s.transactions.find((t) => t.date === d.date && t.amount === d.amount && t.accountId === d.accountId), [s.transactions, d.date, d.amount, d.accountId, initial]);
  const err = !d.accountId ? 'Choose an account' : !isValidDate(d.date) ? 'Enter a valid date' : !(d.amount > 0) && d.kind !== 'adjustment' ? 'Enter an amount' : !d.description.trim() ? 'Add a short description' : d.kind === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId) ? 'Choose a different destination account' : splitOn && splitsTotal !== d.amount ? 'Splits must add up to the amount' : null;
  const save = (again: boolean) => {
    const draft = { ...d, currency: cur, splits: splitOn ? d.splits : undefined, categoryId: splitOn ? d.splits?.[0]?.categoryId ?? d.categoryId : d.categoryId };
    if (dispatch((x) => saveTransaction(x, draft), initial ? 'Transaction updated' : 'Transaction saved')) {
      if (again) setD((x) => ({ ...x, amount: 0, description: '', id: undefined, splits: undefined }));
      else onClose();
    }
  };
  const kinds: TxKind[] = cardOnly ? ['expense', 'refund'] : ['expense', 'income', 'transfer', 'refund', 'debt_payment', 'loan_proceeds', 'adjustment', 'investment_buy', 'investment_sell'];
  return (
    <Modal wide title={initial ? 'Edit transaction' : cardOnly ? 'Card purchase' : 'New transaction'} onClose={onClose}
      sub={isCard && d.kind === 'expense' ? 'Card purchase: counts as spending now and increases the card balance. Cash is unaffected until you repay the card.' : d.kind === 'transfer' ? 'Transfers move money between your accounts and are never counted as income or spending.' : d.kind === 'loan_proceeds' ? 'Loan proceeds increase cash and debt. They are not income.' : undefined}
      foot={<>
        {initial && <button className="btn danger" onClick={() => confirm({ title: 'Delete transaction?', body: 'This removes it from balances, reports and any obligation it paid. You can undo right after.', confirmLabel: 'Delete', danger: true, onConfirm: () => dispatch((x) => deleteTransaction(x, initial.id), 'Transaction deleted') && onClose() })}><Trash2 /> Delete</button>}
        <span className="grow" />
        {err && <span className="small muted">{err}</span>}
        {!initial && <button className="btn" disabled={!!err} onClick={() => save(true)}>Save & add another</button>}
        <button className="btn primary" disabled={!!err} onClick={() => save(false)}>Save</button>
      </>}>
      {confirmEl}
      <div className="col gap16">
        <Seg value={d.kind} options={kinds.map((k) => [k, KIND_LABEL[k]] as [TxKind, string])} onChange={(k) => set({ kind: k })} />
        <div className="form-grid">
          <Field label="Amount"><MoneyInput value={d.amount || null} onChange={(v) => set({ amount: v ?? 0 })} currency={cur} autoFocus allowNegative={d.kind === 'adjustment'} /></Field>
          <Field label="Date"><Text type="date" value={d.date} onChange={(v) => set({ date: v })} /></Field>
          <Field label="Description" full><Text value={d.description} onChange={(v) => set({ description: v })} placeholder="What was it?" /></Field>
          <Field label={d.kind === 'transfer' ? 'From account' : d.kind === 'income' ? 'Into account' : 'Account'}>
            <Select value={d.accountId} onChange={(v) => set({ accountId: v, currency: undefined })} options={accountOptions(s, cardOnly ? (a) => a.type === 'credit_card' : undefined)} placeholder="Choose…" />
          </Field>
          {d.kind === 'transfer' ? (
            <Field label="To account" help="Paying a card from a bank account is a transfer: it reduces cash and the card debt, with no new expense.">
              <Select value={d.toAccountId ?? ''} onChange={(v) => set({ toAccountId: v })} options={accountOptions(s, (a) => a.id !== d.accountId)} placeholder="Choose…" />
            </Field>
          ) : (
            <Field label="Currency"><Select value={cur} onChange={(v) => set({ currency: v })} options={currencyOptions(s)} /></Field>
          )}
          {cur !== s.settings.primaryCurrency && (
            <Field label={`Rate (${s.settings.primaryCurrency} per ${cur})`} help="Stored with this transaction; later rate changes never alter it.">
              <NumberInput value={d.fxRate ?? roundRate(fxRate(s.settings, cur))} onChange={(v) => set({ fxRate: v ?? undefined })} />
            </Field>
          )}
          {needsCat && !splitOn && (
            <Field label="Category">
              <Select value={d.categoryId ?? ''} onChange={(v) => set({ categoryId: v || null })} options={categoryOptions(s, catKind)} placeholder="Uncategorised" />
            </Field>
          )}
          {d.kind === 'debt_payment' && (
            <Field label="Loan"><Select value={d.loanId ?? ''} onChange={(v) => set({ loanId: v || null })} options={s.loans.map((l) => [l.id, l.name])} placeholder="Choose…" /></Field>
          )}
          {(d.kind === 'investment_buy' || d.kind === 'investment_sell') && (
            <Field label="Asset"><Select value={d.assetId ?? ''} onChange={(v) => set({ assetId: v || null })} options={s.assets.map((a) => [a.id, a.name])} placeholder="Choose…" /></Field>
          )}
          {d.kind === 'expense' && (
            <Field label="Essential?">
              <Seg value={d.essential === null || d.essential === undefined ? 'cat' : d.essential ? 'yes' : 'no'} options={[['cat', 'Use category'], ['yes', 'Essential'], ['no', 'Discretionary']]} onChange={(v) => set({ essential: v === 'cat' ? null : v === 'yes' })} />
            </Field>
          )}
          <Field label="Status"><Seg value={d.status ?? 'confirmed'} options={[['confirmed', 'Confirmed'], ['pending', 'Pending']]} onChange={(v) => set({ status: v })} /></Field>
          <Field label="Payee / merchant"><Text value={d.payee ?? ''} onChange={(v) => set({ payee: v })} /></Field>
          <Field label="Tags" help="Comma separated"><Text value={(d.tags ?? []).join(', ')} onChange={(v) => set({ tags: v.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
          <Field label="Notes" full><textarea className="input" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
        </div>
        {d.kind === 'expense' && (
          <div className="col gap12">
            <Switch checked={splitOn} onChange={(v) => { setSplitOn(v); if (v && !d.splits?.length) set({ splits: [{ categoryId: d.categoryId ?? 'misc-other', amount: d.amount }] }); }} label="Split across categories" />
            {splitOn && (
              <div className="col gap8">
                {(d.splits ?? []).map((sp, i) => (
                  <div key={i} className="row gap8">
                    <div className="grow"><Select value={sp.categoryId} onChange={(v) => set({ splits: d.splits!.map((x, j) => (j === i ? { ...x, categoryId: v } : x)) })} options={categoryOptions(s, 'expense')} /></div>
                    <div style={{ width: 160 }}><MoneyInput value={sp.amount} onChange={(v) => set({ splits: d.splits!.map((x, j) => (j === i ? { ...x, amount: v ?? 0 } : x)) })} currency={cur} /></div>
                    <button className="btn ghost icon sm" onClick={() => set({ splits: d.splits!.filter((_, j) => j !== i) })} aria-label="Remove split"><Trash2 /></button>
                  </div>
                ))}
                <div className="row between">
                  <button className="btn sm" onClick={() => set({ splits: [...(d.splits ?? []), { categoryId: 'misc-other', amount: Math.max(0, d.amount - splitsTotal) } as Split] })}><Plus /> Add split</button>
                  <span className={splitsTotal === d.amount ? 'small muted' : 'small warn'}>Allocated {new Intl.NumberFormat().format(splitsTotal / 100)} of {new Intl.NumberFormat().format(d.amount / 100)}</span>
                </div>
              </div>
            )}
          </div>
        )}
        {d.kind === 'adjustment' && <Banner tone="warn">Adjustments change a balance without counting as income or spending. Use them only to correct a balance after reconciliation.</Banner>}
        {dup && <Banner tone="warn">A transaction with the same date, amount and account already exists ({dup.description}). Save only if this is a separate transaction.</Banner>}
      </div>
    </Modal>
  );
}

// ───────────── Obligation payment ─────────────
export function PayDialog({ o, onClose }: { o: Obligation; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const fm = useFm();
  const loan = o.sourceType === 'loan' ? state.loans.find((l) => l.id === o.sourceId) : null;
  const defAcc = (loan?.accountId ?? state.settings.defaultAccountId ?? state.accounts.find((a) => a.status === 'active' && a.includeInLiquidity && a.type !== 'credit_card' && a.openingBalance !== null)?.id) ?? null;
  const [amount, setAmount] = useState<Minor>(o.remaining);
  const [date, setDate] = useState(o.date && o.date < today ? o.date : today);
  const [accountId, setAccountId] = useState<ID | null>(defAcc);
  const [external, setExternal] = useState(false);
  const [note, setNote] = useState('');
  const [principal, setPrincipal] = useState<Minor | null>(o.principal ?? null);
  const [interest, setInterest] = useState<Minor | null>(o.interest ?? null);
  const ok = amount > 0 && (external || accountId);
  return (
    <Modal title={`Record payment — ${o.label}`} sub={`${o.sublabel} · due ${o.date ? fmtDate(o.date) : fmtMonth(o.month) + ' (day unknown)'} · scheduled ${fm(o.amount, { currency: o.currency })}`} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => dispatch((s) => payObligation(s, o, { amount, date, accountId: external && !accountId ? null : accountId, external, principal, interest, note }), `${o.label} marked paid`) && onClose()}>Record payment</button></>}>
      <div className="form-grid">
        <Field label="Amount paid" help={amount < o.remaining ? `Partial payment — ${fm(o.remaining - amount, { currency: o.currency })} will remain open.` : amount > o.remaining ? 'More than scheduled — the excess is recorded with this payment.' : undefined}>
          <MoneyInput value={amount} onChange={(v) => setAmount(v ?? 0)} currency={o.currency} />
        </Field>
        <Field label="Payment date"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Paid from" full help={o.sourceType === 'card' ? 'Recorded as a transfer to the card: cash and card debt both fall; no new expense.' : o.sourceType === 'loan' ? 'Recorded as a loan payment, separate from spending.' : 'Recorded as an expense in this category.'}>
          <Select value={accountId ?? ''} onChange={(v) => setAccountId(v || null)} options={accountOptions(state, (a) => a.type !== 'credit_card' || o.sourceType === 'bill' || o.sourceType === 'planned')} placeholder="Choose…" />
        </Field>
        {o.sourceType === 'loan' && (
          <>
            <Field label="Principal portion" help="Optional. Leave blank if unknown."><MoneyInput value={principal} onChange={setPrincipal} allowNull currency={o.currency} /></Field>
            <Field label="Interest portion"><MoneyInput value={interest} onChange={setInterest} allowNull currency={o.currency} /></Field>
          </>
        )}
        <div className="full">
          <Switch checked={external} onChange={setExternal} label="Already reflected in the account balance I entered (record for history only)" />
        </div>
        <Field label="Note" full><Text value={note} onChange={setNote} /></Field>
      </div>
    </Modal>
  );
}

// ───────────── Income receipt ─────────────
export function ReceiveDialog({ src, occKey, amount, date, onClose }: { src: IncomeSource; occKey: string; amount: Minor; date: string | null; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [amt, setAmt] = useState(amount);
  const [d, setD] = useState(date && date <= today ? date : today);
  const [acc, setAcc] = useState<ID>(src.accountId ?? state.settings.defaultAccountId ?? state.accounts.find((a) => a.includeInLiquidity && a.type !== 'credit_card')?.id ?? '');
  const foreign = src.currency !== state.settings.primaryCurrency;
  const [rate, setRate] = useState<number | null>(foreign ? roundRate(fxRate(state.settings, src.currency, monthOf(d))) : null);
  return (
    <Modal title={`Record income — ${src.name}`} sub={`Expected ${date ? fmtDate(date) : 'this period'}. Recording it replaces the forecast entry, so it is never counted twice.`} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!acc || amt <= 0} onClick={() => dispatch((s) => receiveIncome(s, src, occKey, { amount: amt, date: d, accountId: acc, fxRate: rate ?? undefined }), 'Income recorded') && onClose()}>Mark received</button></>}>
      <div className="form-grid">
        <Field label={`Amount received (${src.currency})`}><MoneyInput value={amt} onChange={(v) => setAmt(v ?? 0)} currency={src.currency} /></Field>
        <Field label="Date received"><Text type="date" value={d} onChange={setD} /></Field>
        <Field label="Into account"><Select value={acc} onChange={setAcc} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Choose…" /></Field>
        {foreign && <Field label={`Actual rate (${state.settings.primaryCurrency} per ${src.currency})`} help="Use the rate you actually received."><NumberInput value={rate} onChange={setRate} /></Field>}
      </div>
    </Modal>
  );
}

// ───────────── Reconciliation ─────────────
export function ReconcileDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { state, dispatch, pic, today } = useApp();
  const fm = useFm();
  const b = pic.bal.get(account.id);
  const isCard = account.type === 'credit_card';
  const [actual, setActual] = useState<Minor | null>(null);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState<'adjust' | 'note'>('adjust');
  const ledger = b?.known ? b.balance : null;
  const signedActual = actual === null ? null : isCard ? -actual : actual;
  const diff = signedActual !== null && ledger !== null ? signedActual - ledger : null;
  return (
    <Modal title={`Reconcile ${account.name}`} sub={b?.known ? `Ledger balance: ${fm(isCard ? -ledger! : ledger, { currency: account.currency })}${isCard ? ' owed' : ''}` : 'Balance unknown — the amount you enter becomes the starting balance on this date.'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={actual === null} onClick={() => dispatch((s) => reconcile(s, account.id, signedActual!, date, reason, mode === 'adjust'), 'Balance reconciled') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label={isCard ? 'Actual amount owed' : 'Actual balance'}><MoneyInput value={actual} onChange={setActual} allowNull currency={account.currency} autoFocus allowNegative={!isCard} /></Field>
        <Field label="As of"><Text type="date" value={date} onChange={setDate} /></Field>
        {diff !== null && diff !== 0 && (
          <>
            <div className="full"><Banner tone="warn">Difference of {fm(isCard ? -diff : diff, { currency: account.currency, signed: true })}. Choose how to resolve it.</Banner></div>
            <Field label="Resolution" full>
              <Seg value={mode} options={[['adjust', 'Record an adjustment'], ['note', 'Record balance only (I will add the missing transactions)']]} onChange={setMode} />
            </Field>
            <Field label="Reason" full><Text value={reason} onChange={setReason} placeholder="e.g. bank fee not recorded" /></Field>
          </>
        )}
        {diff === 0 && <div className="full"><Banner tone="pos">Matches the ledger. Reconciliation date will be updated.</Banner></div>}
      </div>
    </Modal>
  );
}

// ───────────── Bills (recurring) ─────────────
export function RecurringForm({ initial, onClose }: { initial?: RecurringExpense; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [r, setR] = useState<RecurringExpense>(() => initial ?? makeRecurring({ name: '', amount: 0, categoryId: 'misc-other', startDate: `${monthOf(today)}-01` }));
  const set = (p: Partial<RecurringExpense>) => setR((x) => ({ ...x, ...p }));
  const ok = r.name.trim() && r.amount > 0 && isValidDate(r.startDate);
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'New recurring expense'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => dispatch((s) => audit(upsert(s, 'recurring', r), initial ? 'update' : 'create', 'recurring', r.id, r.name), 'Saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name" full><Text value={r.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Amount per occurrence"><MoneyInput value={r.amount || null} onChange={(v) => set({ amount: v ?? 0 })} currency={r.currency} /></Field>
        <Field label="Currency"><Select value={r.currency} onChange={(v) => set({ currency: v })} options={currencyOptions(state)} /></Field>
        <Field label="Category"><Select value={r.categoryId} onChange={(v) => set({ categoryId: v })} options={categoryOptions(state, 'expense')} /></Field>
        <Field label="Frequency"><Select value={r.frequency} onChange={(v) => set({ frequency: v })} options={(['monthly', 'weekly', 'biweekly', 'twice_monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual', 'one_off'] as const).map((f) => [f, FREQ_LABEL[f]])} /></Field>
        <Field label="Due day" help="Leave empty if the day is unknown (the forecast will show it as undated)."><NumberInput value={r.day} onChange={(v) => set({ day: v === null ? null : Math.round(v) })} min={1} max={31} /></Field>
        <Field label="Starts"><Text type="date" value={r.startDate} onChange={(v) => set({ startDate: v })} /></Field>
        <Field label="Ends (optional)"><Text type="date" value={r.endDate ?? ''} onChange={(v) => set({ endDate: v || null })} /></Field>
        <Field label="Type" help={r.mode === 'allowance' ? 'Spending envelope: forecast reserves the amount and subtracts what you actually spend in the category.' : 'A discrete payable you mark as paid each period.'}>
          <Seg value={r.mode} options={[['bill', 'Bill'], ['allowance', 'Living allowance']]} onChange={(v) => set({ mode: v })} />
        </Field>
        <Field label="Forecast amount"><Select value={r.forecastMethod} onChange={(v) => set({ forecastMethod: v })} options={[['fixed', 'Fixed amount'], ['avg3', '3-month average of actuals'], ['avg6', '6-month average of actuals'], ['manual', 'Fixed, with monthly overrides']]} /></Field>
        <Field label="Priority"><Seg value={r.priority} options={[['mandatory', 'Mandatory'], ['important', 'Important'], ['flexible', 'Flexible']]} onChange={(v) => set({ priority: v })} /></Field>
        <Field label="Confidence"><Seg value={r.confidence} options={[['confirmed', 'Confirmed'], ['estimated', 'Estimated']]} onChange={(v) => set({ confidence: v })} /></Field>
        <Field label="Payment method"><Text value={r.paymentMethod} onChange={(v) => set({ paymentMethod: v })} /></Field>
        <Field label="Default account"><Select value={r.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state)} placeholder="None" /></Field>
        <div className="full row wrap gap16">
          <Check checked={r.essential} onChange={(v) => set({ essential: v })} label="Essential" />
          <Check checked={r.autopay} onChange={(v) => set({ autopay: v })} label="Autopay" />
          <Check checked={r.isSubscription} onChange={(v) => set({ isSubscription: v })} label="Subscription" />
          <Check checked={!!r.insurance} onChange={(v) => set({ insurance: v ? { provider: '', policyType: '', coverage: '', deductible: null, renewalDate: null } : null })} label="Insurance policy" />
          <Check checked={r.status === 'cancelled'} onChange={(v) => set({ status: v ? 'cancelled' : 'active', cancelledOn: v ? today : null, endDate: v ? r.endDate ?? today : r.endDate })} label="Cancelled" />
        </div>
        {r.insurance && (
          <>
            <Field label="Insurer"><Text value={r.insurance.provider} onChange={(v) => set({ insurance: { ...r.insurance!, provider: v } })} /></Field>
            <Field label="Policy type"><Text value={r.insurance.policyType} onChange={(v) => set({ insurance: { ...r.insurance!, policyType: v } })} /></Field>
            <Field label="Coverage"><Text value={r.insurance.coverage} onChange={(v) => set({ insurance: { ...r.insurance!, coverage: v } })} /></Field>
            <Field label="Renewal date"><Text type="date" value={r.insurance.renewalDate ?? ''} onChange={(v) => set({ insurance: { ...r.insurance!, renewalDate: v || null } })} /></Field>
            <Field label="Deductible"><MoneyInput value={r.insurance.deductible} onChange={(v) => set({ insurance: { ...r.insurance!, deductible: v } })} allowNull /></Field>
          </>
        )}
        {r.forecastMethod === 'manual' && (
          <Field label="Monthly overrides" full help="Set a different amount for specific months.">
            <OverrideEditor value={r.monthOverrides} onChange={(v) => set({ monthOverrides: v })} currency={r.currency} start={monthOf(today)} />
          </Field>
        )}
        <Field label="Notes" full><textarea className="input" value={r.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function OverrideEditor({ value, onChange, currency, start }: { value: Record<string, Minor>; onChange: (v: Record<string, Minor>) => void; currency: string; start: string }) {
  const [m, setM] = useState(addMonths(start, 1));
  const [a, setA] = useState<Minor | null>(null);
  return (
    <div className="col gap8">
      {Object.entries(value).sort().map(([k, v]) => (
        <div key={k} className="row between small"><span>{fmtMonth(k)}</span><span className="row gap8"><span className="num">{(v / 100).toLocaleString()}</span><button className="btn ghost sm icon" onClick={() => { const n = { ...value }; delete n[k]; onChange(n); }}><Trash2 /></button></span></div>
      ))}
      <div className="row gap8">
        <input className="input" type="month" value={m} onChange={(e) => setM(e.target.value)} style={{ width: 170 }} />
        <div style={{ width: 160 }}><MoneyInput value={a} onChange={setA} allowNull currency={currency} /></div>
        <button className="btn sm" disabled={a === null} onClick={() => { onChange({ ...value, [m]: a! }); setA(null); }}>Add</button>
      </div>
    </div>
  );
}

// ───────────── Planned (one-off) expense ─────────────
export function PlannedForm({ initial, onClose }: { initial?: PlannedExpense; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [p, setP] = useState<PlannedExpense>(() => initial ?? makePlanned({ name: '', month: addMonths(monthOf(today), 1), categoryId: 'misc-other', amount: null }));
  const set = (x: Partial<PlannedExpense>) => setP((o) => ({ ...o, ...x }));
  const ok = p.name.trim() && p.month;
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'Planned / upcoming expense'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => dispatch((s) => audit(upsert(s, 'planned', p), initial ? 'update' : 'create', 'planned', p.id, p.name), 'Saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name" full><Text value={p.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Amount" help="Leave empty if not yet known — it will appear as a reminder, excluded from totals."><MoneyInput value={p.amount} onChange={(v) => set({ amount: v })} allowNull currency={p.currency} /></Field>
        <Field label="Currency"><Select value={p.currency} onChange={(v) => set({ currency: v })} options={currencyOptions(state)} /></Field>
        <Field label="Month"><input className="input" type="month" value={p.month} onChange={(e) => set({ month: e.target.value })} /></Field>
        <Field label="Exact date (optional)"><Text type="date" value={p.date ?? ''} onChange={(v) => set({ date: v || null, month: v ? monthOf(v) : p.month })} /></Field>
        <Field label="Category"><Select value={p.categoryId} onChange={(v) => set({ categoryId: v })} options={categoryOptions(state, 'expense')} /></Field>
        <Field label="Kind"><Seg value={p.kind} options={[['expense', 'Expense'], ['tax', 'Tax']]} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Priority"><Seg value={p.priority} options={[['mandatory', 'Mandatory'], ['important', 'Important'], ['flexible', 'Flexible'], ['discretionary', 'Discretionary']]} onChange={(v) => set({ priority: v, essential: v === 'mandatory' || v === 'important' })} /></Field>
        <Field label="Status"><Seg value={p.status} options={[['planned', 'Planned'], ['confirmed', 'Confirmed'], ['paid', 'Paid'], ['cancelled', 'Cancelled']]} onChange={(v) => set({ status: v })} /></Field>
        <Field label="Confidence"><Seg value={p.confidence} options={[['estimated', 'Estimated'], ['quoted', 'Quoted'], ['confirmed', 'Confirmed']]} onChange={(v) => set({ confidence: v })} /></Field>
        <Field label="Financing"><Seg value={p.financing.method} options={[['full', 'Pay in full'], ['installments', 'Installments']]} onChange={(v) => set({ financing: { ...p.financing, method: v, count: v === 'full' ? 1 : Math.max(2, p.financing.count) } })} /></Field>
        {p.financing.method === 'installments' && (
          <>
            <Field label="Installments"><NumberInput value={p.financing.count} onChange={(v) => set({ financing: { ...p.financing, count: Math.max(2, Math.round(v ?? 2)) } })} min={2} max={60} /></Field>
            <Field label="Via card"><Select value={p.financing.viaCardId ?? ''} onChange={(v) => set({ financing: { ...p.financing, viaCardId: v || null } })} options={accountOptions(state, (a) => a.type === 'credit_card')} placeholder="Not a card" /></Field>
          </>
        )}
        <div className="full"><Check checked={p.includeInBaseline} onChange={(v) => set({ includeInBaseline: v })} label="Include in the baseline forecast" /></div>
        <Field label="Notes" full><textarea className="input" value={p.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

// ───────────── Pick-an-obligation (card / loan payment) ─────────────
function ObligationPicker({ sourceType, onPick, onClose }: { sourceType: 'card' | 'loan'; onPick: (o: Obligation) => void; onClose: () => void }) {
  const { state, pic } = useApp();
  const fm = useFm();
  const sources = sourceType === 'card' ? state.accounts.filter((a) => a.type === 'credit_card' && a.status === 'active').map((a) => ({ id: a.id, name: a.name })) : state.loans.filter((l) => l.status === 'active').map((l) => ({ id: l.id, name: l.name }));
  const [src, setSrc] = useState(sources[0]?.id ?? '');
  const items = pic.open.filter((o) => o.sourceId === src).slice(0, 8);
  return (
    <Modal title={sourceType === 'card' ? 'Credit card payment' : 'Loan payment'} sub="Choose the scheduled payment you made. Paying records the cash movement once and marks the installment paid." onClose={onClose}>
      {!sources.length ? <p className="muted">No active {sourceType === 'card' ? 'cards' : 'loans'}.</p> : (
        <div className="col gap12">
          <Select value={src} onChange={setSrc} options={sources.map((x) => [x.id, x.name])} />
          <div className="list">
            {items.map((o) => (
              <div key={o.key} className="li clickable" onClick={() => onPick(o)} style={{ cursor: 'pointer' }}>
                <div className="main"><div className="t1">{o.date ? fmtDate(o.date) : fmtMonth(o.month)}{o.installment ? ` · ${o.installment.n}/${o.installment.of}` : ''}</div><div className="t2">{o.sublabel}</div></div>
                <StatusBadge s={o.status} />
                <div className="amt">{fm(o.remaining, { currency: o.currency })}</div>
              </div>
            ))}
            {!items.length && <p className="muted small">Nothing open for this {sourceType}.</p>}
          </div>
        </div>
      )}
    </Modal>
  );
}

// ───────────── Quick Add ─────────────
export type QuickKind = 'expense' | 'income' | 'transfer' | 'card_purchase' | 'card_payment' | 'loan_payment' | 'bill' | 'planned' | 'adjustment';
export const QUICK_LABEL: Record<QuickKind, string> = {
  expense: 'Expense', income: 'Income', transfer: 'Transfer', card_purchase: 'Card purchase', card_payment: 'Card payment', loan_payment: 'Loan payment',
  bill: 'New bill', planned: 'Upcoming expense', adjustment: 'Balance adjustment',
};

export function QuickAdd({ kind, onClose }: { kind: QuickKind; onClose: () => void }) {
  const { state } = useApp();
  const [o, setO] = useState<Obligation | null>(null);
  const [acc, setAcc] = useState<Account | null>(null);
  if (o) return <PayDialog o={o} onClose={onClose} />;
  if (acc) return <ReconcileDialog account={acc} onClose={onClose} />;
  switch (kind) {
    case 'expense': return <TxForm onClose={onClose} />;
    case 'income': return <TxForm onClose={onClose} preset={{ kind: 'income' }} />;
    case 'transfer': return <TxForm onClose={onClose} preset={{ kind: 'transfer' }} />;
    case 'card_purchase': return <TxForm onClose={onClose} cardOnly />;
    case 'card_payment': return <ObligationPicker sourceType="card" onPick={setO} onClose={onClose} />;
    case 'loan_payment': return <ObligationPicker sourceType="loan" onPick={setO} onClose={onClose} />;
    case 'bill': return <RecurringForm onClose={onClose} />;
    case 'planned': return <PlannedForm onClose={onClose} />;
    case 'adjustment':
      return (
        <Modal title="Balance adjustment" sub="Pick the account whose real balance differs from Onyx." onClose={onClose}>
          <div className="list">
            {state.accounts.filter((a) => a.status === 'active').map((a) => (
              <div key={a.id} className="li" style={{ cursor: 'pointer' }} onClick={() => setAcc(a)}>
                <div className="main"><div className="t1">{a.name}</div><div className="t2">{a.institution}</div></div>
                {a.openingBalance === null && <Badge tone="warn">Balance unknown</Badge>}
              </div>
            ))}
          </div>
        </Modal>
      );
  }
}
