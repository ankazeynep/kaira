import React, { useMemo, useState } from 'react';
import { Plus, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Bar, Check, Empty, Field, Modal, MoneyInput, PageHead, Panel, Select, Seg, Text, useFm, useConfirm } from '../ui/kit';
import { categoryOptions } from '../ui/forms';
import type { Budget } from '../domain/types';
import { budgetPerformance, suggestedBudgets } from '../domain/analytics';
import { addMonths, fmtMonth, monthOf } from '../domain/dates';
import { audit, remove, upsert } from '../domain/actions';
import { uid, nowIso } from '../domain/defaults';
import { sum } from '../domain/money';

export default function Budgets() {
  const { state, today, dispatch } = useApp();
  const fm = useFm();
  const [month, setMonth] = useState(monthOf(today));
  const [edit, setEdit] = useState<Budget | 'new' | null>(null);
  const perf = useMemo(() => budgetPerformance(state, month, today), [state, month, today]);
  const sugg = useMemo(() => suggestedBudgets(state, today), [state, today]);
  const has = new Set(state.budgets.map((b) => b.categoryId));
  return (
    <div className="col gap16">
      <PageHead title="Budgets" sub="Spending limits by category, essential/discretionary or overall. Committed amounts are scheduled bills not yet paid this period."
        actions={<>
          <div className="row gap4"><button className="btn icon sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous"><ChevronLeft /></button><span style={{ minWidth: 120, textAlign: 'center' }}>{fmtMonth(month, true)}</span><button className="btn icon sm" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next"><ChevronRight /></button></div>
          <button className="btn primary" onClick={() => setEdit('new')}><Plus /> New budget</button>
        </>} />
      {perf.length > 0 && (
        <div className="kpis">
          <div className="panel metric"><div className="label">Budgeted</div><div className="value">{fm.whole(sum(perf.map((p) => p.budget)))}</div></div>
          <div className="panel metric"><div className="label">Spent</div><div className="value">{fm.whole(sum(perf.map((p) => p.actual)))}</div></div>
          <div className="panel metric"><div className="label">Committed</div><div className="value">{fm.whole(sum(perf.map((p) => p.committed)))}</div></div>
          <div className="panel metric"><div className="label">Over budget</div><div className="value">{perf.filter((p) => p.over).length}</div><div className="foot">of {perf.length}</div></div>
        </div>
      )}
      <div className="grid">
        {!perf.length && <Panel span={12}><Empty title="No budgets for this period" action={<button className="btn primary" onClick={() => setEdit('new')}>Create a budget</button>}>{sugg.length ? 'Suggestions based on your recent spending are below.' : 'Budgets are optional. After three months of transactions, Onyx can suggest amounts.'}</Empty></Panel>}
        {perf.map((p) => {
          const b = state.budgets.find((x) => x.id === p.id)!;
          const tone = p.over ? 'neg' : (p.consumed ?? 0) > 0.85 ? 'warn' : undefined;
          return (
            <Panel key={p.id} span={4} title={p.name} hint={`${p.period}${b.rollover ? ' · rollover' : ''}`} onClick={() => setEdit(b)}>
              <div className="row between"><span className="num" style={{ fontSize: 22, fontWeight: 550 }}>{fm.whole(p.actual)}</span><span className="muted small">of {fm.whole(p.budget)}</span></div>
              <div className="mt12"><Bar value={p.consumed} tone={tone} marker={p.budget ? (p.actual + p.committed) / p.budget : undefined} /></div>
              <div className="row between xs muted mt8">
                <span>{p.committed ? `${fm.whole(p.committed)} committed` : 'Nothing committed'}</span>
                <span className={p.remaining < 0 ? 'neg' : ''}>{p.remaining < 0 ? `${fm.whole(-p.remaining)} over` : `${fm.whole(p.remaining)} left`}</span>
              </div>
              <div className="xs muted mt8">Projected for the period: {fm.whole(p.projected)}{p.projected > p.budget ? ' — on track to exceed' : ''}{p.rolloverIn ? ` · rollover ${fm.whole(p.rolloverIn, undefined)}` : ''}</div>
            </Panel>
          );
        })}
      </div>
      {sugg.length > 0 && (
        <Panel title="Suggested from your spending" hint={`Monthly averages over the last ${sugg[0].months} months`}>
          <div className="list">
            {sugg.slice(0, 10).map((x) => (
              <div key={x.categoryId} className="li">
                <div className="main"><div className="t1">{x.name}</div><div className="t2">Average {fm.whole(x.avg)} per month</div></div>
                {has.has(x.categoryId) ? <Badge>Budgeted</Badge> : <button className="btn sm" onClick={() => dispatch((s) => upsert(s, 'budgets', { id: uid('bud'), name: '', target: 'category', categoryId: x.categoryId, period: 'monthly', amount: Math.round(x.avg / 10000) * 10000 || x.avg, rollover: false, overrides: {}, startMonth: monthOf(today), createdAt: nowIso(), updatedAt: nowIso() }), 'Budget created')}>Use {fm.whole(Math.round(x.avg / 10000) * 10000 || x.avg)}</button>}
              </div>
            ))}
          </div>
        </Panel>
      )}
      {edit && <BudgetForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} month={month} />}
    </div>
  );
}

