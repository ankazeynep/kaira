import React, { useState } from 'react';
import { Plus, Pencil, FileText, ShoppingCart, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Bar, Check, Empty, Field, KV, Modal, MoneyInput, NumberInput, PageHead, Panel, Select, StatusBadge, Text, useFm, useConfirm } from '../ui/kit';
import { AccountForm } from './Accounts';
import { categoryOptions, accountOptions } from '../ui/forms';
import type { Account, ScheduleRow } from '../domain/types';
import { addInstallmentPurchase, audit, enterStatement, setObligationState, upsert } from '../domain/actions';
import { addMonths, fmtDate, fmtMonth, monthOf, isValidDate } from '../domain/dates';
import { sum, splitInstallments } from '../domain/money';
import { uid } from '../domain/defaults';

export default function Cards() {
  const { state, pic } = useApp();
  const fm = useFm();
  const [edit, setEdit] = useState<Account | 'new' | null>(null);
  const [stmt, setStmt] = useState<Account | null>(null);
  const [inst, setInst] = useState<Account | null>(null);
  const [row, setRow] = useState<{ card: Account; row: ScheduleRow | null } | null>(null);
  return (
    <div className="col gap16">
      <PageHead title="Credit Cards" sub="Purchases count as spending when made and raise the card balance; repayments reduce cash and the balance without counting as spending again."
        actions={<button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add card</button>} />
      <div className="kpis">
        <div className="panel metric"><div className="label">Total owed</div><div className="value">{fm(pic.cardBalanceTotal)}</div><div className="foot">From recorded balances</div></div>
        <div className="panel metric"><div className="label">Scheduled repayments</div><div className="value">{fm(pic.cardScheduledTotal)}</div><div className="foot">Remaining reported installments</div></div>
        <div className="panel metric"><div className="label">Due this month</div><div className="value">{fm(sum(pic.thisMonthOpen.filter((o) => o.sourceType === 'card').map((o) => o.remaining)))}</div></div>
      </div>
      {!pic.cards.length && <Panel><Empty title="No credit cards" action={<button className="btn primary" onClick={() => setEdit('new')}>Add a card</button>} /></Panel>}
      {pic.cards.map((c) => <CardPanel key={c.account.id} c={c} onEdit={() => setEdit(c.account)} onStatement={() => setStmt(c.account)} onInstallment={() => setInst(c.account)} onRow={(r) => setRow({ card: c.account, row: r })} />)}
      {edit && <AccountForm initial={edit === 'new' ? undefined : edit} presetType="credit_card" onClose={() => setEdit(null)} />}
      {stmt && <StatementForm card={stmt} onClose={() => setStmt(null)} />}
      {inst && <InstallmentForm cardId={inst.id} onClose={() => setInst(null)} />}
      {row && <RowForm card={row.card} row={row.row} onClose={() => setRow(null)} />}
    </div>
  );
}

