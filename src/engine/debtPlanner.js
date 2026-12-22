/**
 * Debt payoff simulator comparing Minimum-only, Snowball (smallest balance first),
 * and Avalanche (highest APR first).
 */

import { convertAmount, formatMonthLabel, getTodayISO, shiftMonth } from '../state/currencies.js';

const MAX_MONTHS = 600; // 50-year hard cap against infinite loops

export function computeDebtMonthlyInterest(balance, apr) {
  const b = Math.max(0, Number(balance) || 0);
  const a = Math.max(0, Number(apr) || 0);
  return b * (a / 100 / 12);
}

export function computeDaysUntilDueDay(dueDay, referenceDate = new Date()) {
  const day = Math.round(Number(dueDay));
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;

  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const today = new Date(year, month, referenceDate.getDate());

  const clampDay = (y, m, d) => {
    const maxD = new Date(y, m + 1, 0).getDate();
    return Math.min(d, maxD);
  };

  let target = new Date(year, month, clampDay(year, month, day));
  if (target < today) {
    target = new Date(year, month + 1, clampDay(year, month + 1, day));
  }
  const diffMs = target.getTime() - today.getTime();
  return Math.max(0, Math.round(diffMs / 86400000));
}

function runStrategy(initialDebts, extraMonthlyOrFn, strategy) {
  if (!initialDebts.length) {
    return {
      strategy,
      months: 0,
      payoffDateLabel: 'Sin deudas activas',
      totalInterest: 0,
      totalPaid: 0,
      unpayableWarning: false,
      schedule: [0],
      payoffOrder: [],
    };
  }

  const getExtraForMonth =
    typeof extraMonthlyOrFn === 'function'
      ? (m) => Math.max(0, Number(extraMonthlyOrFn(m)) || 0)
      : () => Math.max(0, Number(extraMonthlyOrFn) || 0);

  const debts = initialDebts.map((d) => ({
    ...d,
    remaining: d.balance,
    interestPaid: 0,
    paidOffMonth: null,
  }));

  const totalInitial = debts.reduce((s, d) => s + d.remaining, 0);
  const schedule = [totalInitial];
  const payoffOrder = [];
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;
  let unpayableWarning = false;

  const baseMonthKey = getTodayISO().slice(0, 7);

  while (month < MAX_MONTHS) {
    const active = debts.filter((d) => d.remaining > 0.005);
    if (active.length === 0) break;

    month += 1;
    const monthExtra = strategy === 'minimumOnly' ? 0 : getExtraForMonth(month);

    // 1. Accrue monthly interest
    let monthlyInterestSum = 0;
    for (const d of active) {
      const monthlyRate = (d.apr / 100) / 12;
      const interest = d.remaining * monthlyRate;
      d.remaining += interest;
      d.interestPaid += interest;
      totalInterest += interest;
      monthlyInterestSum += interest;
    }

    // Check if total budget is below accrued interest on month 1
    const baseBudget =
      strategy === 'minimumOnly'
        ? active.reduce((s, d) => s + d.minimumPayment, 0)
        : debts.reduce((s, d) => s + d.minimumPayment, 0) + monthExtra;

    if (month === 1 && baseBudget <= monthlyInterestSum + 0.01) {
      unpayableWarning = true;
    }

    // 2. Pay required minimums on each active debt
    let freedCash = strategy === 'minimumOnly' ? 0 : monthExtra;
    if (strategy !== 'minimumOnly') {
      for (const d of debts) {
        if (d.remaining <= 0.005) {
          freedCash += d.minimumPayment;
        }
      }
    }

    for (const d of active) {
      const pay = Math.min(d.remaining, d.minimumPayment);
      d.remaining -= pay;
      totalPaid += pay;
      if (d.minimumPayment > pay && strategy !== 'minimumOnly') {
        freedCash += d.minimumPayment - pay;
      }
      if (d.remaining <= 0.005 && d.paidOffMonth === null) {
        d.remaining = 0;
        d.paidOffMonth = month;
        payoffOrder.push({
          id: d.id,
          name: d.name,
          apr: d.apr,
          originalBalance: d.balance,
          paidOffMonth: month,
          interestPaid: d.interestPaid,
        });
      }
    }

    // 3. Apply snowball/avalanche rollover + extra payment
    if (strategy !== 'minimumOnly' && freedCash > 0.005) {
      while (freedCash > 0.005) {
        const remainingActive = debts.filter((d) => d.remaining > 0.005);
        if (!remainingActive.length) break;

        remainingActive.sort((a, b) => {
          if (strategy === 'snowball') {
            if (Math.abs(a.remaining - b.remaining) > 0.01) return a.remaining - b.remaining;
            return b.apr - a.apr;
          }
          // avalanche
          if (Math.abs(b.apr - a.apr) > 0.001) return b.apr - a.apr;
          return a.remaining - b.remaining;
        });

        const target = remainingActive[0];
        const extraPay = Math.min(target.remaining, freedCash);
        target.remaining -= extraPay;
        freedCash -= extraPay;
        totalPaid += extraPay;

        if (target.remaining <= 0.005 && target.paidOffMonth === null) {
          target.remaining = 0;
          target.paidOffMonth = month;
          payoffOrder.push({
            id: target.id,
            name: target.name,
            apr: target.apr,
            originalBalance: target.balance,
            paidOffMonth: month,
            interestPaid: target.interestPaid,
          });
        }
      }
    }

    const totalRemaining = debts.reduce((s, d) => s + d.remaining, 0);
    schedule.push(totalRemaining);

    if (totalRemaining <= 0.005) break;
  }

  const unfinished = debts.some((d) => d.remaining > 0.05);
  if (unfinished) {
    unpayableWarning = true;
  }

  const targetMonthKey = shiftMonth(baseMonthKey, month);
  return {
    strategy,
    months: month,
    payoffDateLabel: unfinished ? `+${MAX_MONTHS} meses` : formatMonthLabel(targetMonthKey),
    totalInterest,
    totalPaid,
    unpayableWarning,
    schedule,
    payoffOrder,
  };
}

