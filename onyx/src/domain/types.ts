import type { ISODate, MonthKey } from './dates';
import type { Currency } from './money';

export type ID = string;
/** Integer minor units (kuruş / cents). */
export type Minor = number;

export interface Stamped {
  id: ID;
  createdAt: string;
  updatedAt: string;
  notes?: string;
}

// ───────────────────────── Settings ─────────────────────────
export type Tone = 'neutral' | 'direct' | 'blunt';
export interface Thresholds {
  burden: [number, number, number]; // low ≤ a < moderate ≤ b < significant ≤ c < high
  repayment: [number, number, number];
  dti: [number, number, number];
}
export interface Settings {
  productName: string;
  primaryCurrency: Currency;
  currencies: Currency[];
  timeZone: string;
  country: string;
  dateFormat: 'long' | 'dmy' | 'mdy' | 'iso';
  numberLocale: 'tr' | 'en';
  defaultAccountId: ID | null;
  defaultCategoryId: ID | null;
  forecastHorizon: number;
  reserve: { method: 'fixed' | 'months'; fixedAmount: Minor; months: number };
  thresholds: Thresholds;
  stress: { smallShock: Minor; largeShock: Minor; livingIncrease: Minor; salaryCutPct: number };
  tone: Tone;
  humour: boolean;
  notifications: { billDaysBefore: number; lowCash: Minor; backupReminderDays: number; enabled: Record<string, boolean> };
  appearance: { theme: 'dark' | 'light'; glass: 'full' | 'reduced' };
  attribution: boolean;
  referenceDateOverride: ISODate | null;
  fx: {
    rates: Record<Currency, number>; // units of primary per 1 unit of currency
    rateDate: ISODate;
    source: string;
    monthOverrides: Record<Currency, Record<MonthKey, number>>;
    annualDriftPct: Record<Currency, number>;
  };
  assumptions: {
    salaryGrowthPct: number; // annual, nominal
    secondaryGrowthPct: number;
    inflationPct: number; // annual, applied to estimated expenses when enabled
    categoryInflation: Record<ID, number>;
    enabled: boolean;
  };
  dailyTiming: 'monthEnd' | 'conservative';
  lastUsed: { accountId?: ID; categoryId?: ID; currency?: Currency; recentCategories?: ID[] };
  sessionDays: number;
  dashboard: { showNetWorth: boolean; showInvestments: boolean };
}

// ───────────────────────── Accounts ─────────────────────────
export type AccountType =
  | 'current' | 'business' | 'savings' | 'cash' | 'fx' | 'credit_card'
  | 'investment' | 'brokerage' | 'retirement' | 'wallet' | 'other';

export interface ScheduleRow {
  id: ID;
  month: MonthKey;
  date: ISODate | null; // null = day unknown
  amount: Minor;
  principal?: Minor | null;
  interest?: Minor | null;
  planId?: ID; // installment purchase that created this row
  note?: string;
}

export interface CardInfo {
  limit: Minor | null; // confirmed total limit
  reportedAvailable: Minor | null;
  reportedAvailableDate: ISODate | null;
  reportedBalance: Minor | null; // reported outstanding (positive number)
  reportedBalanceDate: ISODate | null;
  statementDay: number | null;
  dueDay: number | null;
  apr: number | null; // annual % — never invented
  lateFee: Minor | null;
  minPaymentPct: number | null;
  activeForSpending: boolean;
  schedule: ScheduleRow[];
}

export interface Account extends Stamped {
  name: string;
  institution: string;
  type: AccountType;
  currency: Currency;
  openingBalance: Minor | null; // null = unknown; liabilities are negative
  openingDate: ISODate;
  status: 'active' | 'archived';
  scope: 'personal' | 'business';
  includeInNetWorth: boolean;
  includeInLiquidity: boolean;
  lastReconciled: { date: ISODate; balance: Minor } | null;
  card?: CardInfo;
}

export interface Statement extends Stamped {
  cardId: ID;
  periodStart: ISODate | null;
  closingDate: ISODate;
  dueDate: ISODate | null;
  balance: Minor;
  minimumPayment: Minor | null;
  interestCharged: Minor;
  feesCharged: Minor;
  scheduleRowId: ID | null; // the obligation this statement created / matched
}

// ───────────────────────── Transactions ─────────────────────────
export type TxKind =
  | 'income' | 'expense' | 'transfer' | 'refund' | 'debt_payment'
  | 'loan_proceeds' | 'adjustment' | 'investment_buy' | 'investment_sell';

export interface Split { categoryId: ID; amount: Minor }