function CardPanel({ c, onEdit, onStatement, onInstallment, onRow }: { c: ReturnType<typeof useApp>['pic']['cards'][number]; onEdit: () => void; onStatement: () => void; onInstallment: () => void; onRow: (r: ScheduleRow | null) => void }) {
  const { state, pic, today } = useApp();
  const { pay } = useUI();
  const fm = useFm();
  const a = c.account;
  const card = a.card!;
  const obls = pic.obligations.filter((o) => o.sourceId === a.id).sort((x, y) => x.month.localeCompare(y.month));
  const statements = state.statements.filter((s) => s.cardId === a.id).sort((x, y) => y.closingDate.localeCompare(x.closingDate));
  const spentThisMonth = sum(state.transactions.filter((t) => t.accountId === a.id && t.kind === 'expense' && monthOf(t.date) === monthOf(today)).map((t) => t.accountAmount));
  const cur = a.currency;
  return (
    <Panel title={<span className="row gap8">{a.name}{!card.activeForSpending && <Badge>Not used for new spending</Badge>}</span>} hint={`${a.institution}${card.statementDay ? ` · statement day ${card.statementDay}` : ''}${card.dueDay ? ` · due day ${card.dueDay}` : ' · due day unknown'}`}
      action={<><button className="btn sm" onClick={onInstallment}><ShoppingCart /> Installment purchase</button><button className="btn sm" onClick={onStatement}><FileText /> Enter statement</button><button className="btn ghost sm" onClick={onEdit}><Pencil /></button></>}>
      <div className="grid">
        <div className="s4 col gap12">
          <div><div className="xs muted">Current balance owed</div><div className="num" style={{ fontSize: 28, fontWeight: 550 }}>{fm(c.balance, { currency: cur })}</div></div>
          <Bar value={c.utilisation ?? (c.available !== null ? c.balance / (c.balance + c.available) : null)} tone={(c.utilisation ?? 0) > 0.7 ? 'warn' : undefined} />
          <KV items={[
            ['Credit limit', card.limit !== null ? fm(card.limit, { currency: cur }) : <span className="muted">Unknown</span>],
            ['Available credit', c.available !== null ? <>{fm(c.available, { currency: cur })}{card.limit === null && <span className="muted xs"> reported</span>}</> : '—'],
            ['Utilisation', c.utilisation !== null ? `${(c.utilisation * 100).toFixed(0)}%` : <span className="muted">Needs limit</span>],
            ['Interest rate', card.apr !== null ? `${card.apr}% / year` : <span className="muted">Unknown</span>],
            ['Spent this month', fm(spentThisMonth, { currency: cur })],
            ['Remaining scheduled', fm(c.scheduled, { currency: cur })],
          ]} />
          {c.discrepancy !== null && c.discrepancy !== 0 && (
            <Banner tone="warn">The installment schedule totals {fm(c.discrepancy, { currency: cur, signed: true })} versus the reported balance{card.reportedBalanceDate ? ` (${fmtDate(card.reportedBalanceDate)})` : ''}. Likely interest, fees or rounding in the bank's schedule. The forecast follows the schedule; reconcile once the next statement arrives.</Banner>
          )}
        </div>
        <div className="s8">
          <div className="row between"><h3>Payment schedule</h3><button className="btn ghost sm" onClick={() => onRow(null)}><Plus /> Add row</button></div>
          <div className="table-wrap mt8" style={{ maxHeight: 340, overflowY: 'auto' }}>
            <table className="t compact">
              <thead><tr><th>Due</th><th>Note</th><th>Status</th><th className="n">Amount</th><th className="n">Remaining</th><th /></tr></thead>
              <tbody>
                {obls.map((o) => {
                  const r = card.schedule.find((x) => x.id === o.rowId);
                  return (
                    <tr key={o.key}>
                      <td>{o.date ? fmtDate(o.date) : <span>{fmtMonth(o.month)} <span className="muted xs">day unknown</span></span>}</td>
                      <td className="sub">{r?.note ?? ''}</td>
                      <td><StatusBadge s={o.status} /></td>
                      <td className="n">{fm(o.amount, { currency: cur })}</td>
                      <td className="n">{o.remaining > 0 ? fm(o.remaining, { currency: cur }) : <span className="muted">–</span>}</td>
                      <td className="n" style={{ whiteSpace: 'nowrap' }}>
                        {o.remaining > 0 && o.status !== 'cancelled' && <button className="btn sm" onClick={() => pay(o)}>Pay</button>}
                        {r && <button className="btn ghost sm icon" onClick={() => onRow(r)} aria-label="Edit row"><Pencil /></button>}
                      </td>
                    </tr>
                  );
                })}
                {!obls.length && <tr><td colSpan={6} className="muted">No scheduled payments. Enter a statement or add rows.</td></tr>}
              </tbody>
              {obls.length > 0 && <tfoot><tr><td colSpan={3}>Total scheduled</td><td className="n">{fm(sum(obls.map((o) => o.amount)), { currency: cur })}</td><td className="n">{fm(sum(obls.map((o) => o.remaining)), { currency: cur })}</td><td /></tr></tfoot>}
            </table>
          </div>
          {statements.length > 0 && (
            <>
              <h3 className="mt16">Statements</h3>
              <div className="list mt8">
                {statements.slice(0, 6).map((s) => (
                  <div key={s.id} className="li"><div className="main"><div className="t1">Closed {fmtDate(s.closingDate)}</div><div className="t2">Due {fmtDate(s.dueDate)}{s.minimumPayment !== null ? ` · minimum ${fm(s.minimumPayment, { currency: cur })}` : ''}{s.interestCharged ? ` · interest ${fm(s.interestCharged, { currency: cur })}` : ''}</div></div><div className="amt">{fm(s.balance, { currency: cur })}</div></div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </Panel>
  );
}

function StatementForm({ card, onClose }: { card: Account; onClose: () => void }) {
  const { dispatch, today, pic } = useApp();
  const fm = useFm();
  const [closing, setClosing] = useState(today);
  const [due, setDue] = useState<string>(card.card?.dueDay ? `${addMonths(monthOf(today), 1)}-${String(card.card.dueDay).padStart(2, '0')}` : '');
  const [balance, setBalance] = useState<number | null>(null);
  const [minimum, setMinimum] = useState<number | null>(null);
  const [interest, setInterest] = useState<number | null>(0);
  const [fees, setFees] = useState<number | null>(0);
  const [create, setCreate] = useState(true);
  const [recordGap, setRecordGap] = useState(false);
  const ledger = -(pic.bal.get(card.id)?.balance ?? 0);
  const gap = balance !== null ? balance - ledger - (interest ?? 0) - (fees ?? 0) : 0;
  return (
    <Modal wide title={`Enter statement — ${card.name}`} sub="Record the statement to match your records, add interest and fees, and create or update the payment due." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={balance === null || !isValidDate(closing)} onClick={() => dispatch((s) => enterStatement(s, { cardId: card.id, periodStart: null, closingDate: closing, dueDate: due || null, balance: balance!, minimumPayment: minimum, interest: interest ?? 0, fees: fees ?? 0, createObligation: create, recordUnrecorded: recordGap && gap > 0 ? gap : 0 }), 'Statement recorded') && onClose()}>Save statement</button></>}>
      <div className="form-grid">
        <Field label="Closing date"><Text type="date" value={closing} onChange={setClosing} /></Field>
        <Field label="Payment due date"><Text type="date" value={due} onChange={setDue} /></Field>
        <Field label="Statement balance"><MoneyInput value={balance} onChange={setBalance} allowNull currency={card.currency} autoFocus /></Field>
        <Field label="Minimum payment"><MoneyInput value={minimum} onChange={setMinimum} allowNull currency={card.currency} /></Field>
        <Field label="Interest charged"><MoneyInput value={interest} onChange={setInterest} allowNull currency={card.currency} /></Field>
        <Field label="Fees charged"><MoneyInput value={fees} onChange={setFees} allowNull currency={card.currency} /></Field>
        <div className="full"><Check checked={create} onChange={setCreate} label="Create a payment for the due month if none is scheduled" /></div>
        {balance !== null && gap !== 0 && (
          <div className="full col gap8">
            <Banner tone="warn">After interest and fees, the statement differs from recorded card activity by {fm(gap, { currency: card.currency, signed: true })}. {gap > 0 ? 'You may have unrecorded purchases.' : 'You may have recorded purchases that post next cycle, or a refund.'}</Banner>
            {gap > 0 && <Check checked={recordGap} onChange={setRecordGap} label="Record the difference as unrecorded spending (you can recategorise it later)" />}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function InstallmentForm({ cardId, onClose }: { cardId: string | null; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const fm = useFm();
  const [name, setName] = useState('');
  const [price, setPrice] = useState<number | null>(null);
  const [down, setDown] = useState<number | null>(0);
  const [count, setCount] = useState<number | null>(6);
  const [fees, setFees] = useState<number | null>(0);
  const [date, setDate] = useState(today);
  const [first, setFirst] = useState(addMonths(monthOf(today), 1));
  const [card, setCard] = useState<string>(cardId ?? '');
  const [cat, setCat] = useState<string>('');
  const [acc, setAcc] = useState<string>(state.settings.defaultAccountId ?? '');
  const financed = (price ?? 0) - (down ?? 0) + (fees ?? 0);
  const parts = count && count > 0 && financed > 0 ? splitInstallments(financed, count) : [];
  const ok = name.trim() && price && count && financed > 0 && (card || acc);
  return (
    <Modal wide title="Installment purchase" sub="The full price counts as spending on the purchase date. Installments are scheduled; cash leaves only as each one is paid." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => dispatch((s) => addInstallmentPurchase(s, { name, price: price!, purchaseDate: date, downPayment: down ?? 0, count: count!, fees: fees ?? 0, firstMonth: first, cardId: card || null, lender: '', categoryId: cat || null, accountId: acc || null }), 'Installment purchase recorded') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="What was bought" full><Text value={name} onChange={setName} autoFocus /></Field>
        <Field label="Total price"><MoneyInput value={price} onChange={setPrice} allowNull /></Field>
        <Field label="Purchase date"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Financed through"><Select value={card} onChange={setCard} options={[...state.accounts.filter((a) => a.type === 'credit_card').map((a) => [a.id, a.name] as [string, string])]} placeholder="Store / lender financing (not a card)" /></Field>
        <Field label="Category"><Select value={cat} onChange={setCat} options={categoryOptions(state, 'expense')} placeholder="Choose…" /></Field>
        <Field label="Installments"><NumberInput value={count} onChange={(v) => setCount(v === null ? null : Math.max(1, Math.round(v)))} min={1} max={60} /></Field>
        <Field label="First installment month"><input className="input" type="month" value={first} onChange={(e) => setFirst(e.target.value)} /></Field>
        <Field label="Down payment"><MoneyInput value={down} onChange={setDown} allowNull /></Field>
        <Field label="Fees / financing charges"><MoneyInput value={fees} onChange={setFees} allowNull /></Field>
        {(!card || (down ?? 0) > 0) && <Field label={card ? 'Down payment from' : 'Payments from'}><Select value={acc} onChange={setAcc} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Choose…" /></Field>}
        {parts.length > 0 && <div className="full small sub">{count} × {fm(parts[0])}{parts[parts.length - 1] !== parts[0] ? ` (last ${fm(parts[parts.length - 1])})` : ''} = {fm(financed)} · final payment {fmtMonth(addMonths(first, parts.length - 1))}</div>}
      </div>
    </Modal>
  );
}

function RowForm({ card, row, onClose }: { card: Account; row: ScheduleRow | null; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [confirmEl, confirm] = useConfirm();
  const [month, setMonth] = useState(row?.month ?? addMonths(monthOf(today), 1));
  const [date, setDate] = useState(row?.date ?? '');
  const [amount, setAmount] = useState<number | null>(row?.amount ?? null);
  const [note, setNote] = useState(row?.note ?? '');
  const key = row ? `card:${card.id}:${row.id}` : '';
  const paid = row ? (state.obligationStates[key]?.payments.length ?? 0) > 0 : false;
  const save = () => {
    const r: ScheduleRow = { ...(row ?? { id: uid('row') }), month: date ? monthOf(date) : month, date: date || null, amount: amount!, note };
    const c = state.accounts.find((a) => a.id === card.id)!;
    const sched = row ? c.card!.schedule.map((x) => (x.id === row.id ? r : x)) : [...c.card!.schedule, r];
    dispatch((s) => audit(upsert(s, 'accounts', { ...c, card: { ...c.card!, schedule: sched } }), row ? 'update' : 'create', 'card-row', r.id, `${card.name} ${r.month} ${r.amount / 100}`), 'Schedule updated') && onClose();
  };
  return (
    <Modal title={row ? 'Edit scheduled payment' : 'Add scheduled payment'} sub={card.name} onClose={onClose}
      foot={<>
        {row && <button className="btn danger" onClick={() => confirm({ title: 'Remove from schedule?', body: paid ? 'This row has recorded payments; mark it cancelled instead so history stays intact.' : 'The row is removed from the schedule and forecast.', danger: true, confirmLabel: paid ? 'Mark cancelled' : 'Remove', onConfirm: () => {
          if (paid) dispatch((s) => setObligationState(s, key, { status: 'cancelled' }), 'Marked cancelled');
          else { const c = state.accounts.find((a) => a.id === card.id)!; dispatch((s) => upsert(s, 'accounts', { ...c, card: { ...c.card!, schedule: c.card!.schedule.filter((x) => x.id !== row.id) } }), 'Row removed'); }
          onClose();
        } })}><Trash2 /> Remove</button>}
        <span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!amount} onClick={save}>Save</button></>}>
      {confirmEl}
      <div className="form-grid">
        <Field label="Month"><input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        <Field label="Exact due date (optional)"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} allowNull currency={card.currency} /></Field>
        <Field label="Note"><Text value={note} onChange={setNote} /></Field>
      </div>
    </Modal>
  );
}
