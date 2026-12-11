import React, { useMemo, useState } from 'react';
import { Plus, Scale, Pencil, Archive } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Check, Drawer, Empty, Field, KV, Modal, MoneyInput, PageHead, Panel, Select, Seg, Text, useFm, cx } from '../ui/kit';
import { ReconcileDialog, accName } from '../ui/forms';
import type { Account, AccountType } from '../domain/types';
import { makeAccount, makeCard } from '../domain/builders';
import { audit, upsert } from '../domain/actions';
import { fmtDate, dayDiff } from '../domain/dates';
import { toPrimary, effects } from '../domain/ledger';
import { sum } from '../domain/money';

export const TYPE_LABEL: Record<AccountType, string> = {
  current: 'Current account', business: 'Business account', savings: 'Savings', cash: 'Cash', fx: 'Foreign currency', credit_card: 'Credit card',
  investment: 'Investment', brokerage: 'Brokerage', retirement: 'Retirement', wallet: 'Digital wallet', other: 'Other',
};

export default function Accounts() {
  const { state, pic } = useApp();
  const fm = useFm();
  const [edit, setEdit] = useState<Account | null | 'new'>(null);
  const [rec, setRec] = useState<Account | null>(null);
  const [detail, setDetail] = useState<Account | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const accs = state.accounts.filter((a) => showArchived || a.status === 'active');
  const groups: [string, Account[]][] = [
    ['Cash & bank', accs.filter((a) => ['current', 'business', 'cash', 'wallet', 'fx', 'other'].includes(a.type))],
    ['Savings', accs.filter((a) => a.type === 'savings')],
    ['Credit cards', accs.filter((a) => a.type === 'credit_card')],
    ['Investments', accs.filter((a) => ['investment', 'brokerage', 'retirement'].includes(a.type))],
  ];
  return (
    <div className="col gap16">
      <PageHead title="Accounts" sub="Balances are calculated from opening balance plus recorded transactions. Reconcile against your bank to keep them exact."
        actions={<><Check checked={showArchived} onChange={setShowArchived} label="Show archived" /><button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add account</button></>} />
      <div className="kpis">
        <div className="panel metric"><div className="label">Liquid cash</div><div className="value">{fm(pic.liq.total)}</div><div className="foot">{pic.liq.byAccount.length} accounts{pic.liq.unknownAccounts.length ? ` · ${pic.liq.unknownAccounts.length} unknown` : ''}</div></div>
        <div className="panel metric"><div className="label">Earmarked</div><div className="value">{fm(pic.earmarked)}</div><div className="foot">Reserved in savings funds</div></div>
        <div className="panel metric"><div className="label">Unrestricted</div><div className="value">{fm(pic.unrestricted)}</div><div className="foot">Liquid minus earmarked</div></div>
        <div className="panel metric"><div className="label">Card balances</div><div className="value">{fm(pic.cardBalanceTotal)}</div><div className="foot">Owed on credit cards</div></div>
      </div>
      {!state.accounts.length && <Panel><Empty title="No accounts yet" action={<button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add your first account</button>}>Start with the account your salary arrives in and any credit cards you use.</Empty></Panel>}
      {groups.filter(([, l]) => l.length).map(([g, list]) => (
        <Panel key={g} title={g} className="solid">
          <div className="list">
            {list.map((a) => {
              const b = pic.bal.get(a.id)!;
              const card = a.type === 'credit_card';
              const stale = a.lastReconciled ? dayDiff(a.lastReconciled.date, pic.today) : null;
              return (
                <div key={a.id} className="li" style={{ cursor: 'pointer' }} onClick={() => setDetail(a)}>
                  <div className="main">
                    <div className="t1">{a.name} {a.status === 'archived' && <Badge>Archived</Badge>} {a.scope === 'business' && <Badge>Business</Badge>}</div>
                    <div className="t2">{a.institution || TYPE_LABEL[a.type]} · {a.currency}{a.lastReconciled ? ` · reconciled ${fmtDate(a.lastReconciled.date)}` : ' · never reconciled'}{!a.includeInLiquidity && !card ? ' · excluded from liquidity' : ''}</div>
                  </div>
                  {!b.known ? <Badge tone="warn">Balance unknown</Badge> : stale !== null && stale > 45 ? <Badge>Reconcile due</Badge> : null}
                  <div className="amt" style={{ minWidth: 130 }}>
                    {b.known ? <span className={cx(!card && b.balance < 0 && 'neg')}>{card ? fm(-b.balance, { currency: a.currency }) : fm(b.balance, { currency: a.currency })}</span> : <span className="muted">—</span>}
                    {card && <div className="xs muted">owed</div>}
                    {a.currency !== state.settings.primaryCurrency && b.known && <div className="xs muted">{fm(toPrimary(state.settings, b.balance, a.currency))}</div>}
                  </div>
                  <button className="btn sm" onClick={(e) => { e.stopPropagation(); setRec(a); }}><Scale /> Reconcile</button>
                </div>
              );
            })}
          </div>
        </Panel>
      ))}
      {edit && <AccountForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {rec && <ReconcileDialog account={rec} onClose={() => setRec(null)} />}
      {detail && <AccountDrawer a={state.accounts.find((x) => x.id === detail.id) ?? detail} onClose={() => setDetail(null)} onEdit={() => { setEdit(detail); setDetail(null); }} onReconcile={() => { setRec(detail); setDetail(null); }} />}
    </div>
  );
}

function AccountDrawer({ a, onClose, onEdit, onReconcile }: { a: Account; onClose: () => void; onEdit: () => void; onReconcile: () => void }) {
  const { state, pic } = useApp();
  const { open } = useUI();
  const fm = useFm();
  const b = pic.bal.get(a.id)!;
  const txs = useMemo(() => state.transactions.filter((t) => t.accountId === a.id || t.toAccountId === a.id).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 40), [state.transactions, a.id]);
  const delta = (t: typeof txs[number]) => sum(effects(t).filter((e) => e.accountId === a.id).map((e) => e.delta));
  return (
    <Drawer title={a.name} sub={`${TYPE_LABEL[a.type]} · ${a.institution || 'No institution'} · ${a.currency}`} onClose={onClose}
      foot={<><button className="btn" onClick={onEdit}><Pencil /> Edit</button><button className="btn primary" onClick={onReconcile}><Scale /> Reconcile</button></>}>
      <KV items={[
        ['Balance', b.known ? fm(a.type === 'credit_card' ? -b.balance : b.balance, { currency: a.currency }) : 'Unknown'],
        ['Opening balance', a.openingBalance === null ? 'Unknown' : `${fm(a.type === 'credit_card' ? -a.openingBalance : a.openingBalance, { currency: a.currency })} on ${fmtDate(a.openingDate)}`],
        ['Recorded activity', fm(b.activity, { currency: a.currency, signed: true })],
        ['Last reconciled', a.lastReconciled ? `${fmtDate(a.lastReconciled.date)} · ${fm(a.type === 'credit_card' ? -a.lastReconciled.balance : a.lastReconciled.balance, { currency: a.currency })}` : 'Never'],
        ['In liquidity', a.includeInLiquidity ? 'Yes' : 'No'],
        ['In net worth', a.includeInNetWorth ? 'Yes' : 'No'],
      ]} />
      {!b.known && <div className="mt16"><Banner tone="warn">This balance is unknown, so the account is excluded from cash totals and the forecast. Reconcile it once to establish a starting balance.</Banner></div>}
      <h3 className="mt24">Recent transactions</h3>
      <div className="list mt8">
        {txs.map((t) => {
          const d = delta(t);
          return (
            <div key={t.id} className="li" style={{ cursor: 'pointer' }} onClick={() => open({ t: 'tx', tx: t })}>
              <div className="main"><div className="t1">{t.description}</div><div className="t2">{fmtDate(t.date)}{t.kind === 'transfer' ? ` · ${t.accountId === a.id ? '→ ' + accName(state, t.toAccountId) : '← ' + accName(state, t.accountId)}` : ''}{t.excludeFromBalance ? ' · history only' : ''}</div></div>
              <div className={cx('amt', d > 0 && 'pos')}>{fm(d, { currency: a.currency, signed: true })}</div>
            </div>
          );
        })}
        {!txs.length && <p className="muted small">No transactions.</p>}
      </div>
    </Drawer>
  );
}