export interface Transaction extends Stamped {
  date: ISODate;
  postedDate?: ISODate | null;
  description: string;
  payee?: string;
  kind: TxKind;
  /** Original amount (positive) in `currency`. For `adjustment` the sign carries direction. */
  amount: Minor;
  currency: Currency;
  /** Effect on `accountId` in the account's currency (positive magnitude; adjustments signed). */
  accountAmount: Minor;
  /** For transfers: amount arriving in the destination account's currency. */
  toAmount?: Minor;
  /** Historical rate: primary currency units per 1 unit of `currency`. Never recomputed. */
  fxRate: number;
  primaryAmount: Minor;
  accountId: ID;
  toAccountId?: ID | null;
  categoryId?: ID | null;
  splits?: Split[];
  paymentMethod?: string;
  statementId?: ID | null;
  loanId?: ID | null;
  obligationKey?: string | null;
  incomeSourceId?: ID | null;
  incomeKey?: string | null;
  refundOf?: ID | null;
  assetId?: ID | null;
  quantity?: number | null;
  principal?: Minor | null;
  interest?: Minor | null;
  fee?: Minor | null;
  recurring: boolean;
  essential: boolean | null;
  scope: 'personal' | 'business';
  status: 'confirmed' | 'pending';
  tags: string[];
  /** Payment already reflected in a reconciled balance: recorded for history, no balance effect. */
  excludeFromBalance?: boolean;
  attachmentId?: ID | null;
  simulationId?: ID | null;
}

export interface Category {
  id: ID;
  name: string;
  parentId: ID | null;
  kind: 'expense' | 'income';
  essential: boolean | null;
  archived?: boolean;
  system?: boolean;
}

// ───────────────────────── Income ─────────────────────────
export type Frequency =
  | 'weekly' | 'biweekly' | 'twice_monthly' | 'monthly' | 'bimonthly'
  | 'quarterly' | 'semiannual' | 'annual' | 'irregular' | 'one_off';

export type Reliability = 'contracted' | 'regular_variable' | 'expected' | 'uncertain' | 'hypothetical' | 'discontinued';

export interface IncomeSource extends Stamped {
  name: string;
  categoryId: ID;
  kind: 'employment' | 'secondary' | 'other';
  amount: Minor;
  currency: Currency;
  basis: 'net' | 'gross';
  estTaxPct: number | null;
  taxConfirmed: boolean;
  accountId: ID | null;
  frequency: Frequency;
  days: number[]; // days of month (twice monthly: [15, 30]); empty = day unknown
  weekday?: number | null;
  anchorDate: ISODate; // start date / one-off date
  endDate: ISODate | null;
  dateNote?: string;
  reliability: Reliability;
  status: 'active' | 'paused' | 'ended';
  includeInBaseline: boolean;
  overrides: Record<string, { amount?: Minor; date?: ISODate; skipped?: boolean }>;
}

// ───────────────────────── Expenses ─────────────────────────
export interface RecurringExpense extends Stamped {
  name: string;
  categoryId: ID;
  amount: Minor;
  currency: Currency;
  frequency: Frequency;
  day: number | null;
  startDate: ISODate;
  endDate: ISODate | null;
  paymentMethod: string;
  accountId: ID | null;
  autopay: boolean;
  essential: boolean;
  confidence: 'confirmed' | 'estimated';
  priority: 'mandatory' | 'important' | 'flexible';
  /** bill = discrete payable obligation per period; allowance = spending envelope matched by category actuals */
  mode: 'bill' | 'allowance';
  forecastMethod: 'fixed' | 'avg3' | 'avg6' | 'manual';
  monthOverrides: Record<MonthKey, Minor>;
  status: 'active' | 'cancelled';
  isSubscription: boolean;
  cancelledOn?: ISODate | null;
  insurance?: { provider: string; policyType: string; coverage: string; deductible: Minor | null; renewalDate: ISODate | null; assetId?: ID | null } | null;
}

export interface PlannedExpense extends Stamped {
  name: string;
  categoryId: ID;
  amount: Minor | null; // null = unquantified (reminder only)
  currency: Currency;
  month: MonthKey;
  date: ISODate | null;
  priority: 'mandatory' | 'important' | 'flexible' | 'discretionary';
  essential: boolean;
  status: 'planned' | 'confirmed' | 'paid' | 'cancelled';
  confidence: 'confirmed' | 'estimated' | 'quoted';
  kind: 'expense' | 'tax';
  financing: { method: 'full' | 'installments'; count: number; firstMonth: MonthKey | null; fee: Minor; viaCardId: ID | null };
  accountId: ID | null;
  includeInBaseline: boolean;
}

// ───────────────────────── Debt ─────────────────────────
export type LoanType = 'personal' | 'business' | 'vehicle' | 'mortgage' | 'education' | 'informal' | 'installment_purchase' | 'other';

