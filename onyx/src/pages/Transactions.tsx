import React, { useMemo, useState } from 'react';
import { Download, Upload, Plus, Trash2, Tags, Filter } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, Banner, Check, Empty, Field, Modal, PageHead, Panel, Select, Seg, Table, Text, useConfirm, useFm, cx, type Col } from '../ui/kit';
import { accName, accountOptions, catName, categoryOptions, KIND_LABEL } from '../ui/forms';
import type { Transaction, TxKind } from '../domain/types';
import { addMonths, firstOfMonth, fmtDate, lastOfMonth, monthOf } from '../domain/dates';
import { deleteTransaction, normalizeTx, audit } from '../domain/actions';
import { dupKey } from '../domain/ledger';
import { guessMapping, parseCsv, parseDate, parseMoney, toCsv, type DateOrder } from '../ui/csv';
import { saveFile } from '../store/runtime';
import { sum } from '../domain/money';

type Range = 'month' | 'prev' | '3m' | 'year' | 'all' | 'custom';

export default function Transactions() {
  const { state, dispatch, today, notify } = useApp();
  const { open } = useUI();
  const fm = useFm();
  const [q, setQ] = useState('');
  const [acc, setAcc] = useState('');
  const [cat, setCat] = useState('');
  const [kind, setKind] = useState<TxKind | ''>('');
  const [range, setRange] = useState<Range>('3m');
  const [from, setFrom] = useState(firstOfMonth(addMonths(monthOf(today), -2)));
  const [to, setTo] = useState(today);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [bulkCat, setBulkCat] = useState('');
  const [importing, setImporting] = useState(false);
  const [confirmEl, confirm] = useConfirm();
  const [showPending, setShowPending] = useState(true);
  const cm = monthOf(today);
  const [f0, t0] = range === 'month' ? [firstOfMonth(cm), lastOfMonth(cm)] : range === 'prev' ? [firstOfMonth(addMonths(cm, -1)), lastOfMonth(addMonths(cm, -1))] : range === '3m' ? [firstOfMonth(addMonths(cm, -2)), lastOfMonth(cm)] : range === 'year' ? [`${cm.slice(0, 4)}-01-01`, `${cm.slice(0, 4)}-12-31`] : range === 'all' ? ['0000-01-01', '9999-12-31'] : [from, to];
  const rows = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr');
    return state.transactions.filter((x) => x.date >= f0 && x.date <= t0 && (!acc || x.accountId === acc || x.toAccountId === acc) && (!cat || x.categoryId === cat || state.categories.find((c) => c.id === x.categoryId)?.parentId === cat || x.splits?.some((s) => s.categoryId === cat)) && (!kind || x.kind === kind) && (showPending || x.status !== 'pending') &&
      (!t || x.description.toLocaleLowerCase('tr').includes(t) || (x.payee ?? '').toLocaleLowerCase('tr').includes(t) || (x.notes ?? '').toLocaleLowerCase('tr').includes(t) || x.tags.some((g) => g.toLowerCase().includes(t)) || String(x.amount / 100).includes(t)));
  }, [state.transactions, state.categories, q, acc, cat, kind, f0, t0, showPending]);
  const inflow = (t: Transaction) => ['income', 'loan_proceeds', 'refund', 'investment_sell'].includes(t.kind) || (t.kind === 'adjustment' && t.amount > 0);
  const totIn = sum(rows.filter((r) => r.kind === 'income').map((r) => r.primaryAmount));
  const totOut = sum(rows.filter((r) => r.kind === 'expense').map((r) => r.primaryAmount));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const cols: Col<Transaction>[] = [
    { key: 'sel', label: <input type="checkbox" aria-label="Select all" checked={sel.size > 0 && sel.size === rows.length} onChange={(e) => setSel(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())} />, render: (r) => <input type="checkbox" checked={sel.has(r.id)} onClick={(e) => e.stopPropagation()} onChange={() => toggle(r.id)} aria-label="Select" />, width: 28 },
    { key: 'date', label: 'Date', sort: (r) => r.date + r.createdAt, render: (r) => <span className="num">{fmtDate(r.date)}</span>, width: 110 },
    { key: 'desc', label: 'Description', sort: (r) => r.description.toLowerCase(), render: (r) => (
      <div>
        <div className="cell-main">{r.description}{r.status === 'pending' && <Badge>Pending</Badge>}{r.excludeFromBalance && <span className="muted xs"> · history only</span>}</div>
        <div className="cell-sub">{r.payee ? `${r.payee} · ` : ''}{r.tags.join(', ')}</div>
      </div>
    ) },
    { key: 'cat', label: 'Category', hideM: true, sort: (r) => catName(state, r.categoryId), render: (r) => r.kind === 'transfer' ? <span className="muted">Transfer → {accName(state, r.toAccountId)}</span> : r.splits?.length ? <span>Split · {r.splits.length}</span> : r.categoryId ? catName(state, r.categoryId) : ['expense', 'income', 'refund'].includes(r.kind) ? <span className="warn">Uncategorised</span> : <span className="muted">{KIND_LABEL[r.kind]}</span> },
    { key: 'acc', label: 'Account', hideM: true, sort: (r) => accName(state, r.accountId), render: (r) => <span className="sub">{accName(state, r.accountId)}</span> },
    { key: 'amt', label: 'Amount', num: true, sort: (r) => (inflow(r) ? 1 : -1) * r.primaryAmount, render: (r) => (
      <div>
        <span className={cx(inflow(r) && 'pos')}>{inflow(r) ? '+' : r.kind === 'transfer' ? '' : '−'}{fm(Math.abs(r.amount), { currency: r.currency })}</span>
        {r.currency !== state.settings.primaryCurrency && <div className="cell-sub">{fm(r.primaryAmount)} @ {r.fxRate.toFixed(4)}</div>}
      </div>
    ) },
  ];
  const exportCsv = async () => {
    const data = toCsv([
      ['date', 'description', 'kind', 'amount', 'currency', 'account', 'to_account', 'category', 'payee', 'status', 'fx_rate', 'primary_amount', 'tags', 'notes'],
      ...rows.map((r) => [r.date, r.description, r.kind, (r.amount / 100).toFixed(2), r.currency, accName(state, r.accountId), r.toAccountId ? accName(state, r.toAccountId) : '', r.categoryId ? catName(state, r.categoryId) : '', r.payee ?? '', r.status, r.fxRate, (r.primaryAmount / 100).toFixed(2), r.tags.join('|'), r.notes ?? '']),
    ]);
    const res = await saveFile(`transactions-${f0 === '0000-01-01' ? 'all' : f0}-${today}.csv`, data);
    notify(res === 'saved' ? 'CSV saved' : res === 'declined' ? 'Download cancelled' : 'Downloads are not available in this view', res === 'saved' ? 'pos' : 'neg');
  };
  return (
    <div className="col gap16">
      {confirmEl}
      <PageHead title="Transactions" sub="Every recorded movement. Card purchases count as spending when made; card repayments and transfers never count twice."
        actions={<>
          <button className="btn" onClick={() => setImporting(true)}><Upload /> Import CSV</button>
          <button className="btn" onClick={exportCsv} disabled={!rows.length}><Download /> Export</button>
          <button className="btn primary" onClick={() => open({ t: 'tx' })}><Plus /> Add</button>
        </>} />
      <Panel>
        <div className="row wrap gap8">
          <div className="grow" style={{ minWidth: 200 }}><Text value={q} onChange={setQ} placeholder="Search description, payee, tag, amount" aria-label="Search transactions" /></div>
          <div style={{ width: 170 }}><Select value={acc} onChange={setAcc} options={accountOptions(state, () => true)} placeholder="All accounts" /></div>
          <div style={{ width: 190 }}><Select value={cat} onChange={setCat} options={[...categoryOptions(state, 'expense'), { group: 'Income', items: categoryOptions(state, 'income') as [string, string][] }]} placeholder="All categories" /></div>
          <div style={{ width: 150 }}><Select value={kind} onChange={(v) => setKind(v as TxKind)} options={(Object.keys(KIND_LABEL) as TxKind[]).map((k) => [k, KIND_LABEL[k]])} placeholder="All types" /></div>
        </div>
        <div className="row wrap between mt12 gap8">
          <Seg value={range} onChange={setRange} options={[['month', 'This month'], ['prev', 'Last month'], ['3m', '3 months'], ['year', 'This year'], ['all', 'All'], ['custom', 'Custom']]} />
          {range === 'custom' && <div className="row gap8"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} /><span className="muted">to</span><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} /></div>}
          <Check checked={showPending} onChange={setShowPending} label="Show pending" />
          <span className="small muted">{rows.length} shown · income {fm.whole(totIn)} · spending {fm.whole(totOut)}</span>
        </div>
      </Panel>
      {sel.size > 0 && (
        <Panel className="flat">
          <div className="row wrap gap8">
            <b style={{ fontWeight: 550 }}>{sel.size} selected</b>
            <span className="grow" />
            <div style={{ width: 220 }}><Select value={bulkCat} onChange={setBulkCat} options={categoryOptions(state, 'expense')} placeholder="Set category…" /></div>
            <button className="btn sm" disabled={!bulkCat} onClick={() => { if (dispatch((s) => audit({ ...s, transactions: s.transactions.map((t) => (sel.has(t.id) && (t.kind === 'expense' || t.kind === 'refund') ? { ...t, categoryId: bulkCat, splits: undefined } : t)) }, 'bulk', 'transaction', '*', `Categorised ${sel.size}`), 'Categories updated')) setSel(new Set()); }}><Tags /> Apply</button>
            <button className="btn sm danger" onClick={() => confirm({ title: `Delete ${sel.size} transactions?`, body: 'Balances, reports and any linked obligation payments update immediately. You can undo right after.', danger: true, confirmLabel: 'Delete', onConfirm: () => { dispatch((s) => [...sel].reduce((acc2, id) => deleteTransaction(acc2, id), s), 'Deleted'); setSel(new Set()); } })}><Trash2 /> Delete</button>
            <button className="btn ghost sm" onClick={() => setSel(new Set())}>Clear</button>
          </div>
        </Panel>
      )}
      <Panel className="solid" >
        <Table rows={rows} cols={cols} rowKey={(r) => r.id} onRow={(r) => open({ t: 'tx', tx: r })} initialSort={['date', 'desc']} selected={sel} maxHeight={720}
          empty={<Empty icon={<Filter />} title={state.transactions.length ? 'No transactions match these filters' : 'No transactions yet'}>{state.transactions.length ? 'Change the period or clear filters.' : 'Record spending, income and payments with Quick add, or import a bank CSV.'}</Empty>} />
      </Panel>
      {importing && <CsvImport onClose={() => setImporting(false)} />}
    </div>
  );
}

