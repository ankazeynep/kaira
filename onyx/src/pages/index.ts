import type React from 'react';
import type { RouteName } from '../ui/ui';
import Dashboard from './Dashboard';
import Transactions from './Transactions';
import Accounts from './Accounts';
import CashFlow from './CashFlow';
import Calendar from './Calendar';
import Income from './Income';
import Expenses from './Expenses';
import Budgets from './Budgets';
import Cards from './Cards';
import Loans from './Loans';
import Assets from './Assets';
import Savings from './Savings';
import NetWorth from './NetWorth';
import Afford from './Afford';
import Forecast from './Forecast';
import Scenarios from './Scenarios';
import DebtPlanner from './DebtPlanner';
import Health from './Health';
import Reports from './Reports';
import Data from './Data';
import Settings from './Settings';

export const PAGES: Record<RouteName, React.ComponentType> = {
  dashboard: Dashboard, transactions: Transactions, accounts: Accounts, 'cash-flow': CashFlow, calendar: Calendar,
  income: Income, expenses: Expenses, budgets: Budgets, cards: Cards, loans: Loans, assets: Assets, savings: Savings, 'net-worth': NetWorth,
  afford: Afford, forecast: Forecast, scenarios: Scenarios, 'debt-planner': DebtPlanner, health: Health,
  reports: Reports, 'data-backups': Data, preferences: Settings,
};
