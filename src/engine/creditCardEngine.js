/**
 * Credit Card & Installment Purchase Engine — pure local calculators.
 *
 * Tracks programmable credit limits, closing/due dates, monthly statements,
 * available credit utilization, and 6-month installment projections without
 * touching cashflow until a statement or installment is actually paid.
 */

import { convertAmount, formatMonthLabel, getTodayISO, shiftMonth } from '../state/currencies.js';
import { getCategoryById } from '../state/categories.js';
import { computeDaysUntilDueDay } from './debtPlanner.js';

function normalizeMonthKey(raw) {
  return typeof raw === 'string' && /^\d{4}-\d{2}$/.test(raw) ? raw : getTodayISO().slice(0, 7);
}

/**
 * Determines the first billing month (YYYY-MM) for a purchase based on the card's closing day.
 * Purchases made on or before closingDay enter the same month; after closingDay shift to next month.
 */
export function computeFirstBillingMonth(purchaseDateISO, closingDay = 20) {
  const safeDate =
    typeof purchaseDateISO === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(purchaseDateISO)
      ? purchaseDateISO
      : getTodayISO();
  const monthKey = safeDate.slice(0, 7);
  const day = Number(safeDate.slice(8, 10)) || 1;
  const close = Math.min(31, Math.max(1, Math.round(Number(closingDay) || 20)));
  return day > close ? shiftMonth(monthKey, 1) : monthKey;
}

/**
 * Returns the ordered array of billing months (YYYY-MM) covered by a purchase's installments.
 */
export function getPurchaseBillingMonths(purchase) {
  const first = normalizeMonthKey(purchase?.firstBillingMonth);
  const count = Math.min(60, Math.max(1, Math.round(Number(purchase?.installments) || 1)));
  const months = [];
  for (let i = 0; i < count; i += 1) {
    months.push(shiftMonth(first, i));
  }
  return months;
}

/**
 * Evaluates all credit cards, their active/completed installment purchases,
 * utilization percentages, current-month statements, and global totals.
 */
export function evaluateCreditCards(state, selectedMonthKey, referenceDate = new Date()) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const customCategories = state?.customCategories;
  const monthKey = normalizeMonthKey(selectedMonthKey);
  const rawCards = Array.isArray(state?.creditCards) ? state.creditCards : [];
  const rawPurchases = Array.isArray(state?.cardPurchases) ? state.cardPurchases : [];

  const refDate = referenceDate instanceof Date ? referenceDate : new Date();
  const todayStart = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());

  const cards = [];
  let totalLimitPrimary = 0;
  let totalUsedPrimary = 0;
  let totalAvailablePrimary = 0;
  let totalStatementPrimary = 0;
  let totalUnpaidStatementPrimary = 0;
  let activePurchasesCount = 0;

  for (const card of rawCards) {
    const cardCurrency = card.currency || primary;
    const creditLimit = Math.max(0, Number(card.creditLimit) || 0);
    const cardPurchases = rawPurchases.filter((p) => p.cardId === card.id);

    const activePurchases = [];
    const completedPurchases = [];
    const statementItems = [];
    let usedLimit = 0;
    let statementThisMonthTotal = 0;
    let statementThisMonthUnpaid = 0;
    let statementThisMonthPaid = 0;

    for (const p of cardPurchases) {
      const installments = Math.min(60, Math.max(1, Math.round(Number(p.installments) || 1)));
      const totalAmount = Math.max(0, Number(p.totalAmount) || 0);
      const installmentAmount = totalAmount / installments;
      const pCurrency = p.currency || cardCurrency;
      const billingMonths = getPurchaseBillingMonths({ ...p, installments });
      const paidSet = new Set(Array.isArray(p.paidMonths) ? p.paidMonths : []);
      const validPaidCount = billingMonths.filter((m) => paidSet.has(m)).length;
      const remainingInstallments = Math.max(0, installments - validPaidCount);
      const remainingAmount = installmentAmount * remainingInstallments;
      const installmentInCardCurrency = convertAmount(installmentAmount, pCurrency, cardCurrency, rates);
      const remainingInCardCurrency = convertAmount(remainingAmount, pCurrency, cardCurrency, rates);
      const installmentPrimary = convertAmount(installmentAmount, pCurrency, primary, rates);
      const remainingPrimary = convertAmount(remainingAmount, pCurrency, primary, rates);
      const nextUnpaidMonth = billingMonths.find((m) => !paidSet.has(m)) || null;
      const cat = getCategoryById(p.categoryId, customCategories);

      const enriched = {
        ...p,
        cardName: card.name,
        cardColor: card.color || '#0284C7',
        categoryName: cat.name,
        categoryColor: cat.color,
        currency: pCurrency,
        installments,
        totalAmount,
        installmentAmount,
        installmentInCardCurrency,
        installmentPrimary,
        billingMonths,
        paidCount: validPaidCount,
        remainingInstallments,
        remainingAmount,
        remainingInCardCurrency,
        remainingPrimary,
        nextUnpaidMonth,
        progressPct: Math.round((validPaidCount / installments) * 100),
      };

      if (remainingInstallments > 0) {
        activePurchases.push(enriched);
        usedLimit += remainingInCardCurrency;
        activePurchasesCount += 1;
      } else {
        completedPurchases.push(enriched);
      }

      const monthIdx = billingMonths.indexOf(monthKey);
      if (monthIdx >= 0) {
        const isPaid = paidSet.has(monthKey);
        statementThisMonthTotal += installmentInCardCurrency;
        if (isPaid) statementThisMonthPaid += installmentInCardCurrency;
        else statementThisMonthUnpaid += installmentInCardCurrency;
        statementItems.push({
          ...enriched,
          installmentNumber: monthIdx + 1,
          isPaid,
          billingMonth: monthKey,
        });
      }
    }

    activePurchases.sort((a, b) => (a.nextUnpaidMonth || '').localeCompare(b.nextUnpaidMonth || ''));
    statementItems.sort((a, b) => Number(a.isPaid) - Number(b.isPaid) || (a.date || '').localeCompare(b.date || ''));

    const availableLimit = Math.max(0, creditLimit - usedLimit);
    const overLimitAmount = Math.max(0, usedLimit - creditLimit);
    const utilizationPct = creditLimit > 0 ? (usedLimit / creditLimit) * 100 : 0;
    const utilizationStatus =
      utilizationPct > 70 ? 'danger' : utilizationPct >= 30 ? 'warn' : 'ok';

    const limitPrimary = convertAmount(creditLimit, cardCurrency, primary, rates);
    const usedPrimary = convertAmount(usedLimit, cardCurrency, primary, rates);
    const availablePrimary = convertAmount(availableLimit, cardCurrency, primary, rates);
    const statementPrimary = convertAmount(statementThisMonthTotal, cardCurrency, primary, rates);
    const unpaidStatementPrimary = convertAmount(statementThisMonthUnpaid, cardCurrency, primary, rates);

    totalLimitPrimary += limitPrimary;
    totalUsedPrimary += usedPrimary;
    totalAvailablePrimary += availablePrimary;
    totalStatementPrimary += statementPrimary;
    totalUnpaidStatementPrimary += unpaidStatementPrimary;

    cards.push({
      ...card,
      currency: cardCurrency,
      creditLimit,
      usedLimit,
      availableLimit,
      overLimitAmount,
      utilizationPct,
      utilizationStatus,
      limitPrimary,
      usedPrimary,
      availablePrimary,
      statementItems,
      statementThisMonthTotal,
      statementThisMonthUnpaid,
      statementThisMonthPaid,
      statementPrimary,
      unpaidStatementPrimary,
      activePurchases,
      completedPurchases,
      daysUntilDue: computeDaysUntilDueDay(card.dueDay, todayStart),
      daysUntilClosing: computeDaysUntilDueDay(card.closingDay, todayStart),
    });
  }

  return {
    primaryCurrency: primary,
    monthKey,
    cards,
    totalLimitPrimary,
    totalUsedPrimary,
    totalAvailablePrimary,
    overallUtilizationPct: totalLimitPrimary > 0 ? (totalUsedPrimary / totalLimitPrimary) * 100 : 0,
    totalStatementPrimary,
    totalUnpaidStatementPrimary,
    activePurchasesCount,
  };
}

