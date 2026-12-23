/**
 * Ant-expense ("gastos hormiga") and recurring subscription detector.
 */

import { convertAmount, getMonthKey } from '../state/currencies.js';
import { getCategoryById, normalizeText } from '../state/categories.js';

function cleanMerchantKey(description) {
  return normalizeText(description)
    .replace(/\b(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)\b/g, '')
    .replace(/\d{2,4}/g, '')
    .replace(/[^\w\s+]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function detectFinancialLeaks(state, selectedMonthKey) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const thresholdUSD = Number(settings.antExpenseThresholdUSD ?? 15);
  const thresholdPrimary = convertAmount(thresholdUSD, 'USD', primary, rates);
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const flags = state?.subscriptionFlags || {};

  // 1. Ant expenses in selected month
  const monthExpenses = transactions.filter(
    (t) => t.type === 'expense' && getMonthKey(t.date) === selectedMonthKey
  );

  const antItems = [];
  const merchantGroups = new Map();

  for (const tx of monthExpenses) {
    const cat = getCategoryById(tx.categoryId, state?.customCategories);
    const amountPrimary = convertAmount(tx.amount, tx.currency, primary, rates);
    const isSmall = amountPrimary > 0 && amountPrimary <= thresholdPrimary;
    const isWantOrAntCat = Boolean(cat.isAntCandidate) || tx.bucket === 'want';

    if (isSmall && isWantOrAntCat) {
      antItems.push({ ...tx, amountPrimary, category: cat });
      const mKey = cleanMerchantKey(tx.description) || cat.name.toLowerCase();
      const existing = merchantGroups.get(mKey) || {
        key: mKey,
        label: tx.description || cat.name,
        count: 0,
        totalPrimary: 0,
        categoryId: tx.categoryId,
      };
      existing.count += 1;
      existing.totalPrimary += amountPrimary;
      merchantGroups.set(mKey, existing);
    }
  }

  const antMonthlyTotal = antItems.reduce((sum, item) => sum + item.amountPrimary, 0);
  const antAnnualTotal = antMonthlyTotal * 12;
  // Future value of investing monthly ant expenses at 7% nominal annual return over 5 years
  const monthlyRate = 0.07 / 12;
  const antFiveYearInvested =
    antMonthlyTotal > 0
      ? antMonthlyTotal * ((Math.pow(1 + monthlyRate, 60) - 1) / monthlyRate)
      : 0;

  const topAntMerchants = Array.from(merchantGroups.values())
    .sort((a, b) => b.totalPrimary - a.totalPrimary)
    .slice(0, 5);

  // 2. Recurring subscription detection across all expense history
  const byMerchant = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    const cat = getCategoryById(tx.categoryId, state?.customCategories);
    const isSubCandidate =
      tx.isRecurring || cat.id === 'suscripciones' || cat.bucket === 'want';
    if (!isSubCandidate) continue;

    const mKey = cleanMerchantKey(tx.description);
    if (!mKey) continue;

    const amountPrimary = convertAmount(tx.amount, tx.currency, primary, rates);
    const group = byMerchant.get(mKey) || {
      merchantKey: mKey,
      displayName: tx.description,
      categoryId: tx.categoryId,
      bucket: tx.bucket || cat.bucket,
      entries: [],
      months: new Set(),
      explicitRecurring: false,
    };

    group.entries.push({
      date: tx.date,
      amountPrimary,
      originalAmount: tx.amount,
      currency: tx.currency,
      isRecurring: Boolean(tx.isRecurring),
    });
    group.months.add(getMonthKey(tx.date));
    if (tx.isRecurring) group.explicitRecurring = true;
    // Prefer latest description capitalization
    if (tx.date >= (group.lastDate || '')) {
      group.lastDate = tx.date;
      group.displayName = tx.description;
      group.categoryId = tx.categoryId;
      group.originalAmount = tx.amount;
      group.currency = tx.currency;
    }

    byMerchant.set(mKey, group);
  }

  const subscriptions = [];
  for (const group of byMerchant.values()) {
    const amounts = group.entries.map((e) => e.amountPrimary);
    const med = median(amounts);
    const isConsistent =
      med > 0 && amounts.every((a) => Math.abs(a - med) / med <= 0.25);

    const isSubscription =
      group.categoryId === 'suscripciones' ||
      (group.explicitRecurring && group.bucket === 'want') ||
      (group.months.size >= 2 && isConsistent);

    // Exclude essential housing/debt from subscription bloat list unless explicitly tagged as suscripciones
    if (!isSubscription) continue;
    if (
      group.categoryId !== 'suscripciones' &&
      (group.categoryId === 'vivienda' || group.categoryId === 'deuda')
    ) {
      continue;
    }

    const status = flags[group.merchantKey] || 'keep';
    subscriptions.push({
      merchantKey: group.merchantKey,
      displayName: group.displayName,
      categoryId: group.categoryId,
      monthlyEstimate: med,
      annualEstimate: med * 12,
      occurrences: group.entries.length,
      distinctMonths: group.months.size,
      lastDate: group.lastDate,
      currency: group.currency,
      originalAmount: group.originalAmount,
      status, // 'keep' | 'review' | 'cancel'
    });
  }

  subscriptions.sort((a, b) => b.monthlyEstimate - a.monthlyEstimate);

  const subMonthlyTotal = subscriptions.reduce((s, item) => s + item.monthlyEstimate, 0);
  const subAnnualTotal = subMonthlyTotal * 12;
  const potentialSubSavingsMonthly = subscriptions
    .filter((s) => s.status === 'review' || s.status === 'cancel')
    .reduce((s, item) => s + item.monthlyEstimate, 0);

  return {
    primaryCurrency: primary,
    thresholdPrimary,
    antExpenses: {
      items: antItems,
      count: antItems.length,
      monthlyTotal: antMonthlyTotal,
      annualTotal: antAnnualTotal,
      fiveYearInvestedValue: antFiveYearInvested,
      topMerchants: topAntMerchants,
    },
    subscriptions: {
      items: subscriptions,
      count: subscriptions.length,
      monthlyTotal: subMonthlyTotal,
      annualTotal: subAnnualTotal,
      potentialSavingsMonthly: potentialSubSavingsMonthly,
    },
  };
}
