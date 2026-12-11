import React, { useMemo, useState } from 'react';
import { Plus, Trash2, Copy, Pencil } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Check, Field, Modal, MoneyInput, NumberInput, PageHead, Panel, Select, Switch, Text, useConfirm, useFm, cx } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import type { Scenario, ScenarioEvent, ScenarioEventType } from '../domain/types';
import { runForecast, type Forecast } from '../domain/forecast';
import { audit, remove, upsert } from '../domain/actions';
import { uid, nowIso } from '../domain/defaults';
import { addMonths, fmtMonth, fmtMonthShort, monthOf } from '../domain/dates';

const EV: Record<ScenarioEventType, { label: string; amount?: string; pct?: string; days?: boolean; count?: string; target?: 'income' | 'loan'; essential?: boolean; once?: boolean }> = {
  income_change_pct: { label: 'Income changes by %', pct: 'Change %', target: 'income' },
  income_stop: { label: 'Income stops', target: 'income' },
  income_delay: { label: 'Income arrives late', days: true, count: 'Payments delayed (0 = all that month)', target: 'income', once: true },
  income_skip: { label: 'Income payment missed', count: 'Payments missed (0 = all that month)', target: 'income', once: true },
  new_income: { label: 'New monthly income', amount: 'Per month' },
  one_off_income: { label: 'One-off income', amount: 'Amount', once: true },
  fx_change_pct: { label: 'Exchange rate moves', pct: 'Change % (foreign income value)' },
  expense_change: { label: 'Monthly costs change', amount: 'Extra per month', essential: true },
  expense_inflation_pct: { label: 'Living costs inflate', pct: 'Increase %' },
  one_off_expense: { label: 'Unexpected expense', amount: 'Amount', essential: true, once: true },
  debt_settlement: { label: 'Settle a debt early', amount: 'Settlement amount', target: 'loan', once: true },
  new_financing: { label: 'New installment commitment', amount: 'Per installment', count: 'Installments', once: true },
  discretionary_cut_pct: { label: 'Cut discretionary spending', pct: 'Cut %' },
  savings_change: { label: 'Extra monthly saving', amount: 'Per month' },
};