export interface Loan extends Stamped {
  name: string;
  lender: string;
  type: LoanType;
  currency: Currency;
  originalPrincipal: Minor | null;
  outstandingPrincipal: Minor | null;
  outstandingAsOf: ISODate | null;
  rate: number | null; // annual %
  rateType: 'fixed' | 'variable' | null;
  termInstallments: number | null;
  paidBefore: number; // installments paid before tracking began
  paymentDay: number | null;
  startDate: ISODate | null;
  frequency: 'monthly' | 'quarterly' | 'other';
  settlementQuote: { amount: Minor; date: ISODate; fee: Minor | null } | null;
  earlyRepaymentFeePct: number | null;
  collateral: string;
  status: 'active' | 'completed' | 'refinanced' | 'closed';
  scope: 'personal' | 'business';
  accountId: ID | null; // default paying account
  schedule: ScheduleRow[];
  purchase?: { price: Minor; downPayment: Minor; purchaseDate: ISODate; fees: Minor; categoryId: ID | null } | null;
}

export interface PaymentRecord {
  id: ID;
  amount: Minor;
  date: ISODate;
  accountId: ID | null;
  txId: ID | null;
  external?: boolean; // already reflected in reconciled balance
  note?: string;
}
export interface ObligationState {
  key: string;
  payments: PaymentRecord[];
  status?: 'cancelled' | 'waived' | null;
  amountOverride?: Minor | null;
  dateOverride?: ISODate | null;
  notes?: string;
}

// ───────────────────────── Savings, goals, assets ─────────────────────────
export interface FundMove { id: ID; date: ISODate; amount: Minor; note?: string }
export interface Fund extends Stamped {
  name: string;
  type: 'emergency' | 'medical' | 'veterinary' | 'travel' | 'education' | 'tax' | 'vehicle' | 'housing' | 'purchase' | 'general';
  target: Minor | null;
  targetDate: ISODate | null;
  priority: 'high' | 'medium' | 'low';
  monthlyContribution: Minor;
  accountId: ID | null;
  moves: FundMove[];
}

export interface Goal extends Stamped {
  name: string;
  category: 'debt_free' | 'emergency' | 'education' | 'travel' | 'vehicle' | 'property' | 'retirement' | 'purchase' | 'custom';
  target: Minor | null;
  currency: string;
  targetDate: ISODate | null;
  priority: 'high' | 'medium' | 'low';
  monthlyContribution: Minor;
  fundId: ID | null;
  manualCurrent: Minor;
  status: 'active' | 'achieved' | 'paused';
}

export type Liquidity = 'immediate' | 'minor_delay' | 'restricted' | 'illiquid' | 'uncertain';
export interface Asset extends Stamped {
  name: string;
  type: 'cash' | 'fx' | 'deposit' | 'gold' | 'metal' | 'stock' | 'etf' | 'fund' | 'bond' | 'crypto' | 'retirement' | 'real_estate' | 'vehicle' | 'business' | 'other';
  currency: Currency;
  quantity: number | null;
  costBasis: Minor | null;
  acquiredDate: ISODate | null;
  value: Minor;
  valuationDate: ISODate;
  valuationSource: string;
  accountId: ID | null;
  liquidity: Liquidity;
  valuations: { date: ISODate; value: Minor; source: string }[];
  realizedGain: Minor;
  income: { id: ID; date: ISODate; amount: Minor; kind: 'dividend' | 'interest' | 'fee' | 'contribution' | 'withdrawal' }[];
  status: 'held' | 'sold';
}

export interface Budget extends Stamped {
  name: string;
  target: 'overall' | 'essential' | 'discretionary' | 'category';
  categoryId: ID | null;
  period: 'monthly' | 'quarterly' | 'annual';
  amount: Minor;
  rollover: boolean;
  overrides: Record<string, Minor>;
  startMonth: MonthKey;
}

// ───────────────────────── Scenarios & simulations ─────────────────────────
export type ScenarioEventType =
  | 'income_change_pct' | 'income_stop' | 'income_delay' | 'income_skip' | 'new_income'
  | 'fx_change_pct' | 'expense_change' | 'expense_inflation_pct' | 'one_off_expense'
  | 'one_off_income' | 'debt_settlement' | 'new_financing' | 'discretionary_cut_pct' | 'savings_change';

export interface ScenarioEvent {
  id: ID;
  type: ScenarioEventType;
  label: string;
  start: MonthKey;
  end: MonthKey | null;
  amount: Minor | null;
  pct: number | null;
  days: number | null;
  count: number | null;
  targetId: ID | null; // income source, loan, category …
  essential?: boolean;
  enabled: boolean;
}
export interface Scenario extends Stamped {
  name: string;
  description: string;
  builtIn: 'baseline' | 'conservative' | 'optimistic' | null;
  events: ScenarioEvent[];
}

