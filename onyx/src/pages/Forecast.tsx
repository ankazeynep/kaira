import React, { useMemo, useState } from 'react';
import { Camera } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Check, Field, KV, NumberInput, PageHead, Panel, Seg, Select, Table, useFm, cx } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import { MonthDrawer } from './CashFlow';
import { takeForecastSnapshot } from '../domain/actions';
import { fmtDate, fmtMonth, fmtMonthShort } from '../domain/dates';
import type { ForecastRow } from '../domain/forecast';
import { incomeIncluded } from '../domain/forecast';
import { FREQ_LABEL } from '../domain/schedule';
import { REL_LABEL } from './Income';

export default function Forecast() {
  const { state, pic, today, dispatch } = useApp();
  const { scenarioForecast: f, scenarioId } = useUI();
  const fm = useFm();
  const s = state.settings;
  const [snapId, setSnapId] = useState(state.forecastSnapshots.find((x) => x.reason === 'initial')?.id ?? '');
  const [drill, setDrill] = useState<ForecastRow | null>(null);
  const snap = state.forecastSnapshots.find((x) => x.id === snapId);
  const rows = f.rows;
  const snapVals = rows.map((r) => snap?.months.find((m) => m.month === r.month)?.closing ?? null);
  const closes = state.monthCloses.filter((c) => c.status === 'closed');
  const setS = (patch: Partial<typeof s>) => dispatch((x) => ({ ...x, settings: { ...x.settings, ...patch } }), 'Assumptions updated');
  const setA = (patch: Partial<typeof s.assumptions>) => setS({ assumptions: { ...s.assumptions, ...patch } });
  const excluded = state.incomeSources.filter((x) => !incomeIncluded(x) && x.status !== 'ended');
  const unquant = state.planned.filter((p) => p.amount === null && p.status !== 'cancelled' && p.status !== 'paid');
  const fxCur = s.currencies.filter((c) => c !== s.primaryCurrency && s.fx.rates[c]);
  const vsActual = useMemo(() => closes.map((c) => ({ month: c.month, forecast: c.forecastClosing, actual: c.closingCash })), [closes]);
  return (
    <div className="col gap16">
      <PageHead title="Financial Forecast" sub="Opening cash plus expected income, minus every scheduled payment, allowance and planned cost — month by month. Every assumption is listed below and editable."
        actions={<button className="btn" onClick={() => dispatch((x) => takeForecastSnapshot(x, today, `Manual snapshot ${today}`, 'manual'), 'Forecast snapshot saved')}><Camera /> Save snapshot</button>} />
      {scenarioId !== 'sc-baseline' && <Banner>Showing the {state.scenarios.find((x) => x.id === scenarioId)?.name} scenario. Switch scenarios in the header.</Banner>}
      <div className="kpis">
        <div className="panel metric"><div className="label">Lowest month-end cash</div><div className={cx('value', f.minMonthly.closing < 0 && 'neg')}>{fm.whole(f.minMonthly.closing)}</div><div className="foot">{fmtMonth(f.minMonthly.month, true)}</div></div>
        <div className="panel metric"><div className="label">Lowest daily cash</div><div className={cx('value', (f.minDaily?.balance ?? 0) < 0 && 'neg')}>{f.minDaily ? fm.whole(f.minDaily.balance) : '—'}</div><div className="foot">{f.minDaily ? fmtDate(f.minDaily.date) : ''} · {f.timing === 'conservative' ? 'conservative timing' : 'known dates'}</div></div>
        <div className="panel metric"><div className="label">Months below reserve</div><div className={cx('value', f.monthsBelowReserve > 0 && 'warn')}>{f.monthsBelowReserve}</div><div className="foot">{f.firstReserveBreach ? `First: ${fmtMonth(f.firstReserveBreach)}` : 'Reserve protected'}</div></div>
        <div className="panel metric"><div className="label">Cash at horizon end</div><div className="value">{fm.whole(rows[rows.length - 1]?.closing)}</div><div className="foot">{fmtMonth(rows[rows.length - 1]?.month ?? pic.month, true)}</div></div>
      </div>
      <Panel title="Projected cash" hint="Click a month to see every line" action={
        <Select value={snapId} onChange={setSnapId} options={state.forecastSnapshots.map((x) => [x.id, `${x.label} (${fmtDate(x.asOf)})`])} placeholder="Compare with snapshot…" />
      }>
        <LineChart labels={rows.map((r) => fmtMonthShort(r.month))} fmt={fm.short} onPoint={(i) => setDrill(rows[i])}
          series={[{ name: 'Closing cash', values: rows.map((r) => r.closing), area: true }, { name: 'Unrestricted', values: rows.map((r) => r.unrestricted), style: 'muted' }, ...(snap ? [{ name: snap.label, values: snapVals, style: 'faint' as const }] : [])]}
          refs={[{ value: f.reserveTarget, label: 'Reserve', kind: 'ref' }]} />
        <div className="mt8"><Legend items={[{ label: 'Closing cash', kind: 'solid' }, { label: 'Unrestricted', kind: 'solid' }, ...(snap ? [{ label: 'Snapshot', kind: 'faint' as const }] : []), { label: 'Reserve target', kind: 'faint' }]} /></div>
      </Panel>
      {vsActual.length > 0 && (
        <Panel className="solid" title="Forecast vs actual" hint="Closed months compared with the original forecast">
          <Table rows={vsActual} rowKey={(r) => r.month} cols={[
            { key: 'm', label: 'Month', render: (r) => fmtMonth(r.month, true) },
            { key: 'f', label: 'Forecast closing', num: true, render: (r) => fm.whole(r.forecast) },
            { key: 'a', label: 'Actual closing', num: true, render: (r) => fm.whole(r.actual) },
            { key: 'd', label: 'Difference', num: true, render: (r) => (r.forecast === null ? '—' : <span className={r.actual - r.forecast < 0 ? 'neg' : 'pos'}>{fm.whole(r.actual - r.forecast)}</span>) },
          ]} />
        </Panel>
      )}
      <div className="grid">
        <Panel span={6} title="Assumptions">
          <div className="form-grid">
            <Field label="Horizon (months)"><NumberInput value={s.forecastHorizon} onChange={(v) => v && setS({ forecastHorizon: Math.min(60, Math.max(3, Math.round(v))) })} min={3} max={60} /></Field>
            <Field label="Daily timing"><Seg value={s.dailyTiming} onChange={(v) => setS({ dailyTiming: v })} options={[['monthEnd', 'Known dates'], ['conservative', 'Conservative']]} /></Field>
            <Field label="Reserve" full><Seg value={s.reserve.method} onChange={(v) => setS({ reserve: { ...s.reserve, method: v } })} options={[['fixed', 'Fixed amount'], ['months', 'Months of unavoidable costs']]} /></Field>
            {s.reserve.method === 'months' && <Field label="Months"><NumberInput value={s.reserve.months} onChange={(v) => v && setS({ reserve: { ...s.reserve, months: v } })} min={0.5} max={24} /></Field>}
            <div className="full"><Check checked={s.assumptions.enabled} onChange={(v) => setA({ enabled: v })} label="Apply growth and inflation assumptions" /></div>
            {s.assumptions.enabled && <>
              <Field label="Salary growth % / year"><NumberInput value={s.assumptions.salaryGrowthPct} onChange={(v) => setA({ salaryGrowthPct: v ?? 0 })} /></Field>
              <Field label="Other income growth % / year"><NumberInput value={s.assumptions.secondaryGrowthPct} onChange={(v) => setA({ secondaryGrowthPct: v ?? 0 })} /></Field>
              <Field label="Expense inflation % / year" help="Applied to bills and allowances, not fixed debt."><NumberInput value={s.assumptions.inflationPct} onChange={(v) => setA({ inflationPct: v ?? 0 })} /></Field>
            </>}
            {fxCur.map((c) => <Field key={c} label={`${c} rate drift % / year`} help={`Current ${s.fx.rates[c]} (${s.fx.source})`}><NumberInput value={s.fx.annualDriftPct[c] ?? 0} onChange={(v) => setS({ fx: { ...s.fx, annualDriftPct: { ...s.fx.annualDriftPct, [c]: v ?? 0 } } })} /></Field>)}
          </div>
        </Panel>
        <Panel span={6} title="What the forecast includes">
          <KV items={[
            ['Starting cash', `${fm(f.startCash)} (${pic.liq.byAccount.length} accounts)`],
            ['Reserve target', fm(f.reserveTarget)],
            ['Undated mandatory payments', String(f.undated)],
            ['Accounts excluded (unknown balance)', f.unknownAccounts.length ? f.unknownAccounts.join(', ') : 'None'],
          ]} />
          <div className="divider" />
          <div className="xs muted">Income</div>
          <div className="list">{state.incomeSources.map((x) => <div key={x.id} className="li small"><div className="main">{x.name}<div className="t2">{FREQ_LABEL[x.frequency]} · {REL_LABEL[x.reliability]}</div></div><Badge tone={incomeIncluded(x) ? 'pos' : undefined}>{incomeIncluded(x) ? 'Included' : 'Excluded'}</Badge></div>)}</div>
          {(excluded.length > 0 || unquant.length > 0) && <p className="xs muted mt8">Excluded on purpose: {[...excluded.map((x) => x.name), ...unquant.map((x) => `${x.name} (amount unknown)`)].join(', ')}.</p>}
          {f.staleIncome.length > 0 && <p className="xs warn mt8">Not counted until confirmed: {f.staleIncome.map((x) => x.label).join(', ')}.</p>}
        </Panel>
      </div>
      {drill && <MonthDrawer r={drill} onClose={() => setDrill(null)} />}
    </div>
  );
}
