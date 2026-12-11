import type { Category, FinanceState, Scenario, Settings } from './types';
import { toMinor } from './money';

export const SCHEMA_VERSION = 1;

let counter = 0;
export function uid(prefix = 'x'): string {
  const rnd =
    typeof crypto !== 'undefined' && 'getRandomValues' in crypto
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('')
      : Math.random().toString(36).slice(2, 12);
  counter = (counter + 1) % 1296;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rnd}`.slice(0, 32);
}

export const nowIso = () => new Date().toISOString();

// Category tree. Ids are stable slugs so imports and rules survive renames.
const EXPENSE_TREE: [string, string, boolean | null, [string, string, boolean | null][]][] = [
  ['housing', 'Housing', true, [['rent', 'Rent', true], ['mortgage', 'Mortgage', true], ['home-maintenance', 'Maintenance', true], ['furnishing', 'Furnishing', false]]],
  ['utilities', 'Utilities', true, [['electricity', 'Electricity', true], ['water', 'Water', true], ['gas', 'Gas', true], ['utilities-internet', 'Internet', true], ['utilities-contribution', 'Household contribution', true]]],
  ['food', 'Food', true, [['groceries', 'Groceries', true], ['restaurants', 'Restaurants', false], ['takeaway', 'Takeaway', false], ['coffee', 'Coffee', false]]],
  ['transport', 'Transportation', true, [['fuel', 'Fuel', true], ['public-transport', 'Public transport', true], ['taxi', 'Taxi', false], ['vehicle-maintenance', 'Vehicle maintenance', true]]],
  ['telecom', 'Telecommunications', true, [['phone', 'Phone bills', true], ['business-phone', 'Business phone', true], ['telecom-internet', 'Internet', true]]],
  ['healthcare', 'Healthcare', true, [['appointments', 'Appointments', true], ['medication', 'Medication', true], ['dental', 'Dental', true]]],
  ['insurance', 'Insurance', true, [['ins-health', 'Health', true], ['ins-life', 'Life', true], ['ins-property', 'Property', true], ['ins-vehicle', 'Vehicle', true], ['ins-pet', 'Pet', true]]],
  ['pets', 'Pets', true, [['pet-food', 'Food', true], ['pet-vaccination', 'Vaccination', true], ['pet-vet', 'Veterinary treatment', true], ['pet-medication', 'Medication', true]]],
  ['personal-care', 'Personal care', false, [['toiletries', 'Toiletries', true], ['cosmetics', 'Cosmetics', false], ['haircuts', 'Haircuts', false]]],
  ['clothing', 'Clothing', false, [['clothes', 'Clothing', false], ['shoes', 'Shoes', false], ['accessories', 'Accessories', false]]],
  ['education', 'Education', null, [['tuition', 'Tuition', true], ['courses', 'Courses', false], ['books', 'Books', false], ['certifications', 'Certifications', false]]],
  ['technology', 'Technology', false, [['electronics', 'Electronics', false], ['software', 'Software', false], ['equipment', 'Equipment', false]]],
  ['entertainment', 'Entertainment', false, [['gaming', 'Gaming', false], ['cinema', 'Cinema', false], ['media', 'Media', false], ['hobbies', 'Hobbies', false]]],
  ['travel', 'Travel', false, [['travel-transport', 'Transportation', false], ['accommodation', 'Accommodation', false], ['visas', 'Visas', false]]],
  ['household', 'Household', null, [['cleaning', 'Cleaning', true], ['appliances', 'Appliances', false], ['household-items', 'Household purchases', false]]],
  ['family', 'Family support', null, [['family-contrib', 'Contributions', null]]],
  ['personal-obligations', 'Personal obligations', null, [['social', 'Social commitments', false], ['gifts', 'Gifts & seasonal', false]]],
  ['business', 'Business', null, [['biz-equipment', 'Equipment', null], ['biz-services', 'Professional services', null]]],
  ['taxes', 'Taxes', true, [['tax-personal', 'Personal tax', true], ['tax-business', 'Business tax', true], ['tax-vat', 'VAT', true], ['tax-social', 'Social security', true], ['tax-accountant', 'Accountant fees', true]]],
  ['financial-costs', 'Financial costs', true, [['interest', 'Interest', true], ['bank-fees', 'Bank fees', true], ['financing-charges', 'Financing charges', true], ['fx-fees', 'Exchange fees', true]]],
  ['subscriptions', 'Subscriptions', false, [['streaming', 'Streaming', false], ['sub-software', 'Software', false], ['memberships', 'Memberships', false]]],
  ['charity', 'Charitable spending', false, [['donations', 'Donations', false]]],
  ['unexpected', 'Unexpected expenses', true, [['emergencies', 'Emergencies', true]]],
  ['misc', 'Miscellaneous', false, [['misc-other', 'Other', false], ['tobacco', 'Tobacco', false]]],
];

const INCOME_CATS: [string, string][] = [
  ['inc-salary', 'Salary'], ['inc-freelance', 'Freelance'], ['inc-consulting', 'Consulting'], ['inc-business', 'Business revenue'],
  ['inc-side', 'Side income'], ['inc-tutoring', 'Tutoring'], ['inc-commission', 'Commissions'], ['inc-bonus', 'Bonuses'],
  ['inc-interest', 'Interest'], ['inc-dividends', 'Dividends'], ['inc-rental', 'Rental income'], ['inc-pension', 'Pension'],
  ['inc-royalties', 'Royalties'], ['inc-refunds', 'Refunds'], ['inc-support', 'Financial support'], ['inc-other', 'Other income'],
];

export function defaultCategories(): Category[] {
  const out: Category[] = [];
  for (const [id, name, ess, subs] of EXPENSE_TREE) {
    out.push({ id, name, parentId: null, kind: 'expense', essential: ess, system: true });
    for (const [sid, sname, sess] of subs) out.push({ id: sid, name: sname, parentId: id, kind: 'expense', essential: sess, system: true });
  }
  for (const [id, name] of INCOME_CATS) out.push({ id, name, parentId: null, kind: 'income', essential: null, system: true });
  return out;
}

export function defaultSettings(): Settings {
  return {
    productName: 'Onyx',
    primaryCurrency: 'TRY',
    currencies: ['TRY', 'USD', 'EUR', 'GBP'],
    timeZone: 'Europe/Istanbul',
    country: 'Türkiye',
    dateFormat: 'long',
    numberLocale: 'tr',
    defaultAccountId: null,
    defaultCategoryId: null,
    forecastHorizon: 12,
    reserve: { method: 'fixed', fixedAmount: toMinor(30000), months: 3 },
    thresholds: { burden: [0.15, 0.35, 0.6], repayment: [0.05, 0.1, 0.2], dti: [0.2, 0.35, 0.5] },
    stress: { smallShock: toMinor(10000), largeShock: toMinor(25000), livingIncrease: toMinor(5000), salaryCutPct: 10 },
    tone: 'direct',
    humour: true,
    notifications: {
      billDaysBefore: 5,
      lowCash: toMinor(10000),
      backupReminderDays: 30,
      enabled: { bills: true, overdue: true, salary: true, subscriptions: true, loans: true, lowCash: true, reserve: true, budget: true, goals: true, backup: true },
    },
    appearance: { theme: 'dark', glass: 'full' },
    attribution: false,
    referenceDateOverride: null,
    fx: { rates: { TRY: 1 }, rateDate: '2026-01-01', source: 'Manual', monthOverrides: {}, annualDriftPct: {} },
    assumptions: { salaryGrowthPct: 0, secondaryGrowthPct: 0, inflationPct: 0, categoryInflation: {}, enabled: false },
    dailyTiming: 'monthEnd',
    lastUsed: {},
    sessionDays: 30,
    dashboard: { showNetWorth: true, showInvestments: true },
  };
}

export function defaultScenarios(): Scenario[] {
  const t = nowIso();
  return [
    { id: 'sc-baseline', name: 'Baseline', description: 'Current expected circumstances. No adjustments.', builtIn: 'baseline', events: [], createdAt: t, updatedAt: t },
    {
      id: 'sc-conservative',
      name: 'Conservative',
      description: 'Lower income, higher spending and one unexpected bill. Edit freely.',
      builtIn: 'conservative',
      createdAt: t,
      updatedAt: t,
      events: [
        { id: 'ce1', type: 'income_change_pct', label: 'Employment income −10%', start: '', end: null, amount: null, pct: -10, days: null, count: null, targetId: 'employment', enabled: true },
        { id: 'ce2', type: 'expense_change', label: 'Living costs +₺5,000/month', start: '', end: null, amount: toMinor(5000), pct: null, days: null, count: null, targetId: null, essential: true, enabled: true },
        { id: 'ce3', type: 'one_off_expense', label: 'Unexpected ₺10,000 bill', start: '', end: null, amount: toMinor(10000), pct: null, days: null, count: null, targetId: null, essential: true, enabled: true },
      ],
    },
    {
      id: 'sc-optimistic',
      name: 'Optimistic',
      description: 'Starts empty on purpose: optimistic income is never invented. Add the upside you consider realistic.',
      builtIn: 'optimistic',
      createdAt: t,
      updatedAt: t,
      events: [],
    },
  ];
}

export function emptyState(dataset: 'private' | 'demo'): FinanceState {
  const t = nowIso();
  return {
    schemaVersion: SCHEMA_VERSION,
    dataset,
    meta: { createdAt: t, seededAt: null, lastBackupAt: null, lastOpenedMonth: null },
    settings: defaultSettings(),
    accounts: [],
    transactions: [],
    categories: defaultCategories(),
    incomeSources: [],
    recurring: [],
    planned: [],
    loans: [],
    statements: [],
    obligationStates: {},
    funds: [],
    goals: [],
    assets: [],
    budgets: [],
    scenarios: defaultScenarios(),
    simulations: [],
    monthCloses: [],
    forecastSnapshots: [],
    netWorthSnapshots: [],
    healthHistory: [],
    rates: [],
    openQuestions: [],
    dismissedNotifications: {},
    audit: [],
  };
}

/** Fill any fields missing from older/partial data without touching existing values. */
export function migrate(raw: Partial<FinanceState> & Record<string, unknown>): FinanceState {
  const base = emptyState((raw.dataset as 'private' | 'demo') ?? 'private');
  const s = { ...base, ...raw } as FinanceState;
  s.settings = deepFill(base.settings, raw.settings ?? {}) as Settings;
  s.meta = { ...base.meta, ...(raw.meta ?? {}) };
  // Add any new system categories that do not yet exist (never removes custom ones).
  const have = new Set(s.categories.map((c) => c.id));
  for (const c of base.categories) if (!have.has(c.id)) s.categories.push(c);
  if (!s.scenarios?.length) s.scenarios = base.scenarios;
  for (const k of ['accounts', 'transactions', 'incomeSources', 'recurring', 'planned', 'loans', 'statements', 'funds', 'goals', 'assets', 'budgets', 'simulations', 'monthCloses', 'forecastSnapshots', 'netWorthSnapshots', 'healthHistory', 'rates', 'openQuestions', 'audit'] as const) {
    if (!Array.isArray(s[k])) (s as any)[k] = [];
  }
  if (!s.obligationStates) s.obligationStates = {};
  if (!s.dismissedNotifications) s.dismissedNotifications = {};
  s.schemaVersion = SCHEMA_VERSION;
  return s;
}

// Keys whose values are open-ended maps: never merged with defaults (would invent entries).
const RECORD_KEYS = new Set(['rates', 'monthOverrides', 'annualDriftPct', 'categoryInflation', 'lastUsed']);
function deepFill(def: any, val: any, key = ''): any {
  if (RECORD_KEYS.has(key) && val && typeof val === 'object') return val;
  if (Array.isArray(def)) return Array.isArray(val) ? val : def;
  if (def && typeof def === 'object') {
    const out: any = { ...val };
    for (const k of Object.keys(def)) out[k] = k in (val ?? {}) ? deepFill(def[k], val[k], k) : def[k];
    return out;
  }
  return val === undefined ? def : val;
}
