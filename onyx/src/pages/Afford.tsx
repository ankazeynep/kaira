import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Plus, Save, CheckCircle2, Archive, Trash2, Calculator, ShieldCheck, AlertTriangle, ListChecks, Copy } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Check, Empty, Field, KV, MoneyInput, NumberInput, PageHead, Panel, Select, Seg, Table, Tabs, Text, useConfirm, useFm, cx } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import { accountOptions, categoryOptions } from '../ui/forms';
import { defaultPurchase, earliestDate, maxAffordable, REQUIREMENT_LABEL, savingsPlan, simulate, variants, VERDICT_LABEL, VERDICT_TONE, type Requirement, type SimResult } from '../domain/affordability';
import type { PurchaseInput, PurchaseMethod, PurchaseSim, SimStatus } from '../domain/types';
import { addMonths, fmtDate, fmtMonth, fmtMonthShort, monthOf } from '../domain/dates';
import { audit, confirmPurchase, remove, upsert } from '../domain/actions';
import { uid, nowIso } from '../domain/defaults';
import { formatPct } from '../domain/money';

const METHOD_LABEL: Record<PurchaseMethod, string> = { cash_now: 'Pay now in cash', cash_later: 'Pay later in cash', card_full: 'Card, paid in full', card_installments: 'Card installments', loan: 'Loan / financing', custom: 'Custom schedule', recurring: 'Recurring cost' };
const STATUS_LABEL: Record<SimStatus, string> = { draft: 'Draft', simulated: 'Simulated', considering: 'Considering', planned: 'Planned', confirmed: 'Confirmed', purchased: 'Purchased', cancelled: 'Cancelled', archived: 'Archived' };

