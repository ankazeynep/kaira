import React, { useState } from 'react';
import { Plus, Pencil, ShoppingCart, BadgeCheck } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Empty, Field, KV, Modal, MoneyInput, NumberInput, PageHead, Panel, Select, Seg, StatusBadge, Text, useFm, useConfirm } from '../ui/kit';
import { BarChart } from '../ui/charts';
import { accountOptions } from '../ui/forms';
import { InstallmentForm } from './Cards';
import type { Loan, LoanType } from '../domain/types';
import { makeLoan, equalRows } from '../domain/builders';
import { audit, regenerateLoanSchedule, settleLoan, upsert } from '../domain/actions';
import { addMonths, fmtDate, fmtMonth, fmtMonthShort, monthOf, dayInMonth } from '../domain/dates';
import { sum } from '../domain/money';
import { toPrimary } from '../domain/ledger';

const LOAN_TYPE: Record<LoanType, string> = { personal: 'Personal', business: 'Business', vehicle: 'Vehicle', mortgage: 'Mortgage', education: 'Education', informal: 'Informal', installment_purchase: 'Installment purchase', other: 'Other' };

export default function Loans() {
  const { state, pic, today } = useApp();
  const fm = useFm();
  const [edit, setEdit] = useState<Loan | 'new' | null>(null);
  const [inst, setInst] = useState(false);
  const [settle, setSettle] = useState<Loan | null>(null);
  const [showDone, setShowDone] = useState(false);
  const loans = state.loans.filter((l) => showDone || l.status === 'active');
  const cm = monthOf(today);
  const months = Array.from({ length: 24 }, (_, i) => addMonths(cm, i));
  const debtBy = (m: string, t: 'card' | 'loan') => sum(pic.obligations.filter((o) => o.month === m && o.sourceType === t && o.status !== 'cancelled' && o.status !== 'waived').map((o) => toPrimary(state.settings, o.remaining || (o.status === 'paid' ? 0 : o.amount), o.currency)));
  const lastMonth = pic.open.filter((o) => o.sourceType === 'card' || o.sourceType === 'loan').reduce((a, o) => (o.month > a ? o.month : a), '');
  return (
    <div className="col gap16">
      <PageHead title="Loans & Debt" sub="Every loan and financed purchase with its schedule. Payments are tracked per installment; unknown principal and rates are never guessed."
        actions={<><button className="btn" onClick={() => setInst(true)}><ShoppingCart /> Installment purchase</button><button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add loan</button></>} />
      <div className="kpis">
        <div className="panel metric"><div className="label">Remaining loan repayments</div><div className="value">{fm.whole(pic.loanScheduledTotal)}</div><div className="foot">Scheduled installments, not principal</div></div>
        <div className="panel metric"><div className="label">Known outstanding principal</div><div className="value">{fm.whole(pic.loanPrincipalKnown)}</div><div className="foot">{pic.loansMissingPrincipal ? `${pic.loansMissingPrincipal} loan(s) with unknown principal` : 'All principals known'}</div></div>
        <div className="panel metric"><div className="label">All scheduled debt</div><div className="value">{fm.whole(pic.scheduledCommitments)}</div><div className="foot">Cards + loans</div></div>
        <div className="panel metric"><div className="label">Last scheduled payment</div><div className="value" style={{ fontSize: 20 }}>{lastMonth ? fmtMonth(lastMonth, true) : '—'}</div><div className="foot">Debt-free on current schedules</div></div>
      </div>
      <Panel title="Required debt payments by month" hint="Remaining amounts; card and loan installments">
        <BarChart labels={months.map(fmtMonthShort)} fmt={fm.short} groups={[[{ name: 'Loans', values: months.map((m) => debtBy(m, 'loan')), shade: 0.9 }, { name: 'Cards', values: months.map((m) => debtBy(m, 'card')), shade: 0.45 }]]} height={200} />
      </Panel>
      <div className="row between"><span /><label className="check"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show completed</label></div>
      {!loans.length && <Panel><Empty title="No loans" action={<button className="btn primary" onClick={() => setEdit('new')}>Add a loan</button>} /></Panel>}
      {loans.map((l) => <LoanPanel key={l.id} l={l} onEdit={() => setEdit(l)} onSettle={() => setSettle(l)} />)}
      {edit && <LoanForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {inst && <InstallmentForm cardId={null} onClose={() => setInst(false)} />}
      {settle && <SettleForm loan={settle} onClose={() => setSettle(null)} />}
    </div>
  );
}

function LoanPanel({ l, onEdit, onSettle }: { l: Loan; onEdit: () => void; onSettle: () => void }) {
  const { pic } = useApp();
  const { pay } = useUI();
  const fm = useFm();
  const obls = pic.obligations.filter((o) => o.sourceId === l.id).sort((a, b) => a.month.localeCompare(b.month));
  const open = obls.filter((o) => o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived');
  const paidCount = l.paidBefore + obls.filter((o) => o.status === 'paid').length;
  const total = l.termInstallments ?? l.paidBefore + l.schedule.length;
  const cur = l.currency;
  const next = open[0];
  const last = obls[obls.length - 1];
  return (
    <Panel title={<span className="row gap8">{l.name}<Badge>{LOAN_TYPE[l.type]}</Badge>{l.status !== 'active' && <Badge tone="pos">{l.status}</Badge>}{l.scope === 'business' && <Badge>Business</Badge>}</span>} hint={`${l.lender}${l.paymentDay ? ` · day ${l.paymentDay}` : ' · payment day unknown'}`}
      action={<>{l.status === 'active' && <button className="btn sm" onClick={onSettle}><BadgeCheck /> Settle early</button>}<button className="btn ghost sm" onClick={onEdit}><Pencil /> Edit</button></>}>
      <div className="grid">
        <div className="s4 col gap12">
          <div><div className="xs muted">Remaining repayments</div><div className="num" style={{ fontSize: 26, fontWeight: 550 }}>{fm(sum(open.map((o) => o.remaining)), { currency: cur })}</div><div className="xs muted">{open.length} installment{open.length === 1 ? '' : 's'} left · {paidCount} of {total} paid</div></div>
          <div className="bar"><i style={{ width: `${Math.min(100, (paidCount / Math.max(1, total)) * 100)}%` }} /></div>
          <KV items={[
            ['Installment', next ? fm(next.amount, { currency: cur }) : '—'],
            ['Next due', next ? (next.date ? fmtDate(next.date) : `${fmtMonth(next.month)} (day unknown)`) : '—'],
            ['Final payment', last ? fmtMonth(last.month, true) : '—'],
            ['Outstanding principal', l.outstandingPrincipal !== null ? fm(l.outstandingPrincipal, { currency: cur }) : <span className="warn">Unknown</span>],
            ['Original principal', l.originalPrincipal !== null ? fm(l.originalPrincipal, { currency: cur }) : <span className="muted">Unknown</span>],
            ['Interest rate', l.rate !== null ? `${l.rate}%${l.rateType ? ` ${l.rateType}` : ''}` : <span className="muted">Unknown</span>],
            ...(l.settlementQuote ? [['Settlement quote', `${fm(l.settlementQuote.amount, { currency: cur })} (${fmtDate(l.settlementQuote.date)})`] as [string, string]] : []),
          ]} />
          {l.outstandingPrincipal === null && <p className="xs muted">Principal unknown: remaining repayments include interest, so net worth shows as incomplete and early-settlement savings cannot be calculated.</p>}
        </div>
        <div className="s8">
          <div className="table-wrap" style={{ maxHeight: 330, overflowY: 'auto' }}>
            <table className="t compact">
              <thead><tr><th>#</th><th>Due</th><th>Status</th><th className="n">Amount</th><th className="n">Principal / interest</th><th className="n">Remaining</th><th /></tr></thead>
              <tbody>
                {obls.map((o) => (
                  <tr key={o.key}>
                    <td className="muted">{o.installment ? `${o.installment.n}/${o.installment.of}` : ''}</td>
                    <td>{o.date ? fmtDate(o.date) : <>{fmtMonth(o.month)} <span className="xs muted">day ?</span></>}</td>
                    <td><StatusBadge s={o.status} /></td>
                    <td className="n">{fm(o.amount, { currency: cur })}</td>
                    <td className="n sub">{o.principal !== null && o.principal !== undefined ? `${fm.whole(o.principal, cur)} / ${fm.whole(o.interest ?? 0, cur)}` : '—'}</td>
                    <td className="n">{o.remaining > 0 ? fm(o.remaining, { currency: cur }) : '–'}</td>
                    <td className="n">{o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived' && <button className="btn sm" onClick={() => pay(o)}>Pay</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Panel>
  );
}

function LoanForm({ initial, onClose }: { initial?: Loan; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [l, setL] = useState<Loan>(() => initial ?? makeLoan({ name: '', lender: '', currency: state.settings.primaryCurrency, startDate: today }));
  const set = (p: Partial<Loan>) => setL((x) => ({ ...x, ...p }));
  const [gen, setGen] = useState({ first: addMonths(monthOf(today), 1), count: 12 as number | null, amount: null as number | null, mode: (initial?.schedule.length ? 'keep' : 'equal') as 'keep' | 'equal' | 'annuity' });
  const canAnnuity = l.outstandingPrincipal !== null && l.rate !== null;
  const save = () => {
    let loan = { ...l };
    if (l.paymentDay) loan = { ...loan, schedule: loan.schedule.map((r) => ({ ...r, date: r.date ?? dayInMonth(r.month, l.paymentDay!) })) };
    dispatch((s) => {
      let n = audit(upsert(s, 'loans', loan), initial ? 'update' : 'create', 'loan', loan.id, loan.name);
      if (gen.mode === 'equal' && gen.count && gen.amount) {
        if (initial) n = regenerateLoanSchedule(n, loan.id, { first: gen.first, count: gen.count, amount: gen.amount });
        else n = upsert(n, 'loans', { ...loan, schedule: equalRows(gen.first, gen.count, gen.amount, undefined, l.paymentDay) });
      }
      if (gen.mode === 'annuity' && gen.count && canAnnuity) n = regenerateLoanSchedule(n, loan.id, { first: gen.first, count: gen.count, principal: l.outstandingPrincipal!, rate: l.rate! });
      return n;
    }, 'Loan saved') && onClose();
  };
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'Add loan'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!l.name.trim()} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={l.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Lender"><Text value={l.lender} onChange={(v) => set({ lender: v })} /></Field>
        <Field label="Type"><Select value={l.type} onChange={(v) => set({ type: v })} options={(Object.keys(LOAN_TYPE) as LoanType[]).map((t) => [t, LOAN_TYPE[t]])} /></Field>
        <Field label="Scope"><Seg value={l.scope} onChange={(v) => set({ scope: v })} options={[['personal', 'Personal'], ['business', 'Business']]} /></Field>
        <Field label="Outstanding principal" help="Leave empty if unknown."><MoneyInput value={l.outstandingPrincipal} onChange={(v) => set({ outstandingPrincipal: v, outstandingAsOf: today })} allowNull currency={l.currency} /></Field>
        <Field label="Original principal"><MoneyInput value={l.originalPrincipal} onChange={(v) => set({ originalPrincipal: v })} allowNull currency={l.currency} /></Field>
        <Field label="Interest rate % per year" help="Leave empty if unknown — never assumed."><NumberInput value={l.rate} onChange={(v) => set({ rate: v })} min={0} max={500} /></Field>
        <Field label="Rate type"><Seg value={l.rateType ?? 'unknown'} onChange={(v) => set({ rateType: v === 'unknown' ? null : (v as 'fixed' | 'variable') })} options={[['fixed', 'Fixed'], ['variable', 'Variable'], ['unknown', 'Unknown']]} /></Field>
        <Field label="Total installments"><NumberInput value={l.termInstallments} onChange={(v) => set({ termInstallments: v === null ? null : Math.round(v) })} min={1} /></Field>
        <Field label="Paid before tracking"><NumberInput value={l.paidBefore} onChange={(v) => set({ paidBefore: Math.max(0, Math.round(v ?? 0)) })} min={0} /></Field>
        <Field label="Payment day" help="Applied to installments without an exact date."><NumberInput value={l.paymentDay} onChange={(v) => set({ paymentDay: v === null ? null : Math.round(v) })} min={1} max={31} /></Field>
        <Field label="Paid from"><Select value={l.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Not set" /></Field>
        <Field label="Early repayment fee %"><NumberInput value={l.earlyRepaymentFeePct} onChange={(v) => set({ earlyRepaymentFeePct: v })} min={0} /></Field>
        <Field label="Collateral"><Text value={l.collateral} onChange={(v) => set({ collateral: v })} /></Field>
        <Field label="Settlement quote" help="Amount the lender quoted to close the loan today.">
          <div className="row gap8"><MoneyInput value={l.settlementQuote?.amount ?? null} onChange={(v) => set({ settlementQuote: v === null ? null : { amount: v, date: today, fee: null } })} allowNull currency={l.currency} /></div>
        </Field>
        <Field label="Status"><Seg value={l.status} onChange={(v) => set({ status: v })} options={[['active', 'Active'], ['completed', 'Completed'], ['refinanced', 'Refinanced'], ['closed', 'Closed']]} /></Field>
        <Field label="Schedule" full help={l.schedule.length ? `${l.schedule.length} rows. Rows with recorded payments are always kept.` : 'No schedule yet.'}>
          <Seg value={gen.mode} onChange={(v) => setGen({ ...gen, mode: v })} options={[...(l.schedule.length ? [['keep', 'Keep current']] as ['keep', string][] : []), ['equal', 'Equal installments'], ...(canAnnuity ? [['annuity', 'Calculate from principal & rate']] as ['annuity', string][] : [])]} />
        </Field>
        {gen.mode !== 'keep' && (
          <>
            <Field label="First installment month"><input className="input" type="month" value={gen.first} onChange={(e) => setGen({ ...gen, first: e.target.value })} /></Field>
            <Field label="Number of installments"><NumberInput value={gen.count} onChange={(v) => setGen({ ...gen, count: v === null ? null : Math.round(v) })} min={1} max={480} /></Field>
            {gen.mode === 'equal' && <Field label="Installment amount"><MoneyInput value={gen.amount} onChange={(v) => setGen({ ...gen, amount: v })} allowNull currency={l.currency} /></Field>}
          </>
        )}
        <Field label="Notes" full><textarea className="input" value={l.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function SettleForm({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const { state, pic, dispatch, today } = useApp();
  const fm = useFm();
  const [confirmEl, confirm] = useConfirm();
  const [amount, setAmount] = useState<number | null>(loan.settlementQuote?.amount ?? null);
  const [date, setDate] = useState(today);
  const [acc, setAcc] = useState(loan.accountId ?? state.settings.defaultAccountId ?? '');
  const remaining = sum(pic.open.filter((o) => o.sourceId === loan.id).map((o) => o.remaining));
  const saving = amount !== null ? remaining - amount : null;
  return (
    <Modal title={`Settle ${loan.name} early`} sub="Records a single payment and closes all remaining installments." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!amount || !acc} onClick={() => confirm({ title: 'Close this loan?', body: `Pays ${fm(amount!, { currency: loan.currency })} from ${state.accounts.find((a) => a.id === acc)?.name} and marks remaining installments as settled.`, confirmLabel: 'Settle loan', onConfirm: () => dispatch((s) => settleLoan(s, loan.id, amount!, date, acc), 'Loan settled') && onClose() })}>Settle</button></>}>
      {confirmEl}
      <div className="form-grid">
        <Field label="Settlement amount" help="Use the lender's quote."><MoneyInput value={amount} onChange={setAmount} allowNull currency={loan.currency} /></Field>
        <Field label="Date"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Paid from" full><Select value={acc} onChange={setAcc} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Choose…" /></Field>
      </div>
      <div className="mt16"><KV items={[['Remaining scheduled repayments', fm(remaining, { currency: loan.currency })], ['Difference vs continuing', saving !== null ? fm(saving, { currency: loan.currency, signed: true }) : 'Enter a quote']]} /></div>
      {saving !== null && <div className="mt12"><Banner>{saving > 0 ? `Settling saves ${fm(saving, { currency: loan.currency })} in future payments, but uses cash now — check Can I Afford This? first.` : 'The quote is not lower than the remaining repayments; settling has no saving.'}</Banner></div>}
    </Modal>
  );
}
