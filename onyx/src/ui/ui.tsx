// UI-level context: hash routing, global scenario/period selection and an overlay host so any
import type { LucideIcon } from 'lucide-react';
// page can open shared dialogs (payments, receipts, transactions, Quick Add).
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard, ArrowLeftRight, Landmark, Waves, CalendarDays, Wallet, Receipt, PieChart, CreditCard, HandCoins, LineChart as LineIcon,
  PiggyBank, Scale, ShoppingBag, TrendingUp, FlaskConical, Route as RouteIcon, HeartPulse, FileText, DatabaseBackup, Settings2,
} from 'lucide-react';
import { useApp } from '../store/AppStore';
import { runForecast, type Forecast } from '../domain/forecast';
import type { IncomeSource, Minor, Transaction } from '../domain/types';
import type { Obligation } from '../domain/obligations';
import { PayDialog, QuickAdd, ReceiveDialog, TxForm, type QuickKind } from './forms';
import { monthOf } from '../domain/dates';

export type RouteName =
  | 'dashboard' | 'transactions' | 'accounts' | 'cash-flow' | 'calendar'
  | 'income' | 'expenses' | 'budgets' | 'cards' | 'loans' | 'assets' | 'savings' | 'net-worth'
  | 'afford' | 'forecast' | 'scenarios' | 'debt-planner' | 'health'
  | 'reports' | 'data-backups' | 'preferences';

export const NAV: { group: string; items: { id: RouteName; label: string; icon: LucideIcon }[] }[] = [
  { group: 'Overview', items: [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
    { id: 'accounts', label: 'Accounts', icon: Landmark },
    { id: 'cash-flow', label: 'Cash Flow', icon: Waves },
    { id: 'calendar', label: 'Calendar', icon: CalendarDays },
  ] },
  { group: 'Financial Management', items: [
    { id: 'income', label: 'Income', icon: Wallet },
    { id: 'expenses', label: 'Expenses & Bills', icon: Receipt },
    { id: 'budgets', label: 'Budgets', icon: PieChart },
    { id: 'cards', label: 'Credit Cards', icon: CreditCard },
    { id: 'loans', label: 'Loans & Debt', icon: HandCoins },
    { id: 'assets', label: 'Assets & Investments', icon: LineIcon },
    { id: 'savings', label: 'Savings & Goals', icon: PiggyBank },
    { id: 'net-worth', label: 'Net Worth', icon: Scale },
  ] },
  { group: 'Financial Intelligence', items: [
    { id: 'afford', label: 'Can I Afford This?', icon: ShoppingBag },
    { id: 'forecast', label: 'Financial Forecast', icon: TrendingUp },
    { id: 'scenarios', label: 'Scenario Lab', icon: FlaskConical },
    { id: 'debt-planner', label: 'Debt Repayment Planner', icon: RouteIcon },
    { id: 'health', label: 'Financial Health', icon: HeartPulse },
  ] },
  { group: 'Administration', items: [
    { id: 'reports', label: 'Reports & History', icon: FileText },
    { id: 'data-backups', label: 'Data & Backups', icon: DatabaseBackup },
    { id: 'preferences', label: 'Settings', icon: Settings2 },
  ] },
];
export const ROUTES = new Set(NAV.flatMap((g) => g.items.map((i) => i.id)));
export const routeLabel = (r: RouteName) => NAV.flatMap((g) => g.items).find((i) => i.id === r)?.label ?? '';

type Overlay =
  | { t: 'quick'; kind: QuickKind }
  | { t: 'pay'; o: Obligation }
  | { t: 'receive'; src: IncomeSource; occKey: string; amount: Minor; date: string | null }
  | { t: 'tx'; tx?: Transaction }
  | { t: 'custom'; node: React.ReactNode };

interface UICtx {
  route: RouteName;
  go(r: RouteName): void;
  scenarioId: string;
  setScenarioId(id: string): void;
  scenarioForecast: Forecast;
  period: string; // month key used by period-aware pages
  setPeriod(m: string): void;
  open(o: Overlay): void;
  close(): void;
  quick(k: QuickKind): void;
  pay(o: Obligation): void;
}
const U = createContext<UICtx>(null as unknown as UICtx);
export const useUI = () => useContext(U);

function readHash(): RouteName {
  const h = location.hash.replace(/^#/, '');
  return (ROUTES.has(h as RouteName) ? h : 'dashboard') as RouteName;
}

export function UIProvider({ children }: { children: React.ReactNode }) {
  const { state, pic, today, mode } = useApp();
  const [route, setRoute] = useState<RouteName>(readHash);
  const [scenarioId, setScenarioId] = useState('sc-baseline');
  const [period, setPeriod] = useState(monthOf(today));
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  useEffect(() => {
    const h = () => {
      setRoute(readHash());
      document.querySelector('.content')?.scrollTo?.(0, 0);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  useEffect(() => setScenarioId('sc-baseline'), [mode]);
  useEffect(() => setPeriod(monthOf(today)), [today]);
  const go = useCallback((r: RouteName) => {
    if (location.hash !== '#' + r) location.hash = r;
    else setRoute(r);
  }, []);
  const scenario = state.scenarios.find((s) => s.id === scenarioId);
  const scenarioForecast = useMemo(() => {
    if (!scenario || !scenario.events.some((e) => e.enabled)) return pic.forecast;
    return runForecast(state, { today, months: state.settings.forecastHorizon, events: scenario.events.filter((e) => e.enabled), timing: state.settings.dailyTiming });
  }, [scenario, state, today, pic.forecast]);
  const close = useCallback(() => setOverlay(null), []);
  const v: UICtx = {
    route, go, scenarioId, setScenarioId, scenarioForecast, period, setPeriod, open: setOverlay, close,
    quick: (k) => setOverlay({ t: 'quick', kind: k }), pay: (o) => setOverlay({ t: 'pay', o }),
  };
  return (
    <U.Provider value={v}>
      {children}
      {overlay?.t === 'quick' && <QuickAdd kind={overlay.kind} onClose={close} />}
      {overlay?.t === 'pay' && <PayDialog o={overlay.o} onClose={close} />}
      {overlay?.t === 'receive' && <ReceiveDialog {...overlay} onClose={close} />}
      {overlay?.t === 'tx' && <TxForm initial={overlay.tx} onClose={close} />}
      {overlay?.t === 'custom' && overlay.node}
    </U.Provider>
  );
}
