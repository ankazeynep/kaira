import React, { useMemo, useState } from 'react';
import { Download, Lock, Unlock } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, Field, Modal, MoneyInput, PageHead, Panel, Seg, Table, Tabs, Text, useFm, cx } from '../ui/kit';
import { Donut, HBars } from '../ui/charts';
import { catName } from '../ui/forms';
import { closeMonth, reopenMonth } from '../domain/actions';
import { periodReport } from '../domain/analytics';
import { addMonths, firstOfMonth, fmtDate, fmtMonth, lastOfMonth, monthOf } from '../domain/dates';
import { balances } from '../domain/ledger';
import { toCsv } from '../ui/csv';
import { saveFile } from '../store/runtime';

type P = 'month' | 'quarter' | 'year' | 'custom';

export default function Reports() {
  const { state, today, notify } = useApp();
  const fm = useFm();
  const [tab, setTab] = useState<'report' | 'close' | 'audit'>('report');
  const [p, setP] = useState<P>('month');
  const [anchor, setAnchor] = useState(addMonths(monthOf(today), monthOf(today) === today.slice(0, 7) && +today.slice(8) < 5 ? -1 : 0));
  const [from, setFrom] = useState(firstOfMonth(addMonths(monthOf(today), -2)));
  const [to, setTo] = useState(today);
  const range = (a: string, kind: P, shift = 0): [string, string, string] => {
    if (kind === 'month') { const m = addMonths(a, shift); return [firstOfMonth(m), lastOfMonth(m), fmtMonth(m, true)]; }
    if (kind === 'quarter') { const q = Math.floor((+a.slice(5, 7) - 1) / 3); const s = addMonths(`${a.slice(0, 4)}-${String(q * 3 + 1).padStart(2, '0')}`, shift * 3); return [firstOfMonth(s), lastOfMonth(addMonths(s, 2)), `Q${Math.floor((+s.slice(5, 7) - 1) / 3) + 1} ${s.slice(0, 4)}`]; }
    if (kind === 'year') { const y = +a.slice(0, 4) + shift; return [`${y}-01-01`, `${y}-12-31`, String(y)]; }
    return [from, to, `${fmtDate(from)} – ${fmtDate(to)}`];
  };
  const [f0, t0, label] = range(anchor, p);
  const [f1, t1, label1] = range(anchor, p, -1);
  const r = useMemo(() => periodReport(state, f0, t0, label), [state, f0, t0, label]);
  const prev = useMemo(() => (p === 'custom' ? null : periodReport(state, f1, t1, label1)), [state, f1, t1, label1, p]);
  const cats = Object.entries(r.byCategory).map(([id, v]) => ({ label: catName(state, id), value: v, id })).sort((a, b) => b.value - a.value);
  const exportReport = async () => {
    const rows: (string | number)[][] = [['Report', label], ['From', f0], ['To', t0], [], ['Metric', 'Amount'],
      ['Income', r.income / 100], ['Spending', r.expenses / 100], ['Essential', r.essential / 100], ['Discretionary', r.discretionary / 100], ['Debt payments', r.debtPayments / 100], ['Card repayments', r.cardRepayments / 100], ['Interest & fees', r.interestFees / 100], ['Savings transfers', r.savingsTransfers / 100], ['Investments', r.investments / 100], ['Net retained', r.netRetained / 100], [], ['Category', 'Amount'],
      ...cats.map((c) => [c.label, c.value / 100]), [], ['Income source', 'Amount'], ...Object.entries(r.byIncomeSource).map(([k, v]) => [k, v / 100])];
    const res = await saveFile(`report-${f0}-${t0}.csv`, toCsv(rows));
    notify(res === 'saved' ? 'Report saved' : res === 'declined' ? 'Download cancelled' : 'Downloads are not available in this view', res === 'saved' ? 'pos' : 'neg');
  };
  return (
    <div className="col gap16">
      <PageHead title="Reports & History" sub="Period reports, comparisons, month closing and a full change history." />
      <Tabs value={tab} onChange={setTab} options={[['report', 'Reports'], ['close', 'Month close'], ['audit', 'Change history']]} />
      {tab === 'report' && (
        <>
          <Panel>
            <div className="row wrap gap8 between">
              <Seg value={p} onChange={setP} options={[['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year'], ['custom', 'Custom']]} />
              {p === 'custom' ? <div className="row gap8"><input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></div>
                : <div className="row gap8"><button className="btn sm" onClick={() => setAnchor(addMonths(anchor, p === 'month' ? -1 : p === 'quarter' ? -3 : -12))}>‹</button><b style={{ minWidth: 140, textAlign: 'center', fontWeight: 550 }}>{label}</b><button className="btn sm" onClick={() => setAnchor(addMonths(anchor, p === 'month' ? 1 : p === 'quarter' ? 3 : 12))}>›</button></div>}
              <button className="btn" onClick={exportReport}><Download /> Export CSV</button>
            </div>
          </Panel>
          <div className="kpis">
            <Kpi label="Income" v={r.income} prev={prev?.income} fm={fm.whole} />
            <Kpi label="Spending" v={r.expenses} prev={prev?.expenses} fm={fm.whole} invert />
            <Kpi label="Debt payments" v={r.debtPayments} prev={prev?.debtPayments} fm={fm.whole} invert />
            <Kpi label="Net retained" v={r.netRetained} prev={prev?.netRetained} fm={fm.whole} />
          </div>
          <div className="grid">
            <Panel span={7} title="Spending by category" hint={`${r.txCount} transactions`}>
              {cats.length ? <HBars items={cats.slice(0, 12).map((c) => ({ label: c.label, value: c.value, marker: prev ? prev.byCategory[c.id] : undefined }))} fmt={fm.whole} /> : <p className="muted small">No spending recorded.</p>}
              {prev && cats.length > 0 && <p className="xs muted mt12">Marker: {label1}</p>}
            </Panel>
            <Panel span={5} title="Essential vs discretionary">
              <Donut items={[{ label: 'Essential', value: r.essential }, { label: 'Discretionary', value: r.discretionary }]} fmt={fm.whole} center={<div className="num">{fm.short(r.expenses)}</div>} />
              <div className="divider" />
              <table className="t compact"><tbody>
                <tr><td>Card repayments</td><td className="n">{fm.whole(r.cardRepayments)}</td></tr>
                <tr><td>Loan principal repaid (known)</td><td className="n">{fm.whole(r.principal)}</td></tr>
                <tr><td>Interest & fees</td><td className="n">{fm.whole(r.interestFees)}</td></tr>
                <tr><td>Moved to savings</td><td className="n">{fm.whole(r.savingsTransfers)}</td></tr>
                <tr><td>Invested</td><td className="n">{fm.whole(r.investments)}</td></tr>
                {Object.entries(r.byIncomeSource).map(([k, v]) => <tr key={k}><td>Income · {k}</td><td className="n">{fm.whole(v)}</td></tr>)}
              </tbody></table>
            </Panel>
          </div>
        </>
      )}
      {tab === 'close' && <MonthClose />}
      {tab === 'audit' && (
        <Panel className="solid" title="Change history" hint="Every create, update, payment, import and restore is recorded">
          <Table rows={[...state.audit].reverse().slice(0, 500)} rowKey={(a) => a.id} cols={[
            { key: 't', label: 'When', render: (a) => <span className="sub">{fmtDate(a.ts.slice(0, 10))} {a.ts.slice(11, 16)}</span> },
            { key: 'a', label: 'Action', render: (a) => <Badge>{a.action}</Badge> },
            { key: 'e', label: 'What', render: (a) => <span>{a.entity}<div className="cell-sub">{a.summary}</div></span> },
          ]} empty={<p className="muted small">No changes recorded yet.</p>} />
        </Panel>
      )}
    </div>
  );
}