export type PurchaseMethod = 'cash_now' | 'cash_later' | 'card_full' | 'card_installments' | 'loan' | 'custom' | 'recurring';
export type SimStatus = 'draft' | 'simulated' | 'considering' | 'planned' | 'confirmed' | 'purchased' | 'cancelled' | 'archived';
export interface PurchaseInput {
  name: string;
  description: string;
  categoryId: ID | null;
  price: Minor;
  currency: Currency;
  date: ISODate;
  essential: boolean;
  urgency: 'low' | 'medium' | 'high';
  method: PurchaseMethod;
  accountId: ID | null;
  cardId: ID | null;
  downPayment: Minor;
  count: number;
  fees: Minor;
  rate: number | null; // annual % for loan financing
  firstPaymentMonth: MonthKey | null;
  customSchedule: { month: MonthKey; amount: Minor }[];
  extraOneOff: { label: string; amount: Minor; month: MonthKey }[];
  recurringCost: Minor; // monthly
  maintenance: Minor; // monthly
  savings: Minor; // monthly savings explicitly caused by the purchase
  horizonMonths: number | null;
}
export interface PurchaseSim extends Stamped {
  input: PurchaseInput;
  status: SimStatus;
  result: SimResultSnapshot | null;
  confirmed: { at: string; txIds: ID[]; loanId: ID | null; cardRowIds: ID[]; plannedId: ID | null } | null;
}
export interface SimResultSnapshot {
  ranAt: string;
  verdict: VerdictLevel;
  headline: string;
  minCashBaseline: Minor;
  minCashPurchase: Minor;
  totalCost: Minor;
  monthlyPayment: Minor;
}
export type VerdictLevel = 'comfortable' | 'affordable' | 'stretch' | 'high_risk' | 'not_affordable' | 'insufficient';

// ───────────────────────── History ─────────────────────────
export interface ForecastRowSnap { month: MonthKey; opening: Minor; inflows: Minor; outflows: Minor; closing: Minor; debt: Minor }
export interface ForecastSnapshot { id: ID; createdAt: string; label: string; reason: 'initial' | 'month_close' | 'manual'; asOf: ISODate; months: ForecastRowSnap[] }

export interface MonthClose {
  id: ID;
  month: MonthKey;
  closedAt: string;
  balances: { accountId: ID; ledger: Minor | null; reconciled: Minor | null }[];
  closingCash: Minor;
  report: MonthlyReportSnap;
  forecastClosing: Minor | null;
  unpaid: string[]; // obligation keys unpaid at close
  notes: string;
  corrections: { at: string; note: string }[];
  status: 'closed' | 'reopened';
}
export interface MonthlyReportSnap {
  income: Minor;
  expenses: Minor;
  essential: Minor;
  discretionary: Minor;
  debtPayments: Minor;
  interestFees: Minor;
  byCategory: Record<ID, Minor>;
}
export interface NetWorthSnapshot { id: ID; date: ISODate; assets: Minor; liabilities: Minor; netWorth: Minor; complete: boolean; liquid: Minor; scheduledUnrecognised: Minor }
export interface HealthSnapshot { id: ID; date: ISODate; dims: Record<string, string>; score: number | null }

export interface ExchangeRate { id: ID; date: ISODate; currency: Currency; rate: number; source: string }

export interface OpenQuestion { id: ID; label: string; area: string; resolved: boolean; resolvedAt: string | null; notes?: string }

export interface AuditRecord { id: ID; ts: string; action: string; entity: string; entityId: string; summary: string }

export interface FinanceState {
  schemaVersion: number;
  dataset: 'private' | 'demo';
  meta: { createdAt: string; seededAt: string | null; lastBackupAt: string | null; lastOpenedMonth: MonthKey | null };
  settings: Settings;
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  incomeSources: IncomeSource[];
  recurring: RecurringExpense[];
  planned: PlannedExpense[];
  loans: Loan[];
  statements: Statement[];
  obligationStates: Record<string, ObligationState>;
  funds: Fund[];
  goals: Goal[];
  assets: Asset[];
  budgets: Budget[];
  scenarios: Scenario[];
  simulations: PurchaseSim[];
  monthCloses: MonthClose[];
  forecastSnapshots: ForecastSnapshot[];
  netWorthSnapshots: NetWorthSnapshot[];
  healthHistory: HealthSnapshot[];
  rates: ExchangeRate[];
  openQuestions: OpenQuestion[];
  dismissedNotifications: Record<string, string>;
  audit: AuditRecord[];
}
