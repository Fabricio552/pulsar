/**
 * Local-first reactive store backed by IndexedDB + localStorage fallback.
 */

import { convertAmount, DEFAULT_EXCHANGE_RATES, getTodayISO } from './currencies.js';
import { createDemoState, createEmptyState } from './seedData.js';
import { normalizeCustomCategory, setCustomCategories } from './categories.js';
import {
  computeFirstBillingMonth,
  getPurchaseBillingMonths,
} from '../engine/creditCardEngine.js';

const DB_NAME = 'PulsoFinancieroDB';
const DB_VERSION = 1;
const STORE_NAME = 'appState';
const STATE_KEY = 'main';
const LS_STATE_KEY = 'pulsar_state_v1';
const LS_STATE_LEGACY_KEY = 'pulso_state_v1';

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const timer = setTimeout(() => reject(new Error('IndexedDB timeout')), 400);
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      resolve(req.result);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error || new Error('IndexedDB open error'));
    };
    req.onblocked = () => {
      clearTimeout(timer);
      reject(new Error('IndexedDB blocked'));
    };
  });
}

async function readFromIDB() {
  try {
    const db = await openDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeToIDB(state) {
  try {
    const db = await openDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // localStorage mirror remains active
  }
}

function normalizeDebt(d, defaultCurrency = 'USD') {
  const balance = Math.max(0, Number(d?.balance) || 0);
  const rawOriginal = Number(d?.originalBalance);
  const originalBalance = Number.isFinite(rawOriginal) && rawOriginal > 0 ? Math.max(balance, rawOriginal) : balance;
  const rawDue = d?.dueDay === '' || d?.dueDay === null || d?.dueDay === undefined ? null : Math.round(Number(d.dueDay));
  const dueDay = Number.isInteger(rawDue) && rawDue >= 1 && rawDue <= 31 ? rawDue : null;
  const rawTotalInst =
    d?.totalInstallments === '' || d?.totalInstallments === null || d?.totalInstallments === undefined
      ? null
      : Math.round(Number(d.totalInstallments));
  const totalInstallments = Number.isInteger(rawTotalInst) && rawTotalInst >= 1 ? rawTotalInst : null;
  const rawPaidInst = Math.max(0, Math.round(Number(d?.paidInstallments) || 0));
  const paidInstallments = totalInstallments ? Math.min(totalInstallments, rawPaidInst) : 0;

  return {
    id: d?.id || generateId('debt'),
    name: String(d?.name || 'Deuda').trim(),
    balance,
    originalBalance,
    apr: Math.max(0, Number(d?.apr) || 0),
    minimumPayment: Math.max(0, Number(d?.minimumPayment) || 0),
    currency: d?.currency || defaultCurrency,
    dueDay,
    totalInstallments,
    paidInstallments,
    paymentHistory: Array.isArray(d?.paymentHistory) ? d.paymentHistory.slice(0, 50) : [],
  };
}

function normalizeCoolingItem(item, defaultCurrency = 'USD') {
  const validStatuses = ['waiting', 'redirected', 'bought', 'discarded'];
  const rawCreated = item?.createdAt && !Number.isNaN(Date.parse(item.createdAt))
    ? new Date(item.createdAt).toISOString()
    : new Date().toISOString();
  const createdMs = Date.parse(rawCreated);
  const rawUnlock = item?.unlockAt && !Number.isNaN(Date.parse(item.unlockAt))
    ? new Date(item.unlockAt).toISOString()
    : new Date(createdMs + 48 * 3600000).toISOString();
  const rawInst = Math.round(Number(item?.installments) || 1);
  const installments = Number.isInteger(rawInst) ? Math.min(60, Math.max(1, rawInst)) : 1;
  const status = validStatuses.includes(item?.status) ? item.status : 'waiting';
  const rawResolved = item?.resolvedAt && !Number.isNaN(Date.parse(item.resolvedAt))
    ? new Date(item.resolvedAt).toISOString()
    : null;

  return {
    id: item?.id || generateId('cool'),
    description: String(item?.description || 'Compra en pausa').trim(),
    amount: Math.max(0, Number(item?.amount) || 0),
    currency: item?.currency || defaultCurrency,
    installments,
    note: String(item?.note || '').trim(),
    createdAt: rawCreated,
    unlockAt: rawUnlock,
    status,
    resolvedAt: rawResolved,
    redirectTargetType: item?.redirectTargetType === 'debt' || item?.redirectTargetType === 'goal'
      ? item.redirectTargetType
      : null,
    redirectTargetName: String(item?.redirectTargetName || '').trim(),
    savedDaysEstimate: Math.max(0, Math.round(Number(item?.savedDaysEstimate) || 0)),
    savedInterestEstimate: Math.max(0, Number(item?.savedInterestEstimate) || 0),
  };
}

function normalizeWeeklyCheckIn(item) {
  const validWeekKey = typeof item?.weekKey === 'string' && /^\d{4}-W\d{2}$/.test(item.weekKey)
    ? item.weekKey
    : '';
  return {
    id: item?.id || generateId('wchk'),
    weekKey: validWeekKey,
    date: typeof item?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : getTodayISO(),
    reviewedCategories: Boolean(item?.reviewedCategories),
    reviewedDueDates: Boolean(item?.reviewedDueDates),
    reviewedCooling: Boolean(item?.reviewedCooling),
    actionFocus: String(item?.actionFocus || '').trim(),
    savedMood: String(item?.savedMood || 'control').trim(),
  };
}

function normalizeChallenge(c) {
  return {
    ...c,
    active: Boolean(c?.active),
    completedDates: Array.isArray(c?.completedDates) ? c.completedDates : [],
    transferredAmountPrimary: Math.max(0, Number(c?.transferredAmountPrimary) || 0),
  };
}

function normalizeCategoryBudgets(raw, defaultCurrency = 'USD') {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const [catId, cfg] of Object.entries(raw)) {
    const limit = Number(cfg?.limit);
    if (!catId || !Number.isFinite(limit) || limit <= 0) continue;
    out[catId] = {
      limit,
      currency: cfg?.currency || defaultCurrency,
    };
  }
  return out;
}

function normalizeRecurringTemplate(tpl, defaultCurrency = 'USD') {
  const validTypes = ['expense', 'income', 'saving'];
  const type = validTypes.includes(tpl?.type) ? tpl.type : 'expense';
  let bucket = tpl?.bucket;
  if (type === 'income') bucket = 'income';
  else if (type === 'saving') bucket = 'saving';
  else bucket = bucket === 'need' ? 'need' : 'want';

  const rawDay = Math.round(Number(tpl?.dayOfMonth));
  const dayOfMonth = Number.isInteger(rawDay) && rawDay >= 1 && rawDay <= 31 ? rawDay : 1;
  const appliedMonths = Array.isArray(tpl?.appliedMonths)
    ? Array.from(new Set(tpl.appliedMonths.filter((m) => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m))))
    : [];

  return {
    id: tpl?.id || generateId('tpl'),
    description: String(tpl?.description || 'Movimiento recurrente').trim().slice(0, 100),
    type,
    amount: Math.max(0, Math.abs(Number(tpl?.amount) || 0)),
    currency: tpl?.currency || defaultCurrency,
    categoryId: tpl?.categoryId || (type === 'income' ? 'salario' : type === 'saving' ? 'ahorro_metas' : 'otros_gastos'),
    bucket,
    dayOfMonth,
    active: tpl?.active !== false,
    note: String(tpl?.note || '').trim().slice(0, 140),
    appliedMonths,
  };
}

