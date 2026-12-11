import React, { useMemo, useState } from 'react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Field, MoneyInput, PageHead, Panel, Seg, Table, useFm } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import { addMonths, fmtMonth, fmtMonthShort, monthOf } from '../domain/dates';
import { sum } from '../domain/money';
import { toPrimary } from '../domain/ledger';
import type { FinanceState } from '../domain/types';
import type { Picture } from '../domain/picture';

interface Debt { id: string; name: string; balance: number; rate: number | null; min: number; schedule: Map<string, number> | null; kind: 'card' | 'loan' }
interface Result { months: string[]; totals: number[]; payoff: Record<string, string | null>; interest: Record<string, number>; totalInterest: number; debtFree: string | null; totalPaid: number }

function collect(state: FinanceState, pic: Picture): Debt[] {
  const s = state.settings;
  const out: Debt[] = [];
  for (const l of state.loans.filter((x) => x.status === 'active')) {
    const open = pic.open.filter((o) => o.sourceId === l.id);
    const sched = new Map<string, number>();
    for (const o of open) sched.set(o.month, (sched.get(o.month) ?? 0) + toPrimary(s, o.remaining, o.currency));
    const known = l.outstandingPrincipal !== null && l.rate !== null;
    out.push({ id: l.id, name: l.name, kind: 'loan', balance: known ? toPrimary(s, l.outstandingPrincipal!, l.currency) : sum([...sched.values()]), rate: known ? l.rate : null, min: open[0] ? toPrimary(s, open[0].amount, open[0].currency) : 0, schedule: known ? null : sched });
  }
  for (const c of pic.cards) {
    const open = pic.open.filter((o) => o.sourceId === c.account.id);
    const sched = new Map<string, number>();
    for (const o of open) sched.set(o.month, (sched.get(o.month) ?? 0) + toPrimary(s, o.remaining, o.currency));
    const apr = c.account.card?.apr ?? null;
    out.push({ id: c.account.id, name: c.account.name, kind: 'card', balance: apr !== null ? toPrimary(s, c.balance, c.account.currency) : sum([...sched.values()]), rate: apr, min: open[0] ? toPrimary(s, open[0].remaining, open[0].currency) : 0, schedule: apr !== null ? null : sched });
  }
  return out.filter((d) => d.balance > 0);
}

function simulate(debts: Debt[], extra: number, order: 'avalanche' | 'snowball', start: string): Result {
  const bal = new Map(debts.map((d) => [d.id, d.balance]));
  const interest: Record<string, number> = Object.fromEntries(debts.map((d) => [d.id, 0]));
  const payoff: Record<string, string | null> = Object.fromEntries(debts.map((d) => [d.id, null]));
  const months: string[] = [];
  const totals: number[] = [];
  let totalPaid = 0;
  for (let i = 0; i < 480; i++) {
    const m = addMonths(start, i);
    let pool = extra;
    // required payments
    for (const d of debts) {
      const b = bal.get(d.id)!;
      if (b <= 0) continue;
      if (d.schedule) {
        const pay = Math.min(b, d.schedule.get(m) ?? 0);
        bal.set(d.id, b - pay);
        totalPaid += pay;
      } else {
        const int = Math.round((b * (d.rate! / 100)) / 12);
        interest[d.id] += int;
        const due = b + int;
        const pay = Math.min(due, Math.max(d.min, 1));
        bal.set(d.id, due - pay);
        totalPaid += pay;
      }
    }
    // freed minimums from paid-off modelled debts roll into the pool (classic snowball/avalanche)
    for (const d of debts) if (!d.schedule && bal.get(d.id)! <= 0 && payoff[d.id]) pool += d.min;
    const targets = debts.filter((d) => !d.schedule && bal.get(d.id)! > 0).sort((a, b) => (order === 'avalanche' ? (b.rate ?? 0) - (a.rate ?? 0) : bal.get(a.id)! - bal.get(b.id)!));
    for (const t of targets) {
      if (pool <= 0) break;
      const pay = Math.min(pool, bal.get(t.id)!);
      bal.set(t.id, bal.get(t.id)! - pay);
      pool -= pay;
      totalPaid += pay;
    }
    for (const d of debts) if (bal.get(d.id)! <= 0 && !payoff[d.id]) payoff[d.id] = m;
    months.push(m);
    const tot = sum([...bal.values()].map((x) => Math.max(0, x)));
    totals.push(tot);
    if (tot <= 0) break;
  }
  const done = Object.values(payoff);
  return { months, totals, payoff, interest, totalInterest: sum(Object.values(interest)), debtFree: done.every(Boolean) ? done.sort().slice(-1)[0] : null, totalPaid };
}

