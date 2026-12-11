import React, { useMemo } from 'react';
import { useApp } from '../store/AppStore';
import { useUI } from '../ui/ui';
import { Badge, PageHead, Panel, useFm, KV } from '../ui/kit';
import { LineChart } from '../ui/charts';
import { health, insights, HEALTH_LABEL, type HealthStatus } from '../domain/analytics';
import { fmtDate } from '../domain/dates';
import { formatPct } from '../domain/money';

const TONE: Record<HealthStatus, 'pos' | 'warn' | 'neg' | undefined> = { strong: 'pos', stable: 'pos', caution: 'warn', vulnerable: 'neg', critical: 'neg', insufficient: undefined };

export default function Health() {
  const { state, pic } = useApp();
  const { go } = useUI();
  const fm = useFm();
  const h = useMemo(() => health(state, pic), [state, pic]);
  const ins = useMemo(() => insights(state, pic), [state, pic]);
  const hist = state.healthHistory.filter((x) => x.score !== null);
  return (
    <div className="col gap16">
      <PageHead title="Financial Health" sub="Nine dimensions, each with its own status and the calculation behind it. The overall score is a simple average and never hides a critical dimension." />
      <div className="grid">
        <Panel span={4} hero title="Overall">
          <div className="hero-value">{h.score === null ? '—' : h.score}<span className="muted" style={{ fontSize: 18 }}> / 100</span></div>
          <div className="mt12"><Badge tone={TONE[h.worst]} dot>Weakest: {HEALTH_LABEL[h.worst]}</Badge></div>
          <div className="mt16"><KV items={[
            ['Runway', pic.runwayMonths === null ? '—' : `${pic.runwayMonths.toFixed(1)} months`],
            ['Debt-to-income', formatPct(pic.dti)],
            ['Income concentration', formatPct(pic.concentration, 0)],
            ['Monthly surplus', fm.whole(pic.monthlySurplus)],
          ]} /></div>
        </Panel>
        <Panel span={8} title="Score history" hint="Recorded when you close a month">
          {hist.length >= 2 ? <LineChart height={200} labels={hist.map((x) => fmtDate(x.date, false))} fmt={(v) => String(Math.round(v))} series={[{ name: 'Score', values: hist.map((x) => x.score), area: true }]} /> : <p className="muted small">Close months in Reports & History to build a trend.</p>}
        </Panel>
        {h.dims.map((d) => (
          <Panel key={d.key} span={4} title={d.name} hint={d.question} action={<Badge tone={TONE[d.status]} dot>{HEALTH_LABEL[d.status]}</Badge>}>
            <div className="num" style={{ fontSize: 20, fontWeight: 550 }}>{d.value}</div>
            <div className="xs muted mt8">{d.trend !== 'unknown' ? `Trend: ${d.trend}` : 'Trend: not enough history'}</div>
            <details className="mt12">
              <summary className="small sub" style={{ cursor: 'pointer' }}>How this is calculated</summary>
              <ul className="xs muted" style={{ paddingLeft: 16, margin: '8px 0 0' }}>{d.calc.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </details>
            {d.risk && <p className="small mt12">{d.risk}</p>}
            {d.improve && <p className="small sub mt8">{d.improve}</p>}
          </Panel>
        ))}
      </div>
      <Panel title="Insights" hint="Generated from your data, most urgent first">
        <div className="list">
          {ins.map((x) => (
            <div key={x.id} className="li" style={{ alignItems: 'flex-start', cursor: x.link ? 'pointer' : undefined }} onClick={() => x.link && go(x.link as never)}>
              <span className="dot" style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, flex: 'none', background: x.tone === 'neg' ? 'var(--neg)' : x.tone === 'warn' ? 'var(--warn)' : x.tone === 'pos' ? 'var(--pos)' : 'var(--tx-3)' }} />
              <div className="main"><div className="small">{x.text}</div>{x.detail.length > 0 && <div className="xs muted">{x.detail.slice(0, 3).join(' · ')}</div>}</div>
            </div>
          ))}
          {!ins.length && <p className="muted small">No insights yet.</p>}
        </div>
      </Panel>
    </div>
  );
}
