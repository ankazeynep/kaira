import React, { useMemo, useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Check, Empty, Field, Modal, MoneyInput, NumberInput, PageHead, Panel, Select, Seg, Text, useFm, Table } from '../ui/kit';
import { Donut } from '../ui/charts';
import { accountOptions, categoryOptions } from '../ui/forms';
import type { Frequency, IncomeSource, Reliability } from '../domain/types';
import { makeIncome } from '../domain/builders';
import { audit, upsert } from '../domain/actions';
import { addDays, addMonths, fmtDate, fmtMonth, monthOf, isValidDate } from '../domain/dates';
import { expand, FREQ_LABEL, monthlyEquivalent } from '../domain/schedule';
import { incomeIncluded } from '../domain/forecast';
import { toPrimary, fxRate } from '../domain/ledger';
import { formatPct } from '../domain/money';

export const REL_LABEL: Record<Reliability, string> = { contracted: 'Contracted', regular_variable: 'Regular, variable', expected: 'Expected', uncertain: 'Uncertain', hypothetical: 'Hypothetical', discontinued: 'Discontinued' };

export default function Income() {
  const { state, pic, today, dispatch } = useApp();
  const { open } = useUI();
  const fm = useFm();
  const [edit, setEdit] = useState<IncomeSource | 'new' | null>(null);
  const s = state.settings;
  const stale = pic.forecast.staleIncome;
  const srcs = new Map(state.incomeSources.map((x) => [x.id, x]));
  const received = useMemo(() => state.transactions.filter((t) => t.kind === 'income').sort((a, b) => b.date.localeCompare(a.date)), [state.transactions]);
  const next = (src: IncomeSource) => {
    const occ = expand(src.frequency, src.anchorDate, src.endDate, src.days, monthOf(today), addMonths(monthOf(today), 3));
    const rec = new Set(received.map((t) => t.incomeKey));
    return occ.filter((o) => !rec.has(`${src.id}:${o.key}`) && !src.overrides[o.key]?.skipped && (o.date ?? o.month + '-31') >= today).slice(0, 3);
  };
  const setOverride = (src: IncomeSource, key: string, ov: IncomeSource['overrides'][string]) => dispatch((st) => upsert(st, 'incomeSources', { ...src, overrides: { ...src.overrides, [key]: { ...src.overrides[key], ...ov } } }), 'Updated');
  return (
    <div className="col gap16">
      <PageHead title="Income" sub="Every source with its frequency and reliability. Only contracted, regular and expected income counts in the baseline forecast."
        actions={<button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add income source</button>} />
      {stale.length > 0 && (
        <Panel title="Awaiting confirmation" hint="Expected income whose date has passed without being recorded. It is excluded from the forecast until you confirm.">
          <div className="list">
            {stale.map((x) => {
              const src = srcs.get(x.sourceId)!;
              return (
                <div key={x.key} className="li">
                  <div className="main"><div className="t1">{x.label}</div><div className="t2">Expected {x.date ? fmtDate(x.date) : ''}</div></div>
                  <div className="amt">{fm(src.overrides[x.occKey]?.amount ?? src.amount, { currency: src.currency })}</div>
                  <button className="btn sm primary" onClick={() => open({ t: 'receive', src, occKey: x.occKey, amount: src.overrides[x.occKey]?.amount ?? src.amount, date: x.date })}>Received</button>
                  <button className="btn sm" onClick={() => setOverride(src, x.occKey, { date: addDays(today, 7) })}>Delayed a week</button>
                  <button className="btn sm ghost" onClick={() => setOverride(src, x.occKey, { skipped: true })}>Not coming</button>
                </div>
              );
            })}
          </div>
        </Panel>
      )}
      <div className="grid">
        <div className="s8 col gap16">
          {!state.incomeSources.length && <Panel><Empty title="No income sources" action={<button className="btn primary" onClick={() => setEdit('new')}>Add income</button>}>Add salary, freelance work, tutoring or any other income.</Empty></Panel>}
          {state.incomeSources.map((src) => {
            const inc = incomeIncluded(src);
            const monthly = monthlyEquivalent(src.amount, src.frequency);
            return (
              <Panel key={src.id} title={<span className="row gap8">{src.name}<Badge tone={inc ? 'pos' : undefined}>{inc ? 'In forecast' : 'Excluded'}</Badge><Badge>{REL_LABEL[src.reliability]}</Badge>{src.status !== 'active' && <Badge>{src.status}</Badge>}</span>}
                hint={`${FREQ_LABEL[src.frequency]}${src.days.length ? ` · day ${src.days.join(' & ')}` : ''}${src.endDate ? ` · until ${fmtDate(src.endDate)}` : ' · no end date'}`}
                action={<button className="btn ghost sm" onClick={() => setEdit(src)}><Pencil /> Edit</button>}>
                <div className="row wrap gap24">
                  <div><div className="xs muted">Per payment</div><div className="num" style={{ fontSize: 20, fontWeight: 550 }}>{fm(src.amount, { currency: src.currency })}</div>{src.currency !== s.primaryCurrency && <div className="xs muted">≈ {fm(toPrimary(s, src.amount, src.currency))} at {fxRate(s, src.currency).toFixed(4)}</div>}</div>
                  {monthly > 0 && <div><div className="xs muted">Monthly equivalent</div><div className="num" style={{ fontSize: 20, fontWeight: 550 }}>{fm(toPrimary(s, monthly, src.currency))}</div></div>}
                  <div><div className="xs muted">Basis</div><div>{src.basis === 'net' ? 'Net' : 'Gross'}{src.taxConfirmed ? '' : ' · tax treatment unconfirmed'}</div></div>
                  <div className="grow">
                    <div className="xs muted">Next payments</div>
                    <div className="row wrap gap4 mt8">
                      {next(src).map((o) => <button key={o.key} className="chip" style={{ cursor: 'pointer' }} onClick={() => open({ t: 'receive', src, occKey: o.key, amount: src.overrides[o.key]?.amount ?? src.amount, date: src.overrides[o.key]?.date ?? o.date })}>{o.date ? fmtDate(src.overrides[o.key]?.date ?? o.date, false) : fmtMonth(o.month)} · mark received</button>)}
                      {!next(src).length && <span className="muted small">None scheduled</span>}
                    </div>
                  </div>
                </div>
                {src.dateNote && <p className="xs muted mt8">{src.dateNote}</p>}
              </Panel>
            );
          })}
        </div>
        <div className="s4 col gap16">
          <Panel title="Income mix" hint={`Reliable monthly ${fm.whole(pic.reliableMonthlyIncome)}`}>
            {pic.incomeShares.length ? <Donut items={pic.incomeShares.map((x) => ({ label: x.name, value: x.monthly }))} fmt={fm.whole} center={<div><div className="muted xs">Largest share</div><div className="num">{formatPct(pic.concentration, 0)}</div></div>} /> : <p className="muted small">No reliable recurring income.</p>}
            {(pic.concentration ?? 0) > 0.8 && <div className="mt12"><Banner tone="warn">Over 80% of reliable income comes from one source. An interruption would affect most of your cash flow.</Banner></div>}
          </Panel>
        </div>
      </div>
      <Panel className="solid" title="Income received">
        <Table rows={received.slice(0, 200)} rowKey={(t) => t.id} onRow={(t) => open({ t: 'tx', tx: t })} empty={<p className="muted small">Nothing recorded yet.</p>}
          cols={[
            { key: 'd', label: 'Date', sort: (t) => t.date, render: (t) => fmtDate(t.date) },
            { key: 's', label: 'Source', render: (t) => (t.incomeSourceId ? srcs.get(t.incomeSourceId)?.name : t.description) ?? t.description },
            { key: 'a', label: 'Amount', num: true, sort: (t) => t.amount, render: (t) => fm(t.amount, { currency: t.currency }) },
            { key: 'p', label: `In ${s.primaryCurrency}`, num: true, sort: (t) => t.primaryAmount, render: (t) => <span>{fm(t.primaryAmount)}{t.currency !== s.primaryCurrency && <div className="cell-sub">@ {t.fxRate.toFixed(4)}</div>}</span> },
          ]} />
      </Panel>
      {edit && <IncomeForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function IncomeForm({ initial, onClose }: { initial?: IncomeSource; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [x, setX] = useState<IncomeSource>(() => initial ?? makeIncome({ name: '', amount: 0, anchorDate: today, currency: state.settings.primaryCurrency }));
  const set = (p: Partial<IncomeSource>) => setX((o) => ({ ...o, ...p }));
  const ok = x.name.trim() && x.amount > 0 && isValidDate(x.anchorDate);
  const freqs: Frequency[] = ['monthly', 'twice_monthly', 'biweekly', 'weekly', 'bimonthly', 'quarterly', 'semiannual', 'annual', 'irregular', 'one_off'];
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'Add income source'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => dispatch((s) => audit(upsert(s, 'incomeSources', x), initial ? 'update' : 'create', 'income', x.id, x.name), 'Saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={x.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Type"><Seg value={x.kind} options={[['employment', 'Employment'], ['secondary', 'Secondary'], ['other', 'Other']]} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Amount per payment"><MoneyInput value={x.amount || null} onChange={(v) => set({ amount: v ?? 0 })} currency={x.currency} /></Field>
        <Field label="Currency"><Select value={x.currency} onChange={(v) => set({ currency: v })} options={state.settings.currencies.map((c) => [c, c])} /></Field>
        <Field label="Frequency" help={x.frequency === 'biweekly' ? 'Every 14 days — 26 payments a year, not the same as twice monthly.' : x.frequency === 'twice_monthly' ? 'Two fixed days each month — 24 payments a year.' : undefined}>
          <Select value={x.frequency} onChange={(v) => set({ frequency: v, days: v === 'twice_monthly' ? (x.days.length === 2 ? x.days : [15, 30]) : x.days.slice(0, 1) })} options={freqs.map((f) => [f, FREQ_LABEL[f]])} />
        </Field>
        {(x.frequency === 'monthly' || x.frequency === 'twice_monthly' || x.frequency === 'bimonthly' || x.frequency === 'quarterly' || x.frequency === 'semiannual' || x.frequency === 'annual') && (
          <Field label={x.frequency === 'twice_monthly' ? 'Payment days' : 'Payment day'} help="Days past month end use the last day (e.g. 30 → 28 Feb). Leave empty if unknown.">
            <div className="row gap8">
              <NumberInput value={x.days[0] ?? null} onChange={(v) => set({ days: [v, x.days[1]].filter((d): d is number => d !== null && d !== undefined).map((d) => Math.round(d)) })} min={1} max={31} />
              {x.frequency === 'twice_monthly' && <NumberInput value={x.days[1] ?? null} onChange={(v) => set({ days: [x.days[0], v].filter((d): d is number => d !== null && d !== undefined).map((d) => Math.round(d)) })} min={1} max={31} />}
            </div>
          </Field>
        )}
        <Field label={x.frequency === 'one_off' ? 'Date' : 'Starts'}><Text type="date" value={x.anchorDate} onChange={(v) => set({ anchorDate: v })} /></Field>
        <Field label="Ends (optional)"><Text type="date" value={x.endDate ?? ''} onChange={(v) => set({ endDate: v || null })} /></Field>
        <Field label="Reliability"><Select value={x.reliability} onChange={(v) => set({ reliability: v, includeInBaseline: ['contracted', 'regular_variable', 'expected'].includes(v) })} options={(Object.keys(REL_LABEL) as Reliability[]).map((r) => [r, REL_LABEL[r]])} /></Field>
        <Field label="Status"><Seg value={x.status} options={[['active', 'Active'], ['paused', 'Paused'], ['ended', 'Ended']]} onChange={(v) => set({ status: v })} /></Field>
        <Field label="Category"><Select value={x.categoryId} onChange={(v) => set({ categoryId: v })} options={categoryOptions(state, 'income') as [string, string][]} /></Field>
        <Field label="Paid into"><Select value={x.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state, (a) => a.type !== 'credit_card')} placeholder="Not set" /></Field>
        <Field label="Basis"><Seg value={x.basis} options={[['net', 'Net (after tax)'], ['gross', 'Gross']]} onChange={(v) => set({ basis: v })} /></Field>
        <Field label="Estimated tax %" help="Only used if you set it."><NumberInput value={x.estTaxPct} onChange={(v) => set({ estTaxPct: v })} min={0} max={100} /></Field>
        <div className="full row wrap gap16">
          <Check checked={x.includeInBaseline} onChange={(v) => set({ includeInBaseline: v })} label="Include in baseline forecast" />
          <Check checked={x.taxConfirmed} onChange={(v) => set({ taxConfirmed: v })} label="Tax treatment confirmed" />
        </div>
        {!x.includeInBaseline && <div className="full"><Banner>Excluded income never supports an affordability verdict. You can still test it in Scenario Lab.</Banner></div>}
        <Field label="Timing note" full><Text value={x.dateNote ?? ''} onChange={(v) => set({ dateNote: v })} placeholder="e.g. usually arrives 28–30" /></Field>
      </div>
    </Modal>
  );
}