export default function Scenarios() {
  const { state, pic, today, dispatch } = useApp();
  const { setScenarioId, go } = useUI();
  const fm = useFm();
  const [sel, setSel] = useState<string>(state.scenarios.find((s) => s.builtIn === 'conservative')?.id ?? state.scenarios[0]?.id);
  const [ev, setEv] = useState<{ sc: Scenario; e: ScenarioEvent | null } | null>(null);
  const [confirmEl, confirm] = useConfirm();
  const H = state.settings.forecastHorizon;
  const run = (events: ScenarioEvent[]) => runForecast(state, { today, months: H, events: events.filter((e) => e.enabled), timing: state.settings.dailyTiming });
  const results = useMemo(() => state.scenarios.map((s) => ({ s, f: s.events.some((e) => e.enabled) ? run(s.events) : pic.forecast })), [state, pic]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = results.find((r) => r.s.id === sel);
  const st = state.settings.stress;
  const cm = monthOf(today);
  const nm = addMonths(cm, 1);
  const mk = (type: ScenarioEventType, label: string, p: Partial<ScenarioEvent>): ScenarioEvent => ({ id: uid('ev'), type, label, start: nm, end: null, amount: null, pct: null, days: null, count: null, targetId: null, enabled: true, ...p });
  const stress = useMemo(() => [
    ['Next month’s employment income missed', [mk('income_skip', 'Missed salary', { targetId: 'employment', count: 0 })]],
    ['Employment income delayed 15 days', [mk('income_delay', 'Delayed salary', { targetId: 'employment', days: 15, count: 1 })]],
    [`Unexpected ${fm.whole(st.smallShock)} expense`, [mk('one_off_expense', 'Small shock', { amount: st.smallShock })]],
    [`Unexpected ${fm.whole(st.largeShock)} expense`, [mk('one_off_expense', 'Large shock', { amount: st.largeShock })]],
    [`Living costs +${fm.whole(st.livingIncrease)}/month`, [mk('expense_change', 'Living increase', { amount: st.livingIncrease, start: '' })]],
    [`Employment income −${st.salaryCutPct}%`, [mk('income_change_pct', 'Salary cut', { targetId: 'employment', pct: -st.salaryCutPct, start: '' })]],
    ['Secondary income stops', [mk('income_stop', 'Secondary stops', { targetId: 'secondary', start: '' })]],
    ['Foreign-currency income −15%', [mk('fx_change_pct', 'FX shock', { pct: -15, start: '' })]],
  ].map(([label, events]) => ({ label: label as string, f: run(events as ScenarioEvent[]) })), [state, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (f: Forecast) => ({ min: f.minMonthly, daily: f.minDaily, neg: f.firstNegativeMonth, below: f.monthsBelowReserve, end: f.rows[f.rows.length - 1]?.closing ?? 0 });
  const saveScenario = (s: Scenario) => dispatch((x) => audit(upsert(x, 'scenarios', s), 'save', 'scenario', s.id, s.name), 'Scenario saved');
  const newScenario = () => {
    const s: Scenario = { id: uid('sc'), name: 'New scenario', description: '', builtIn: null, events: [], createdAt: nowIso(), updatedAt: nowIso() };
    saveScenario(s);
    setSel(s.id);
  };
  return (
    <div className="col gap16">
      {confirmEl}
      <PageHead title="Scenario Lab" sub="Model what-ifs without touching your real data: income changes, delays, shocks, early settlements, new commitments. Stress tests run automatically." actions={<button className="btn primary" onClick={newScenario}><Plus /> New scenario</button>} />
      <Panel className="solid" title="Scenarios compared">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Scenario</th><th className="n">Lowest month-end</th><th className="n">Lowest daily</th><th>First shortfall</th><th className="n">Months below reserve</th><th className="n">Cash at end</th><th /></tr></thead>
            <tbody>
              {results.map(({ s, f }) => { const r = sum(f); return (
                <tr key={s.id} className={cx(sel === s.id && 'sel')} style={{ cursor: 'pointer' }} onClick={() => setSel(s.id)}>
                  <td><div className="cell-main">{s.name}</div><div className="cell-sub">{s.events.filter((e) => e.enabled).length} active change(s)</div></td>
                  <td className={cx('n', r.min.closing < 0 && 'neg')}>{fm.whole(r.min.closing)}</td>
                  <td className={cx('n', (r.daily?.balance ?? 0) < 0 && 'neg')}>{r.daily ? fm.whole(r.daily.balance) : '—'}</td>
                  <td>{r.neg ? <Badge tone="neg">{fmtMonth(r.neg)}</Badge> : <Badge tone="pos">None</Badge>}</td>
                  <td className="n">{r.below}</td>
                  <td className="n">{fm.whole(r.end)}</td>
                  <td className="n"><button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); setScenarioId(s.id); go('forecast'); }}>View forecast</button></td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      </Panel>
      {cur && (
        <div className="grid">
          <Panel span={5} title={<Text value={cur.s.name} onChange={(v) => saveScenario({ ...cur.s, name: v })} aria-label="Scenario name" />} hint={cur.s.builtIn === 'baseline' ? 'Baseline has no changes by design.' : cur.s.description}
            action={<>
              <button className="btn ghost sm icon" title="Duplicate" onClick={() => { const n = { ...cur.s, id: uid('sc'), name: `${cur.s.name} copy`, builtIn: null, events: cur.s.events.map((e) => ({ ...e, id: uid('ev') })) }; saveScenario(n); setSel(n.id); }}><Copy /></button>
              {!cur.s.builtIn && <button className="btn ghost sm icon" title="Delete" onClick={() => confirm({ title: `Delete ${cur.s.name}?`, body: 'Only the scenario is removed; your data is not affected.', danger: true, confirmLabel: 'Delete', onConfirm: () => { dispatch((x) => remove(x, 'scenarios', cur.s.id), 'Scenario deleted'); setSel('sc-baseline'); } })}><Trash2 /></button>}
            </>}>
            {cur.s.builtIn !== 'baseline' && (
              <div className="col gap8">
                {cur.s.events.map((e) => (
                  <div key={e.id} className="li">
                    <Switch checked={e.enabled} onChange={(v) => saveScenario({ ...cur.s, events: cur.s.events.map((x) => (x.id === e.id ? { ...x, enabled: v } : x)) })} />
                    <div className="main"><div className="t1">{e.label}</div><div className="t2">{EV[e.type].label} · from {e.start ? fmtMonth(e.start) : 'now'}{e.end ? ` to ${fmtMonth(e.end)}` : ''}</div></div>
                    <button className="btn ghost sm icon" onClick={() => setEv({ sc: cur.s, e })} aria-label="Edit"><Pencil /></button>
                  </div>
                ))}
                <button className="btn sm" onClick={() => setEv({ sc: cur.s, e: null })}><Plus /> Add a change</button>
              </div>
            )}
          </Panel>
          <Panel span={7} title="Compared with baseline">
            <LineChart labels={pic.forecast.rows.map((r) => fmtMonthShort(r.month))} fmt={fm.short} series={[{ name: 'Baseline', values: pic.forecast.rows.map((r) => r.closing), style: 'muted' }, { name: cur.s.name, values: cur.f.rows.map((r) => r.closing), area: true }]} refs={[{ value: pic.reserveTarget, label: 'Reserve', kind: 'ref' }]} />
            <div className="mt8"><Legend items={[{ label: cur.s.name, kind: 'solid' }, { label: 'Baseline', kind: 'faint' }]} /></div>
          </Panel>
        </div>
      )}
      <Panel className="solid" title="Stress tests" hint="Each applied alone to the baseline. Shock sizes are set in Settings.">
        <table className="t">
          <thead><tr><th>Test</th><th className="n">Lowest month-end</th><th className="n">Lowest daily</th><th>Shortfall</th><th className="n">Months below reserve</th></tr></thead>
          <tbody>{stress.map(({ label, f }) => (
            <tr key={label}><td>{label}</td><td className={cx('n', f.minMonthly.closing < 0 && 'neg')}>{fm.whole(f.minMonthly.closing)}</td><td className={cx('n', (f.minDaily?.balance ?? 0) < 0 && 'neg')}>{f.minDaily ? fm.whole(f.minDaily.balance) : '—'}</td>
              <td>{f.firstNegativeMonth ? <Badge tone="neg">{fmtMonth(f.firstNegativeMonth)}</Badge> : (f.minDaily?.balance ?? 0) < 0 ? <Badge tone="warn">Timing gap</Badge> : <Badge tone="pos">Survives</Badge>}</td><td className="n">{f.monthsBelowReserve}</td></tr>
          ))}</tbody>
        </table>
      </Panel>
      {ev && <EventForm sc={ev.sc} e={ev.e} onClose={() => setEv(null)} onSave={saveScenario} />}
    </div>
  );
}

function EventForm({ sc, e, onClose, onSave }: { sc: Scenario; e: ScenarioEvent | null; onClose: () => void; onSave: (s: Scenario) => boolean }) {
  const { state, today } = useApp();
  const [x, setX] = useState<ScenarioEvent>(() => e ?? { id: uid('ev'), type: 'one_off_expense', label: '', start: addMonths(monthOf(today), 1), end: null, amount: null, pct: null, days: null, count: null, targetId: null, essential: true, enabled: true });
  const set = (p: Partial<ScenarioEvent>) => setX((o) => ({ ...o, ...p }));
  const d = EV[x.type];
  const save = () => onSave({ ...sc, events: e ? sc.events.map((y) => (y.id === e.id ? x : y)) : [...sc.events, x] }) && onClose();
  return (
    <Modal title={e ? 'Edit change' : 'Add a change'} sub={sc.name} onClose={onClose}
      foot={<>
        {e && <button className="btn danger" onClick={() => onSave({ ...sc, events: sc.events.filter((y) => y.id !== e.id) }) && onClose()}><Trash2 /> Remove</button>}
        <span className="grow" /><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Type" full><Select value={x.type} onChange={(v) => set({ type: v, label: x.label || EV[v].label })} options={(Object.keys(EV) as ScenarioEventType[]).map((t) => [t, EV[t].label])} /></Field>
        <Field label="Label" full><Text value={x.label} onChange={(v) => set({ label: v })} placeholder={d.label} /></Field>
        <Field label={d.once ? 'Month' : 'From'}><input className="input" type="month" value={x.start} onChange={(ev) => set({ start: ev.target.value })} /></Field>
        {!d.once && <Field label="Until (optional)"><input className="input" type="month" value={x.end ?? ''} onChange={(ev) => set({ end: ev.target.value || null })} /></Field>}
        {d.amount && <Field label={d.amount}><MoneyInput value={x.amount} onChange={(v) => set({ amount: v })} allowNull /></Field>}
        {d.pct && <Field label={d.pct}><NumberInput value={x.pct} onChange={(v) => set({ pct: v })} /></Field>}
        {d.days && <Field label="Days late"><NumberInput value={x.days} onChange={(v) => set({ days: v === null ? null : Math.round(v) })} min={1} /></Field>}
        {d.count && <Field label={d.count}><NumberInput value={x.count} onChange={(v) => set({ count: v === null ? null : Math.round(v) || null })} min={0} /></Field>}
        {d.target === 'income' && <Field label="Which income"><Select value={x.targetId ?? 'all'} onChange={(v) => set({ targetId: v })} options={[['all', 'All income'], ['employment', 'Employment income'], ['secondary', 'Secondary & other income'], ...state.incomeSources.map((s) => [s.id, s.name] as [string, string])]} /></Field>}
        {d.target === 'loan' && <Field label="Which debt"><Select value={x.targetId ?? ''} onChange={(v) => set({ targetId: v })} options={[...state.loans.map((l) => [l.id, l.name] as [string, string]), ...state.accounts.filter((a) => a.type === 'credit_card').map((a) => [a.id, a.name] as [string, string])]} placeholder="Choose…" /></Field>}
        {d.essential && <div className="full"><Check checked={x.essential !== false} onChange={(v) => set({ essential: v })} label="Essential (mandatory)" /></div>}
      </div>
    </Modal>
  );
}