export default function DebtPlanner() {
  const { state, pic, today } = useApp();
  const fm = useFm();
  const [extra, setExtra] = useState<number | null>(0);
  const [order, setOrder] = useState<'avalanche' | 'snowball'>('avalanche');
  const debts = useMemo(() => collect(state, pic), [state, pic]);
  const start = monthOf(today);
  const base = useMemo(() => simulate(debts, 0, order, start), [debts, order, start]);
  const plan = useMemo(() => simulate(debts, extra ?? 0, order, start), [debts, extra, order, start]);
  const modelled = debts.filter((d) => !d.schedule);
  const fixed = debts.filter((d) => d.schedule);
  const n = Math.max(base.months.length, plan.months.length);
  const labels = Array.from({ length: n }, (_, i) => fmtMonthShort(addMonths(start, i)));
  return (
    <div className="col gap16">
      <PageHead title="Debt Repayment Planner" sub="Compare avalanche (highest rate first) and snowball (smallest balance first) with an extra monthly amount. Savings are calculated only where principal and rate are known." />
      {!debts.length ? <Panel><p className="muted">No active debts.</p></Panel> : (
        <>
          {fixed.length > 0 && (
            <Banner>
              {fixed.map((d) => d.name).join(', ')} {fixed.length === 1 ? 'has' : 'have'} no known principal or interest rate, so {fixed.length === 1 ? 'it follows' : 'they follow'} the bank's fixed schedule here. Extra payments toward {fixed.length === 1 ? 'it' : 'them'} could not be shown to save anything without that information — ask the lender for an early-settlement quote and record it on the loan.
            </Banner>
          )}
          <Panel>
            <div className="form-grid">
              <Field label="Extra paid toward debt each month" help={modelled.length ? 'Applied after required payments, to the target debt first.' : 'No debt has a known rate and principal, so extra payments cannot be modelled.'}><MoneyInput value={extra} onChange={setExtra} allowNull /></Field>
              <Field label="Strategy"><Seg value={order} onChange={setOrder} options={[['avalanche', 'Avalanche — highest rate first'], ['snowball', 'Snowball — smallest balance first']]} /></Field>
            </div>
            <div className="kpis mt16">
              <div className="panel metric flat"><div className="label">Debt-free (current plan)</div><div className="value" style={{ fontSize: 20 }}>{base.debtFree ? fmtMonth(base.debtFree, true) : 'Not within 40 years'}</div></div>
              <div className="panel metric flat"><div className="label">Debt-free with extra</div><div className="value" style={{ fontSize: 20 }}>{plan.debtFree ? fmtMonth(plan.debtFree, true) : '—'}</div></div>
              <div className="panel metric flat"><div className="label">Modelled interest saved</div><div className="value">{modelled.length ? fm.whole(base.totalInterest - plan.totalInterest) : '—'}</div><div className="foot">{modelled.length ? `On ${modelled.length} debt(s) with known rate` : 'Needs known rates'}</div></div>
              <div className="panel metric flat"><div className="label">Monthly debt now</div><div className="value">{fm.whole(pic.requiredDebtMonthly)}</div><div className="foot">Next full month</div></div>
            </div>
          </Panel>
          <Panel title="Remaining debt over time">
            <LineChart labels={labels} fmt={fm.short} series={[{ name: 'Current plan', values: Array.from({ length: n }, (_, i) => base.totals[i] ?? (i >= base.totals.length ? 0 : null)), area: true }, { name: 'With extra', values: Array.from({ length: n }, (_, i) => plan.totals[i] ?? (i >= plan.totals.length ? 0 : null)), style: 'dash' }]} />
            <div className="mt8"><Legend items={[{ label: 'Current plan', kind: 'solid' }, { label: 'With extra payments', kind: 'dash' }]} /></div>
          </Panel>
          <Panel className="solid" title="Payoff order">
            <Table rows={debts} rowKey={(d) => d.id} cols={[
              { key: 'n', label: 'Debt', render: (d) => <div><div className="cell-main">{d.name}</div><div className="cell-sub">{d.kind === 'card' ? 'Credit card' : 'Loan'}</div></div> },
              { key: 'r', label: 'Rate', render: (d) => (d.rate !== null ? `${d.rate}%` : <Badge>Unknown</Badge>) },
              { key: 'b', label: 'Balance basis', num: true, render: (d) => <span>{fm.whole(d.balance)}<div className="cell-sub">{d.schedule ? 'scheduled repayments' : 'principal'}</div></span> },
              { key: 'p1', label: 'Paid off (current)', render: (d) => (base.payoff[d.id] ? fmtMonth(base.payoff[d.id]!) : '—') },
              { key: 'p2', label: 'Paid off (with extra)', render: (d) => (plan.payoff[d.id] ? fmtMonth(plan.payoff[d.id]!) : '—') },
              { key: 'i', label: 'Interest (modelled)', num: true, render: (d) => (d.schedule ? '—' : `${fm.whole(base.interest[d.id])} → ${fm.whole(plan.interest[d.id])}`) },
            ]} />
          </Panel>
          <p className="xs muted">Models assume interest accrues monthly on the outstanding principal and that required payments stay as scheduled. Before paying extra, check that it does not push cash below your reserve — use Can I Afford This? with the extra amount as a recurring cost.</p>
        </>
      )}
    </div>
  );
}
