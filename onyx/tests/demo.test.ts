import { buildDemoState } from '../src/domain/demo';
import { analyse } from '../src/domain/picture';
import { simulate } from '../src/domain/affordability';
import { health, insights } from '../src/domain/analytics';
import { stateToDocs } from '../src/store/serialize';

describe('demo dataset', () => {
  const today = '2026-12-11';
  const t0 = Date.now();
  const s = buildDemoState(today);
  const ms = Date.now() - t0;
  it('builds quickly and consistently', () => {
    expect(ms).toBeLessThan(4000);
    const p = analyse(s, today);
    expect(p.liq.total).toBeGreaterThan(0);
    expect(p.overdue.length).toBe(0);
    expect(p.netWorthComplete).toBe(true);
    expect(s.monthCloses.length).toBe(2);
    expect(s.transactions.length).toBeGreaterThan(150);
    const h = health(s, p);
    expect(h.dims.length).toBe(9);
    insights(s, p);
    for (const sim of s.simulations) simulate(s, sim.input, today, { picture: p });
    const docs = stateToDocs(s);
    for (const [k, v] of Object.entries(docs)) expect(JSON.stringify(v).length).toBeLessThan(200_000);
    console.log('demo', ms, 'ms', s.transactions.length, 'tx', Object.keys(docs).length, 'docs', 'cash', p.liq.total / 100, 'nw', p.netWorth! / 100, 'overdue', p.overdue.map(o => o.key));
  });
});