export default function Afford() {
  const { state, pic, today, dispatch } = useApp();
  const fm = useFm();
  const [p, setP] = useState<PurchaseInput>(() => ({ ...defaultPurchase(today), currency: state.settings.primaryCurrency, accountId: state.settings.defaultAccountId, cardId: state.accounts.find((a) => a.type === 'credit_card' && a.status === 'active')?.id ?? null }));
  const [simId, setSimId] = useState<string | null>(null);
  const [scen, setScen] = useState('sc-baseline');
  const [tab, setTab] = useState<'result' | 'alternatives' | 'reverse' | 'saved'>('result');
  const [confirmEl, confirm] = useConfirm();
  const set = (x: Partial<PurchaseInput>) => setP((o) => ({ ...o, ...x }));
  const dp = useDeferredValue(p);
  const events = state.scenarios.find((s) => s.id === scen)?.events.filter((e) => e.enabled) ?? [];
  const ready = dp.price > 0 || (dp.method === 'recurring' && dp.recurringCost > 0);
  const res = useMemo<SimResult | null>(() => (ready ? simulate(state, dp, today, { picture: scen === 'sc-baseline' ? pic : undefined, events }) : null), [state, dp, today, pic, scen, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const sims = state.simulations;
  const current = sims.find((s) => s.id === simId) ?? null;
  const saveSim = (status: SimStatus) => {
    const id = simId ?? uid('sim');
    const snap = res ? { ranAt: nowIso(), verdict: res.level, headline: res.headline, minCashBaseline: res.metrics.minCashBase, minCashPurchase: res.metrics.minCashPurchase, totalCost: res.metrics.totalCost, monthlyPayment: res.metrics.monthlyPayment } : null;
    const sim: PurchaseSim = { id, input: { ...p, name: p.name || 'Untitled purchase' }, status, result: snap, confirmed: current?.confirmed ?? null, createdAt: current?.createdAt ?? nowIso(), updatedAt: nowIso() };
    if (dispatch((s) => audit(upsert(s, 'simulations', sim), 'save', 'simulation', id, sim.input.name), 'Simulation saved')) setSimId(id);
  };
  const load = (s: PurchaseSim) => { setP(s.input); setSimId(s.id); setTab('result'); };
  const fresh = () => { setP({ ...defaultPurchase(today), currency: state.settings.primaryCurrency, accountId: state.settings.defaultAccountId, cardId: p.cardId }); setSimId(null); };
  const isCard = p.method === 'card_full' || p.method === 'card_installments';
  const needsAcc = !isCard || p.downPayment > 0;
  return (
    <div className="col gap16">
      {confirmEl}
      <PageHead title="Can I Afford This?" sub="Tests a purchase against your real forecast: every obligation, your reserve, payment timing and stress tests. Technical ability to pay is not the same as responsible affordability."
        actions={<><button className="btn" onClick={fresh}><Plus /> New check</button><button className="btn" disabled={!ready} onClick={() => saveSim(current?.status && current.status !== 'draft' ? current.status : 'simulated')}><Save /> Save</button></>} />
      <div className="grid">
        <Panel span={4} title={simId ? 'Saved purchase' : 'The purchase'} hint={current ? `${STATUS_LABEL[current.status]}${current.confirmed ? ' · committed' : ''}` : undefined}>
          <div className="col gap12">
            <Field label="What is it?"><Text value={p.name} onChange={(v) => set({ name: v })} placeholder="e.g. New laptop" /></Field>
            <div className="form-grid">
              <Field label={p.method === 'recurring' ? 'One-off cost (optional)' : 'Price'}><MoneyInput value={p.price || null} onChange={(v) => set({ price: v ?? 0 })} currency={p.currency} allowNull /></Field>
              <Field label="Currency"><Select value={p.currency} onChange={(v) => set({ currency: v })} options={state.settings.currencies.map((c) => [c, c])} /></Field>
              <Field label="Purchase date"><Text type="date" value={p.date} onChange={(v) => set({ date: v < today ? today : v, method: v > today && p.method === 'cash_now' ? 'cash_later' : p.method })} /></Field>
              <Field label="Category"><Select value={p.categoryId ?? ''} onChange={(v) => set({ categoryId: v || null })} options={categoryOptions(state, 'expense')} placeholder="Choose…" /></Field>
            </div>
            <Field label="How you would pay"><Select value={p.method} onChange={(v) => set({ method: v })} options={(Object.keys(METHOD_LABEL) as PurchaseMethod[]).map((m) => [m, METHOD_LABEL[m]])} /></Field>
            <div className="form-grid">
              {isCard && <Field label="Card"><Select value={p.cardId ?? ''} onChange={(v) => set({ cardId: v || null })} options={accountOptions(state, (a) => a.type === 'credit_card')} placeholder="Choose…" /></Field>}
              {needsAcc && <Field label={isCard ? 'Down payment from' : 'Paid from'}><Select value={p.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Any account" /></Field>}
              {(p.method === 'card_installments' || p.method === 'loan') && <Field label="Installments"><NumberInput value={p.count} onChange={(v) => set({ count: Math.max(1, Math.round(v ?? 1)) })} min={1} max={120} /></Field>}
              {(p.method === 'card_installments' || p.method === 'loan' || p.method === 'custom' || p.method === 'card_full') && <Field label="First payment month"><input className="input" type="month" value={p.firstPaymentMonth ?? addMonths(monthOf(p.date), 1)} onChange={(e) => set({ firstPaymentMonth: e.target.value })} /></Field>}
              {(p.method !== 'cash_now' && p.method !== 'cash_later' && p.method !== 'recurring') && <Field label="Down payment"><MoneyInput value={p.downPayment} onChange={(v) => set({ downPayment: v ?? 0 })} currency={p.currency} /></Field>}
              {(p.method === 'card_installments' || p.method === 'loan' || p.method === 'custom') && <Field label="Fees"><MoneyInput value={p.fees} onChange={(v) => set({ fees: v ?? 0 })} currency={p.currency} /></Field>}
              {p.method === 'loan' && <Field label="Interest % per year" help="Required for a loan — enter the quoted rate."><NumberInput value={p.rate} onChange={(v) => set({ rate: v })} min={0} /></Field>}
            </div>
            {p.method === 'custom' && <CustomSchedule p={p} set={set} />}
            <details>
              <summary className="small sub" style={{ cursor: 'pointer' }}>Ongoing costs, savings and extras</summary>
              <div className="form-grid mt12">
                <Field label="Recurring cost / month"><MoneyInput value={p.recurringCost} onChange={(v) => set({ recurringCost: v ?? 0 })} currency={p.currency} /></Field>
                <Field label="Maintenance / month"><MoneyInput value={p.maintenance} onChange={(v) => set({ maintenance: v ?? 0 })} currency={p.currency} /></Field>
                <Field label="Monthly savings it creates" help="Only savings you are confident of."><MoneyInput value={p.savings} onChange={(v) => set({ savings: v ?? 0 })} currency={p.currency} /></Field>
                <Field label="Horizon (months)" help="Default: past the last payment."><NumberInput value={p.horizonMonths} onChange={(v) => set({ horizonMonths: v === null ? null : Math.round(v) })} min={3} max={72} /></Field>
              </div>
            </details>
            <div className="row wrap gap16">
              <Check checked={p.essential} onChange={(v) => set({ essential: v })} label="Essential" />
              <Seg value={p.urgency} onChange={(v) => set({ urgency: v })} options={[['low', 'Can wait'], ['medium', 'Soon'], ['high', 'Urgent']]} />
            </div>
            <Field label="Test against"><Select value={scen} onChange={setScen} options={state.scenarios.map((s) => [s.id, s.name])} /></Field>
          </div>
        </Panel>

        <div className="s8 col gap16">
          <Tabs value={tab} onChange={setTab} options={[['result', 'Assessment'], ['alternatives', 'Alternatives'], ['reverse', 'What could I afford?'], ['saved', `Saved (${sims.length})`]]} />
          {tab === 'result' && (!res ? (
            <Panel><Empty icon={<Calculator />} title="Enter a price to see whether it fits">The check runs against your current forecast: income, every scheduled payment, living costs, savings plans and your {fm.whole(pic.reserveTarget)} reserve.</Empty></Panel>
          ) : <ResultView res={res} p={dp} />)}
          {tab === 'result' && res && (
            <Panel title="Decide">
              <div className="row wrap gap8">
                <button className="btn" onClick={() => saveSim('considering')}>Mark considering</button>
                <button className="btn" onClick={() => saveSim('planned')}>Plan it</button>
                <button className="btn primary" disabled={!!current?.confirmed || res.level === 'insufficient'} onClick={() => confirm({
                  title: `Commit to ${p.name || 'this purchase'}?`,
                  body: <div className="col gap8"><span>This creates the real commitments once: {p.date > today ? 'a planned expense' : isCard ? 'a card purchase and its installments' : p.method === 'loan' || p.method === 'custom' ? 'a financed loan with its schedule' : 'an expense'}{p.recurringCost + p.maintenance ? ' plus its running costs' : ''}. The forecast will include it from now on.</span>{res.level !== 'comfortable' && res.level !== 'affordable' && <span className="warn">The assessment was “{VERDICT_LABEL[res.level]}”.</span>}</div>,
                  confirmLabel: 'Commit', onConfirm: () => {
                    const id = simId ?? uid('sim');
                    const sim: PurchaseSim = { id, input: { ...p, name: p.name || 'Purchase' }, status: 'planned', result: { ranAt: nowIso(), verdict: res.level, headline: res.headline, minCashBaseline: res.metrics.minCashBase, minCashPurchase: res.metrics.minCashPurchase, totalCost: res.metrics.totalCost, monthlyPayment: res.metrics.monthlyPayment }, confirmed: null, createdAt: current?.createdAt ?? nowIso(), updatedAt: nowIso() };
                    if (dispatch((s) => confirmPurchase(upsert(s, 'simulations', sim), id, today), 'Purchase committed')) setSimId(id);
                  },
                })}><CheckCircle2 /> {current?.confirmed ? 'Already committed' : 'Confirm purchase'}</button>
              </div>
              {current?.confirmed && <p className="xs muted mt8">Committed {fmtDate(current.confirmed.at.slice(0, 10))}. To undo, delete the transactions, planned item or loan it created.</p>}
            </Panel>
          )}
          {tab === 'alternatives' && (res ? <Alternatives p={dp} events={events} /> : <Panel><p className="muted">Enter a purchase first.</p></Panel>)}
          {tab === 'reverse' && <Reverse p={dp} events={events} />}
          {tab === 'saved' && (
            <Panel className="solid">
              <Table rows={sims} rowKey={(s) => s.id} onRow={load} initialSort={['u', 'desc']} empty={<Empty title="No saved checks">Save a check to compare options or come back to it later.</Empty>}
                cols={[
                  { key: 'n', label: 'Purchase', render: (s) => <div><div className="cell-main">{s.input.name}</div><div className="cell-sub">{METHOD_LABEL[s.input.method]} · {fmtDate(s.input.date)}</div></div> },
                  { key: 'p', label: 'Price', num: true, sort: (s) => s.input.price, render: (s) => fm(s.input.price, { currency: s.input.currency }) },
                  { key: 'v', label: 'Verdict', render: (s) => (s.result ? <Badge tone={VERDICT_TONE[s.result.verdict] === 'neutral' ? undefined : (VERDICT_TONE[s.result.verdict] as 'pos')} dot>{VERDICT_LABEL[s.result.verdict]}</Badge> : '—') },
                  { key: 's', label: 'Status', render: (s) => <Badge tone={s.confirmed ? 'solid' : undefined}>{STATUS_LABEL[s.status]}</Badge> },
                  { key: 'u', label: 'Updated', sort: (s) => s.updatedAt, render: (s) => <span className="sub">{fmtDate(s.updatedAt.slice(0, 10))}</span> },
                  { key: 'x', label: '', render: (s) => (
                    <span className="row gap4" onClick={(e) => e.stopPropagation()}>
                      <button className="btn ghost sm icon" title="Duplicate" onClick={() => { setP({ ...s.input, name: `${s.input.name} (copy)` }); setSimId(null); setTab('result'); }}><Copy /></button>
                      {!s.confirmed && <button className="btn ghost sm icon" title="Archive" onClick={() => dispatch((st) => upsert(st, 'simulations', { ...s, status: 'archived' }), 'Archived')}><Archive /></button>}
                      {!s.confirmed && <button className="btn ghost sm icon" title="Delete" onClick={() => confirm({ title: 'Delete this saved check?', body: 'Only the simulation is removed.', danger: true, confirmLabel: 'Delete', onConfirm: () => { dispatch((st) => remove(st, 'simulations', s.id), 'Deleted'); if (simId === s.id) setSimId(null); } })}><Trash2 /></button>}
                    </span>
                  ) },
                ]} />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}

function CustomSchedule({ p, set }: { p: PurchaseInput; set: (x: Partial<PurchaseInput>) => void }) {
  const [m, setM] = useState(addMonths(monthOf(p.date), 1));
  const [a, setA] = useState<number | null>(null);
  return (
    <Field label="Payments">
      <div className="col gap8">
        {p.customSchedule.map((r, i) => <div key={i} className="row between small"><span>{fmtMonth(r.month)}</span><span className="row gap8"><span className="num">{(r.amount / 100).toLocaleString()}</span><button className="btn ghost sm icon" onClick={() => set({ customSchedule: p.customSchedule.filter((_, j) => j !== i) })}><Trash2 /></button></span></div>)}
        <div className="row gap8"><input className="input" type="month" value={m} onChange={(e) => setM(e.target.value)} /><MoneyInput value={a} onChange={setA} allowNull currency={p.currency} /><button className="btn sm" disabled={!a} onClick={() => { set({ customSchedule: [...p.customSchedule, { month: m, amount: a! }].sort((x, y) => x.month.localeCompare(y.month)) }); setM(addMonths(m, 1)); }}>Add</button></div>
      </div>
    </Field>
  );
}

export function ResultView({ res, p }: { res: SimResult; p: PurchaseInput }) {
  const fm = useFm();
  const m = res.metrics;
  const tone = VERDICT_TONE[res.level];
  const H = Math.min(res.baseline.rows.length, res.purchase.rows.length);
  const labels = res.baseline.rows.slice(0, H).map((r) => fmtMonthShort(r.month));
  return (
    <>
      <section className={cx('verdict', tone === 'pos' ? 'pos' : tone === 'warn' ? 'warn' : tone === 'neg' ? 'neg' : '')}>
        <div className="lvl"><span className="ring" style={{ color: tone === 'pos' ? 'var(--pos)' : tone === 'warn' ? 'var(--warn)' : tone === 'neg' ? 'var(--neg)' : 'var(--tx-3)' }} /> {VERDICT_LABEL[res.level]}{res.provisional ? ' · provisional' : ''}</div>
        <div className="say">{res.headline}</div>
        <div className="why">{res.explanation}</div>
      </section>
      <div className="kpis">
        <div className="panel metric"><div className="label">Total cost</div><div className="value">{fm.whole(m.totalCost)}</div><div className="foot">{m.financingCost ? `incl. ${fm.whole(m.financingCost)} financing` : 'No financing cost'}</div></div>
        <div className="panel metric"><div className="label">Monthly payment</div><div className="value">{m.monthlyPayment ? fm.whole(m.monthlyPayment) : '—'}</div><div className="foot">{m.monthlyPayment ? `until ${fmtMonth(m.finalPaymentMonth)}` : 'Paid at once'}</div></div>
        <div className="panel metric"><div className="label">Lowest month-end cash</div><div className={cx('value', m.minCashPurchase < 0 && 'neg')}>{fm.whole(m.minCashPurchase)}</div><div className="foot">Without it: {fm.whole(m.minCashBase)}</div></div>
        <div className="panel metric"><div className="label">Lowest daily cash</div><div className={cx('value', (m.minDailyPurchase ?? 0) < 0 && 'neg')}>{m.minDailyPurchase === null ? '—' : fm.whole(m.minDailyPurchase)}</div><div className="foot">Without it: {m.minDailyBase === null ? '—' : fm.whole(m.minDailyBase)}</div></div>
        <div className="panel metric"><div className="label">Reserve shortfall</div><div className={cx('value', m.reserveShortfall > 0 && 'warn')}>{m.reserveShortfall ? fm.whole(m.reserveShortfall) : 'None'}</div><div className="foot">{m.monthsBelowReservePurchase} month(s) below {fm.whole(m.reserveTarget)}</div></div>
        <div className="panel metric"><div className="label">Monthly surplus</div><div className={cx('value', m.surplusAfter < 0 && 'neg')}>{fm.whole(m.surplusAfter)}</div><div className="foot">Before: {fm.whole(m.surplusBefore)}</div></div>
      </div>
      <Panel title="Cash with and without this purchase" hint="Month-end closing cash">
        <LineChart labels={labels} fmt={fm.short} series={[{ name: 'Without', values: res.baseline.rows.slice(0, H).map((r) => r.closing), style: 'muted' }, { name: 'With purchase', values: res.purchase.rows.slice(0, H).map((r) => r.closing), area: true }]} refs={[{ value: m.reserveTarget, label: 'Reserve', kind: 'ref' }]} />
        <div className="mt8"><Legend items={[{ label: 'With purchase', kind: 'solid' }, { label: 'Without', kind: 'faint' }, { label: 'Reserve', kind: 'faint' }]} /></div>
      </Panel>
      <div className="grid">
        <Panel span={6} title={<span className="row gap8"><AlertTriangle size={15} /> Risks</span>}>
          {res.risks.length ? <ul className="small sub" style={{ margin: 0, paddingLeft: 18 }}>{res.risks.map((r, i) => <li key={i} style={{ marginBottom: 6 }}>{r}</li>)}</ul> : <p className="small muted">No specific risks identified.</p>}
          {res.reasons.length > 0 && <><div className="divider" /><div className="xs muted">Why this verdict</div><ul className="small sub" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{res.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></>}
        </Panel>
        <Panel span={6} title={<span className="row gap8"><ListChecks size={15} /> Conditions that would make it work</span>}>
          {res.conditions.length ? <ul className="small sub" style={{ margin: 0, paddingLeft: 18 }}>{res.conditions.map((r, i) => <li key={i} style={{ marginBottom: 6 }}>{r}</li>)}</ul> : <p className="small muted">None needed.</p>}
        </Panel>
      </div>
      <Panel title={<span className="row gap8"><ShieldCheck size={15} /> Stress tests</span>} hint="Would this purchase turn a survivable shock into a shortfall?" className="solid">
        <table className="t compact">
          <thead><tr><th>Test</th><th className="n">Lowest cash without</th><th className="n">Lowest cash with</th><th>Outcome</th></tr></thead>
          <tbody>{res.stress.map((st) => <tr key={st.label}><td>{st.label}</td><td className={cx('n', st.baselineMin < 0 && 'neg')}>{fm.whole(st.baselineMin)}</td><td className={cx('n', st.purchaseMin < 0 && 'neg')}>{fm.whole(st.purchaseMin)}</td><td>{st.purchaseFails && !st.baselineFails ? <Badge tone="neg">Fails because of purchase</Badge> : st.baselineFails ? <Badge tone="warn">Fails even without it</Badge> : <Badge tone="pos">Passes</Badge>}</td></tr>)}</tbody>
        </table>
      </Panel>
      <Panel title="Details" className="flat">
        <KV items={[
          ['Payment burden (of surplus)', `${formatPct(m.burden)} · ${m.burdenLevel}`],
          ['Repayment ratio (of income)', `${formatPct(m.repaymentRatio)} · ${m.repaymentLevel}`],
          ['Cash leaving on purchase date', fm(m.immediate)],
          ['Unrestricted cash now', fm(m.unrestrictedNow)],
          ['Headroom above reserve', `${fm.whole(m.headroomBase)} → ${fm.whole(m.headroomPurchase)}`],
          ['Available card credit', m.availableCredit === null ? '—' : fm(m.availableCredit)],
          ['Cash at end of horizon', `${fm.whole(m.endCashBase)} → ${fm.whole(m.endCashPurchase)}`],
          ['Recovery delay', m.recoveryDelay === null ? '—' : `${m.recoveryDelay} month(s)`],
          ['Horizon', `${res.horizon} months`],
        ]} />
        {res.plan.missing.length > 0 && <div className="mt12"><Banner tone="warn">Missing: {res.plan.missing.join('; ')}</Banner></div>}
        {p.currency !== 'TRY' && <p className="xs muted mt8">Converted at your stored rate; exchange movements are not predicted.</p>}
      </Panel>
    </>
  );
}

function Alternatives({ p, events }: { p: PurchaseInput; events: ReturnType<typeof useApp>['state']['scenarios'][number]['events'] }) {
  const { state, pic, today } = useApp();
  const fm = useFm();
  const rows = useMemo(() => variants(p, today).map((v) => ({ v, r: simulate(state, v.input, today, { picture: events.length ? undefined : pic, events }) })), [p, state, today, pic, events]);
  return (
    <Panel className="solid" title="Same purchase, different choices" hint="Each option is a full re-run of the forecast">
      <table className="t">
        <thead><tr><th>Option</th><th>Verdict</th><th className="n">Lowest cash</th><th className="n">Monthly payment</th><th className="n">Total cost</th></tr></thead>
        <tbody>{rows.map(({ v, r }) => (
          <tr key={v.label}><td>{v.label}</td><td><Badge tone={VERDICT_TONE[r.level] === 'neutral' || VERDICT_TONE[r.level] === 'muted' ? undefined : (VERDICT_TONE[r.level] as 'pos')} dot>{VERDICT_LABEL[r.level]}</Badge></td><td className={cx('n', r.metrics.minCashPurchase < 0 && 'neg')}>{fm.whole(r.metrics.minCashPurchase)}</td><td className="n">{r.metrics.monthlyPayment ? fm.whole(r.metrics.monthlyPayment) : '—'}</td><td className="n">{fm.whole(r.metrics.totalCost)}</td></tr>
        ))}</tbody>
      </table>
    </Panel>
  );
}

function Reverse({ p, events }: { p: PurchaseInput; events: ReturnType<typeof useApp>['state']['scenarios'][number]['events'] }) {
  const { state, pic, today } = useApp();
  const fm = useFm();
  const [req, setReq] = useState<Requirement>('reserve');
  const [target, setTarget] = useState(addMonths(monthOf(today), 6));
  const [run, setRun] = useState(0);
  const opt = { picture: events.length ? undefined : pic, events };
  const [out, setOut] = useState<{ max: { amount: number; reason: string }; early: { month: string | null } } | null>(null);
  useEffect(() => {
    if (!run) return;
    const t = setTimeout(() => setOut({ max: maxAffordable(state, p, today, req, opt), early: p.price > 0 ? earliestDate(state, p, today, req, opt) : { month: null } }), 10);
    return () => clearTimeout(t);
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = p.price > 0 ? savingsPlan(state, p.price, target, today, pic) : null;
  return (
    <div className="col gap16">
      <Panel title="Maximum affordable and earliest date" hint={`Uses the payment method you chose (${METHOD_LABEL[p.method].toLowerCase()})`}>
        <div className="row wrap gap8">
          <Seg value={req} onChange={(v) => { setReq(v); setOut(null); }} options={(Object.keys(REQUIREMENT_LABEL) as Requirement[]).map((r) => [r, REQUIREMENT_LABEL[r]])} />
          <button className="btn primary" onClick={() => { setOut(null); setRun((x) => x + 1); }}>Calculate</button>
        </div>
        {out && (
          <div className="kpis mt16">
            <div className="panel metric flat"><div className="label">Maximum price</div><div className="value">{fm.whole(out.max.amount)}</div><div className="foot">{out.max.reason || REQUIREMENT_LABEL[req]}</div></div>
            <div className="panel metric flat"><div className="label">Earliest month for {p.name || 'this purchase'}</div><div className="value" style={{ fontSize: 20 }}>{p.price ? (out.early.month ? fmtMonth(out.early.month, true) : 'Not within horizon') : 'Enter a price'}</div></div>
          </div>
        )}
        {!out && run > 0 && <p className="muted small mt12">Calculating…</p>}
      </Panel>
      <Panel title="Savings plan" hint="If you would rather save first">
        {!plan ? <p className="muted small">Enter a price to plan savings.</p> : (
          <>
            <Field label="Buy in"><input className="input" type="month" value={target} min={addMonths(monthOf(today), 1)} onChange={(e) => setTarget(e.target.value)} style={{ maxWidth: 200 }} /></Field>
            <div className="mt12"><KV items={[
              ['Months to save', String(plan.months)],
              ['Projected headroom above reserve then', fm.whole(plan.projectedHeadroom)],
              ['Gap to cover by saving', fm.whole(plan.gap)],
              ['Extra to set aside per month', fm.whole(plan.requiredMonthly)],
              ['Saving the full price instead', `${fm.whole(plan.requiredMonthlyFull)}/month`],
              ['Share of your average surplus', plan.surplusShare === null ? 'No surplus to save from' : formatPct(plan.surplusShare, 0)],
            ]} /></div>
          </>
        )}
      </Panel>
    </div>
  );
}
