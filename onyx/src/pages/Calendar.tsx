import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, PageHead, Panel, Seg, StatusBadge, useFm, cx } from '../ui/kit';
import { LineChart } from '../ui/charts';
import { addDays, addMonths, daysInMonth, fmtDate, fmtMonth, monthOf, monthParts, weekday } from '../domain/dates';
import { runForecast } from '../domain/forecast';
import { listObligations, type Obligation } from '../domain/obligations';

export default function Calendar() {
  const { state, pic, today } = useApp();
  const { pay, open, scenarioId } = useUI();
  const fm = useFm();
  const [month, setMonth] = useState(monthOf(today));
  const [timing, setTiming] = useState<'monthEnd' | 'conservative'>(state.settings.dailyTiming);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const scen = state.scenarios.find((s) => s.id === scenarioId);
  const fc = useMemo(() => runForecast(state, { today, months: Math.max(state.settings.forecastHorizon, 3), timing, events: scen?.events.filter((e) => e.enabled) }), [state, today, timing, scen]);
  const obls = useMemo(() => listObligations(state, { from: month, to: month, today }).filter((o) => o.month === month || o.status === 'overdue'), [state, month, today]);
  const incomeFlows = fc.rows.find((r) => r.month === month)?.flows.filter((f) => f.amount > 0) ?? [];
  const received = state.transactions.filter((t) => t.kind === 'income' && monthOf(t.date) === month);
  const daily = new Map(fc.daily.map((d) => [d.date, d.balance]));
  const [y, m] = monthParts(month);
  const n = daysInMonth(y, m);
  const lead = (weekday(`${month}-01`) + 6) % 7; // Monday-first
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const undated = obls.filter((o) => !o.date);
  const byDay = (d: string) => obls.filter((o) => o.date === d || (o.status === 'overdue' && d === today && monthOf(o.date ?? o.month + '-01') !== month));
  const srcs = new Map(state.incomeSources.map((s) => [s.id, s]));
  const openIncome = (f: (typeof incomeFlows)[number]) => {
    const src = f.sourceId ? srcs.get(f.sourceId) : null;
    if (!src) return;
    const occKey = f.ref.slice(src.id.length + 1);
    open({ t: 'receive', src, occKey, amount: src.overrides[occKey]?.amount ?? src.amount, date: f.date });
  };
  const days = Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const series = days.map((d) => (d >= today ? daily.get(d) ?? null : null));
  const minDay = days.filter((d) => d >= today && daily.has(d)).reduce<string | null>((a, d) => (a === null || daily.get(d)! < daily.get(a)! ? d : a), null);
  return (
    <div className="col gap16">
      <PageHead title="Calendar" sub="Day-by-day payments, expected income and projected cash. Use the conservative test to see whether timing could leave you short before income arrives."
        actions={<>
          <Seg value={timing} onChange={setTiming} options={[['monthEnd', 'Known dates'], ['conservative', 'Conservative timing']]} />
          <Seg value={view} onChange={setView} options={[['grid', 'Month'], ['list', 'List']]} />
        </>} />
      {timing === 'conservative' && <Banner>Conservative test: payments with unknown due days are assumed due on the 1st, before any income that month.</Banner>}
      {fc.minDaily && fc.minDaily.balance < 0 && <Banner tone="neg">Projected cash dips to {fm(fc.minDaily.balance)} on {fmtDate(fc.minDaily.date)}{fc.firstNegativeMonth ? '' : ' even though the month ends positive — a timing gap'}.</Banner>}
      <Panel>
        <div className="row between mb">
          <div className="row gap8">
            <button className="btn icon sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month"><ChevronLeft /></button>
            <h3 style={{ minWidth: 150, textAlign: 'center' }}>{fmtMonth(month, true)}</h3>
            <button className="btn icon sm" onClick={() => setMonth(addMonths(month, 1))} aria-label="Next month"><ChevronRight /></button>
            {month !== monthOf(today) && <button className="btn ghost sm" onClick={() => setMonth(monthOf(today))}>Today</button>}
          </div>
          <span className="small muted">{minDay ? `Lowest ${fm(daily.get(minDay)!)} on ${fmtDate(minDay, false)}` : ''}</span>
        </div>
        <div className="mt12">
          <LineChart height={120} labels={days.map((d) => String(+d.slice(8)))} fmt={fm.short} series={[{ name: 'Projected cash', values: series, area: true }]} refs={[{ value: pic.reserveTarget, label: 'Reserve', kind: 'ref' }]} tipTitle={(i) => fmtDate(days[i])} />
        </div>
      </Panel>
      {view === 'grid' ? (
        <Panel className="solid">
          <div className="cal">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="dow">{d}</div>)}
            {cells.map((d, i) => {
              if (!d) return <div key={i} className="day out" />;
              const items = byDay(d);
              const inc = incomeFlows.filter((f) => f.date === d);
              const rec = received.filter((t) => t.date === d);
              const bal = daily.get(d);
              return (
                <div key={d} className={cx('day', d === today && 'today', bal !== undefined && bal < 0 && 'neg')}>
                  <div className="d"><span>{+d.slice(8)}</span>{bal !== undefined && d >= today && <span className={cx('num', bal < 0 && 'neg')} style={{ fontSize: 10 }}>{fm.short(bal)}</span>}</div>
                  {inc.map((f) => <div key={f.id} className="ev in" title={`${f.label} ${fm(f.amount)}`} style={{ cursor: 'pointer' }} onClick={() => openIncome(f)}>+{fm.short(f.amount)} {f.label}</div>)}
                  {rec.map((t) => <div key={t.id} className="ev in" title={t.description}>✓ {fm.short(t.primaryAmount)} {t.description}</div>)}
                  {items.map((o) => <div key={o.key} className="ev" title={`${o.label} ${fm(o.remaining, { currency: o.currency })}`} style={{ cursor: o.remaining > 0 ? 'pointer' : undefined, textDecoration: o.status === 'paid' ? 'line-through' : undefined, color: o.status === 'overdue' ? 'var(--neg)' : undefined }} onClick={() => o.remaining > 0 && !o.unquantified && pay(o)}>{o.unquantified ? '?' : fm.short(o.status === 'paid' ? o.amount : o.remaining)} {o.label}</div>)}
                </div>
              );
            })}
          </div>
        </Panel>
      ) : (
        <Panel className="solid">
          <ObligationList items={[...obls].sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))} onPay={pay} />
          {incomeFlows.length > 0 && <>
            <h3 className="mt24">Expected income</h3>
            <div className="list mt8">{incomeFlows.map((f) => <div key={f.id} className="li" style={{ cursor: 'pointer' }} onClick={() => openIncome(f)}><div className="main"><div className="t1">{f.label}</div><div className="t2">{f.date ? fmtDate(f.date) : 'Day unknown'}</div></div><div className="amt pos">{fm(f.amount)}</div><button className="btn sm">Received</button></div>)}</div>
          </>}
        </Panel>
      )}
      {undated.length > 0 && (
        <Panel title="Due this month — day unknown" hint={timing === 'conservative' ? 'Placed on the 1st in the conservative test' : 'Placed at month end in the projection'}>
          <ObligationList items={undated} onPay={pay} />
        </Panel>
      )}
      <p className="xs muted">Upcoming week: {pic.due7.length} payment(s) due by {fmtDate(addDays(today, 7))}.</p>
    </div>
  );
}