// ───────────── CSV import with mapping, preview and duplicate detection ─────────────
function CsvImport({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useApp();
  const fm = useFm();
  const [rows, setRows] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [header, setHeader] = useState(true);
  const [map, setMap] = useState({ date: -1, description: -1, amount: -1, debit: -1, credit: -1, category: -1 });
  const [order, setOrder] = useState<DateOrder>('dmy');
  const [turkish, setTurkish] = useState(state.settings.numberLocale === 'tr');
  const [account, setAccount] = useState(state.accounts.find((a) => a.status === 'active')?.id ?? '');
  const [signMode, setSignMode] = useState<'neg_out' | 'pos_out'>('neg_out');
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const acc = state.accounts.find((a) => a.id === account);
  const isCard = acc?.type === 'credit_card';
  const onFile = async (f: File) => {
    const text = await f.text();
    const r = parseCsv(text);
    setFileName(f.name);
    setRows(r);
    if (r.length) {
      const g = guessMapping(r[0]);
      setMap(g);
      setHeader(g.date >= 0 || g.amount >= 0);
    }
  };
  // learned rules: description key → most recent category
  const learned = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of [...state.transactions].sort((a, b) => a.date.localeCompare(b.date))) if (t.categoryId) m.set(t.description.toLocaleLowerCase('tr').replace(/[^a-zçğıöşü]/g, '').slice(0, 12), t.categoryId);
    return m;
  }, [state.transactions]);
  const existing = useMemo(() => new Set(state.transactions.map((t) => dupKey(t))), [state.transactions]);
  const parsed = useMemo(() => {
    if (!rows || !acc) return [];
    const body = header ? rows.slice(1) : rows;
    const catByName = new Map(state.categories.map((c) => [c.name.toLocaleLowerCase('tr'), c.id]));
    const seen = new Set<string>();
    return body.map((r, i) => {
      const date = map.date >= 0 ? parseDate(r[map.date] ?? '', order) : null;
      const description = (map.description >= 0 ? r[map.description] : '')?.trim() || 'Imported transaction';
      let signed: number | null = null;
      if (map.amount >= 0) {
        const v = parseMoney(r[map.amount] ?? '', turkish, acc.currency);
        signed = v === null ? null : signMode === 'neg_out' ? v : -v;
      } else {
        const d = map.debit >= 0 ? parseMoney(r[map.debit] ?? '', turkish, acc.currency) : null;
        const c = map.credit >= 0 ? parseMoney(r[map.credit] ?? '', turkish, acc.currency) : null;
        signed = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
        if (!d && !c) signed = null;
      }
      const err = !date ? 'Unreadable date' : signed === null || signed === 0 ? 'Unreadable amount' : null;
      const out = (signed ?? 0) < 0;
      const amount = Math.abs(signed ?? 0);
      const catRaw = map.category >= 0 ? (r[map.category] ?? '').toLocaleLowerCase('tr').trim() : '';
      const categoryId = catByName.get(catRaw) ?? learned.get(description.toLocaleLowerCase('tr').replace(/[^a-zçğıöşü]/g, '').slice(0, 12)) ?? null;
      const key = date ? dupKey({ date, amount, accountId: acc.id, description }) : '';
      const dup = !!date && (existing.has(key) || seen.has(key));
      seen.add(key);
      const kind: TxKind = isCard ? (out ? 'expense' : 'refund') : out ? 'expense' : 'income';
      return { i, date, description, amount, kind, categoryId, err, dup };
    });
  }, [rows, header, map, order, turkish, acc, signMode, existing, learned, state.categories, isCard]);
  const ok = parsed.filter((p) => !p.err && !skip.has(p.i) && !p.dup);
  const doImport = () => {
    dispatch((s) => {
      let n = s;
      const txs = ok.map((p) => normalizeTx(n, { date: p.date!, kind: p.kind, amount: p.amount, accountId: account, description: p.description, categoryId: p.kind === 'income' ? null : p.categoryId, tags: ['imported'], notes: `Imported from ${fileName}` }));
      n = { ...n, transactions: [...n.transactions, ...txs] };
      return audit(n, 'import', 'transaction', '*', `${txs.length} rows from ${fileName}`);
    }, `${ok.length} transactions imported`);
    onClose();
  };
  const colOpts = (rows?.[0] ?? []).map((h, i) => [String(i), header ? h || `Column ${i + 1}` : `Column ${i + 1}`] as [string, string]);
  const mapField = (k: keyof typeof map, label: string) => (
    <Field label={label}><Select value={map[k] >= 0 ? String(map[k]) : ''} onChange={(v) => setMap({ ...map, [k]: v === '' ? -1 : +v })} options={colOpts} placeholder="—" /></Field>
  );
  return (
    <Modal wide title="Import transactions from CSV" sub="Nothing is saved until you confirm. Duplicates of existing transactions are skipped." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok.length} onClick={doImport}>Import {ok.length}</button></>}>
      {!rows ? (
        <label className="panel flat" style={{ display: 'block', textAlign: 'center', padding: 40, cursor: 'pointer' }}>
          <Upload />
          <div className="mt8">Choose a CSV file exported from your bank</div>
          <div className="xs muted mt8">Comma, semicolon or tab separated. Turkish number formats supported.</div>
          <input type="file" accept=".csv,text/csv,.txt" className="sr" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        </label>
      ) : (
        <div className="col gap16">
          <div className="form-grid">
            <Field label="Into account"><Select value={account} onChange={setAccount} options={accountOptions(state)} /></Field>
            <Field label="Date format"><Seg value={order} onChange={setOrder} options={[['dmy', 'DD.MM.YYYY'], ['mdy', 'MM/DD/YYYY'], ['ymd', 'YYYY-MM-DD']]} /></Field>
            {mapField('date', 'Date column')}
            {mapField('description', 'Description column')}
            {mapField('amount', 'Signed amount column')}
            <Field label="Amount sign"><Seg value={signMode} onChange={setSignMode} options={[['neg_out', 'Negative = money out'], ['pos_out', 'Positive = money out']]} /></Field>
            {mapField('debit', 'Or: debit / out column')}
            {mapField('credit', 'Or: credit / in column')}
            {mapField('category', 'Category column (optional)')}
            <div className="row wrap gap16"><Check checked={header} onChange={setHeader} label="First row is a header" /><Check checked={turkish} onChange={setTurkish} label="Turkish numbers (1.234,56)" /></div>
          </div>
          {isCard && <Banner>Importing into a card: purchases become card spending (no cash effect); credits become refunds. Repayments you import here should be recorded instead as payments from your bank account.</Banner>}
          <div className="small muted">{parsed.length} rows · {ok.length} to import · {parsed.filter((p) => p.dup).length} duplicates · {parsed.filter((p) => p.err).length} errors</div>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="t compact">
              <thead><tr><th /><th>Date</th><th>Description</th><th>Type</th><th>Category</th><th className="n">Amount</th></tr></thead>
              <tbody>
                {parsed.slice(0, 400).map((p) => (
                  <tr key={p.i} style={{ opacity: p.err || p.dup || skip.has(p.i) ? 0.45 : 1 }}>
                    <td><input type="checkbox" disabled={!!p.err || p.dup} checked={!p.err && !p.dup && !skip.has(p.i)} onChange={() => setSkip((s) => { const n = new Set(s); n.has(p.i) ? n.delete(p.i) : n.add(p.i); return n; })} /></td>
                    <td>{p.date ?? <span className="neg">{p.err}</span>}</td>
                    <td>{p.description}{p.dup && <Badge tone="warn">Duplicate</Badge>}</td>
                    <td>{KIND_LABEL[p.kind]}</td>
                    <td className="sub">{p.categoryId ? catName(state, p.categoryId) : '—'}</td>
                    <td className="n">{p.err ? '—' : fm(p.amount, { currency: acc?.currency })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="xs muted">Categories are suggested from your earlier transactions with similar descriptions; you can recategorise in bulk afterwards.</p>
        </div>
      )}
    </Modal>
  );
}