function normalizeCreditCard(c, defaultCurrency = 'USD') {
  const rawClose = Math.round(Number(c?.closingDay));
  const closingDay = Number.isInteger(rawClose) && rawClose >= 1 && rawClose <= 31 ? rawClose : 20;
  const rawDue = Math.round(Number(c?.dueDay));
  const dueDay = Number.isInteger(rawDue) && rawDue >= 1 && rawDue <= 31 ? rawDue : 5;
  const rawColor = String(c?.color || '').trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toUpperCase() : '#0284C7';
  return {
    id: c?.id || generateId('card'),
    name: String(c?.name || 'Tarjeta de crédito').trim().slice(0, 50),
    creditLimit: Math.max(0, Number(c?.creditLimit) || 0),
    currency: c?.currency || defaultCurrency,
    closingDay,
    dueDay,
    color,
    note: String(c?.note || '').trim().slice(0, 120),
  };
}

function normalizeCardPurchase(p, defaultCurrency = 'USD') {
  const installments = Math.min(60, Math.max(1, Math.round(Number(p?.installments) || 1)));
  const date = typeof p?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : getTodayISO();
  const firstBillingMonth =
    typeof p?.firstBillingMonth === 'string' && /^\d{4}-\d{2}$/.test(p.firstBillingMonth)
      ? p.firstBillingMonth
      : computeFirstBillingMonth(date, 20);
  const billingMonths = getPurchaseBillingMonths({ firstBillingMonth, installments });
  let paidMonths = Array.isArray(p?.paidMonths)
    ? Array.from(new Set(p.paidMonths.filter((m) => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m))))
    : [];
  const legacyPaid = Math.max(0, Math.round(Number(p?.paidInstallments) || 0));
  if (!paidMonths.length && legacyPaid > 0) {
    paidMonths = billingMonths.slice(0, Math.min(installments, legacyPaid));
  }
  const bucket = p?.bucket === 'need' ? 'need' : 'want';
  return {
    id: p?.id || generateId('cp'),
    cardId: String(p?.cardId || '').trim(),
    description: String(p?.description || 'Compra con tarjeta').trim().slice(0, 100),
    totalAmount: Math.max(0, Math.abs(Number(p?.totalAmount) || 0)),
    currency: p?.currency || defaultCurrency,
    categoryId: p?.categoryId || 'compras',
    bucket,
    date,
    installments,
    firstBillingMonth,
    paidMonths,
    note: String(p?.note || '').trim().slice(0, 140),
  };
}