function normalizeDebtList(debts, primaryCurrency, exchangeRates) {
  return (Array.isArray(debts) ? debts : []).map((d) => {
    const balance = Math.max(
      0,
      convertAmount(d.balance, d.currency || primaryCurrency, primaryCurrency, exchangeRates)
    );
    const rawOrig = Number(d.originalBalance);
    const origSource = Number.isFinite(rawOrig) && rawOrig > 0 ? Math.max(Number(d.balance) || 0, rawOrig) : Math.max(0, Number(d.balance) || 0);
    const originalBalance = Math.max(
      balance,
      convertAmount(origSource, d.currency || primaryCurrency, primaryCurrency, exchangeRates)
    );
    const dueDayNum = d.dueDay === '' || d.dueDay === null || d.dueDay === undefined ? null : Math.round(Number(d.dueDay));
    const dueDay = Number.isInteger(dueDayNum) && dueDayNum >= 1 && dueDayNum <= 31 ? dueDayNum : null;
    const totalInstallmentsNum =
      d.totalInstallments === '' || d.totalInstallments === null || d.totalInstallments === undefined
        ? null
        : Math.round(Number(d.totalInstallments));
    const totalInstallments =
      Number.isInteger(totalInstallmentsNum) && totalInstallmentsNum >= 1 ? totalInstallmentsNum : null;
    const paidInstallments = totalInstallments
      ? Math.min(totalInstallments, Math.max(0, Math.round(Number(d.paidInstallments) || 0)))
      : 0;

    return {
      id: d.id,
      name: d.name,
      balance,
      originalBalance,
      apr: Math.max(0, Number(d.apr) || 0),
      minimumPayment: Math.max(
        0,
        convertAmount(d.minimumPayment, d.currency || primaryCurrency, primaryCurrency, exchangeRates)
      ),
      rawMinimumPayment: Math.max(0, Number(d.minimumPayment) || 0),
      currency: d.currency || primaryCurrency,
      dueDay,
      totalInstallments,
      paidInstallments,
    };
  });
}

export function simulateDebtWithCustomSchedule(
  debts,
  extraByMonthFn,
  strategy = 'avalanche',
  primaryCurrency = 'USD',
  exchangeRates = {}
) {
  const normalizedDebts = normalizeDebtList(debts, primaryCurrency, exchangeRates).filter((d) => d.balance > 0);
  const strat = strategy === 'snowball' ? 'snowball' : strategy === 'minimumOnly' ? 'minimumOnly' : 'avalanche';
  return runStrategy(normalizedDebts, extraByMonthFn, strat);
}