/**
 * Projects credit card installment obligations across the next N months,
 * highlighting which purchases finish and how much monthly quota they free up.
 */
export function buildCardInstallmentsProjection(state, startMonthKey, monthsCount = 6) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const baseMonth = normalizeMonthKey(startMonthKey);
  const cards = Array.isArray(state?.creditCards) ? state.creditCards : [];
  const cardMap = Object.fromEntries(cards.map((c) => [c.id, c]));
  const purchases = Array.isArray(state?.cardPurchases) ? state.cardPurchases : [];

  const months = [];
  let maxMonthlyPrimary = 0;

  for (let i = 0; i < monthsCount; i += 1) {
    const mKey = shiftMonth(baseMonth, i);
    let totalPrimary = 0;
    let unpaidPrimary = 0;
    let itemsCount = 0;
    const endingPurchases = [];
    const byCard = {};

    for (const p of purchases) {
      const card = cardMap[p.cardId];
      if (!card) continue;
      const installments = Math.min(60, Math.max(1, Math.round(Number(p.installments) || 1)));
      const billingMonths = getPurchaseBillingMonths({ ...p, installments });
      const idx = billingMonths.indexOf(mKey);
      if (idx < 0) continue;

      const installmentAmount = Math.max(0, Number(p.totalAmount) || 0) / installments;
      const instPrimary = convertAmount(installmentAmount, p.currency || card.currency || primary, primary, rates);
      const isPaid = Array.isArray(p.paidMonths) && p.paidMonths.includes(mKey);

      totalPrimary += instPrimary;
      if (!isPaid) unpaidPrimary += instPrimary;
      itemsCount += 1;
      byCard[card.id] = (byCard[card.id] || 0) + instPrimary;

      if (idx === installments - 1) {
        endingPurchases.push({
          id: p.id,
          description: p.description,
          cardName: card.name,
          freedMonthlyPrimary: instPrimary,
        });
      }
    }

    if (totalPrimary > maxMonthlyPrimary) maxMonthlyPrimary = totalPrimary;
    months.push({
      monthKey: mKey,
      label: formatMonthLabel(mKey, false),
      totalPrimary,
      unpaidPrimary,
      itemsCount,
      endingPurchases,
      byCard,
    });
  }

  return {
    primaryCurrency: primary,
    months,
    maxMonthlyPrimary: Math.max(1, maxMonthlyPrimary),
  };
}
