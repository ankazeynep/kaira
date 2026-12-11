import React, { useMemo, useState } from 'react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Drawer, PageHead, Panel, Seg, useFm, cx } from '../ui/kit';
import { BarChart, Legend } from '../ui/charts';
import { fmtDate, fmtMonth, fmtMonthShort, addMonths, monthOf } from '../domain/dates';
import type { ForecastRow, Flow } from '../domain/forecast';
import { monthReport } from '../domain/analytics';
import { sum } from '../domain/money';

const LINES: [keyof ForecastRow, string][] = [
  ['employment', 'Employment income'], ['secondary', 'Secondary income'], ['otherIn', 'Other income'],
  ['card', 'Credit card payments'], ['loan', 'Loan payments'], ['essential', 'Essential living & bills'], ['discretionary', 'Discretionary'],
  ['oneoffMandatory', 'One-off mandatory'], ['oneoffDiscretionary', 'One-off discretionary'], ['commitment', 'Confirmed purchases'],
];

export default function CashFlow() {
  const { state, today } = useApp();
  const { scenarioForecast: f, scenarioId } = useUI();
  const fm = useFm();
  const [view, setView] = useState<'forecast' | 'actual'>('forecast');
  const [month, setMonth] = useState<ForecastRow | null>(null);
  const rows = f.rows;
  const scen = state.scenarios.find((s) => s.id === scenarioId);
  const actual = useMemo(() => Array.from({ length: 6 }, (_, i) => addMonths(monthOf(today), i - 6)).map((m) => ({ m, r: monthReport(state, m) })), [state, today]);
  return (
    <div className="col gap16">
      <PageHead title="Cash Flow" sub={`Month by month: opening cash, what comes in, what goes out and what is left.${scen && scen.id !== 'sc-baseline' ? ` Showing the ${scen.name} scenario.` : ''}`}
        actions={<Seg value={view} onChange={setView} options={[['forecast', 'Forecast'], ['actual', 'Actual (past 6 months)']]} />} />
      {view === 'forecast' ? (
        <>
          {f.undated > 0 && <Banner>{f.undated} mandatory payment{f.undated > 1 ? 's have' : ' has'} no known day. Monthly totals include them; the daily calendar places them {f.timing === 'conservative' ? 'at the start of the month (conservative test)' : 'at month end'}.</Banner>}
          <Panel title="Inflows vs outflows" hint="Bars: inflows (left) and outflows by type (right). Line: closing cash.">
            <BarChart labels={rows.map((r) => fmtMonthShort(r.month))} fmt={fm.short} onBar={(i) => setMonth(rows[i])}
              groups={[
                [{ name: 'Employment', values: rows.map((r) => r.employment), shade: 1 }, { name: 'Secondary', values: rows.map((r) => r.secondary), shade: 0.7 }, { name: 'Other in', values: rows.map((r) => r.otherIn), shade: 0.45 }],
                [{ name: 'Debt payments', values: rows.map((r) => r.debt), shade: 0.85 }, { name: 'Essential', values: rows.map((r) => r.essential + r.oneoffMandatory), shade: 0.55 }, { name: 'Discretionary', values: rows.map((r) => r.discretionary + r.oneoffDiscretionary + r.commitment), shade: 0.25 }],
              ]}
              line={{ name: 'Closing cash', values: rows.map((r) => r.closing) }} />
            <div className="mt12"><Legend items={[{ label: 'Income', kind: 'box', shade: 1 }, { label: 'Debt', kind: 'box', shade: 0.85 }, { label: 'Essential', kind: 'box', shade: 0.55 }, { label: 'Discretionary', kind: 'box', shade: 0.25 }, { label: 'Closing cash', kind: 'solid' }]} /></div>
          </Panel>
          <Panel className="solid" title="Monthly cash-flow statement" hint="Click a month for every line behind it">
            <div className="table-wrap">
              <table className="t compact">
                <thead>
                  <tr><th>Month</th>{rows.map((r) => <th key={r.month} className="n" style={{ cursor: 'pointer' }} onClick={() => setMonth(r)}>{fmtMonthShort(r.month)}{r.partial ? '*' : ''}</th>)}</tr>
                </thead>
                <tbody>
                  <Row label="Opening cash" vals={rows.map((r) => r.opening)} fm={fm.whole} strong />
                  {LINES.slice(0, 3).map(([k, l]) => rows.some((r) => (r[k] as number) !== 0) && <Row key={k} label={l} vals={rows.map((r) => r[k] as number)} fm={fm.whole} />)}
                  <Row label="Total inflows" vals={rows.map((r) => r.inflows)} fm={fm.whole} strong />
                  {LINES.slice(3).map(([k, l]) => rows.some((r) => (r[k] as number) !== 0) && <Row key={k} label={l} vals={rows.map((r) => r[k] as number)} fm={fm.whole} />)}
                  <Row label="Total outflows" vals={rows.map((r) => r.outflows)} fm={fm.whole} strong />
                  <Row label="Net cash flow" vals={rows.map((r) => r.net)} fm={fm.whole} strong tone />
                  <Row label="Closing cash" vals={rows.map((r) => r.closing)} fm={fm.whole} strong tone />
                  <Row label="Earmarked" vals={rows.map((r) => r.earmarked)} fm={fm.whole} />
                  <Row label="Unrestricted" vals={rows.map((r) => r.unrestricted)} fm={fm.whole} tone />
                  <Row label="Above reserve" vals={rows.map((r) => r.aboveReserve)} fm={fm.whole} tone />
                  <Row label="Debt still scheduled" vals={rows.map((r) => r.outstandingCommitments)} fm={fm.whole} />
                </tbody>
              </table>
            </div>
            <p className="xs muted mt8">* Current month from today: only what is still expected. Recorded payments and income replace their forecasts, so nothing counts twice.</p>
          </Panel>
        </>
      ) : (
        <Panel className="solid" title="Actual cash flow" hint="From recorded transactions">
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Month</th><th className="n">Income</th><th className="n">Spending</th><th className="n">Essential</th><th className="n">Discretionary</th><th className="n">Debt payments</th><th className="n">Interest & fees</th><th className="n">Net retained</th></tr></thead>
              <tbody>
                {actual.map(({ m, r }) => (
                  <tr key={m}><td>{fmtMonth(m, true)}</td><td className="n">{fm.whole(r.income)}</td><td className="n">{fm.whole(r.expenses)}</td><td className="n">{fm.whole(r.essential)}</td><td className="n">{fm.whole(r.discretionary)}</td><td className="n">{fm.whole(r.debtPayments)}</td><td className="n">{fm.whole(r.interestFees)}</td><td className={cx('n', r.netRetained < 0 && 'neg')}>{fm.whole(r.netRetained)}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.income)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.expenses)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.essential)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.discretionary)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.debtPayments)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.interestFees)))}</td><td className="n">{fm.whole(sum(actual.map((x) => x.r.netRetained)))}</td></tr></tfoot>
            </table>
          </div>
          <p className="xs muted mt8">Spending counts card purchases when made. Card repayments appear under debt payments, never as spending a second time.</p>
        </Panel>
      )}
      {month && <MonthDrawer r={month} onClose={() => setMonth(null)} />}
    </div>
  );
}