function Kpi({ label, v, prev, fm, invert }: { label: string; v: number; prev?: number; fm: (x: number) => string; invert?: boolean }) {
  const d = prev !== undefined ? v - prev : null;
  const good = d === null ? null : invert ? d <= 0 : d >= 0;
  return (
    <div className="panel metric"><div className="label">{label}</div><div className={cx('value', v < 0 && 'neg')}>{fm(v)}</div>
      {d !== null && <div className={cx('foot', good ? 'pos' : 'neg')}>{d >= 0 ? '▲' : '▼'} {fm(Math.abs(d))} vs previous</div>}
    </div>
  );
}

function MonthClose() {
  const { state, today, pic, dispatch } = useApp();
  const fm = useFm();
  const [m, setM] = useState<string | null>(null);
  const [reopen, setReopen] = useState<string | null>(null);
  const cm = monthOf(today);
  const closed = new Map(state.monthCloses.map((c) => [c.month, c]));
  const candidates = Array.from({ length: 6 }, (_, i) => addMonths(cm, -i)).reverse();
  return (
    <>
      <Panel title="Close a month" hint="Closing records final balances, the report, forecast vs actual and a net-worth and health snapshot. Closed months can be reopened for corrections — the record keeps every correction.">
        <div className="list">
          {candidates.map((mm) => {
            const c = closed.get(mm);
            const unpaid = pic.obligations.filter((o) => o.month === mm && o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived').length;
            return (
              <div key={mm} className="li">
                <div className="main"><div className="t1">{fmtMonth(mm, true)}</div><div className="t2">{c ? `${c.status === 'closed' ? 'Closed' : 'Reopened'} ${fmtDate(c.closedAt.slice(0, 10))} · closing cash ${fm.whole(c.closingCash)}${c.corrections.length ? ` · ${c.corrections.length} correction(s)` : ''}` : mm === cm ? 'In progress' : `${unpaid} open obligation(s)`}</div></div>
                {c?.status === 'closed' ? <><Badge tone="pos">Closed</Badge><button className="btn sm" onClick={() => setReopen(mm)}><Unlock /> Reopen</button></>
                  : <button className="btn sm" disabled={mm === cm && +today.slice(8) < 25} onClick={() => setM(mm)}><Lock /> {c ? 'Close again' : 'Close month'}</button>}
              </div>
            );
          })}
        </div>
      </Panel>
      {state.monthCloses.length > 0 && (
        <Panel className="solid" title="Closed months">
          <Table rows={[...state.monthCloses].reverse()} rowKey={(c) => c.month} cols={[
            { key: 'm', label: 'Month', render: (c) => fmtMonth(c.month, true) },
            { key: 'i', label: 'Income', num: true, render: (c) => fm.whole(c.report.income) },
            { key: 'e', label: 'Spending', num: true, render: (c) => fm.whole(c.report.expenses) },
            { key: 'd', label: 'Debt paid', num: true, render: (c) => fm.whole(c.report.debtPayments) },
            { key: 'c', label: 'Closing cash', num: true, render: (c) => fm.whole(c.closingCash) },
            { key: 'f', label: 'vs forecast', num: true, render: (c) => (c.forecastClosing === null ? '—' : <span className={c.closingCash - c.forecastClosing < 0 ? 'neg' : 'pos'}>{fm.whole(c.closingCash - c.forecastClosing)}</span>) },
            { key: 's', label: 'Status', render: (c) => <Badge tone={c.status === 'closed' ? 'pos' : 'warn'}>{c.status}</Badge> },
          ]} />
        </Panel>
      )}
      {m && <CloseDialog month={m} onClose={() => setM(null)} />}
      {reopen && <ReopenDialog month={reopen} onClose={() => setReopen(null)} onDone={(note) => dispatch((s) => reopenMonth(s, reopen, note), 'Month reopened')} />}
    </>
  );
}

function CloseDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const { state, today, pic, dispatch } = useApp();
  const fm = useFm();
  const end = lastOfMonth(month);
  const bal = useMemo(() => balances(state, end), [state, end]);
  const accs = state.accounts.filter((a) => a.status === 'active');
  const [rec, setRec] = useState<Record<string, number | null>>({});
  const [notes, setNotes] = useState('');
  const unpaid = pic.obligations.filter((o) => o.month <= month && o.remaining > 0 && o.status !== 'cancelled' && o.status !== 'waived');
  return (
    <Modal wide title={`Close ${fmtMonth(month, true)}`} sub="Enter actual balances from your bank where you have them. Differences are recorded, not silently adjusted." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={() => dispatch((s) => closeMonth(s, month, rec, notes, today), `${fmtMonth(month)} closed`) && onClose()}>Close month</button></>}>
      {unpaid.length > 0 && <div style={{ marginBottom: 16 }}><Banner tone="warn">{unpaid.length} obligation(s) are still unpaid for this month or earlier: {unpaid.slice(0, 4).map((o) => o.label).join(', ')}{unpaid.length > 4 ? '…' : ''}. They will be listed in the close record.</Banner></div>}
      <table className="t compact">
        <thead><tr><th>Account</th><th className="n">Ledger at {fmtDate(end)}</th><th>Actual (optional)</th><th className="n">Difference</th></tr></thead>
        <tbody>{accs.map((a) => {
          const b = bal.get(a.id)!;
          const card = a.type === 'credit_card';
          const ledger = b.known ? (card ? -b.balance : b.balance) : null;
          const v = rec[a.id];
          return (
            <tr key={a.id}><td>{a.name}{card && <span className="xs muted"> (owed)</span>}</td><td className="n">{ledger === null ? 'Unknown' : fm(ledger, { currency: a.currency })}</td>
              <td style={{ width: 180 }}><MoneyInput value={v === undefined || v === null ? null : card ? -v : v} onChange={(x) => setRec({ ...rec, [a.id]: x === null ? null : card ? -x : x })} allowNull currency={a.currency} allowNegative={!card} /></td>
              <td className="n">{v !== undefined && v !== null && ledger !== null ? fm((card ? -v : v) - ledger, { currency: a.currency, signed: true }) : '—'}</td></tr>
          );
        })}</tbody>
      </table>
      <div className="mt16"><Field label="Notes"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div>
    </Modal>
  );
}

function ReopenDialog({ month, onClose, onDone }: { month: string; onClose: () => void; onDone: (note: string) => void }) {
  const [note, setNote] = useState('');
  return (
    <Modal title={`Reopen ${fmtMonth(month, true)}?`} sub="The original close stays on record; this correction is logged." onClose={onClose}
      foot={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!note.trim()} onClick={() => { onDone(note); onClose(); }}>Reopen</button></>}>
      <Field label="Reason for the correction"><Text value={note} onChange={setNote} autoFocus /></Field>
    </Modal>
  );
}
