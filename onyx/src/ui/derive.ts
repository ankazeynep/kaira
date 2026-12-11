// View helpers derived from state (memo-friendly; no persistence).
import type { FinanceState, Minor } from '../domain/types';
import { addMonths, lastOfMonth, monthOf, fmtMonthShort, type MonthKey } from '../domain/dates';
import { balances, liquidity } from '../domain/ledger';
import type { Forecast } from '../domain/forecast';

/** Liquid cash at each past month end (actual, from the ledger). */
export function liquidHistory(state: FinanceState, today: string, months: number): { month: MonthKey; cash: Minor }[] {
  const cur = monthOf(today);
  // Opening balances are only meaningful from their opening date; earlier months have no history.
  const start = state.accounts.filter((a) => a.includeInLiquidity && a.openingBalance !== null).reduce((m, a) => (a.openingDate < m ? a.openingDate : m), today);
  const out: { month: MonthKey; cash: Minor }[] = [];
  for (let i = months; i >= 1; i--) {
    const m = addMonths(cur, -i);
    if (lastOfMonth(m) < start) continue;
    const bal = balances(state, lastOfMonth(m));
    out.push({ month: m, cash: liquidity(state, bal).total });
  }
  return out;
}

/** Chart-ready series: actual history (solid) joined to forecast (dashed), sharing one boundary point. */
export function cashSeries(hist: { month: MonthKey; cash: Minor }[], fc: Forecast, alt?: Forecast | null) {
  const labels = [...hist.map((h) => fmtMonthShort(h.month)), ...fc.rows.map((r) => fmtMonthShort(r.month))];
  const n = labels.length;
  const H = hist.length;
  const actual: (number | null)[] = Array(n).fill(null);
  hist.forEach((h, i) => (actual[i] = h.cash));
  const forecast: (number | null)[] = Array(n).fill(null);
  if (H) forecast[H - 1] = hist[H - 1].cash;
  fc.rows.forEach((r, i) => (forecast[H + i] = r.closing));
  const scen: (number | null)[] | null = alt ? Array(n).fill(null) : null;
  if (alt && scen) {
    if (H) scen[H - 1] = hist[H - 1].cash;
    alt.rows.forEach((r, i) => (scen[H + i] = r.closing));
  }
  const months = [...hist.map((h) => h.month), ...fc.rows.map((r) => r.month)];
  return { labels, actual, forecast, scen, split: H, months };
}
