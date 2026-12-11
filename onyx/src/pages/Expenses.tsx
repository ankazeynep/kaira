import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Bar, Empty, PageHead, Panel, StatusBadge, Table, Tabs, useFm, useConfirm } from '../ui/kit';
import { PlannedForm, RecurringForm, catName } from '../ui/forms';
import type { PlannedExpense, RecurringExpense } from '../domain/types';
import { allowanceAmount, allowanceSpent } from '../domain/forecast';
import { FREQ_LABEL, monthlyEquivalent, perYear } from '../domain/schedule';
import { fmtDate, fmtMonth, monthOf } from '../domain/dates';
import { toPrimary } from '../domain/ledger';
import { sum } from '../domain/money';
import { audit, upsert } from '../domain/actions';

type Tab = 'recurring' | 'subscriptions' | 'planned' | 'insurance' | 'taxes';

export default function Expenses() {
  const { state, pic, today, dispatch } = useApp();
  const { pay } = useUI();
  const fm = useFm();
  const [tab, setTab] = useState<Tab>('recurring');
  const [edit, setEdit] = useState<RecurringExpense | 'new' | null>(null);
  const [editP, setEditP] = useState<PlannedExpense | 'new' | null>(null);
  const [confirmEl, confirm] = useConfirm();
  const s = state.settings;
  const cm = monthOf(today);
  const active = state.recurring.filter((r) => r.status === 'active');
  const monthly = (r: RecurringExpense) => toPrimary(s, monthlyEquivalent(r.amount, r.frequency), r.currency);
  const thisMonth = (r: RecurringExpense) => pic.obligations.filter((o) => o.sourceId === r.id && o.month === cm);
  const subs = state.recurring.filter((r) => r.isSubscription);
  const ins = state.recurring.filter((r) => r.insurance);
  const taxes = state.planned.filter((p) => p.kind === 'tax');
  const recurringList = (list: RecurringExpense[]) => (
    <Table rows={list} rowKey={(r) => r.id} onRow={(r) => setEdit(r)} empty={<Empty title="Nothing here yet" action={<button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add</button>} />}
      cols={[
        { key: 'n', label: 'Name', sort: (r) => r.name, render: (r) => <div><div className="cell-main">{r.name} {r.status === 'cancelled' && <Badge>Cancelled</Badge>}</div><div className="cell-sub">{catName(state, r.categoryId)} · {r.mode === 'allowance' ? 'Living allowance' : 'Bill'} · {r.priority}{r.confidence === 'estimated' ? ' · estimated' : ''}</div></div> },
        { key: 'f', label: 'Frequency', hideM: true, render: (r) => <span className="sub">{FREQ_LABEL[r.frequency]}{r.day ? ` · day ${r.day}` : ' · day unknown'}{r.endDate ? ` · until ${fmtDate(r.endDate)}` : ''}</span> },
        { key: 'a', label: 'Amount', num: true, sort: (r) => r.amount, render: (r) => fm(r.amount, { currency: r.currency }) },
        { key: 'm', label: 'Monthly', num: true, hideM: true, sort: monthly, render: (r) => fm.whole(monthly(r)) },
        { key: 's', label: fmtMonth(cm), render: (r) => {
          if (r.mode === 'allowance') {
            const budget = allowanceAmount(state, r, cm, cm);
            const spent = allowanceSpent(state, r, cm, today);
            return budget ? <div style={{ minWidth: 140 }}><div className="xs muted">{fm.whole(spent)} of {fm.whole(budget)}</div><Bar value={spent / budget} tone={spent > budget ? 'neg' : undefined} /></div> : <span className="muted">—</span>;
          }
          const os = thisMonth(r);
          if (!os.length) return <span className="muted">—</span>;
          const o = os[0];
          return <span className="row gap4"><StatusBadge s={o.status} />{o.remaining > 0 && !o.unquantified && o.status !== 'cancelled' && <button className="btn sm" onClick={(e) => { e.stopPropagation(); pay(o); }}>Pay</button>}</span>;
        } },
      ]} />
  );
  return (
    <div className="col gap16">
      {confirmEl}
      <PageHead title="Expenses & Bills" sub="Recurring obligations, living allowances, subscriptions, planned one-off costs, insurance and taxes. Each period's bill is tracked separately as paid, partial, overdue or skipped."
        actions={<><button className="btn" onClick={() => setEditP('new')}><Plus /> Planned expense</button><button className="btn primary" onClick={() => setEdit('new')}><Plus /> Recurring expense</button></>} />
      <div className="kpis">
        <div className="panel metric"><div className="label">Recurring per month</div><div className="value">{fm.whole(sum(active.map(monthly)))}</div><div className="foot">{active.length} active items</div></div>
        <div className="panel metric"><div className="label">Essential per month</div><div className="value">{fm.whole(pic.essentialMonthly)}</div><div className="foot">Next full month, incl. allowances</div></div>
        <div className="panel metric"><div className="label">Subscriptions per year</div><div className="value">{fm.whole(sum(subs.filter((r) => r.status === 'active').map((r) => toPrimary(s, r.amount * perYear(r.frequency), r.currency))))}</div><div className="foot">{subs.filter((r) => r.status === 'active').length} active</div></div>
        <div className="panel metric"><div className="label">Planned one-offs ahead</div><div className="value">{fm.whole(sum(state.planned.filter((p) => p.status !== 'paid' && p.status !== 'cancelled' && p.month >= cm && p.amount).map((p) => toPrimary(s, p.amount!, p.currency))))}</div><div className="foot">{state.planned.filter((p) => p.amount === null && p.status !== 'cancelled').length} with unknown amount</div></div>
      </div>
      <Tabs value={tab} onChange={setTab} options={[['recurring', 'Recurring'], ['subscriptions', 'Subscriptions'], ['planned', 'Planned & one-off'], ['insurance', 'Insurance'], ['taxes', 'Taxes']]} />
      {tab === 'recurring' && <Panel className="solid">{recurringList(state.recurring.filter((r) => !r.isSubscription && !r.insurance))}</Panel>}
      {tab === 'subscriptions' && (
        <Panel className="solid" hint="Cancelled subscriptions stop generating forecasts from their cancellation date; history stays intact.">
          {recurringList(subs)}
          {subs.some((r) => r.status === 'active') && <div className="row wrap gap8 mt16">{subs.filter((r) => r.status === 'active').map((r) => (
            <button key={r.id} className="btn sm" onClick={() => confirm({ title: `Cancel ${r.name}?`, body: 'Future occurrences are removed from forecasts from today. Past payments stay in history.', confirmLabel: 'Mark cancelled', onConfirm: () => dispatch((st) => audit(upsert(st, 'recurring', { ...r, status: 'cancelled', cancelledOn: today, endDate: today }), 'cancel', 'recurring', r.id, r.name), `${r.name} cancelled`) })}>Cancel {r.name}</button>
          ))}</div>}
        </Panel>
      )}
      {tab === 'planned' && (
        <Panel className="solid">
          <Table rows={state.planned.filter((p) => p.kind !== 'tax')} rowKey={(p) => p.id} onRow={(p) => setEditP(p)} initialSort={['m', 'asc']} empty={<Empty title="No planned expenses" action={<button className="btn primary" onClick={() => setEditP('new')}><Plus /> Add</button>}>Add known future costs like repairs, vet procedures or annual fees.</Empty>}
            cols={[
              { key: 'n', label: 'Name', sort: (p) => p.name, render: (p) => <div><div className="cell-main">{p.name}</div><div className="cell-sub">{catName(state, p.categoryId)} · {p.priority} · {p.confidence}{p.financing.method === 'installments' ? ` · ${p.financing.count} installments` : ''}</div></div> },
              { key: 'm', label: 'When', sort: (p) => p.date ?? p.month, render: (p) => (p.date ? fmtDate(p.date) : fmtMonth(p.month)) },
              { key: 's', label: 'Status', render: (p) => <span className="row gap4"><Badge tone={p.status === 'paid' ? 'pos' : p.status === 'confirmed' ? 'solid' : undefined}>{p.status}</Badge>{!p.includeInBaseline && <Badge>Not in forecast</Badge>}</span> },
              { key: 'a', label: 'Amount', num: true, sort: (p) => p.amount ?? -1, render: (p) => (p.amount === null ? <span className="warn">Unknown</span> : fm(p.amount, { currency: p.currency })) },
              { key: 'x', label: '', render: (p) => { const o = pic.open.find((x) => x.sourceId === p.id); return o && !o.unquantified ? <button className="btn sm" onClick={(e) => { e.stopPropagation(); pay(o); }}>Pay</button> : null; } },
            ]} />
        </Panel>
      )}
      {tab === 'insurance' && (
        <Panel className="solid">
          {!ins.length ? <Empty title="No insurance policies" action={<button className="btn primary" onClick={() => setEdit('new')}>Add a policy</button>}>Add a recurring expense and tick “Insurance policy” to track insurer, coverage and renewal.</Empty> : (
            <Table rows={ins} rowKey={(r) => r.id} onRow={(r) => setEdit(r)} cols={[
              { key: 'n', label: 'Policy', render: (r) => <div><div className="cell-main">{r.name}</div><div className="cell-sub">{r.insurance!.provider} · {r.insurance!.policyType}</div></div> },
              { key: 'c', label: 'Coverage', render: (r) => r.insurance!.coverage || '—' },
              { key: 'r', label: 'Renewal', render: (r) => fmtDate(r.insurance!.renewalDate) },
              { key: 'a', label: 'Premium', num: true, render: (r) => `${fm(r.amount, { currency: r.currency })} ${FREQ_LABEL[r.frequency].toLowerCase()}` },
            ]} />
          )}
        </Panel>
      )}
      {tab === 'taxes' && (
        <Panel className="solid" hint="Tax amounts are never estimated unless you enter one. Unquantified items appear as reminders and are excluded from totals.">
          <Table rows={taxes} rowKey={(p) => p.id} onRow={(p) => setEditP(p)} empty={<Empty title="No tax obligations" action={<button className="btn primary" onClick={() => setEditP('new')}>Add</button>} />}
            cols={[
              { key: 'n', label: 'Tax', render: (p) => <div><div className="cell-main">{p.name}</div><div className="cell-sub">{p.notes}</div></div> },
              { key: 'm', label: 'Due', render: (p) => (p.date ? fmtDate(p.date) : fmtMonth(p.month)) },
              { key: 's', label: 'Status', render: (p) => <Badge>{p.status}</Badge> },
              { key: 'a', label: 'Amount', num: true, render: (p) => (p.amount === null ? <span className="warn">Unknown — reminder only</span> : fm(p.amount, { currency: p.currency })) },
            ]} />
        </Panel>
      )}
      {edit && <RecurringForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {editP && <PlannedForm initial={editP === 'new' ? undefined : editP} onClose={() => setEditP(null)} />}
    </div>
  );
}
