import React, { useMemo, useState } from 'react';
import { Archive, ArchiveRestore, Plus, Save } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Check, Field, MoneyInput, NumberInput, PageHead, Panel, Select, Seg, Switch, Tabs, Text } from '../ui/kit';
import { upsert } from '../domain/actions';
import { uid } from '../domain/defaults';
import type { Category, Settings as S } from '../domain/types';

const NOTE_LABEL: Record<string, string> = {
  bills: 'Upcoming bills', overdue: 'Overdue payments', salary: 'Income to confirm', subscriptions: 'Annual subscription renewals', loans: 'Loan installments',
  lowCash: 'Low cash', reserve: 'Reserve breach', budget: 'Budget thresholds', goals: 'Goals behind schedule', backup: 'Backup reminder',
};
const ZONES = ['Europe/Istanbul', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Dubai', 'Asia/Tokyo', 'UTC'];

export default function Settings() {
  const { state, dispatch, mode } = useApp();
  const [tab, setTab] = useState<'general' | 'money' | 'planning' | 'alerts' | 'look' | 'cats'>('general');
  const [d, setD] = useState<S>(state.settings);
  const dirty = useMemo(() => JSON.stringify(d) !== JSON.stringify(state.settings), [d, state.settings]);
  const set = <K extends keyof S>(k: K, v: S[K]) => setD({ ...d, [k]: v });
  const save = () => dispatch((s) => {
    const rates = [...s.rates];
    for (const [cur, r] of Object.entries(d.fx.rates)) if (s.settings.fx.rates[cur] !== r && cur !== d.primaryCurrency) rates.push({ id: uid('fx'), date: d.fx.rateDate, currency: cur, rate: r, source: d.fx.source });
    return { ...s, settings: d, rates };
  }, 'Settings saved');
  const appearanceNow = (a: S['appearance']) => { setD({ ...d, appearance: a }); dispatch((s) => ({ ...s, settings: { ...s.settings, appearance: a } })); };
  const others = d.currencies.filter((c) => c !== d.primaryCurrency);
  return (
    <div className="col gap16">
      <PageHead title="Settings" sub={mode === 'demo' ? 'Demo settings — changes apply to the demo only.' : 'Preferences for your private workspace.'}
        actions={<button className="btn primary" disabled={!dirty} onClick={save}><Save /> Save changes</button>} />
      <Tabs value={tab} onChange={setTab} options={[['general', 'General'], ['money', 'Currency & FX'], ['planning', 'Planning'], ['alerts', 'Notifications'], ['look', 'Appearance'], ['cats', 'Categories']]} />
      {dirty && tab !== 'cats' && <Banner tone="warn" action={<div className="row gap8"><button className="btn sm ghost" onClick={() => setD(state.settings)}>Discard</button><button className="btn sm primary" onClick={save}>Save</button></div>}>You have unsaved changes.</Banner>}

      {tab === 'general' && (
        <Panel title="General">
          <div className="form">
            <Field label="Product name" help="Shown in the sidebar and browser tab"><Text value={d.productName} onChange={(v) => set('productName', v)} /></Field>
            <Field label="Country"><Text value={d.country} onChange={(v) => set('country', v)} /></Field>
            <Field label="Time zone" help="Determines what “today” is"><Select value={d.timeZone} onChange={(v) => set('timeZone', v)} options={(ZONES.includes(d.timeZone) ? ZONES : [d.timeZone, ...ZONES]).map((z) => [z, z] as [string, string])} /></Field>
            <Field label="Date format"><Select value={d.dateFormat} onChange={(v) => set('dateFormat', v)} options={[['long', '11 Dec 2026'], ['dmy', '11.12.2026'], ['mdy', '12/11/2026'], ['iso', '2026-12-11']]} /></Field>
            <Field label="Number input" help="How typed amounts are read"><Select value={d.numberLocale} onChange={(v) => set('numberLocale', v)} options={[['tr', 'Turkish — 1.234,56'], ['en', 'English — 1,234.56']]} /></Field>
            <Field label="Default account"><Select value={d.defaultAccountId ?? ''} onChange={(v) => set('defaultAccountId', v || null)} placeholder="Last used" options={state.accounts.filter((a) => a.status === 'active').map((a) => [a.id, a.name] as [string, string])} /></Field>
            <Field label="Reference date override" help="Leave empty to use the real date. For reviewing past or future states."><div className="row gap8"><Text type="date" value={d.referenceDateOverride ?? ''} onChange={(v) => set('referenceDateOverride', v || null)} />{d.referenceDateOverride && <button className="btn sm ghost" onClick={() => set('referenceDateOverride', null)}>Clear</button>}</div></Field>
            <Field label="Writing tone" help="How plainly risks are described"><Seg value={d.tone} onChange={(v) => set('tone', v)} options={[['neutral', 'Neutral'], ['direct', 'Direct'], ['blunt', 'Blunt']]} /></Field>
            <Field label="Light humour" help="Occasional dry remarks in good moments; never about risks"><Switch checked={d.humour} onChange={(v) => set('humour', v)} /></Field>
          </div>
        </Panel>
      )}

      {tab === 'money' && (
        <>
          <Panel title="Currencies">
            <div className="form">
              <Field label="Primary currency" help="All totals and forecasts are shown in this currency"><Select value={d.primaryCurrency} onChange={(v) => set('primaryCurrency', v)} options={d.currencies.map((c) => [c, c] as [string, string])} /></Field>
              <Field label="Currencies in use" help="Comma separated, ISO codes"><Text value={d.currencies.join(', ')} onChange={(v) => set('currencies', Array.from(new Set(v.toUpperCase().split(/[,\s]+/).filter((x) => /^[A-Z]{3}$/.test(x)))))} /></Field>
            </div>
          </Panel>
          <Panel title="Exchange rates" hint={`Units of ${d.primaryCurrency} per 1 unit. Rates are entered manually — there is no live feed. Past transactions keep the rate they were recorded with.`}>
            <div className="form">
              {others.map((c) => (
                <Field key={c} label={`1 ${c} =`} help={d.fx.rates[c] ? undefined : 'No rate — amounts in this currency cannot be converted'}>
                  <NumberInput value={d.fx.rates[c] ?? null} step={0.0001} suffix={d.primaryCurrency} onChange={(v) => { const rates = { ...d.fx.rates }; if (v === null) delete rates[c]; else rates[c] = v; set('fx', { ...d.fx, rates }); }} />
                </Field>
              ))}
              <Field label="Rate date"><Text type="date" value={d.fx.rateDate} onChange={(v) => set('fx', { ...d.fx, rateDate: v })} /></Field>
              <Field label="Source"><Text value={d.fx.source} onChange={(v) => set('fx', { ...d.fx, source: v })} /></Field>
              {others.map((c) => (
                <Field key={`dr-${c}`} label={`${c} annual drift in forecasts`} help="Optional assumption, e.g. expected depreciation of the primary currency"><NumberInput value={d.fx.annualDriftPct[c] ?? 0} step={0.5} suffix="% / yr" onChange={(v) => set('fx', { ...d.fx, annualDriftPct: { ...d.fx.annualDriftPct, [c]: v ?? 0 } })} /></Field>
              ))}
            </div>
            {state.rates.length > 0 && <details className="mt12"><summary className="small muted">Rate history ({state.rates.length})</summary>
              <table className="t compact mt8"><tbody>{[...state.rates].reverse().slice(0, 40).map((r) => <tr key={r.id}><td>{r.date}</td><td>{r.currency}</td><td className="n">{r.rate}</td><td className="muted">{r.source}</td></tr>)}</tbody></table></details>}
          </Panel>
        </>
      )}

      {tab === 'planning' && (
        <>
          <Panel title="Emergency reserve" hint="Money the app treats as untouchable when judging affordability">
            <div className="form">
              <Field label="Method"><Seg value={d.reserve.method} onChange={(v) => set('reserve', { ...d.reserve, method: v })} options={[['fixed', 'Fixed amount'], ['months', 'Months of essentials']]} /></Field>
              {d.reserve.method === 'fixed'
                ? <Field label="Reserve amount"><MoneyInput value={d.reserve.fixedAmount} onChange={(v) => set('reserve', { ...d.reserve, fixedAmount: v ?? 0 })} /></Field>
                : <Field label="Months"><NumberInput value={d.reserve.months} min={0} max={24} step={0.5} onChange={(v) => set('reserve', { ...d.reserve, months: v ?? 0 })} /></Field>}
            </div>
          </Panel>
          <Panel title="Affordability thresholds" hint="Ratios used to classify burden. Each row: low ≤ first < moderate ≤ second < significant ≤ third < high.">
            <div className="form">
              {([['burden', 'Purchase vs monthly surplus'], ['repayment', 'New repayment vs income'], ['dti', 'Total debt service vs income']] as const).map(([k, l]) => (
                <Field key={k} label={l} full>
                  <div className="row gap8">{[0, 1, 2].map((i) => <NumberInput key={i} value={Math.round(d.thresholds[k][i] * 1000) / 10} suffix="%" step={1} min={0} onChange={(v) => { const t = [...d.thresholds[k]] as [number, number, number]; t[i] = (v ?? 0) / 100; set('thresholds', { ...d.thresholds, [k]: t }); }} />)}</div>
                </Field>
              ))}
            </div>
          </Panel>
          <Panel title="Stress tests">
            <div className="form">
              <Field label="Small unexpected expense"><MoneyInput value={d.stress.smallShock} onChange={(v) => set('stress', { ...d.stress, smallShock: v ?? 0 })} /></Field>
              <Field label="Large unexpected expense"><MoneyInput value={d.stress.largeShock} onChange={(v) => set('stress', { ...d.stress, largeShock: v ?? 0 })} /></Field>
              <Field label="Monthly living-cost increase"><MoneyInput value={d.stress.livingIncrease} onChange={(v) => set('stress', { ...d.stress, livingIncrease: v ?? 0 })} /></Field>
              <Field label="Income cut"><NumberInput value={d.stress.salaryCutPct} suffix="%" min={0} max={100} onChange={(v) => set('stress', { ...d.stress, salaryCutPct: v ?? 0 })} /></Field>
            </div>
          </Panel>
          <Panel title="Forecast defaults" hint="More options in Financial Forecast → Assumptions">
            <div className="form">
              <Field label="Horizon"><Select value={String(d.forecastHorizon)} onChange={(v) => set('forecastHorizon', +v)} options={[['6', '6 months'], ['12', '12 months'], ['18', '18 months'], ['24', '24 months'], ['36', '36 months']]} /></Field>
              <Field label="Daily timing" help="Conservative assumes bills fall before income when the day is unknown"><Seg value={d.dailyTiming} onChange={(v) => set('dailyTiming', v)} options={[['monthEnd', 'Month-end'], ['conservative', 'Conservative']]} /></Field>
            </div>
          </Panel>
        </>
      )}

      {tab === 'alerts' && (
        <Panel title="Notifications" hint="Shown inside the app. There are no emails or push messages.">
          <div className="form">
            <Field label="Warn about bills" help="days before due"><NumberInput value={d.notifications.billDaysBefore} min={0} max={30} onChange={(v) => set('notifications', { ...d.notifications, billDaysBefore: v ?? 0 })} /></Field>
            <Field label="Low-cash threshold"><MoneyInput value={d.notifications.lowCash} onChange={(v) => set('notifications', { ...d.notifications, lowCash: v ?? 0 })} /></Field>
            <Field label="Backup reminder" help="days since the last backup file"><NumberInput value={d.notifications.backupReminderDays} min={0} max={365} onChange={(v) => set('notifications', { ...d.notifications, backupReminderDays: v ?? 0 })} /></Field>
          </div>
          <div className="divider" />
          <div className="grid">{Object.keys(NOTE_LABEL).map((k) => (
            <div key={k} className="s4"><Switch checked={d.notifications.enabled[k] !== false} onChange={(v) => set('notifications', { ...d.notifications, enabled: { ...d.notifications.enabled, [k]: v } })} label={NOTE_LABEL[k]} /></div>
          ))}</div>
          {Object.keys(state.dismissedNotifications).length > 0 && <button className="btn sm mt12" onClick={() => dispatch((s) => ({ ...s, dismissedNotifications: {} }), 'Dismissed notifications restored')}>Restore {Object.keys(state.dismissedNotifications).length} dismissed</button>}
        </Panel>
      )}

      {tab === 'look' && (
        <Panel title="Appearance" hint="Applied immediately">
          <div className="form">
            <Field label="Theme"><Seg value={d.appearance.theme} onChange={(v) => appearanceNow({ ...d.appearance, theme: v })} options={[['dark', 'Dark'], ['light', 'Light']]} /></Field>
            <Field label="Glass effects" help="Reduced uses solid surfaces — easier on older hardware"><Seg value={d.appearance.glass} onChange={(v) => appearanceNow({ ...d.appearance, glass: v })} options={[['full', 'Full'], ['reduced', 'Reduced']]} /></Field>
            <Field label="Dashboard"><div className="col gap8"><Check checked={d.dashboard.showNetWorth} onChange={(v) => set('dashboard', { ...d.dashboard, showNetWorth: v })} label="Show net worth" /><Check checked={d.dashboard.showInvestments} onChange={(v) => set('dashboard', { ...d.dashboard, showInvestments: v })} label="Show investments" /></div></Field>
            {mode === 'demo' && <Field label="Attribution" help="Credit line shown in Portfolio Demo Mode"><Switch checked={d.attribution} onChange={(v) => set('attribution', v)} label="Show Alephic Labs credit" /></Field>}
          </div>
        </Panel>
      )}

      {tab === 'cats' && <Categories />}
    </div>
  );
}

function Categories() {
  const { state, dispatch } = useApp();
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const used = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of state.transactions) {
      if (t.categoryId) m.set(t.categoryId, (m.get(t.categoryId) ?? 0) + 1);
      for (const sp of t.splits ?? []) m.set(sp.categoryId, (m.get(sp.categoryId) ?? 0) + 1);
    }
    return m;
  }, [state.transactions]);
  const roots = state.categories.filter((c) => c.kind === kind && !c.parentId);
  const save = (c: Category) => dispatch((s) => upsert(s, 'categories', c));
  const row = (c: Category, child: boolean) => (
    <div key={c.id} className="li" style={child ? { paddingLeft: 28 } : undefined}>
      <div className="main"><input className="input bare" style={{ opacity: c.archived ? 0.5 : 1 }} defaultValue={c.name} aria-label="Category name" onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && save({ ...c, name: e.target.value.trim() })} /></div>
      {used.get(c.id) ? <span className="xs muted">{used.get(c.id)} tx</span> : null}
      {kind === 'expense' && <Seg size="sm" value={c.essential === null ? 'unset' : c.essential ? 'ess' : 'disc'} onChange={(v) => save({ ...c, essential: v === 'unset' ? null : v === 'ess' })} options={[['ess', 'Essential'], ['disc', 'Discretionary'], ...(child ? [['unset', 'Inherit'] as ['unset', string]] : [])]} />}
      {c.archived ? <Badge>Archived</Badge> : null}
      <button className="btn sm ghost" aria-label={c.archived ? 'Restore' : 'Archive'} title={c.archived ? 'Restore' : 'Archive (kept for history)'} onClick={() => save({ ...c, archived: !c.archived })}>{c.archived ? <ArchiveRestore /> : <Archive />}</button>
    </div>
  );
  return (
    <Panel title="Categories" hint="Categories are archived rather than deleted so history stays intact." action={<Seg value={kind} onChange={setKind} options={[['expense', 'Expenses'], ['income', 'Income']]} />}>
      <div className="list">
        {roots.map((r) => <React.Fragment key={r.id}>{row(r, false)}{state.categories.filter((c) => c.parentId === r.id).map((c) => row(c, true))}</React.Fragment>)}
      </div>
      <div className="row gap8 mt16 wrap">
        <div className="grow"><Text value={name} onChange={setName} placeholder="New category name" /></div>
        <div style={{ width: 220 }}><Select value={parent} onChange={setParent} placeholder="Top level" options={roots.map((r) => [r.id, `Under ${r.name}`] as [string, string])} /></div>
        <button className="btn" disabled={!name.trim()} onClick={() => { save({ id: uid('cat'), name: name.trim(), parentId: parent || null, kind, essential: parent ? null : kind === 'expense' ? false : null }); setName(''); }}><Plus /> Add</button>
      </div>
    </Panel>
  );
}