function BudgetForm({ initial, onClose, month }: { initial?: Budget; onClose: () => void; month: string }) {
  const { state, dispatch } = useApp();
  const [confirmEl, confirm] = useConfirm();
  const [b, setB] = useState<Budget>(() => initial ?? { id: uid('bud'), name: '', target: 'category', categoryId: null, period: 'monthly', amount: 0, rollover: false, overrides: {}, startMonth: month, createdAt: nowIso(), updatedAt: nowIso() });
  const set = (p: Partial<Budget>) => setB((x) => ({ ...x, ...p }));
  const [ov, setOv] = useState<number | null>(initial?.overrides[month] ?? null);
  const ok = b.amount > 0 && (b.target !== 'category' || b.categoryId);
  return (
    <Modal title={initial ? 'Edit budget' : 'New budget'} onClose={onClose}
      foot={<>
        {initial && <button className="btn danger" onClick={() => confirm({ title: 'Delete budget?', body: 'Spending history is unaffected.', danger: true, confirmLabel: 'Delete', onConfirm: () => dispatch((s) => remove(s, 'budgets', b.id), 'Budget deleted') && onClose() })}><Trash2 /> Delete</button>}
        <span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!ok} onClick={() => { const n = { ...b, overrides: ov === null ? (({ [month]: _x, ...rest }) => rest)(b.overrides) : { ...b.overrides, [month]: ov } }; dispatch((s) => audit(upsert(s, 'budgets', n), 'save', 'budget', n.id, n.name), 'Budget saved') && onClose(); }}>Save</button>
      </>}>
      {confirmEl}
      <div className="form-grid">
        <Field label="Applies to" full><Seg value={b.target} onChange={(v) => set({ target: v })} options={[['category', 'A category'], ['essential', 'Essential'], ['discretionary', 'Discretionary'], ['overall', 'All spending']]} /></Field>
        {b.target === 'category' && <Field label="Category" full><Select value={b.categoryId ?? ''} onChange={(v) => set({ categoryId: v || null })} options={categoryOptions(state, 'expense')} placeholder="Choose…" /></Field>}
        <Field label="Name (optional)"><Text value={b.name} onChange={(v) => set({ name: v })} /></Field>
        <Field label="Period"><Seg value={b.period} onChange={(v) => set({ period: v })} options={[['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['annual', 'Annual']]} /></Field>
        <Field label="Amount"><MoneyInput value={b.amount || null} onChange={(v) => set({ amount: v ?? 0 })} /></Field>
        <Field label="Starts"><input className="input" type="month" value={b.startMonth} onChange={(e) => set({ startMonth: e.target.value })} /></Field>
        {b.period === 'monthly' && <Field label={`Different amount for ${fmtMonth(month)}`} help="Leave empty to use the standard amount."><MoneyInput value={ov} onChange={setOv} allowNull /></Field>}
        {b.period === 'monthly' && <div className="full"><Check checked={b.rollover} onChange={(v) => set({ rollover: v })} label="Roll unused (or overspent) amount into the next month" /></div>}
      </div>
    </Modal>
  );
}