export function ObligationList({ items, onPay }: { items: Obligation[]; onPay: (o: Obligation) => void }) {
  const fm = useFm();
  if (!items.length) return <p className="muted small">Nothing scheduled.</p>;
  return (
    <div className="list">
      {items.map((o) => (
        <div key={o.key} className="li">
          <div className="main">
            <div className="t1">{o.label}{o.installment && <span className="muted"> · {o.installment.n}/{o.installment.of}</span>}</div>
            <div className="t2">{o.date ? fmtDate(o.date) : `${fmtMonth(o.month)} · day unknown`} · {o.sublabel}{o.paid > 0 && o.remaining > 0 ? ` · paid ${fm(o.paid, { currency: o.currency })}` : ''}</div>
          </div>
          {!o.inBaseline && <Badge>Not in forecast</Badge>}
          <StatusBadge s={o.status} />
          <div className="amt" style={{ minWidth: 110 }}>{o.unquantified ? <span className="muted">Amount unknown</span> : fm(o.status === 'paid' ? o.amount : o.remaining, { currency: o.currency })}</div>
          {o.remaining > 0 && !o.unquantified && o.status !== 'cancelled' && o.status !== 'waived' ? <button className="btn sm" onClick={() => onPay(o)}>Pay</button> : <span style={{ width: 46 }} />}
        </div>
      ))}
    </div>
  );
}
