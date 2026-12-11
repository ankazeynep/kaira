import React from 'react';
import { Camera } from 'lucide-react';
import { useApp } from '../store/AppStore';
import { Badge, Banner, PageHead, Panel, useFm } from '../ui/kit';
import { LineChart, Legend } from '../ui/charts';
import { takeNetWorthSnapshot } from '../domain/actions';
import { fmtDate } from '../domain/dates';
import { toPrimary } from '../domain/ledger';
import { sum } from '../domain/money';

export default function NetWorth() {
  const { state, pic, today, dispatch } = useApp();
  const fm = useFm();
  const s = state.settings;
  const accRows = state.accounts.filter((a) => a.status === 'active' && a.includeInNetWorth && a.type !== 'credit_card').map((a) => {
    const b = pic.bal.get(a.id)!;
    return { name: a.name, value: b.known ? toPrimary(s, b.balance, a.currency) : null };
  });
  const assets = state.assets.filter((a) => a.status === 'held').map((a) => ({ name: a.name, value: toPrimary(s, a.value, a.currency) }));
  const cards = pic.cards.map((c) => ({ name: c.account.name, value: toPrimary(s, c.balance, c.account.currency) }));
  const loans = state.loans.filter((l) => l.status === 'active').map((l) => ({ name: l.name, principal: l.outstandingPrincipal !== null ? toPrimary(s, l.outstandingPrincipal, l.currency) : null, scheduled: sum(pic.open.filter((o) => o.sourceId === l.id).map((o) => toPrimary(s, o.remaining, o.currency))) }));
  const snaps = state.netWorthSnapshots;
  return (
    <div className="col gap16">
      <PageHead title="Net Worth" sub="What you own minus what you owe. Shown as incomplete whenever a balance or loan principal is unknown, rather than guessed."
        actions={<button className="btn" onClick={() => dispatch((x) => takeNetWorthSnapshot(x, today), 'Snapshot saved')}><Camera /> Save snapshot</button>} />
      {!pic.netWorthComplete && <Banner tone="warn">Net worth is incomplete: {pic.loansMissingPrincipal ? `${pic.loansMissingPrincipal} loan principal${pic.loansMissingPrincipal > 1 ? 's are' : ' is'} unknown` : ''}{pic.loansMissingPrincipal && pic.liq.unknownAccounts.length ? ' and ' : ''}{state.accounts.some((a) => a.status === 'active' && a.openingBalance === null) ? 'some account balances are unknown' : ''}. The conservative estimate subtracts every remaining scheduled repayment for those loans (which includes interest).</Banner>}
      <div className="kpis">
        <div className="panel metric hero"><div className="label">Net worth</div><div className="value lg">{pic.netWorth !== null ? fm.whole(pic.netWorth) : 'Incomplete'}</div><div className="foot">{pic.netWorth === null ? `Conservative estimate ${fm.whole(pic.netWorthConservative)}` : 'Complete'}</div></div>
        <div className="panel metric"><div className="label">Assets</div><div className="value">{fm.whole(pic.assetsTotal)}</div><div className="foot">Known balances and valued assets</div></div>
        <div className="panel metric"><div className="label">Known liabilities</div><div className="value">{fm.whole(pic.liabilitiesKnown)}</div><div className="foot">Card balances + known loan principal</div></div>
        <div className="panel metric"><div className="label">Liquid assets</div><div className="value">{fm.whole(pic.liquidAssets)}</div></div>
      </div>
      <div className="grid">
        <Panel span={6} title="Assets" className="solid">
          <table className="t compact"><tbody>
            {accRows.map((r) => <tr key={r.name}><td>{r.name}</td><td className="n">{r.value === null ? <Badge tone="warn">Unknown</Badge> : fm.whole(r.value)}</td></tr>)}
            {assets.map((r) => <tr key={r.name}><td>{r.name}</td><td className="n">{fm.whole(r.value)}</td></tr>)}
          </tbody><tfoot><tr><td>Total</td><td className="n">{fm.whole(pic.assetsTotal)}</td></tr></tfoot></table>
        </Panel>
        <Panel span={6} title="Liabilities" className="solid">
          <table className="t compact"><tbody>
            {cards.map((r) => <tr key={r.name}><td>{r.name}</td><td className="n">{fm.whole(r.value)}</td></tr>)}
            {loans.map((r) => <tr key={r.name}><td>{r.name}{r.principal === null && <div className="cell-sub">Principal unknown · {fm.whole(r.scheduled)} scheduled repayments</div>}</td><td className="n">{r.principal === null ? <Badge tone="warn">Unknown</Badge> : fm.whole(r.principal)}</td></tr>)}
          </tbody><tfoot><tr><td>Known total</td><td className="n">{fm.whole(pic.liabilitiesKnown)}</td></tr></tfoot></table>
        </Panel>
      </div>
      <Panel title="History" hint={snaps.length ? `${snaps.length} snapshots — saved at each month close or manually` : 'Snapshots are saved when you close a month or click Save snapshot'}>
        {snaps.length >= 2 ? (
          <>
            <LineChart labels={snaps.map((x) => fmtDate(x.date, false))} fmt={fm.short} series={[{ name: 'Net worth', values: snaps.map((x) => x.netWorth), area: true }, { name: 'Assets', values: snaps.map((x) => x.assets), style: 'muted' }, { name: 'Liabilities', values: snaps.map((x) => x.liabilities), style: 'faint' }]} tipExtra={(i) => !snaps[i].complete ? <div className="tr warn"><span>Incomplete</span><span>estimate</span></div> : null} />
            <div className="mt8"><Legend items={[{ label: 'Net worth', kind: 'solid' }, { label: 'Assets', kind: 'solid' }, { label: 'Liabilities', kind: 'faint' }]} /></div>
          </>
        ) : <p className="muted small">Not enough history yet.</p>}
      </Panel>
    </div>
  );
}
