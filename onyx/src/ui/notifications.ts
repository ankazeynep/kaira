// In-app notifications derived from the financial picture. (Background push is not available
// in the artifact runtime; these appear whenever the app is opened.)
import type { FinanceState } from '../domain/types';
import type { Picture } from '../domain/picture';
import { addDays, dayDiff, fmtDate, fmtMonth } from '../domain/dates';
import { formatMoney } from '../domain/money';
import { budgetPerformance, goalProgress } from '../domain/analytics';
import type { RouteName } from './ui';

export interface Note { id: string; tone: 'neg' | 'warn' | 'pos' | 'neutral'; text: string; link: RouteName; group: string }

export function notifications(s: FinanceState, p: Picture): Note[] {
  const on = s.settings.notifications.enabled;
  const cur = s.settings.primaryCurrency;
  const fm = (x: number, c = cur) => formatMoney(x, { currency: c, decimals: false });
  const out: Note[] = [];
  if (on.overdue) for (const o of p.overdue) out.push({ id: `od:${o.key}`, tone: 'neg', group: 'Overdue', text: `${o.label} ${o.installment ? `(${o.installment.n}/${o.installment.of}) ` : ''}is overdue — ${fm(o.remaining, o.currency)}`, link: 'calendar' });
  const horizon = addDays(p.today, s.settings.notifications.billDaysBefore);
  if (on.bills || on.loans) {
    for (const o of p.open) {
      if (o.status === 'overdue' || !o.date || o.date > horizon || o.date < p.today) continue;
      if (o.sourceType === 'loan' && !on.loans) continue;
      if (o.sourceType !== 'loan' && !on.bills) continue;
      const d = dayDiff(p.today, o.date);
      out.push({ id: `due:${o.key}`, tone: 'warn', group: 'Due soon', text: `${o.label} due ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`} — ${fm(o.remaining, o.currency)}`, link: 'calendar' });
    }
  }
  if (on.salary) for (const st of p.forecast.staleIncome) out.push({ id: `inc:${st.key}`, tone: 'warn', group: 'Income', text: `${st.label} expected ${st.date ? fmtDate(st.date) : ''} is not recorded as received. Confirm it or mark it delayed.`, link: 'income' });
  if (on.lowCash && p.liq.total < s.settings.notifications.lowCash) out.push({ id: 'lowcash', tone: 'warn', group: 'Cash', text: `Liquid cash is ${fm(p.liq.total)}, below your ${fm(s.settings.notifications.lowCash)} alert level.`, link: 'accounts' });
  const f = p.forecast;
  if (on.reserve && f.firstNegativeMonth) out.push({ id: `neg:${f.firstNegativeMonth}`, tone: 'neg', group: 'Forecast', text: `Projected cash turns negative in ${fmtMonth(f.firstNegativeMonth, true)}.`, link: 'forecast' });
  else if (on.reserve && f.minDaily && f.minDaily.balance < 0) out.push({ id: `timing:${f.minDaily.date}`, tone: 'warn', group: 'Forecast', text: `Payment timing may leave you short by ${fm(-f.minDaily.balance)} around ${fmtDate(f.minDaily.date)}.`, link: 'calendar' });
  if (on.reserve && f.firstReserveBreach) out.push({ id: `res:${f.firstReserveBreach}`, tone: 'warn', group: 'Forecast', text: `Unrestricted cash is projected below your reserve target in ${fmtMonth(f.firstReserveBreach, true)}.`, link: 'savings' });
  if (on.budget) for (const b of budgetPerformance(s, p.month, p.today)) if (b.over || (b.consumed ?? 0) > 0.9) out.push({ id: `bud:${b.id}:${b.period}`, tone: b.over ? 'neg' : 'warn', group: 'Budgets', text: `${b.name}: ${b.over ? 'over budget' : `${Math.round((b.consumed ?? 0) * 100)}% used`} (${fm(b.actual)} of ${fm(b.budget)})`, link: 'budgets' });
  if (on.goals) for (const g of s.goals.filter((g) => g.status === 'active')) {
    const gp = goalProgress(s, g, p.today);
    if (gp.onTrack === false) out.push({ id: `goal:${g.id}:${p.month}`, tone: 'neutral', group: 'Goals', text: `${g.name} is behind schedule — needs ${fm(gp.required ?? 0)}/month.`, link: 'savings' });
  }
  if (on.subscriptions) for (const r of s.recurring.filter((r) => r.isSubscription && r.status === 'active' && r.frequency === 'annual')) {
    const o = p.open.find((x) => x.sourceId === r.id && x.date && x.date <= addDays(p.today, 30));
    if (o) out.push({ id: `sub:${o.key}`, tone: 'neutral', group: 'Subscriptions', text: `${r.name} renews ${fmtDate(o.date)} — ${fm(o.amount, o.currency)}`, link: 'expenses' });
  }
  if (on.backup) {
    const last = s.meta.lastBackupAt;
    const days = last ? dayDiff(last.slice(0, 10), p.today) : null;
    if (days === null || days > s.settings.notifications.backupReminderDays) out.push({ id: `bk:${p.month}`, tone: 'neutral', group: 'Backup', text: last ? `Last exported backup was ${days} days ago.` : 'You have not exported a backup file yet.', link: 'data-backups' });
  }
  return out.filter((n) => !s.dismissedNotifications[n.id]);
}
