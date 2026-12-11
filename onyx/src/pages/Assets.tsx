import React, { useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Empty, Field, Modal, MoneyInput, NumberInput, PageHead, Panel, Select, Seg, Table, Text, useFm, cx } from '../ui/kit';
import { Donut } from '../ui/charts';
import { accountOptions } from '../ui/forms';
import type { Asset, Liquidity } from '../domain/types';
import { audit, upsert } from '../domain/actions';
import { uid, nowIso } from '../domain/defaults';
import { fmtDate, dayDiff } from '../domain/dates';
import { toPrimary } from '../domain/ledger';
import { sum } from '../domain/money';

const TYPES: Record<Asset['type'], string> = { cash: 'Cash', fx: 'Foreign currency', deposit: 'Deposit', gold: 'Gold', metal: 'Precious metal', stock: 'Stock', etf: 'ETF', fund: 'Fund', bond: 'Bond', crypto: 'Crypto', retirement: 'Retirement', real_estate: 'Real estate', vehicle: 'Vehicle', business: 'Business', other: 'Other' };
const LIQ: Record<Liquidity, string> = { immediate: 'Immediate', minor_delay: 'Minor delay', restricted: 'Restricted', illiquid: 'Illiquid', uncertain: 'Uncertain' };

export default function Assets() {
  const { state, today } = useApp();
  const fm = useFm();
  const [edit, setEdit] = useState<Asset | 'new' | null>(null);
  const [val, setVal] = useState<Asset | null>(null);
  const s = state.settings;
  const held = state.assets.filter((a) => a.status === 'held');
  const pv = (a: Asset) => toPrimary(s, a.value, a.currency);
  const total = sum(held.map(pv));
  const cost = sum(held.filter((a) => a.costBasis !== null).map((a) => toPrimary(s, a.costBasis!, a.currency)));
  const byType = Object.entries(held.reduce<Record<string, number>>((m, a) => ({ ...m, [TYPES[a.type]]: (m[TYPES[a.type]] ?? 0) + pv(a) }), {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  return (
    <div className="col gap16">
      <PageHead title="Assets & Investments" sub="Holdings valued manually with a date and source. Buying an investment moves cash into an asset; it is never counted as spending." actions={<button className="btn primary" onClick={() => setEdit('new')}><Plus /> Add asset</button>} />
      <div className="kpis">
        <div className="panel metric"><div className="label">Total value</div><div className="value">{fm.whole(total)}</div></div>
        <div className="panel metric"><div className="label">Unrealised gain</div><div className={cx('value', total - cost < 0 && 'neg')}>{fm.whole(sum(held.filter((a) => a.costBasis !== null).map((a) => pv(a) - toPrimary(s, a.costBasis!, a.currency))))}</div><div className="foot">Where cost is known</div></div>
        <div className="panel metric"><div className="label">Liquid within days</div><div className="value">{fm.whole(sum(held.filter((a) => a.liquidity === 'immediate' || a.liquidity === 'minor_delay').map(pv)))}</div></div>
        <div className="panel metric"><div className="label">Income received</div><div className="value">{fm.whole(sum(held.flatMap((a) => a.income.filter((x) => x.kind === 'dividend' || x.kind === 'interest').map((x) => toPrimary(s, x.amount, a.currency)))))}</div><div className="foot">Dividends & interest</div></div>
      </div>
      <div className="grid">
        <Panel span={8} className="solid">
          <Table rows={state.assets} rowKey={(a) => a.id} onRow={(a) => setEdit(a)} empty={<Empty title="No assets recorded" action={<button className="btn primary" onClick={() => setEdit('new')}>Add an asset</button>}>Record investments, gold, foreign cash, vehicles or property with a manual value.</Empty>}
            cols={[
              { key: 'n', label: 'Asset', sort: (a) => a.name, render: (a) => <div><div className="cell-main">{a.name} {a.status === 'sold' && <Badge>Sold</Badge>}</div><div className="cell-sub">{TYPES[a.type]}{a.quantity !== null ? ` · ${a.quantity}` : ''} · {LIQ[a.liquidity]}</div></div> },
              { key: 'v', label: 'Value', num: true, sort: pv, render: (a) => <span>{fm(a.value, { currency: a.currency })}{a.currency !== s.primaryCurrency && <div className="cell-sub">{fm.whole(pv(a))}</div>}</span> },
              { key: 'g', label: 'Gain', num: true, hideM: true, render: (a) => (a.costBasis === null ? <span className="muted">—</span> : <span className={a.value - a.costBasis < 0 ? 'neg' : 'pos'}>{fm(a.value - a.costBasis, { currency: a.currency, signed: true })}</span>) },
              { key: 'd', label: 'Valued', render: (a) => <span className={dayDiff(a.valuationDate, today) > 90 ? 'warn' : 'sub'}>{fmtDate(a.valuationDate)}<div className="cell-sub">{a.valuationSource}</div></span> },
              { key: 'x', label: '', render: (a) => <button className="btn sm" onClick={(e) => { e.stopPropagation(); setVal(a); }}><RefreshCw /> Update</button> },
            ]} />
        </Panel>
        <Panel span={4} title="Allocation">{byType.length ? <Donut items={byType} fmt={fm.whole} center={<div className="num">{fm.short(total)}</div>} /> : <p className="muted small">Nothing yet.</p>}</Panel>
      </div>
      {edit && <AssetForm initial={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
      {val && <ValuationForm a={val} onClose={() => setVal(null)} />}
    </div>
  );
}

function AssetForm({ initial, onClose }: { initial?: Asset; onClose: () => void }) {
  const { state, dispatch, today } = useApp();
  const [a, setA] = useState<Asset>(() => initial ?? { id: uid('ast'), name: '', type: 'fund', currency: state.settings.primaryCurrency, quantity: null, costBasis: null, acquiredDate: today, value: 0, valuationDate: today, valuationSource: 'Manual', accountId: null, liquidity: 'minor_delay', valuations: [], realizedGain: 0, income: [], status: 'held', createdAt: nowIso(), updatedAt: nowIso() });
  const set = (p: Partial<Asset>) => setA((x) => ({ ...x, ...p }));
  return (
    <Modal wide title={initial ? `Edit ${initial.name}` : 'Add asset'} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!a.name.trim()} onClick={() => dispatch((s) => audit(upsert(s, 'assets', { ...a, valuations: a.valuations.length ? a.valuations : [{ date: a.valuationDate, value: a.value, source: a.valuationSource }] }), initial ? 'update' : 'create', 'asset', a.id, a.name), 'Asset saved') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="Name"><Text value={a.name} onChange={(v) => set({ name: v })} autoFocus /></Field>
        <Field label="Type"><Select value={a.type} onChange={(v) => set({ type: v })} options={(Object.keys(TYPES) as Asset['type'][]).map((t) => [t, TYPES[t]])} /></Field>
        <Field label="Currency"><Select value={a.currency} onChange={(v) => set({ currency: v })} options={[...state.settings.currencies, 'XAU'].map((c) => [c, c])} /></Field>
        <Field label="Quantity (optional)"><NumberInput value={a.quantity} onChange={(v) => set({ quantity: v })} /></Field>
        <Field label="Current value"><MoneyInput value={a.value || null} onChange={(v) => set({ value: v ?? 0 })} currency={a.currency} /></Field>
        <Field label="Valuation date"><Text type="date" value={a.valuationDate} onChange={(v) => set({ valuationDate: v })} /></Field>
        <Field label="Valuation source"><Text value={a.valuationSource} onChange={(v) => set({ valuationSource: v })} /></Field>
        <Field label="Cost basis"><MoneyInput value={a.costBasis} onChange={(v) => set({ costBasis: v })} allowNull currency={a.currency} /></Field>
        <Field label="Liquidity"><Select value={a.liquidity} onChange={(v) => set({ liquidity: v })} options={(Object.keys(LIQ) as Liquidity[]).map((l) => [l, LIQ[l]])} /></Field>
        <Field label="Held in account"><Select value={a.accountId ?? ''} onChange={(v) => set({ accountId: v || null })} options={accountOptions(state)} placeholder="None" /></Field>
        <Field label="Status"><Seg value={a.status} onChange={(v) => set({ status: v })} options={[['held', 'Held'], ['sold', 'Sold']]} /></Field>
        <Field label="Realised gain"><MoneyInput value={a.realizedGain} onChange={(v) => set({ realizedGain: v ?? 0 })} allowNegative currency={a.currency} /></Field>
        <Field label="Notes" full><textarea className="input" value={a.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function ValuationForm({ a, onClose }: { a: Asset; onClose: () => void }) {
  const { dispatch, today } = useApp();
  const fm = useFm();
  const [value, setValue] = useState<number | null>(a.value);
  const [date, setDate] = useState(today);
  const [source, setSource] = useState(a.valuationSource);
  const [inc, setInc] = useState<number | null>(null);
  const [incKind, setIncKind] = useState<'dividend' | 'interest'>('dividend');
  return (
    <Modal title={`Update ${a.name}`} sub={`Last valued ${fm(a.value, { currency: a.currency })} on ${fmtDate(a.valuationDate)}`} onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={value === null} onClick={() => dispatch((s) => upsert(s, 'assets', { ...a, value: value!, valuationDate: date, valuationSource: source, valuations: [...a.valuations, { date, value: value!, source }], income: inc ? [...a.income, { id: uid('ai'), date, amount: inc, kind: incKind }] : a.income }), 'Valuation recorded') && onClose()}>Save</button></>}>
      <div className="form-grid">
        <Field label="New value"><MoneyInput value={value} onChange={setValue} allowNull currency={a.currency} autoFocus /></Field>
        <Field label="Date"><Text type="date" value={date} onChange={setDate} /></Field>
        <Field label="Source" full><Text value={source} onChange={setSource} /></Field>
        <Field label="Income received (optional)"><MoneyInput value={inc} onChange={setInc} allowNull currency={a.currency} /></Field>
        <Field label="Income type"><Seg value={incKind} onChange={setIncKind} options={[['dividend', 'Dividend'], ['interest', 'Interest']]} /></Field>
      </div>
      {a.valuations.length > 1 && <div className="list mt16">{[...a.valuations].reverse().slice(0, 6).map((v, i) => <div key={i} className="li small"><div className="main">{fmtDate(v.date)} · {v.source}</div><div className="amt">{fm(v.value, { currency: a.currency })}</div></div>)}</div>}
    </Modal>
  );
}