export function simulateDebtPayoff(debts, extraMonthlyPayment = 0, primaryCurrency = 'USD', exchangeRates = {}) {
  const allNormalized = normalizeDebtList(debts, primaryCurrency, exchangeRates);
  const normalizedDebts = allNormalized.filter((d) => d.balance > 0);
  const paidOffDebtsCount = allNormalized.filter((d) => d.balance <= 0).length;

  const extra = Math.max(0, Number(extraMonthlyPayment) || 0);
  const minimumOnly = runStrategy(normalizedDebts, 0, 'minimumOnly');
  const snowball = runStrategy(normalizedDebts, extra, 'snowball');
  const avalanche = runStrategy(normalizedDebts, extra, 'avalanche');

  const totalDebtBalance = normalizedDebts.reduce((s, d) => s + d.balance, 0);
  const totalMinimumMonthly = normalizedDebts.reduce((s, d) => s + d.minimumPayment, 0);
  const totalOriginalBalance = allNormalized.reduce((s, d) => s + Math.max(d.balance, d.originalBalance || d.balance), 0);
  const totalPaidOff = Math.max(0, totalOriginalBalance - totalDebtBalance);
  const paidOffPercent =
    totalOriginalBalance > 0 ? Math.min(100, Math.max(0, (totalPaidOff / totalOriginalBalance) * 100)) : 0;

  const monthlyInterestBurn = normalizedDebts.reduce(
    (s, d) => s + computeDebtMonthlyInterest(d.balance, d.apr),
    0
  );
  const annualInterestBurn = monthlyInterestBurn * 12;

  const highestAprCandidate = normalizedDebts.length
    ? [...normalizedDebts].sort((a, b) => b.apr - a.apr || b.balance - a.balance)[0]
    : null;
  const highestAprDebt = highestAprCandidate
    ? {
        id: highestAprCandidate.id,
        name: highestAprCandidate.name,
        apr: highestAprCandidate.apr,
        balance: highestAprCandidate.balance,
        monthlyInterest: computeDebtMonthlyInterest(highestAprCandidate.balance, highestAprCandidate.apr),
      }
    : null;

  const today = new Date();
  const upcomingDueDebts = normalizedDebts
    .filter((d) => d.dueDay !== null)
    .map((d) => ({
      id: d.id,
      name: d.name,
      dueDay: d.dueDay,
      daysUntilDue: computeDaysUntilDueDay(d.dueDay, today),
      minimumPayment: d.rawMinimumPayment,
      currency: d.currency,
      minimumPrimary: d.minimumPayment,
    }))
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  const interestSavedAvalancheVsMin = Math.max(0, minimumOnly.totalInterest - avalanche.totalInterest);
  const monthsSavedAvalancheVsMin = Math.max(0, minimumOnly.months - avalanche.months);
  const interestSavedSnowballVsMin = Math.max(0, minimumOnly.totalInterest - snowball.totalInterest);
  const monthsSavedSnowballVsMin = Math.max(0, minimumOnly.months - snowball.months);
  const avalancheVsSnowballInterestDiff = Math.max(0, snowball.totalInterest - avalanche.totalInterest);

  let recommendedStrategy = 'avalanche';
  let recommendationReason = '';
  if (!normalizedDebts.length) {
    recommendationReason = 'No tenés deudas activas registradas.';
  } else if (
    snowball.totalInterest > 0 &&
    avalancheVsSnowballInterestDiff / Math.max(1, avalanche.totalInterest) < 0.04 &&
    snowball.payoffOrder[0]?.paidOffMonth < avalanche.payoffOrder[0]?.paidOffMonth
  ) {
    recommendedStrategy = 'snowball';
    recommendationReason =
      'La diferencia en intereses es mínima, y Bola de Nieve te da una primera victoria más rápida para sostener el impulso.';
  } else {
    recommendedStrategy = 'avalanche';
    recommendationReason =
      'El método Avalancha ataca la tasa más alta primero y minimiza el costo total en intereses.';
  }

  return {
    primaryCurrency,
    extraMonthlyPayment: extra,
    totalDebtBalance,
    totalOriginalBalance,
    totalPaidOff,
    paidOffPercent,
    paidOffDebtsCount,
    totalMinimumMonthly,
    monthlyInterestBurn,
    annualInterestBurn,
    highestAprDebt,
    upcomingDueDebts,
    activeCount: normalizedDebts.length,
    minimumOnly,
    snowball,
    avalanche,
    interestSavedAvalancheVsMin,
    monthsSavedAvalancheVsMin,
    interestSavedSnowballVsMin,
    monthsSavedSnowballVsMin,
    avalancheVsSnowballInterestDiff,
    recommendedStrategy,
    recommendationReason,
  };
}