function buildClampedDate(monthKey, dayOfMonth) {
  const [y, m] = String(monthKey || getTodayISO().slice(0, 7)).split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const clamped = Math.min(Math.max(1, Math.round(Number(dayOfMonth) || 1)), maxDay);
  return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

function normalizeState(raw) {
  const base = createEmptyState(raw?.settings?.primaryCurrency || 'USD');
  const validFocus = ['auto', 'debt', 'general'];
  const rawFocus = raw?.settings?.dashboardFocus;
  const rawPayday = Math.round(Number(raw?.settings?.paydayDay));
  const paydayDay = Number.isInteger(rawPayday) && rawPayday >= 1 && rawPayday <= 31 ? rawPayday : 1;
  const rawLastBackup = raw?.settings?.lastBackupAt;
  const lastBackupAt =
    typeof rawLastBackup === 'string' && !Number.isNaN(Date.parse(rawLastBackup))
      ? new Date(rawLastBackup).toISOString()
      : null;
  const rawReminderDays = raw?.settings?.backupReminderDays;
  const parsedReminderDays =
    rawReminderDays === undefined || rawReminderDays === null || rawReminderDays === ''
      ? 14
      : Math.round(Number(rawReminderDays));
  const backupReminderDays =
    Number.isInteger(parsedReminderDays) && parsedReminderDays >= 0 && parsedReminderDays <= 180
      ? parsedReminderDays
      : 14;

  const mergedSettings = {
    ...base.settings,
    ...(raw?.settings || {}),
    dashboardFocus: validFocus.includes(rawFocus) ? rawFocus : 'auto',
    paydayDay,
    lastBackupAt,
    backupReminderDays,
    exchangeRates: {
      ...DEFAULT_EXCHANGE_RATES,
      ...(raw?.settings?.exchangeRates || {}),
    },
  };
  const primary = mergedSettings.primaryCurrency || 'USD';
  const customCategories = Array.isArray(raw?.customCategories)
    ? raw.customCategories.map(normalizeCustomCategory)
    : [];

  return {
    ...base,
    ...raw,
    settings: mergedSettings,
    customCategories,
    categoryBudgets: normalizeCategoryBudgets(raw?.categoryBudgets, primary),
    recurringTemplates: Array.isArray(raw?.recurringTemplates)
      ? raw.recurringTemplates.map((t) => normalizeRecurringTemplate(t, primary)).filter((t) => t.amount > 0)
      : [],
    transactions: Array.isArray(raw?.transactions) ? raw.transactions : [],
    goals: Array.isArray(raw?.goals) ? raw.goals : base.goals,
    debts: Array.isArray(raw?.debts) ? raw.debts.map((d) => normalizeDebt(d, primary)) : [],
    challenges: (Array.isArray(raw?.challenges) && raw.challenges.length ? raw.challenges : base.challenges).map(normalizeChallenge),
    pulseCheckIns: Array.isArray(raw?.pulseCheckIns) ? raw.pulseCheckIns : [],
    coolingItems: Array.isArray(raw?.coolingItems) ? raw.coolingItems.map((c) => normalizeCoolingItem(c, primary)) : [],
    weeklyCheckIns: Array.isArray(raw?.weeklyCheckIns) ? raw.weeklyCheckIns.map(normalizeWeeklyCheckIn).filter((w) => w.weekKey) : [],
    subscriptionFlags: raw?.subscriptionFlags && typeof raw.subscriptionFlags === 'object' ? raw.subscriptionFlags : {},
    debtExtraMonthly: Number.isFinite(Number(raw?.debtExtraMonthly)) ? Number(raw.debtExtraMonthly) : 50,
    creditCards: Array.isArray(raw?.creditCards)
      ? raw.creditCards.map((c) => normalizeCreditCard(c, primary)).filter((c) => c.creditLimit >= 0)
      : [],
    cardPurchases: Array.isArray(raw?.cardPurchases)
      ? raw.cardPurchases.map((p) => normalizeCardPurchase(p, primary)).filter((p) => p.cardId && p.totalAmount > 0)
      : [],
  };
}

class Store {
  constructor() {
    this._state = null;
    this._listeners = new Set();
  }

  async init() {
    let loaded = await readFromIDB();
    if (!loaded) {
      try {
        const lsRaw = localStorage.getItem(LS_STATE_KEY) || localStorage.getItem(LS_STATE_LEGACY_KEY);
        if (lsRaw) loaded = JSON.parse(lsRaw);
      } catch {
        loaded = null;
      }
    }

    if (loaded && typeof loaded === 'object') {
      this._state = normalizeState(loaded);
    } else {
      this._state = createDemoState();
      await this._persist();
    }
    setCustomCategories(this._state.customCategories);
    this._notify();
    return this._state;
  }

  getState() {
    if (!this._state) {
      this._state = createDemoState();
      setCustomCategories(this._state.customCategories);
    }
    return this._state;
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _notify() {
    for (const listener of this._listeners) {
      try {
        listener(this._state);
      } catch (err) {
        console.error('Store subscriber error:', err);
      }
    }
  }

  async _persist() {
    try {
      localStorage.setItem(LS_STATE_KEY, JSON.stringify(this._state));
    } catch {
      // ignore storage quota errors gracefully
    }
    await writeToIDB(this._state);
  }

  setState(updater) {
    const current = this.getState();
    const next = typeof updater === 'function' ? updater(current) : updater;
    this._state = normalizeState(next);
    setCustomCategories(this._state.customCategories);
    this._notify();
    void this._persist();
  }

  // --- Transactions ---
  addTransaction(tx) {
    const item = {
      id: generateId('tx'),
      date: tx.date || getTodayISO(),
      type: tx.type || 'expense',
      amount: Math.abs(Number(tx.amount) || 0),
      currency: tx.currency || this.getState().settings.primaryCurrency,
      categoryId: tx.categoryId || 'otros_gastos',
      bucket: tx.bucket || 'want',
      description: String(tx.description || '').trim(),
      isRecurring: Boolean(tx.isRecurring),
      note: String(tx.note || '').trim(),
    };
    this.setState((prev) => ({
      ...prev,
      transactions: [item, ...prev.transactions],
    }));
    return item;
  }

  updateTransaction(id, patch) {
    this.setState((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) =>
        t.id === id
          ? {
              ...t,
              ...patch,
              amount: patch.amount !== undefined ? Math.abs(Number(patch.amount) || 0) : t.amount,
            }
          : t
      ),
    }));
  }

  deleteTransaction(id) {
    this.setState((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));
  }

  importTransactions(items) {
    if (!Array.isArray(items) || items.length === 0) return 0;
    const prepared = items.map((tx) => ({
      id: generateId('tx'),
      date: tx.date || getTodayISO(),
      type: tx.type || 'expense',
      amount: Math.abs(Number(tx.amount) || 0),
      currency: tx.currency || this.getState().settings.primaryCurrency,
      categoryId: tx.categoryId || 'otros_gastos',
      bucket: tx.bucket || 'want',
      description: String(tx.description || '').trim(),
      isRecurring: Boolean(tx.isRecurring),
      note: String(tx.note || '').trim(),
    }));

    this.setState((prev) => ({
      ...prev,
      transactions: [...prepared, ...prev.transactions],
    }));
    return prepared.length;
  }

  // --- Goals ---
  addGoal(goal) {
    const item = {
      id: generateId('goal'),
      name: String(goal.name || 'Nueva meta').trim(),
      targetAmount: Math.max(1, Number(goal.targetAmount) || 0),
      currentAmount: Math.max(0, Number(goal.currentAmount) || 0),
      currency: goal.currency || this.getState().settings.primaryCurrency,
      targetDate: goal.targetDate || '',
      isEmergencyFund: Boolean(goal.isEmergencyFund),
    };
    this.setState((prev) => ({
      ...prev,
      goals: [...prev.goals, item],
    }));
    return item;
  }

  updateGoal(id, patch) {
    this.setState((prev) => ({
      ...prev,
      goals: prev.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)),
    }));
  }

  contributeToGoal(id, amount, recordTransaction = true) {
    const num = Math.max(0, Number(amount) || 0);
    if (num <= 0) return;
    const goal = this.getState().goals.find((g) => g.id === id);
    if (!goal) return;

    this.setState((prev) => {
      const nextGoals = prev.goals.map((g) =>
        g.id === id ? { ...g, currentAmount: Number(g.currentAmount || 0) + num } : g
      );
      const nextTransactions = recordTransaction
        ? [
            {
              id: generateId('tx'),
              date: getTodayISO(),
              type: 'saving',
              amount: num,
              currency: goal.currency || prev.settings.primaryCurrency,
              categoryId: goal.isEmergencyFund ? 'fondo_emergencia' : 'ahorro_metas',
              bucket: 'saving',
              description: `Aporte: ${goal.name}`,
              isRecurring: false,
              note: 'Aporte directo a meta',
            },
            ...prev.transactions,
          ]
        : prev.transactions;
      return {
        ...prev,
        goals: nextGoals,
        transactions: nextTransactions,
      };
    });
  }

  deleteGoal(id) {
    this.setState((prev) => ({
      ...prev,
      goals: prev.goals.filter((g) => g.id !== id),
    }));
  }

  // --- Debts ---
  addDebt(debt) {
    const primary = this.getState().settings.primaryCurrency;
    const item = normalizeDebt(
      {
        ...debt,
        id: generateId('debt'),
        paymentHistory: [],
      },
      primary
    );
    this.setState((prev) => ({
      ...prev,
      debts: [...prev.debts, item],
    }));
    return item;
  }

  updateDebt(id, patch) {
    this.setState((prev) => {
      const primary = prev.settings.primaryCurrency;
      return {
        ...prev,
        debts: prev.debts.map((d) => {
          if (d.id !== id) return d;
          const nextBalance = patch.balance !== undefined ? Math.max(0, Number(patch.balance) || 0) : d.balance;
          const nextOriginal =
            patch.originalBalance !== undefined
              ? Math.max(nextBalance, Number(patch.originalBalance) || 0)
              : Math.max(d.originalBalance ?? d.balance, nextBalance);
          return normalizeDebt(
            {
              ...d,
              ...patch,
              balance: nextBalance,
              originalBalance: nextOriginal,
            },
            primary
          );
        }),
      };
    });
  }

  recordDebtPayment(id, amount, options = {}) {
    const num = Math.max(0, Number(amount) || 0);
    if (num <= 0) return null;
    const state = this.getState();
    const debt = state.debts.find((d) => d.id === id);
    if (!debt) return null;

    const recordTransaction = options.recordTransaction !== false;
    const date = options.date || getTodayISO();
    const note = String(options.note || '').trim();
    const applied = Math.min(debt.balance, num);
    const nextBalance = Math.max(0, Number((debt.balance - applied).toFixed(2)));
    const paidOffNow = debt.balance > 0 && nextBalance <= 0.005;
    const finalBalance = paidOffNow ? 0 : nextBalance;

    const nextPaidInstallments =
      debt.totalInstallments && debt.totalInstallments > 0
        ? paidOffNow
          ? debt.totalInstallments
          : Math.min(debt.totalInstallments, (debt.paidInstallments || 0) + 1)
        : 0;

    const paymentEntry = {
      id: generateId('dpay'),
      date,
      amount: num,
      applied,
      note,
    };

    this.setState((prev) => {
      const nextDebts = prev.debts.map((d) => {
        if (d.id !== id) return d;
        return {
          ...d,
          balance: finalBalance,
          originalBalance: Math.max(d.originalBalance ?? d.balance, d.balance),
          paidInstallments: nextPaidInstallments,
          paymentHistory: [paymentEntry, ...(Array.isArray(d.paymentHistory) ? d.paymentHistory : [])].slice(0, 50),
        };
      });

      const nextTransactions = recordTransaction
        ? [
            {
              id: generateId('tx'),
              date,
              type: 'expense',
              amount: num,
              currency: debt.currency || prev.settings.primaryCurrency,
              categoryId: 'deuda',
              bucket: 'need',
              description: `Pago deuda: ${debt.name}`,
              isRecurring: false,
              note: note || 'Pago registrado desde Plan de Deudas',
            },
            ...prev.transactions,
          ]
        : prev.transactions;

      return {
        ...prev,
        debts: nextDebts,
        transactions: nextTransactions,
      };
    });

    return {
      debtName: debt.name,
      previousBalance: debt.balance,
      nextBalance: finalBalance,
      paidOffNow,
    };
  }

  deleteDebt(id) {
    this.setState((prev) => ({
      ...prev,
      debts: prev.debts.filter((d) => d.id !== id),
    }));
  }

  setDebtExtraMonthly(amount) {
    const val = Math.max(0, Number(amount) || 0);
    this.setState((prev) => ({
      ...prev,
      debtExtraMonthly: val,
    }));
  }

  // --- Habits, Challenges & Pulse ---
  toggleChallenge(id) {
    this.setState((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => (c.id === id ? { ...c, active: !c.active } : c)),
    }));
  }

  logChallengeDay(id, dateISO = getTodayISO()) {
    this.setState((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => {
        if (c.id !== id) return c;
        const dates = Array.isArray(c.completedDates) ? c.completedDates : [];
        const exists = dates.includes(dateISO);
        const nextDates = exists ? dates.filter((d) => d !== dateISO) : [...dates, dateISO].sort();
        return {
          ...c,
          active: true,
          completedDates: nextDates,
        };
      }),
    }));
  }

  addPulseCheckIn(mood, note, dateISO = getTodayISO()) {
    const entry = {
      id: generateId('pulse'),
      date: dateISO || getTodayISO(),
      mood,
      note: String(note || '').trim(),
    };
    this.setState((prev) => ({
      ...prev,
      pulseCheckIns: [entry, ...prev.pulseCheckIns].slice(0, 90),
    }));
  }

  // --- Phase 2: 48h Cooling-off Queue ---
  addCoolingItem({ description, amount, currency, installments = 1, note = '', hours = 48 } = {}) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    const safeHours = Math.max(1, Number(hours) || 48);
    const nowMs = Date.now();
    const item = normalizeCoolingItem(
      {
        id: generateId('cool'),
        description,
        amount,
        currency: currency || primary,
        installments,
        note,
        createdAt: new Date(nowMs).toISOString(),
        unlockAt: new Date(nowMs + safeHours * 3600000).toISOString(),
        status: 'waiting',
        resolvedAt: null,
      },
      primary
    );
    this.setState((prev) => ({
      ...prev,
      coolingItems: [item, ...(prev.coolingItems || [])],
    }));
    return item;
  }

  resolveCoolingItem(id, action, options = {}) {
    const state = this.getState();
    const item = (state.coolingItems || []).find((c) => c.id === id);
    if (!item) return { ok: false, reason: 'not_found' };

    const primary = state.settings.primaryCurrency || 'USD';
    const rates = state.settings.exchangeRates || {};
    const date = options.date || getTodayISO();
    const nowISO = new Date().toISOString();
    const recordTransaction = options.recordTransaction !== false;

    const markChallengeDay = (challenges, challengeId, dayISO) =>
      challenges.map((c) => {
        if (c.id !== challengeId) return c;
        const dates = Array.isArray(c.completedDates) ? c.completedDates : [];
        if (dates.includes(dayISO)) return { ...c, active: true };
        return { ...c, active: true, completedDates: [...dates, dayISO].sort() };
      });

    if (action === 'redirect_debt') {
      const activeDebts = (state.debts || []).filter((d) => Number(d.balance) > 0);
      const targetDebt =
        (options.debtId ? activeDebts.find((d) => d.id === options.debtId) : null) ||
        [...activeDebts].sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0))[0];
      if (!targetDebt) return { ok: false, reason: 'no_active_debt' };

      const payAmount = convertAmount(item.amount, item.currency || primary, targetDebt.currency || primary, rates);
      const applied = Math.min(targetDebt.balance, payAmount);
      const nextBalance = Math.max(0, Number((targetDebt.balance - applied).toFixed(2)));
      const paidOffNow = targetDebt.balance > 0 && nextBalance <= 0.005;
      const finalBalance = paidOffNow ? 0 : nextBalance;
      const nextPaidInstallments =
        targetDebt.totalInstallments && targetDebt.totalInstallments > 0
          ? paidOffNow
            ? targetDebt.totalInstallments
            : Math.min(targetDebt.totalInstallments, (targetDebt.paidInstallments || 0) + 1)
          : 0;

      const paymentEntry = {
        id: generateId('dpay'),
        date,
        amount: payAmount,
        applied,
        note: `Desde Pausa 48h: ${item.description}`,
      };

      const savedDaysEstimate = Math.max(0, Math.round(Number(options.savedDaysEstimate) || 0));
      const savedInterestEstimate = Math.max(0, Number(options.savedInterestEstimate) || 0);

      this.setState((prev) => ({
        ...prev,
        debts: prev.debts.map((d) =>
          d.id !== targetDebt.id
            ? d
            : {
                ...d,
                balance: finalBalance,
                originalBalance: Math.max(d.originalBalance ?? d.balance, d.balance),
                paidInstallments: nextPaidInstallments,
                paymentHistory: [paymentEntry, ...(Array.isArray(d.paymentHistory) ? d.paymentHistory : [])].slice(0, 50),
              }
        ),
        transactions: recordTransaction
          ? [
              {
                id: generateId('tx'),
                date,
                type: 'expense',
                amount: payAmount,
                currency: targetDebt.currency || primary,
                categoryId: 'deuda',
                bucket: 'need',
                description: `Pago deuda (Pausa 48h): ${targetDebt.name}`,
                isRecurring: false,
                note: `Compra evitada: ${item.description}`,
              },
              ...prev.transactions,
            ]
          : prev.transactions,
        coolingItems: (prev.coolingItems || []).map((c) =>
          c.id !== id
            ? c
            : {
                ...c,
                status: 'redirected',
                resolvedAt: nowISO,
                redirectTargetType: 'debt',
                redirectTargetName: targetDebt.name,
                savedDaysEstimate,
                savedInterestEstimate,
              }
        ),
        challenges: markChallengeDay(prev.challenges || [], 'ch_48h_rule', date),
      }));

      return { ok: true, action, targetName: targetDebt.name, paidOffNow };
    }

    if (action === 'redirect_goal') {
      const goals = state.goals || [];
      const targetGoal =
        (options.goalId ? goals.find((g) => g.id === options.goalId) : null) ||
        goals.find((g) => g.isEmergencyFund) ||
        goals[0];
      if (!targetGoal) return { ok: false, reason: 'no_goal' };

      const addAmount = convertAmount(item.amount, item.currency || primary, targetGoal.currency || primary, rates);

      this.setState((prev) => ({
        ...prev,
        goals: prev.goals.map((g) =>
          g.id !== targetGoal.id ? g : { ...g, currentAmount: Number(g.currentAmount || 0) + addAmount }
        ),
        transactions: recordTransaction
          ? [
              {
                id: generateId('tx'),
                date,
                type: 'saving',
                amount: addAmount,
                currency: targetGoal.currency || primary,
                categoryId: targetGoal.isEmergencyFund ? 'fondo_emergencia' : 'ahorro_metas',
                bucket: 'saving',
                description: `Aporte (Pausa 48h): ${targetGoal.name}`,
                isRecurring: false,
                note: `Compra evitada: ${item.description}`,
              },
              ...prev.transactions,
            ]
          : prev.transactions,
        coolingItems: (prev.coolingItems || []).map((c) =>
          c.id !== id
            ? c
            : {
                ...c,
                status: 'redirected',
                resolvedAt: nowISO,
                redirectTargetType: 'goal',
                redirectTargetName: targetGoal.name,
                savedDaysEstimate: 0,
                savedInterestEstimate: 0,
              }
        ),
        challenges: markChallengeDay(prev.challenges || [], 'ch_48h_rule', date),
      }));

      return { ok: true, action, targetName: targetGoal.name };
    }

    if (action === 'buy' || action === 'discard') {
      const nextStatus = action === 'buy' ? 'bought' : 'discarded';
      this.setState((prev) => ({
        ...prev,
        coolingItems: (prev.coolingItems || []).map((c) =>
          c.id !== id ? c : { ...c, status: nextStatus, resolvedAt: nowISO }
        ),
        challenges: action === 'discard' ? markChallengeDay(prev.challenges || [], 'ch_48h_rule', date) : prev.challenges,
      }));
      return { ok: true, action };
    }

    return { ok: false, reason: 'invalid_action' };
  }

  deleteCoolingItem(id) {
    this.setState((prev) => ({
      ...prev,
      coolingItems: (prev.coolingItems || []).filter((c) => c.id !== id),
    }));
  }

  // --- Phase 2: Weekly Check-in ---
  saveWeeklyCheckIn({ weekKey, reviewedCategories, reviewedDueDates, reviewedCooling, actionFocus, savedMood } = {}) {
    const today = getTodayISO();
    const entry = normalizeWeeklyCheckIn({
      id: generateId('wchk'),
      weekKey,
      date: today,
      reviewedCategories,
      reviewedDueDates,
      reviewedCooling,
      actionFocus,
      savedMood,
    });
    if (!entry.weekKey) return null;

    this.setState((prev) => {
      const existing = (prev.weeklyCheckIns || []).filter((w) => w.weekKey !== entry.weekKey);
      const nextChallenges = (prev.challenges || []).map((c) => {
        if (c.id !== 'ch_weekly_10m') return c;
        const dates = Array.isArray(c.completedDates) ? c.completedDates : [];
        if (dates.includes(today)) return { ...c, active: true };
        return { ...c, active: true, completedDates: [...dates, today].sort() };
      });
      return {
        ...prev,
        weeklyCheckIns: [entry, ...existing].slice(0, 26),
        challenges: nextChallenges,
      };
    });
    return entry;
  }

  // --- Phase 2: Transfer Challenge Savings ---
  transferChallengeSaving(challengeId, amountPrimary, targetType, targetId) {
    const amount = Math.max(0, Number(amountPrimary) || 0);
    if (amount <= 0) return { ok: false, reason: 'invalid_amount' };
    const state = this.getState();
    const challenge = (state.challenges || []).find((c) => c.id === challengeId);
    if (!challenge) return { ok: false, reason: 'challenge_not_found' };

    const primary = state.settings.primaryCurrency || 'USD';
    const rates = state.settings.exchangeRates || {};
    const date = getTodayISO();

    if (targetType === 'debt') {
      const activeDebts = (state.debts || []).filter((d) => Number(d.balance) > 0);
      const targetDebt =
        (targetId ? activeDebts.find((d) => d.id === targetId) : null) ||
        [...activeDebts].sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0))[0];
      if (!targetDebt) return { ok: false, reason: 'no_active_debt' };

      const payAmount = convertAmount(amount, primary, targetDebt.currency || primary, rates);
      const applied = Math.min(targetDebt.balance, payAmount);
      const nextBalance = Math.max(0, Number((targetDebt.balance - applied).toFixed(2)));
      const paidOffNow = targetDebt.balance > 0 && nextBalance <= 0.005;
      const finalBalance = paidOffNow ? 0 : nextBalance;
      const nextPaidInstallments =
        targetDebt.totalInstallments && targetDebt.totalInstallments > 0
          ? paidOffNow
            ? targetDebt.totalInstallments
            : Math.min(targetDebt.totalInstallments, (targetDebt.paidInstallments || 0) + 1)
          : 0;

      const paymentEntry = {
        id: generateId('dpay'),
        date,
        amount: payAmount,
        applied,
        note: `Desde reto: ${challenge.title}`,
      };

      this.setState((prev) => ({
        ...prev,
        debts: prev.debts.map((d) =>
          d.id !== targetDebt.id
            ? d
            : {
                ...d,
                balance: finalBalance,
                originalBalance: Math.max(d.originalBalance ?? d.balance, d.balance),
                paidInstallments: nextPaidInstallments,
                paymentHistory: [paymentEntry, ...(Array.isArray(d.paymentHistory) ? d.paymentHistory : [])].slice(0, 50),
              }
        ),
        transactions: [
          {
            id: generateId('tx'),
            date,
            type: 'expense',
            amount: payAmount,
            currency: targetDebt.currency || primary,
            categoryId: 'deuda',
            bucket: 'need',
            description: `Pago deuda (desde reto): ${targetDebt.name}`,
            isRecurring: false,
            note: `Reto: ${challenge.title}`,
          },
          ...prev.transactions,
        ],
        challenges: (prev.challenges || []).map((c) =>
          c.id !== challengeId
            ? c
            : { ...c, transferredAmountPrimary: Math.max(0, Number(c.transferredAmountPrimary) || 0) + amount }
        ),
      }));

      return { ok: true, targetName: targetDebt.name, amountPrimary: amount, paidOffNow };
    }

    const goals = state.goals || [];
    const targetGoal =
      (targetId ? goals.find((g) => g.id === targetId) : null) ||
      goals.find((g) => g.isEmergencyFund) ||
      goals[0];
    if (!targetGoal) return { ok: false, reason: 'no_goal' };

    const addAmount = convertAmount(amount, primary, targetGoal.currency || primary, rates);

    this.setState((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id !== targetGoal.id ? g : { ...g, currentAmount: Number(g.currentAmount || 0) + addAmount }
      ),
      transactions: [
        {
          id: generateId('tx'),
          date,
          type: 'saving',
          amount: addAmount,
          currency: targetGoal.currency || primary,
          categoryId: targetGoal.isEmergencyFund ? 'fondo_emergencia' : 'ahorro_metas',
          bucket: 'saving',
          description: `Aporte desde reto: ${targetGoal.name}`,
          isRecurring: false,
          note: `Reto: ${challenge.title}`,
        },
        ...prev.transactions,
      ],
      challenges: (prev.challenges || []).map((c) =>
        c.id !== challengeId
          ? c
          : { ...c, transferredAmountPrimary: Math.max(0, Number(c.transferredAmountPrimary) || 0) + amount }
      ),
    }));

    return { ok: true, targetName: targetGoal.name, amountPrimary: amount };
  }

  flagSubscription(merchantKey, status) {
    this.setState((prev) => ({
      ...prev,
      subscriptionFlags: {
        ...prev.subscriptionFlags,
        [merchantKey]: status,
      },
    }));
  }

  // --- Phase 3: Custom Categories ---
  addCustomCategory(data) {
    const item = normalizeCustomCategory({ ...data, id: data?.id || undefined });
    const existingIds = new Set((this.getState().customCategories || []).map((c) => c.id));
    let finalId = item.id;
    while (existingIds.has(finalId)) {
      finalId = `custom_${Math.random().toString(36).slice(2, 8)}`;
    }
    const created = { ...item, id: finalId };
    this.setState((prev) => ({
      ...prev,
      customCategories: [...(prev.customCategories || []), created],
    }));
    return created;
  }

  updateCustomCategory(id, patch) {
    this.setState((prev) => ({
      ...prev,
      customCategories: (prev.customCategories || []).map((c) =>
        c.id === id ? normalizeCustomCategory({ ...c, ...patch, id }) : c
      ),
    }));
  }

  deleteCustomCategory(id) {
    const fallbackFor = (type) =>
      type === 'income' ? 'otros_ingresos' : type === 'saving' ? 'ahorro_metas' : 'otros_gastos';
    const fallbackBucket = (type) =>
      type === 'income' ? 'income' : type === 'saving' ? 'saving' : 'want';

    this.setState((prev) => {
      const nextBudgets = { ...(prev.categoryBudgets || {}) };
      delete nextBudgets[id];
      return {
        ...prev,
        customCategories: (prev.customCategories || []).filter((c) => c.id !== id),
        categoryBudgets: nextBudgets,
        transactions: (prev.transactions || []).map((tx) =>
          tx.categoryId === id
            ? { ...tx, categoryId: fallbackFor(tx.type), bucket: tx.type === 'expense' ? tx.bucket || fallbackBucket(tx.type) : fallbackBucket(tx.type) }
            : tx
        ),
        recurringTemplates: (prev.recurringTemplates || []).map((tpl) =>
          tpl.categoryId === id
            ? { ...tpl, categoryId: fallbackFor(tpl.type), bucket: tpl.type === 'expense' ? tpl.bucket || fallbackBucket(tpl.type) : fallbackBucket(tpl.type) }
            : tpl
        ),
        cardPurchases: (prev.cardPurchases || []).map((p) =>
          p.categoryId === id ? { ...p, categoryId: 'otros_gastos' } : p
        ),
      };
    });
  }

  // --- Phase 3: Category Budgets ---
  setCategoryBudget(categoryId, limit, currency) {
    const cleanLimit = Number(limit);
    if (!categoryId || !Number.isFinite(cleanLimit) || cleanLimit <= 0) return;
    const primary = this.getState().settings.primaryCurrency || 'USD';
    this.setState((prev) => ({
      ...prev,
      categoryBudgets: {
        ...(prev.categoryBudgets || {}),
        [categoryId]: {
          limit: cleanLimit,
          currency: currency || primary,
        },
      },
    }));
  }

  deleteCategoryBudget(categoryId) {
    this.setState((prev) => {
      const next = { ...(prev.categoryBudgets || {}) };
      delete next[categoryId];
      return { ...prev, categoryBudgets: next };
    });
  }

  // --- Phase 3: Recurring Templates ---
  addRecurringTemplate(tpl) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    const item = normalizeRecurringTemplate({ ...tpl, id: generateId('tpl') }, primary);
    if (!item.description || item.amount <= 0) return null;
    this.setState((prev) => ({
      ...prev,
      recurringTemplates: [...(prev.recurringTemplates || []), item],
    }));
    return item;
  }

  updateRecurringTemplate(id, patch) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    this.setState((prev) => ({
      ...prev,
      recurringTemplates: (prev.recurringTemplates || []).map((t) =>
        t.id === id ? normalizeRecurringTemplate({ ...t, ...patch, id }, primary) : t
      ),
    }));
  }

  deleteRecurringTemplate(id) {
    this.setState((prev) => ({
      ...prev,
      recurringTemplates: (prev.recurringTemplates || []).filter((t) => t.id !== id),
    }));
  }

  applyRecurringTemplate(id, monthKey) {
    const targetMonth = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? monthKey : getTodayISO().slice(0, 7);
    const tpl = (this.getState().recurringTemplates || []).find((t) => t.id === id);
    if (!tpl || tpl.amount <= 0) return { ok: false, reason: 'not_found' };
    if ((tpl.appliedMonths || []).includes(targetMonth)) {
      return { ok: false, reason: 'already_applied' };
    }
    const txItem = {
      id: generateId('tx'),
      date: buildClampedDate(targetMonth, tpl.dayOfMonth),
      type: tpl.type,
      amount: Math.abs(Number(tpl.amount) || 0),
      currency: tpl.currency,
      categoryId: tpl.categoryId,
      bucket: tpl.bucket,
      description: tpl.description,
      isRecurring: true,
      note: tpl.note || 'Cargado desde plantilla recurrente',
    };
    this.setState((prev) => ({
      ...prev,
      transactions: [txItem, ...(prev.transactions || [])],
      recurringTemplates: (prev.recurringTemplates || []).map((t) =>
        t.id === id
          ? { ...t, appliedMonths: Array.from(new Set([...(t.appliedMonths || []), targetMonth])) }
          : t
      ),
    }));
    return { ok: true, transaction: txItem };
  }

  applyAllPendingRecurring(monthKey, pendingIds = null) {
    const targetMonth = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? monthKey : getTodayISO().slice(0, 7);
    const state = this.getState();
    const idFilter = Array.isArray(pendingIds) ? new Set(pendingIds) : null;
    const toApply = (state.recurringTemplates || []).filter(
      (t) =>
        t.active !== false &&
        t.amount > 0 &&
        !(t.appliedMonths || []).includes(targetMonth) &&
        (!idFilter || idFilter.has(t.id))
    );
    if (!toApply.length) return 0;

    const newTxs = toApply.map((tpl) => ({
      id: generateId('tx'),
      date: buildClampedDate(targetMonth, tpl.dayOfMonth),
      type: tpl.type,
      amount: Math.abs(Number(tpl.amount) || 0),
      currency: tpl.currency,
      categoryId: tpl.categoryId,
      bucket: tpl.bucket,
      description: tpl.description,
      isRecurring: true,
      note: tpl.note || 'Cargado desde plantilla recurrente',
    }));
    const appliedSet = new Set(toApply.map((t) => t.id));

    this.setState((prev) => ({
      ...prev,
      transactions: [...newTxs, ...(prev.transactions || [])],
      recurringTemplates: (prev.recurringTemplates || []).map((t) =>
        appliedSet.has(t.id)
          ? { ...t, appliedMonths: Array.from(new Set([...(t.appliedMonths || []), targetMonth])) }
          : t
      ),
    }));
    return newTxs.length;
  }

  recordBackupExport() {
    this.updateSettings({ lastBackupAt: new Date().toISOString() });
  }

  // --- Credit Cards & Installment Purchases ---
  addCreditCard(card) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    const item = normalizeCreditCard({ ...card, id: generateId('card') }, primary);
    if (!item.name || item.creditLimit <= 0) return null;
    this.setState((prev) => ({
      ...prev,
      creditCards: [...(prev.creditCards || []), item],
    }));
    return item;
  }

  updateCreditCard(id, patch) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    this.setState((prev) => ({
      ...prev,
      creditCards: (prev.creditCards || []).map((c) =>
        c.id === id ? normalizeCreditCard({ ...c, ...patch, id }, primary) : c
      ),
    }));
  }

  deleteCreditCard(id) {
    this.setState((prev) => ({
      ...prev,
      creditCards: (prev.creditCards || []).filter((c) => c.id !== id),
      cardPurchases: (prev.cardPurchases || []).filter((p) => p.cardId !== id),
    }));
  }

  addCardPurchase(purchase) {
    const state = this.getState();
    const primary = state.settings.primaryCurrency || 'USD';
    const card = (state.creditCards || []).find((c) => c.id === purchase?.cardId);
    if (!card) return null;
    const date = purchase?.date || getTodayISO();
    const firstBillingMonth =
      typeof purchase?.firstBillingMonth === 'string' && /^\d{4}-\d{2}$/.test(purchase.firstBillingMonth)
        ? purchase.firstBillingMonth
        : computeFirstBillingMonth(date, card.closingDay);
    const item = normalizeCardPurchase(
      {
        ...purchase,
        id: generateId('cp'),
        cardId: card.id,
        currency: purchase?.currency || card.currency || primary,
        date,
        firstBillingMonth,
      },
      card.currency || primary
    );
    if (!item.description || item.totalAmount <= 0) return null;
    this.setState((prev) => ({
      ...prev,
      cardPurchases: [item, ...(prev.cardPurchases || [])],
    }));
    return item;
  }

  updateCardPurchase(id, patch) {
    const primary = this.getState().settings.primaryCurrency || 'USD';
    this.setState((prev) => ({
      ...prev,
      cardPurchases: (prev.cardPurchases || []).map((p) =>
        p.id === id ? normalizeCardPurchase({ ...p, ...patch, id }, primary) : p
      ),
    }));
  }

  deleteCardPurchase(id) {
    this.setState((prev) => ({
      ...prev,
      cardPurchases: (prev.cardPurchases || []).filter((p) => p.id !== id),
    }));
  }

  payCardPurchaseInstallment(purchaseId, monthKey = null, recordTransaction = true) {
    const state = this.getState();
    const purchase = (state.cardPurchases || []).find((p) => p.id === purchaseId);
    if (!purchase) return { ok: false, reason: 'not_found' };
    const card = (state.creditCards || []).find((c) => c.id === purchase.cardId);
    const billingMonths = getPurchaseBillingMonths(purchase);
    const paidSet = new Set(Array.isArray(purchase.paidMonths) ? purchase.paidMonths : []);

    const targetMonth = monthKey && billingMonths.includes(monthKey)
      ? monthKey
      : billingMonths.find((m) => !paidSet.has(m));
    if (!targetMonth) return { ok: false, reason: 'all_paid' };
    if (paidSet.has(targetMonth)) return { ok: false, reason: 'already_paid' };

    const installmentIdx = billingMonths.indexOf(targetMonth);
    const installmentAmount = Number((purchase.totalAmount / purchase.installments).toFixed(2));
    const txItem = {
      id: generateId('tx'),
      date: getTodayISO(),
      type: 'expense',
      amount: installmentAmount,
      currency: purchase.currency || card?.currency || state.settings.primaryCurrency || 'USD',
      categoryId: purchase.categoryId || 'compras',
      bucket: purchase.bucket || 'want',
      description: `${purchase.description} (cuota ${installmentIdx + 1}/${purchase.installments}${card ? ` · ${card.name}` : ''})`,
      isRecurring: false,
      isCardPayment: true,
      note: purchase.note || `Resumen ${targetMonth}`,
    };

    this.setState((prev) => ({
      ...prev,
      cardPurchases: (prev.cardPurchases || []).map((p) =>
        p.id === purchaseId
          ? { ...p, paidMonths: Array.from(new Set([...(p.paidMonths || []), targetMonth])).sort() }
          : p
      ),
      transactions: recordTransaction ? [txItem, ...(prev.transactions || [])] : prev.transactions,
    }));

    return { ok: true, monthKey: targetMonth, installmentNumber: installmentIdx + 1, amount: installmentAmount };
  }

  payCreditCardStatement(cardId, monthKey, recordTransaction = true) {
    const state = this.getState();
    const primary = state.settings.primaryCurrency || 'USD';
    const rates = state.settings.exchangeRates || {};
    const targetMonth = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? monthKey : getTodayISO().slice(0, 7);
    const card = (state.creditCards || []).find((c) => c.id === cardId);
    if (!card) return { ok: false, reason: 'not_found' };

    const toPay = [];
    let totalCardCurrency = 0;

    for (const p of state.cardPurchases || []) {
      if (p.cardId !== cardId) continue;
      const months = getPurchaseBillingMonths(p);
      if (!months.includes(targetMonth)) continue;
      const paidSet = new Set(Array.isArray(p.paidMonths) ? p.paidMonths : []);
      if (paidSet.has(targetMonth)) continue;
      const instAmt = p.totalAmount / p.installments;
      totalCardCurrency += convertAmount(instAmt, p.currency || card.currency || primary, card.currency || primary, rates);
      toPay.push(p.id);
    }

    if (!toPay.length) return { ok: false, reason: 'nothing_to_pay' };

    const paySet = new Set(toPay);
    const roundedTotal = Number(totalCardCurrency.toFixed(2));
    const txItem = {
      id: generateId('tx'),
      date: getTodayISO(),
      type: 'expense',
      amount: roundedTotal,
      currency: card.currency || primary,
      categoryId: 'deuda',
      bucket: 'need',
      description: `Pago resumen ${card.name} (${targetMonth})`,
      isRecurring: false,
      isCardPayment: true,
      note: `${toPay.length} ${toPay.length === 1 ? 'cuota cancelada' : 'cuotas canceladas'}`,
    };

    this.setState((prev) => ({
      ...prev,
      cardPurchases: (prev.cardPurchases || []).map((p) =>
        paySet.has(p.id)
          ? { ...p, paidMonths: Array.from(new Set([...(p.paidMonths || []), targetMonth])).sort() }
          : p
      ),
      transactions: recordTransaction ? [txItem, ...(prev.transactions || [])] : prev.transactions,
    }));

    return { ok: true, count: toPay.length, totalCardCurrency: roundedTotal, currency: card.currency || primary };
  }

  // --- Settings & Backup ---
  updateSettings(patch) {
    this.setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        ...patch,
      },
    }));
  }

  updateExchangeRate(code, rateToUSD) {
    const val = Number(rateToUSD);
    if (!Number.isFinite(val) || val <= 0) return;
    this.setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        exchangeRates: {
          ...prev.settings.exchangeRates,
          [code]: val,
        },
      },
    }));
  }

  resetExchangeRates() {
    this.setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      },
    }));
  }

  exportBackupJSON() {
    const state = this.getState();
    return JSON.stringify(
      {
        app: 'Pulsar',
        exportedAt: new Date().toISOString(),
        data: state,
      },
      null,
      2
    );
  }

  importBackupJSON(jsonString) {
    const parsed = JSON.parse(jsonString);
    const candidate = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.transactions)) {
      throw new Error('El archivo no tiene un formato válido de respaldo de Pulsar.');
    }
    this.setState(normalizeState(candidate));
  }

  exportTransactionsCSV() {
    const typeLabels = {
      income: 'Ingreso',
      saving: 'Ahorro',
      expense: 'Gasto',
    };
    const rows = [
      ['Fecha', 'Tipo', 'Categoría', 'Cubo 50/30/20', 'Descripción', 'Monto', 'Moneda', 'Recurrente', 'Nota'],
    ];
    for (const tx of this.getState().transactions) {
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const absAmt = Math.abs(Number(tx.amount) || 0);
      const signedAmt = tx.type === 'expense' ? -absAmt : absAmt;
      const amtFormatted = signedAmt.toFixed(2).replace('.', ',');
      rows.push([
        esc(tx.date),
        esc(typeLabels[tx.type] || 'Gasto'),
        esc(tx.categoryId),
        esc(tx.bucket),
        esc(tx.description),
        amtFormatted,
        esc(tx.currency),
        esc(tx.isRecurring ? 'Sí' : 'No'),
        esc(tx.note || ''),
      ]);
    }
    return '\uFEFF' + rows.map((r) => r.join(';')).join('\r\n');
  }

  loadDemoData() {
    this.setState(createDemoState());
  }

  startFresh(primaryCurrency) {
    const currency = primaryCurrency || this.getState().settings.primaryCurrency || 'USD';
    this.setState(createEmptyState(currency));
  }
}

export const store = new Store();
