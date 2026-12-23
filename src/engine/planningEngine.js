/**
 * Phase 3 Planning Engine — pure local calculators for:
 * - Monthly category budgets & alerts (80% / >=100%)
 * - Recurring movement templates (pending vs applied detection)
 * - Month-over-month comparison metrics
 * - Smart local JSON backup reminder status
 */

import { convertAmount, getMonthKey, getTodayISO, shiftMonth } from '../state/currencies.js';
import { getCategoryById, normalizeText } from '../state/categories.js';
import { detectFinancialLeaks } from './leakDetector.js';

/**
 * Returns a valid YYYY-MM-DD date inside monthKey, clamping dayOfMonth to the last day of that month.
 */
export function buildClampedDateForMonth(monthKey, dayOfMonth = 1) {
  const safeMonth = /^\d{4}-\d{2}$/.test(String(monthKey || '')) ? monthKey : getTodayISO().slice(0, 7);
  const [y, m] = safeMonth.split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const clamped = Math.min(Math.max(1, Math.round(Number(dayOfMonth) || 1)), maxDay);
  return `${y}-${String(m).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

/**
 * Evaluates configured monthly category budgets against actual expenses in selectedMonthKey.
 */
export function evaluateCategoryBudgets(state, selectedMonthKey) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const budgets = state?.categoryBudgets && typeof state.categoryBudgets === 'object' ? state.categoryBudgets : {};
  const customCategories = state?.customCategories;
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];

  const spentByCat = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || getMonthKey(tx.date) !== selectedMonthKey) continue;
    const catId = tx.categoryId || 'otros_gastos';
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);
    spentByCat.set(catId, (spentByCat.get(catId) || 0) + amt);
  }

  const items = [];
  const byCategoryId = {};
  let totalBudgeted = 0;
  let totalSpent = 0;
  let overCount = 0;
  let warnCount = 0;

  for (const [categoryId, cfg] of Object.entries(budgets)) {
    const rawLimit = Number(cfg?.limit);
    if (!Number.isFinite(rawLimit) || rawLimit <= 0) continue;
    const limitCurrency = cfg?.currency || primary;
    const limitPrimary = convertAmount(rawLimit, limitCurrency, primary, rates);
    const spentPrimary = spentByCat.get(categoryId) || 0;
    const remainingPrimary = limitPrimary - spentPrimary;
    const pct = limitPrimary > 0 ? (spentPrimary / limitPrimary) * 100 : 0;
    const status = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok';
    const cat = getCategoryById(categoryId, customCategories);

    if (status === 'over') overCount += 1;
    else if (status === 'warn') warnCount += 1;

    totalBudgeted += limitPrimary;
    totalSpent += spentPrimary;

    const entry = {
      categoryId,
      name: cat.name,
      color: cat.color,
      limitRaw: rawLimit,
      limitCurrency,
      limitPrimary,
      spentPrimary,
      remainingPrimary,
      pct,
      status,
    };
    items.push(entry);
    byCategoryId[categoryId] = entry;
  }

  const rank = { over: 0, warn: 1, ok: 2 };
  items.sort((a, b) => rank[a.status] - rank[b.status] || b.pct - a.pct);

  return {
    primaryCurrency: primary,
    items,
    byCategoryId,
    totalBudgeted,
    totalSpent,
    overallPct: totalBudgeted > 0 ? (totalSpent / totalBudgeted) * 100 : 0,
    overCount,
    warnCount,
  };
}

/**
 * Classifies recurring templates into pending, applied (for selectedMonthKey), and inactive.
 */
export function evaluateRecurringTemplates(state, selectedMonthKey) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const templates = Array.isArray(state?.recurringTemplates) ? state.recurringTemplates : [];
  const monthTxs = (Array.isArray(state?.transactions) ? state.transactions : []).filter(
    (tx) => getMonthKey(tx.date) === selectedMonthKey
  );

  const pending = [];
  const applied = [];
  const inactive = [];

  let totalPendingIncome = 0;
  let totalPendingExpense = 0;
  let totalPendingSaving = 0;

  for (const tpl of templates) {
    const amountPrimary = convertAmount(tpl.amount, tpl.currency || primary, primary, rates);
    const cat = getCategoryById(tpl.categoryId, state?.customCategories);
    const enriched = {
      ...tpl,
      amountPrimary,
      categoryName: cat.name,
      categoryColor: cat.color,
      scheduledDate: buildClampedDateForMonth(selectedMonthKey, tpl.dayOfMonth),
    };

    if (tpl.active === false) {
      inactive.push(enriched);
      continue;
    }

    const appliedByList = Array.isArray(tpl.appliedMonths) && tpl.appliedMonths.includes(selectedMonthKey);
    const normDesc = normalizeText(tpl.description);
    const appliedByMatch = monthTxs.some((tx) => {
      if (tx.type !== tpl.type) return false;
      if (normalizeText(tx.description) !== normDesc) return false;
      const txPrimary = convertAmount(tx.amount, tx.currency || primary, primary, rates);
      const diff = Math.abs(txPrimary - amountPrimary);
      return diff <= Math.max(0.05, amountPrimary * 0.02);
    });

    if (appliedByList || appliedByMatch) {
      applied.push({ ...enriched, matchSource: appliedByList ? 'template' : 'transaction' });
    } else {
      pending.push(enriched);
      if (tpl.type === 'income') totalPendingIncome += amountPrimary;
      else if (tpl.type === 'saving') totalPendingSaving += amountPrimary;
      else totalPendingExpense += amountPrimary;
    }
  }

  pending.sort((a, b) => (a.dayOfMonth || 1) - (b.dayOfMonth || 1));
  applied.sort((a, b) => (a.dayOfMonth || 1) - (b.dayOfMonth || 1));

  return {
    primaryCurrency: primary,
    pending,
    applied,
    inactive,
    pendingCount: pending.length,
    totalPendingIncome,
    totalPendingExpense,
    totalPendingSaving,
  };
}

function summarizeMonthTotals(state, monthKey, primary, rates) {
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  let income = 0;
  let expenses = 0;
  let txCount = 0;
  for (const tx of transactions) {
    if (getMonthKey(tx.date) !== monthKey) continue;
    txCount += 1;
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);
    if (tx.type === 'income') income += amt;
    else if (tx.type === 'expense') expenses += amt;
  }
  const leaks = detectFinancialLeaks(state, monthKey);
  return {
    income,
    expenses,
    net: income - expenses,
    antExpenses: leaks.antExpenses.monthlyTotal,
    txCount,
  };
}

function buildDeltaMetric(current, previous, higherIsBetter) {
  const delta = current - previous;
  const deltaPct =
    Math.abs(previous) > 0.01 ? (delta / Math.abs(previous)) * 100 : current > 0 ? null : 0;
  const isNeutral = Math.abs(delta) < 0.01;
  const isPositiveChange = isNeutral ? null : higherIsBetter ? delta > 0 : delta < 0;
  return {
    current,
    previous,
    delta,
    deltaPct,
    isPositiveChange,
  };
}

/**
 * Compares key financial indicators in selectedMonthKey against the previous calendar month.
 */
export function computeMonthComparison(state, selectedMonthKey) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const prevMonthKey = shiftMonth(selectedMonthKey, -1);

  const cur = summarizeMonthTotals(state, selectedMonthKey, primary, rates);
  const prev = summarizeMonthTotals(state, prevMonthKey, primary, rates);

  return {
    currentMonthKey: selectedMonthKey,
    prevMonthKey,
    hasPrevData: prev.txCount > 0,
    primaryCurrency: primary,
    income: buildDeltaMetric(cur.income, prev.income, true),
    expenses: buildDeltaMetric(cur.expenses, prev.expenses, false),
    net: buildDeltaMetric(cur.net, prev.net, true),
    antExpenses: buildDeltaMetric(cur.antExpenses, prev.antExpenses, false),
  };
}

/**
 * Evaluates whether the user should be reminded to export a local JSON backup.
 */
export function evaluateBackupStatus(state, referenceDate = new Date()) {
  const settings = state?.settings || {};
  const rawReminder = settings.backupReminderDays;
  const reminderDays =
    rawReminder === undefined || rawReminder === null || rawReminder === ''
      ? 14
      : Math.max(0, Math.round(Number(rawReminder)));
  const lastBackupAt = settings.lastBackupAt && !Number.isNaN(Date.parse(settings.lastBackupAt))
    ? settings.lastBackupAt
    : null;

  const refMs = referenceDate instanceof Date ? referenceDate.getTime() : Date.now();
  const daysSinceBackup = lastBackupAt
    ? Math.max(0, Math.floor((refMs - Date.parse(lastBackupAt)) / 86400000))
    : null;

  const txCount = Array.isArray(state?.transactions) ? state.transactions.length : 0;
  const isDemo = Boolean(state?.isDemoMode);
  const shouldRemind =
    !isDemo &&
    reminderDays > 0 &&
    txCount >= 3 &&
    (daysSinceBackup === null || daysSinceBackup >= reminderDays);

  let statusLabel = 'Sin respaldo aún';
  if (daysSinceBackup === 0) statusLabel = 'Respaldado hoy';
  else if (daysSinceBackup === 1) statusLabel = 'Último respaldo: ayer';
  else if (daysSinceBackup !== null) statusLabel = `Último respaldo: hace ${daysSinceBackup} días`;

  return {
    lastBackupAt,
    daysSinceBackup,
    reminderDays,
    shouldRemind,
    statusLabel,
  };
}