function Row({ label, vals, fm, strong, tone }: { label: string; vals: number[]; fm: (v: number) => string; strong?: boolean; tone?: boolean }) {
  return (
    <tr>
      <td style={{ whiteSpace: 'nowrap', fontWeight: strong ? 550 : 400, color: strong ? 'var(--tx-1)' : 'var(--tx-2)' }}>{label}</td>
      {vals.map((v, i) => <td key={i} className={cx('n', tone && v < 0 && 'neg')} style={{ fontWeight: strong ? 550 : 400 }}>{v === 0 && !strong ? <span className="muted">–</span> : fm(v)}</td>)}
    </tr>
  );
}

export function MonthDrawer({ r, onClose }: { r: ForecastRow; onClose: () => void }) {
  const fm = useFm();
  const ins = r.flows.filter((x) => x.amount > 0);
  const outs = r.flows.filter((x) => x.amount < 0);
  const list = (xs: Flow[]) => xs.sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9')).map((x) => (
    <div key={x.id} className="li">
      <div className="main"><div className="t1">{x.label}</div><div className="t2">{x.date ? fmtDate(x.date) : 'Day unknown'} · {x.certainty}{x.mandatory ? ' · mandatory' : ''}{x.spread ? ' · spread over month' : ''}{x.currency !== 'TRY' ? ` · ${x.currency}` : ''}</div></div>
      {x.late && <Badge tone="warn">Late</Badge>}
      <div className={cx('amt', x.amount > 0 && 'pos')}>{fm(x.amount, { signed: true })}</div>
    </div>
  ));
  return (
    <Drawer title={fmtMonth(r.month, true)} sub={`Opening ${fm(r.opening)} · closing ${fm(r.closing)}${r.partial ? ' · from today' : ''}`} onClose={onClose}>
      <h3>Inflows · {fm(r.inflows)}</h3>
      <div className="list mt8">{ins.length ? list(ins) : <p className="muted small">None</p>}</div>
      <h3 className="mt24">Outflows · {fm(r.outflows)}</h3>
      <div className="list mt8">{outs.length ? list(outs) : <p className="muted small">None</p>}</div>
    </Drawer>
  );
}
