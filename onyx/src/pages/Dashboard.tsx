import React, { useMemo } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, CircleAlert, Flag, CheckCircle2, Repeat } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Bar, Empty, Metric, Panel, StatusBadge, useFm, cx } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import { cashSeries, liquidHistory } from '../ui/derive';
import { assessment, health, insights, HEALTH_LABEL } from '../domain/analytics';
import { dayDiff, fmtDate, fmtMonth, monthOf, addMonths } from '../domain/dates';
import { sum, formatPct } from '../domain/money';
import { toPrimary } from '../domain/ledger';
import { catName } from '../ui/forms';

export default function Dashboard() {
  const { state, pic, today } = useApp();
  const { go, pay, open, scenarioId, scenarioForecast } = useUI();
  const fm = useFm();
  const s = state.settings;
  const hist = useMemo(() => liquidHistory(state, today, 6), [state, today]);
  const alt = scenarioId !== 'sc-baseline' ? scenarioForecast : null;
  const ser = cashSeries(hist, pic.forecast, alt);
  const ins = useMemo(() => insights(state, pic), [state, pic]);
  const hl = useMemo(() => health(state, pic), [state, pic]);
  const f = pic.forecast;
  const cur = f.rows[0];
  const ni = pic.nextIncome;
  const dueBefore = sum(pic.beforeNextIncome.map((o) => toPrimary(s, o.remaining, o.currency)));
  const upcoming = pic.open.filter((o) => (o.date ?? `${o.month}-28`) <= addMonths(monthOf(today), 1) + '-15').slice(0, 9);
  const recent = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).slice(0, 7);
  const stale = f.staleIncome;
  const sources = new Map(state.incomeSources.map((x) => [x.id, x]));
  const empty = !state.accounts.length;

  if (empty) {
    return (
      <div className="panel hero" style={{ maxWidth: 720 }}>
        <h2>Start with your accounts</h2>
        <p className="sub mt8">Add the accounts you use, then your income, recurring costs, cards and loans. The dashboard, forecast and affordability checks fill in as you go.</p>
        <div className="row wrap mt24">
          <button className="btn primary" onClick={() => go('accounts')}>Add an account</button>
          <button className="btn" onClick={() => go('data-backups')}>Restore a backup</button>
        </div>
      </div>
    );
  }

  return (
    <div className="col gap16">
      {stale.length > 0 && (
        <Banner tone="warn" action={<button className="btn sm" onClick={() => go('income')}>Review</button>}>
          {stale.length === 1 ? `${stale[0].label} (expected ${fmtDate(stale[0].date)}) is not recorded as received.` : `${stale.length} expected income payments are not recorded as received.`} The forecast leaves them out until you confirm.
        </Banner>
      )}
      <div className="grid">
        {/* Hero */}
        <section className="panel hero s8">
          <div className="row between wrap gap16" style={{ alignItems: 'flex-start' }}>
            <div>
              <div className="sub small">Available cash</div>
              <div className="hero-value mt8">{fm(pic.liq.total)}</div>
              <div className="row wrap gap16 mt12 small">
                <span><span className="muted">Unrestricted </span><span className="num">{fm(pic.unrestricted)}</span></span>
                <span><span className="muted">Earmarked </span><span className="num">{fm(pic.earmarked)}</span></span>
                <span><span className="muted">Reserve target </span><span className="num">{fm(pic.reserveTarget)}</span></span>
              </div>
              {pic.liq.unknownAccounts.length > 0 && <div className="xs warn mt8">Excludes {pic.liq.unknownAccounts.map((a) => a.name).join(', ')} (balance unknown)</div>}
            </div>
            <div className="col gap8" style={{ minWidth: 220 }}>
              <HeroLine label="Next income" value={ni ? fm(ni.amount) : '—'} sub={ni ? `${ni.label} · ${ni.date ? fmtDate(ni.date, false) : fmtMonth(ni.month)}${ni.date ? ` · ${Math.max(0, dayDiff(today, ni.date))}d` : ''}` : 'No income scheduled'} />
              <HeroLine label="Due before next income" value={fm(dueBefore)} sub={`${pic.beforeNextIncome.length} payment${pic.beforeNextIncome.length === 1 ? '' : 's'}${pic.beforeNextIncome.some((o) => !o.date) ? ` · ${pic.beforeNextIncome.filter((o) => !o.date).length} with day unknown, counted to be safe` : ''}`} tone={dueBefore > pic.liq.total ? 'neg' : undefined} />
              <HeroLine label={`Projected ${fmtMonth(cur.month)} close`} value={fm(cur.closing)} tone={cur.closing < 0 ? 'neg' : undefined} sub={f.minDaily && f.minDaily.balance < cur.closing ? `Lowest point ${fm(f.minDaily.balance)} on ${fmtDate(f.minDaily.date, false)}` : undefined} />
            </div>
          </div>
          <div className="divider" />
          <p className="sub" style={{ maxWidth: 760 }}>{assessment(state, pic)}</p>
        </section>
        <Panel span={4} title="Financial health" hint={hl.score === null ? 'Not enough data' : `Overall ${hl.score}/100 · weakest: ${HEALTH_LABEL[hl.worst]}`} action={<button className="btn ghost sm" onClick={() => go('health')}>Details</button>}>
          <div className="col gap8">
            {hl.dims.slice(0, 6).map((d) => (
              <div key={d.key} className="row between small">
                <span className="sub">{d.name}</span>
                <Badge tone={d.status === 'strong' || d.status === 'stable' ? 'pos' : d.status === 'caution' ? 'warn' : d.status === 'insufficient' ? 'muted' : 'neg'} dot>{HEALTH_LABEL[d.status]}</Badge>
              </div>
            ))}
          </div>
        </Panel>

        {/* Metrics */}
        <div className="s12 kpis">
          <Metric label="Reliable monthly income" value={fm.whole(pic.reliableMonthlyIncome)} foot={pic.incomeShares.length ? `${pic.incomeShares.length} source${pic.incomeShares.length > 1 ? 's' : ''} · largest ${formatPct(pic.concentration, 0)}` : 'No reliable income'} info="Monthly equivalent of contracted, regular and expected income included in the baseline. Uncertain income is excluded." onClick={() => go('income')} />
          <Metric label="Unavoidable monthly costs" value={fm.whole(pic.unavoidableMonthly)} foot={`Essentials ${fm.whole(pic.essentialMonthly)} · debt ${fm.whole(pic.requiredDebtMonthly)}`} info="Next full month: essential living costs and bills plus scheduled card and loan payments." onClick={() => go('expenses')} />
          <Metric label="Monthly surplus" value={fm.whole(pic.monthlySurplus)} tone={pic.monthlySurplus < 0 ? 'neg' : undefined} foot={`Next full month (${fmtMonth(f.rows[1]?.month ?? cur.month)})`} onClick={() => go('cash-flow')} />
          <Metric label="Scheduled debt" value={fm.whole(pic.scheduledCommitments)} foot={`Cards ${fm.whole(pic.cardScheduledTotal)} · loans ${fm.whole(pic.loanScheduledTotal)}`} info="All remaining scheduled card and loan payments. Loan principal is unknown where marked, so this is a repayment total, not a principal balance." onClick={() => go('loans')} />
          {s.dashboard.showNetWorth && <Metric label="Net worth" value={pic.netWorth !== null ? fm.whole(pic.netWorth) : 'Incomplete'} foot={pic.netWorth === null ? `Conservative estimate ${fm.whole(pic.netWorthConservative)}` : 'Assets minus liabilities'} info="Shown as incomplete while any loan principal or account balance is unknown. The conservative estimate subtracts all remaining loan repayments." onClick={() => go('net-worth')} />}
          <Metric label="Cash runway" value={pic.runwayMonths === null ? '—' : `${pic.runwayMonths.toFixed(1)} mo`} foot="Unrestricted cash + emergency fund ÷ unavoidable costs" tone={(pic.runwayMonths ?? 9) < 1 ? 'neg' : undefined} />
        </div>

        {/* Forecast chart */}
        <Panel span={8} title="Cash outlook" hint={`${hist.length ? `${hist.length} months actual, ` : ''}${f.rows.length} months forecast${alt ? ' · scenario overlay' : ''}`} action={<button className="btn ghost sm" onClick={() => go('forecast')}>Open forecast</button>}>
          <LineChart labels={ser.labels} split={ser.split} fmt={fm.short}
            series={[
              { name: 'Actual', values: ser.actual, area: true },
              { name: 'Forecast', values: ser.forecast, style: 'dash' },
              ...(ser.scen ? [{ name: state.scenarios.find((x) => x.id === scenarioId)?.name ?? 'Scenario', values: ser.scen, style: 'faint' as const }] : []),
            ]}
            refs={[{ value: pic.reserveTarget, label: 'Reserve', kind: 'ref' }]}
            tipExtra={(i) => { const r = f.rows[i - ser.split]; return r ? <div className="tr muted"><span>In / out</span><span>{fm.short(r.inflows)} / {fm.short(r.outflows)}</span></div> : null; }}
            onPoint={() => go('cash-flow')}
          />
          <div className="row between wrap mt12">
            <Legend items={[{ label: 'Actual', kind: 'solid' }, { label: 'Forecast (month-end)', kind: 'dash' }, ...(alt ? [{ label: 'Scenario', kind: 'faint' as const }] : []), { label: 'Reserve target', kind: 'faint' }]} />
            <span className="xs muted">Lowest month-end {fm(f.minMonthly.closing)} in {fmtMonth(f.minMonthly.month)}</span>
          </div>
        </Panel>

        <Panel span={4} title="Attention" hint="Ranked by urgency">
          {ins.length === 0 ? <p className="muted small">Nothing urgent. Keep recording transactions to keep the forecast accurate.</p> : (
            <div className="list">
              {ins.slice(0, 6).map((x) => (
                <div key={x.id} className="li" style={{ alignItems: 'flex-start', cursor: x.link ? 'pointer' : undefined }} onClick={() => x.link && go(x.link as never)}>
                  <span style={{ marginTop: 2, color: x.tone === 'neg' ? 'var(--neg)' : x.tone === 'warn' ? 'var(--warn)' : x.tone === 'pos' ? 'var(--pos)' : 'var(--tx-3)' }}>{x.tone === 'pos' ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}</span>
                  <div className="main small">{x.text}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {/* Obligations */}
        <Panel span={7} title="Upcoming payments" hint={`${pic.overdue.length ? `${pic.overdue.length} overdue · ` : ''}through mid ${fmtMonth(addMonths(monthOf(today), 1))}`} action={<button className="btn ghost sm" onClick={() => go('calendar')}>Calendar</button>}>
          {!upcoming.length ? <Empty title="Nothing due" icon={<CheckCircle2 />}>No open payments in this window.</Empty> : (
            <div className="list">
              {upcoming.map((o) => (
                <div key={o.key} className="li">
                  <div className="ic"><CalendarClock /></div>
                  <div className="main">
                    <div className="t1">{o.label}{o.installment ? <span className="muted"> · {o.installment.n}/{o.installment.of}</span> : null}</div>
                    <div className="t2">{o.date ? fmtDate(o.date) : `${fmtMonth(o.month)} · day unknown`} · {o.sublabel}</div>
                  </div>
                  <StatusBadge s={o.status} />
                  <div className="amt" style={{ minWidth: 100 }}>{o.unquantified ? <span className="muted">Amount unknown</span> : fm(o.remaining, { currency: o.currency })}</div>
                  {!o.unquantified && <button className="btn sm" onClick={() => pay(o)}>Pay</button>}
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel span={5} title="Milestones" hint="What changes ahead">
          <div className="list">
            {pic.milestones.filter((m) => m.kind !== 'expense' || true).slice(0, 7).map((m, i) => (
              <div key={i} className="li">
                <div className="ic"><Flag /></div>
                <div className="main"><div className="t1">{m.label}</div><div className="t2">{m.date ? fmtDate(m.date) : fmtMonth(m.month, true)}</div></div>
              </div>
            ))}
            {!pic.milestones.length && <p className="muted small">No milestones yet.</p>}
          </div>
        </Panel>

        {/* Activity */}
        <Panel span={7} title="Recent activity" action={<button className="btn ghost sm" onClick={() => go('transactions')}>All transactions</button>}>
          {!recent.length ? <Empty title="No transactions yet">Use Quick add to record spending, income and payments.</Empty> : (
            <div className="list">
              {recent.map((t) => {
                const inflow = t.kind === 'income' || t.kind === 'loan_proceeds' || t.kind === 'refund' || t.kind === 'investment_sell' || (t.kind === 'adjustment' && t.amount > 0);
                return (
                  <div key={t.id} className="li" style={{ cursor: 'pointer' }} onClick={() => open({ t: 'tx', tx: t })}>
                    <div className="ic">{t.kind === 'transfer' ? <Repeat /> : inflow ? <ArrowDownLeft /> : <ArrowUpRight />}</div>
                    <div className="main">
                      <div className="t1">{t.description}</div>
                      <div className="t2">{fmtDate(t.date)} · {t.kind === 'transfer' ? 'Transfer' : t.incomeSourceId ? sources.get(t.incomeSourceId)?.name ?? 'Income' : catName(state, t.categoryId)}{t.status === 'pending' ? ' · pending' : ''}</div>
                    </div>
                    <div className={cx('amt', inflow && 'pos')}>{inflow ? '+' : t.kind === 'transfer' ? '' : '−'}{fm(Math.abs(t.amount), { currency: t.currency }).replace('−', '')}</div>
                  </div>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel span={5} title="Cards" hint="Balances and scheduled payments" action={<button className="btn ghost sm" onClick={() => go('cards')}>Cards</button>}>
          {!pic.cards.length ? <p className="muted small">No credit cards.</p> : (
            <div className="col gap16">
              {pic.cards.map((c) => (
                <div key={c.account.id}>
                  <div className="row between small"><span>{c.account.name}</span><span className="num">{fm(c.balance, { currency: c.account.currency })}</span></div>
                  <div className="mt8"><Bar value={c.utilisation ?? (c.available !== null ? c.balance / (c.balance + c.available) : null)} /></div>
                  <div className="row between xs muted mt8"><span>{c.available !== null ? `${fm.whole(c.available)} available` : 'Limit unknown'}</span><span>{c.discrepancy ? `Schedule differs by ${fm(c.discrepancy)}` : `Scheduled ${fm.whole(c.scheduled)}`}</span></div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        {pic.missing.length > 0 && (
          <Panel span={12} title="Missing information" hint="Answering these makes the forecast more precise" action={<button className="btn ghost sm" onClick={() => go('data-backups')}>Manage</button>}>
            <div className="row wrap gap8">
              {pic.missing.slice(0, 18).map((m) => <span key={m.id} className="chip" title={m.area}>{m.label}</span>)}
              {pic.missing.length > 18 && <span className="chip">+{pic.missing.length - 18} more</span>}
            </div>
          </Panel>
        )}
      </div>
    </div>
  );
}

function HeroLine({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: string; tone?: 'neg' }) {
  return (
    <div style={{ padding: '8px 12px', borderRadius: 12, background: 'rgba(255,255,255,0.04)', border: '1px solid var(--line)' }}>
      <div className="row between gap12"><span className="xs muted">{label}</span><span className={cx('num', tone)} style={{ fontWeight: 550 }}>{value}</span></div>
      {sub && <div className="xs muted" style={{ marginTop: 2 }}>{sub}</div>}
    </div>
  );
}