export function AccountForm({ initial, onClose, presetType }: { initial?: Account; onClose: () => void; presetType?: AccountType }) {
  const { state, dispatch, today } = useApp();
  const [a, setA] = useState<Account>(() => initial ?? makeAccount({ name: '', type: presetType ?? 'current', openingDate: today, currency: state.settings.primaryCurrency, card: presetType === 'credit_card' ? makeCard() : undefined }));
  const set = (p: Partial<Account>) => setA((x) => ({ ...x, ...p }));
  const isCard = a.type === 'credit_card';
  const [known, setKnown] = useState(a.openingBalance !== null);
  const used = initial && state.transactions.some((t) => t.accountId === initial.id || t.toAccountId === initial.id);
  const save = () => {
    const acc: Account = { ...a, openingBalance: known ? a.openingBalance ?? 0 : null, card: isCard ? a.card ?? makeCard() : a.card };
    if (dispatch((s) => audit(upsert(s, 'accounts', acc), initial ? 'update' : 'create', 'account', acc.id, acc.name), initial ? 'Account updated' : 'Account added')) onClose();
  };
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'Add account'} onClose={onClose}
      foot={<>
        {initial && <button className="btn" onClick={() => set({ status: a.status === 'active' ? 'archived' : 'active' })}><Archive /> {a.status === 'active' ? 'Archive' : 'Restore'}</button>}
        <span className="grow" />
        <button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!a.name.trim()} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={a.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Institution"><Text value={a.institution} onChange={(v) => set({ institution: v })} /></Field>
        <Field label="Type"><Select value={a.type} onChange={(v) => set({ type: v, includeInLiquidity: v !== 'credit_card' && !['investment', 'brokerage', 'retirement'].includes(v), card: v === 'credit_card' ? a.card ?? makeCard() : a.card })} options={(Object.keys(TYPE_LABEL) as AccountType[]).map((t) => [t, TYPE_LABEL[t]])} /></Field>
        <Field label="Currency" help={used && initial?.currency !== a.currency ? 'Changing currency of an account with transactions is not recommended.' : undefined}><Select value={a.currency} onChange={(v) => set({ currency: v })} options={state.settings.currencies.map((c) => [c, c])} /></Field>
        <Field label="Opening balance" full help={isCard ? 'Amount owed on the opening date, as a positive number.' : 'The balance on the opening date. Choose unknown if you do not know it yet — it will be excluded from totals until reconciled.'}>
          <div className="row gap8">
            <Seg value={known ? 'k' : 'u'} options={[['k', 'Known'], ['u', 'Unknown']]} onChange={(v) => setKnown(v === 'k')} />
            {known && <div className="grow"><MoneyInput value={a.openingBalance === null ? null : isCard ? -a.openingBalance : a.openingBalance} onChange={(v) => set({ openingBalance: v === null ? 0 : isCard ? -v : v })} currency={a.currency} allowNegative={!isCard} /></div>}
          </div>
        </Field>
        <Field label="Opening date"><Text type="date" value={a.openingDate} onChange={(v) => set({ openingDate: v })} /></Field>
        <Field label="Scope"><Seg value={a.scope} options={[['personal', 'Personal'], ['business', 'Business']]} onChange={(v) => set({ scope: v })} /></Field>
        <div className="full row wrap gap16">
          {!isCard && <Check checked={a.includeInLiquidity} onChange={(v) => set({ includeInLiquidity: v })} label="Count as available cash" />}
          <Check checked={a.includeInNetWorth} onChange={(v) => set({ includeInNetWorth: v })} label="Include in net worth" />
          <Check checked={state.settings.defaultAccountId === a.id} onChange={(v) => dispatch((s) => ({ ...s, settings: { ...s.settings, defaultAccountId: v ? a.id : null } }))} label="Default account" />
        </div>
        {isCard && a.card && (
          <>
            <Field label="Credit limit" help="Leave empty if unknown."><MoneyInput value={a.card.limit} onChange={(v) => set({ card: { ...a.card!, limit: v } })} allowNull currency={a.currency} /></Field>
            <Field label="Reported available credit"><MoneyInput value={a.card.reportedAvailable} onChange={(v) => set({ card: { ...a.card!, reportedAvailable: v, reportedAvailableDate: today } })} allowNull currency={a.currency} /></Field>
            <Field label="Reported outstanding balance"><MoneyInput value={a.card.reportedBalance} onChange={(v) => set({ card: { ...a.card!, reportedBalance: v, reportedBalanceDate: today } })} allowNull currency={a.currency} /></Field>
            <Field label="Annual interest rate %" help="Never assumed — leave empty if unknown."><input className="input num" inputMode="decimal" value={a.card.apr ?? ''} onChange={(e) => set({ card: { ...a.card!, apr: e.target.value === '' ? null : Number(e.target.value.replace(',', '.')) } })} /></Field>
            <Field label="Statement day"><input className="input num" inputMode="numeric" value={a.card.statementDay ?? ''} onChange={(e) => set({ card: { ...a.card!, statementDay: e.target.value === '' ? null : Math.min(31, Math.max(1, +e.target.value)) } })} /></Field>
            <Field label="Payment due day"><input className="input num" inputMode="numeric" value={a.card.dueDay ?? ''} onChange={(e) => set({ card: { ...a.card!, dueDay: e.target.value === '' ? null : Math.min(31, Math.max(1, +e.target.value)) } })} /></Field>
            <Field label="Minimum payment %"><input className="input num" inputMode="decimal" value={a.card.minPaymentPct ?? ''} onChange={(e) => set({ card: { ...a.card!, minPaymentPct: e.target.value === '' ? null : Number(e.target.value) } })} /></Field>
            <Field label="Late fee"><MoneyInput value={a.card.lateFee} onChange={(v) => set({ card: { ...a.card!, lateFee: v } })} allowNull currency={a.currency} /></Field>
            <div className="full"><Check checked={a.card.activeForSpending} onChange={(v) => set({ card: { ...a.card!, activeForSpending: v } })} label="Card is active for new spending" /></div>
          </>
        )}
        <Field label="Notes" full><textarea className="input" value={a.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
