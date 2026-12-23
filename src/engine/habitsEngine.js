/**
 * Habits Engine — Pure local calculators for Phase 2:
 * 1. Daily "Libre hoy" budget until next payday
 * 2. 48h cooling-off queue (anti-impulse) & debt/goal redirect impact
 * 3. Weekly 2-minute check-in & early alerts
 * 4. Emotional mood × spending correlation
 * 5. Challenges real monetary & debt-acceleration impact
 */

import {
  convertAmount,
  formatDateShort,
  formatMoney,
  getMonthKey,
  parseLocalDate,
  shiftMonth,
  toLocalISODate,
} from '../state/currencies.js';
import { getCategoryById } from '../state/categories.js';
import { computeFinancialHealth } from './healthScore.js';
import {
  computeDaysUntilDueDay,
  simulateDebtPayoff,
  simulateDebtWithCustomSchedule,
} from './debtPlanner.js';
import { evaluateCategoryBudgets } from './planningEngine.js';
import { evaluateCreditCards } from './creditCardEngine.js';

export const MOOD_META = {
  tranquilo: { id: 'tranquilo', label: 'Tranquilo', group: 'calm', color: '#059669' },
  control: { id: 'control', label: 'En control', group: 'calm', color: '#0D9468' },
  estresado: { id: 'estresado', label: 'Estresado', group: 'stress', color: '#D97706' },
  impulsivo: { id: 'impulsivo', label: 'Impulsivo', group: 'stress', color: '#DC2626' },
};

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function clampDayInMonth(year, monthIndex, day) {
  const maxDay = new Date(year, monthIndex + 1, 0).getDate();
  return Math.min(Math.max(1, day), maxDay);
}

/**
 * Returns local ISO week key formatted as 'YYYY-Www' without UTC midnight drift.
 */
export function getISOWeekKey(date = new Date()) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Shift to Thursday in current week (ISO 8601)
  const dayNum = (d.getDay() + 6) % 7; // Mon=0..Sun=6
  d.setDate(d.getDate() - dayNum + 3);
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  const firstDayNum = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDayNum + 3);
  const weekNo = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86400000));
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * 1. Daily "Libre hoy" budget dividing remaining free money by days until next payday.
 */
export function computeDailyFreeBudget(state, selectedMonthKey, referenceDate = new Date()) {
  const todayStart = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const todayISO = toLocalISODate(todayStart);
  const currentMonthKey = todayISO.slice(0, 7);
  const isViewingCurrentMonth = !selectedMonthKey || selectedMonthKey === currentMonthKey;

  const health = computeFinancialHealth(state, currentMonthKey);
  const primary = health.primaryCurrency;
  const rates = state?.settings?.exchangeRates || {};
  const paydayDay = clamp(Math.round(Number(state?.settings?.paydayDay) || 1), 1, 31);

  const year = todayStart.getFullYear();
  const month = todayStart.getMonth();
  const dayOfMonth = todayStart.getDate();

  let nextPayday;
  const candidateThisMonth = clampDayInMonth(year, month, paydayDay);
  if (candidateThisMonth > dayOfMonth) {
    nextPayday = new Date(year, month, candidateThisMonth);
  } else {
    nextPayday = new Date(year, month + 1, clampDayInMonth(year, month + 1, paydayDay));
  }
  const daysRemaining = Math.max(1, Math.round((nextPayday.getTime() - todayStart.getTime()) / 86400000));
  const nextPaydayISO = toLocalISODate(nextPayday);

  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  let spentTodayTotal = 0;
  let spentTodayVariable = 0;
  for (const tx of transactions) {
    if (tx.type !== 'expense' || tx.date !== todayISO) continue;
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);
    spentTodayTotal += amt;
    if (tx.categoryId !== 'deuda' && !tx.isRecurring) {
      spentTodayVariable += amt;
    }
  }

  const remainingFreeMoney = health.metrics.remainingFreeMoney;
  let dailyBaseBudget = 0;
  let freeToday = remainingFreeMoney;
  let usedTodayPercent = 100;
  let status = 'over';
  let statusLabel = 'En rojo';
  let hint = '';

  if (remainingFreeMoney <= 0) {
    dailyBaseBudget = 0;
    freeToday = remainingFreeMoney;
    usedTodayPercent = 100;
    status = 'over';
    statusLabel = 'En rojo';
    hint = `Hoy tu margen del mes está negativo (${formatMoney(remainingFreeMoney, primary)}). Frená gastos variables hasta tu próximo cobro.`;
  } else {
    const cycleFreeStartOfDay = remainingFreeMoney + spentTodayVariable;
    dailyBaseBudget = cycleFreeStartOfDay / daysRemaining;
    freeToday = dailyBaseBudget - spentTodayVariable;
    usedTodayPercent =
      dailyBaseBudget > 0 ? Math.min(100, Math.round((spentTodayVariable / dailyBaseBudget) * 100)) : 100;

    if (freeToday <= 0) {
      status = 'warn';
      statusLabel = 'Cupo usado';
      hint = `Hoy superaste tu cupo diario por ${formatMoney(Math.abs(freeToday), primary)}. Mañana se recalcula sobre los ${Math.max(1, daysRemaining - 1)} días restantes.`;
    } else if (freeToday < dailyBaseBudget * 0.35) {
      status = 'caution';
      statusLabel = 'Ajustado';
      hint = `Te queda el ${Math.max(0, 100 - usedTodayPercent)}% del cupo de hoy. Guardalo para lo esencial o pasalo al ahorro.`;
    } else {
      status = 'ok';
      statusLabel = 'En ritmo';
      hint = `Si mantenés tus gastos dentro de ${formatMoney(dailyBaseBudget, primary)}/día llegás cómodo al cobro del ${formatDateShort(nextPaydayISO)}.`;
    }
  }

  return {
    primaryCurrency: primary,
    paydayDay,
    todayISO,
    nextPaydayISO,
    nextPaydayLabel: formatDateShort(nextPaydayISO),
    daysRemaining,
    remainingFreeMoney,
    spentTodayVariable,
    spentTodayTotal,
    dailyBaseBudget,
    freeToday,
    usedTodayPercent,
    status,
    statusLabel,
    hint,
    isViewingCurrentMonth,
  };
}

/**
 * 2. Evaluates 48-hour cooling-off items and estimates savings if redirected to debt/goal.
 */
export function evaluateCoolingQueue(state, selectedMonthKey, referenceDate = new Date()) {
  const currentMonthKey = selectedMonthKey || toLocalISODate(referenceDate).slice(0, 7);
  const health = computeFinancialHealth(state, currentMonthKey);
  const primary = health.primaryCurrency;
  const rates = state?.settings?.exchangeRates || {};
  const extraMonthly = Math.max(0, Number(state?.debtExtraMonthly) || 0);
  const rawDebts = Array.isArray(state?.debts) ? state.debts : [];
  const activeDebts = rawDebts.filter((d) => Number(d.balance) > 0);
  const goals = Array.isArray(state?.goals) ? state.goals : [];

  const debtPlan = simulateDebtPayoff(rawDebts, extraMonthly, primary, rates);
  const recStrategy = debtPlan.recommendedStrategy || 'avalanche';
  const basePlan = debtPlan[recStrategy] || debtPlan.avalanche;

  const recommendedDebt = activeDebts.length
    ? [...activeDebts]
        .map((d) => ({
          ...d,
          balancePrimary: convertAmount(d.balance, d.currency || primary, primary, rates),
        }))
        .sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0) || b.balancePrimary - a.balancePrimary)[0]
    : null;

  const recommendedGoal = goals.find((g) => g.isEmergencyFund) || goals[0] || null;
  const essentialDaily = Math.max(1, health.metrics.essentialMonthlyAvg / 30);

  const refMs = referenceDate.getTime();
  const rawItems = Array.isArray(state?.coolingItems) ? state.coolingItems : [];
  const waiting = [];
  const history = [];

  for (const item of rawItems) {
    const amountPrimary = convertAmount(item.amount, item.currency || primary, primary, rates);
    if (item.status === 'waiting') {
      const createdMs = Date.parse(item.createdAt) || refMs;
      const unlockMs = Date.parse(item.unlockAt) || createdMs + 48 * 3600000;
      const totalWindowMs = Math.max(3600000, unlockMs - createdMs);
      const elapsedMs = Math.max(0, refMs - createdMs);
      const msLeft = unlockMs - refMs;
      const isReady = msLeft <= 0;
      const hoursRemaining = isReady ? 0 : Math.max(1, Math.ceil(msLeft / 3600000));
      const progressPercent = isReady ? 100 : clamp(Math.round((elapsedMs / totalWindowMs) * 100), 2, 99);

      let interestSaved = 0;
      let daysFaster = 0;
      let extraEmergencyDays = Math.round(amountPrimary / essentialDaily);

      if (activeDebts.length > 0 && amountPrimary > 0) {
        const inst = Math.max(1, Math.round(Number(item.installments) || 1));
        const boostSchedule = (month) => {
          if (inst === 1) return month === 1 ? extraMonthly + amountPrimary : extraMonthly;
          return month <= inst ? extraMonthly + amountPrimary / inst : extraMonthly;
        };
        const boostPlan = simulateDebtWithCustomSchedule(rawDebts, boostSchedule, recStrategy, primary, rates);
        interestSaved = Math.max(0, basePlan.totalInterest - boostPlan.totalInterest);
        const monthlyTotalPay = Math.max(1, debtPlan.totalMinimumMonthly + extraMonthly);
        const rawMonthDiff = (basePlan.months - boostPlan.months) * 30;
        const hasTotalGain = basePlan.totalPaid - boostPlan.totalPaid > 0.01;
        daysFaster = Math.max(
          0,
          Math.round((hasTotalGain && rawMonthDiff > 0 ? rawMonthDiff : 0) || (amountPrimary / monthlyTotalPay) * 30)
        );
      }

      waiting.push({
        ...item,
        amountPrimary,
        isReady,
        hoursRemaining,
        progressPercent,
        interestSaved,
        daysFaster,
        extraEmergencyDays,
      });
    } else {
      history.push({
        ...item,
        amountPrimary,
      });
    }
  }

  waiting.sort((a, b) => {
    if (a.isReady !== b.isReady) return a.isReady ? -1 : 1;
    return a.hoursRemaining - b.hoursRemaining;
  });

  history.sort((a, b) => (Date.parse(b.resolvedAt || b.createdAt) || 0) - (Date.parse(a.resolvedAt || a.createdAt) || 0));

  const readyCount = waiting.filter((i) => i.isReady).length;
  const totalSavedFromImpulses = history
    .filter((i) => i.status === 'redirected' || i.status === 'discarded')
    .reduce((sum, i) => sum + i.amountPrimary, 0);
  const totalRedirectedCount = history.filter((i) => i.status === 'redirected').length;
  const totalDaysSaved = history
    .filter((i) => i.status === 'redirected')
    .reduce((sum, i) => sum + Math.max(0, Number(i.savedDaysEstimate) || 0), 0);

  return {
    primaryCurrency: primary,
    waiting,
    readyCount,
    history,
    totalSavedFromImpulses,
    totalRedirectedCount,
    totalDaysSaved,
    recommendedDebt,
    recommendedGoal,
  };
}

/**
 * 3. Weekly 2-minute check-in summary with category pacing alerts, due dates, and streak.
 */
export function buildWeeklyCheckInSummary(state, selectedMonthKey, referenceDate = new Date()) {
  const todayStart = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const todayISO = toLocalISODate(todayStart);
  const currentMonthKey = todayISO.slice(0, 7);
  const health = computeFinancialHealth(state, currentMonthKey);
  const primary = health.primaryCurrency;
  const rates = state?.settings?.exchangeRates || {};
  const thresholdPrimary = convertAmount(
    Number(state?.settings?.antExpenseThresholdUSD ?? 15),
    'USD',
    primary,
    rates
  );
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const rawDebts = Array.isArray(state?.debts) ? state.debts : [];
  const activeDebts = rawDebts.filter((d) => Number(d.balance) > 0);
  const checkIns = Array.isArray(state?.weeklyCheckIns) ? state.weeklyCheckIns : [];
  const weekKey = getISOWeekKey(todayStart);

  const completedWeeks = new Set(checkIns.map((w) => w.weekKey).filter(Boolean));
  const isCompletedThisWeek = completedWeeks.has(weekKey);
  const lastCheckIn = checkIns.length
    ? [...checkIns].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0]
    : null;

  // Compute consecutive weekly streak backwards from current week (or previous week if today isn't completed yet)
  let weeklyStreak = 0;
  const cursor = new Date(todayStart.getTime());
  if (!isCompletedThisWeek) {
    cursor.setDate(cursor.getDate() - 7);
  }
  while (completedWeeks.has(getISOWeekKey(cursor)) && weeklyStreak < 52) {
    weeklyStreak += 1;
    cursor.setDate(cursor.getDate() - 7);
  }

  // Category pacing alerts vs 3-month prior average (excluding fixed vivienda & deuda)
  const dayOfMonth = todayStart.getDate();
  const daysInMonth = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 0).getDate();
  const monthProgress = Math.max(0.25, dayOfMonth / daysInMonth);
  const prev3Months = [
    shiftMonth(currentMonthKey, -1),
    shiftMonth(currentMonthKey, -2),
    shiftMonth(currentMonthKey, -3),
  ];

  const curCatTotals = new Map();
  const prevCatTotals = new Map(); // catId -> Map(monthKey -> sum)

  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    const mKey = getMonthKey(tx.date);
    const catId = tx.categoryId || 'otros_gastos';
    if (catId === 'vivienda' || catId === 'deuda') continue;
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);

    if (mKey === currentMonthKey) {
      curCatTotals.set(catId, (curCatTotals.get(catId) || 0) + amt);
    } else if (prev3Months.includes(mKey)) {
      if (!prevCatTotals.has(catId)) prevCatTotals.set(catId, new Map());
      const mMap = prevCatTotals.get(catId);
      mMap.set(mKey, (mMap.get(mKey) || 0) + amt);
    }
  }

  const minDiffPrimary = convertAmount(15, 'USD', primary, rates);
  const categoryAlerts = [];
  for (const [catId, currentAmt] of curCatTotals.entries()) {
    const mMap = prevCatTotals.get(catId);
    if (!mMap || mMap.size === 0) continue;
    let sumPrev = 0;
    for (const val of mMap.values()) sumPrev += val;
    const avg3m = sumPrev / mMap.size;
    if (avg3m <= 0) continue;
    const projected = currentAmt / monthProgress;
    if (projected >= avg3m * 1.2 && projected - avg3m >= minDiffPrimary) {
      const cat = getCategoryById(catId, state?.customCategories);
      const excessPct = Math.round(((projected - avg3m) / avg3m) * 100);
      categoryAlerts.push({
        categoryId: catId,
        name: cat.name,
        color: cat.color,
        currentAmt,
        avg3m,
        projected,
        excessPct,
      });
    }
  }
  categoryAlerts.sort((a, b) => b.excessPct - a.excessPct);
  const topCategoryAlerts = categoryAlerts.slice(0, 3);

  // Upcoming due dates in next 7 days
  const dueThisWeek = activeDebts
    .filter((d) => d.dueDay !== null && d.dueDay !== undefined && Number.isInteger(Number(d.dueDay)))
    .map((d) => {
      const daysUntilDue = computeDaysUntilDueDay(d.dueDay, todayStart);
      const minPrimary = convertAmount(d.minimumPayment, d.currency || primary, primary, rates);
      return {
        id: d.id,
        name: d.name,
        dueDay: Number(d.dueDay),
        daysUntilDue,
        minimumPayment: Math.max(0, Number(d.minimumPayment) || 0),
        currency: d.currency || primary,
        minPrimary,
      };
    })
    .filter((d) => d.daysUntilDue !== null && d.daysUntilDue <= 7)
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);
  const totalDueThisWeek = dueThisWeek.reduce((s, d) => s + d.minPrimary, 0);

  // Last 7 days snapshot
  const start7Date = new Date(todayStart.getTime());
  start7Date.setDate(start7Date.getDate() - 6);
  const start7ISO = toLocalISODate(start7Date);

  let last7DaysExpenses = 0;
  let last7DaysAntCount = 0;
  let last7DaysAntTotal = 0;
  let weeklyDebtPaid = 0;
  for (const tx of transactions) {
    if (tx.type !== 'expense') continue;
    if (!tx.date || tx.date < start7ISO || tx.date > todayISO) continue;
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);
    last7DaysExpenses += amt;
    if (tx.categoryId === 'deuda') {
      weeklyDebtPaid += amt;
    }
    const cat = getCategoryById(tx.categoryId, state?.customCategories);
    const isAnt = amt > 0 && amt <= thresholdPrimary && (Boolean(cat.isAntCandidate) || tx.bucket === 'want');
    if (isAnt) {
      last7DaysAntCount += 1;
      last7DaysAntTotal += amt;
    }
  }

  const coolingQueue = evaluateCoolingQueue(state, currentMonthKey, referenceDate);
  const readyCoolingCount = coolingQueue.readyCount;
  const budgets = evaluateCategoryBudgets(state, currentMonthKey);
  const cardEval = evaluateCreditCards(state, currentMonthKey, referenceDate);

  // Unified early alerts (max 5, ordered by urgency)
  const earlyAlerts = [];
  if (health.metrics.remainingFreeMoney < 0) {
    earlyAlerts.push({
      severity: 'danger',
      title: `Déficit proyectado de ${formatMoney(Math.abs(health.metrics.remainingFreeMoney), primary)}`,
      detail: 'Tus gastos + mínimos de deuda superan tus ingresos del mes.',
      route: '#movimientos',
    });
  }
  const topBudgetAlert = budgets.items.find((b) => b.status === 'over' || b.status === 'warn');
  if (topBudgetAlert) {
    earlyAlerts.push({
      severity: topBudgetAlert.status === 'over' ? 'danger' : 'warn',
      title:
        topBudgetAlert.status === 'over'
          ? `Tope superado en ${topBudgetAlert.name} (${Math.round(topBudgetAlert.pct)}%)`
          : `${topBudgetAlert.name} al ${Math.round(topBudgetAlert.pct)}% de su tope`,
      detail: `Gastaste ${formatMoney(topBudgetAlert.spentPrimary, primary)} de ${formatMoney(topBudgetAlert.limitPrimary, primary)}.`,
      route: '#movimientos',
    });
  }
  const alertCard = cardEval.cards.find(
    (c) => c.utilizationPct >= 75 || (c.statementThisMonthUnpaid > 0 && c.daysUntilDue !== null && c.daysUntilDue <= 7)
  );
  if (alertCard) {
    const isDueSoon = alertCard.statementThisMonthUnpaid > 0 && alertCard.daysUntilDue !== null && alertCard.daysUntilDue <= 7;
    earlyAlerts.push({
      severity: alertCard.utilizationPct >= 85 || (isDueSoon && alertCard.daysUntilDue <= 2) ? 'danger' : 'warn',
      title: isDueSoon
        ? `Resumen ${alertCard.name} vence ${alertCard.daysUntilDue === 0 ? 'hoy' : `en ${alertCard.daysUntilDue}d`}`
        : `Cupo alto en ${alertCard.name} (${Math.round(alertCard.utilizationPct)}%)`,
      detail: isDueSoon
        ? `Pendiente: ${formatMoney(alertCard.statementThisMonthUnpaid, alertCard.currency)}.`
        : `Usado ${formatMoney(alertCard.usedLimit, alertCard.currency)} de ${formatMoney(alertCard.creditLimit, alertCard.currency)}.`,
      route: '#tarjetas',
    });
  }
  if (dueThisWeek.length > 0) {
    const firstDue = dueThisWeek[0];
    earlyAlerts.push({
      severity: firstDue.daysUntilDue <= 2 ? 'danger' : 'warn',
      title: `${dueThisWeek.length} ${dueThisWeek.length === 1 ? 'vencimiento' : 'vencimientos'} esta semana (${formatMoney(totalDueThisWeek, primary)})`,
      detail: `Próximo: ${firstDue.name} ${firstDue.daysUntilDue === 0 ? 'vence hoy' : `en ${firstDue.daysUntilDue} ${firstDue.daysUntilDue === 1 ? 'día' : 'días'}`}.`,
      route: '#deudas',
    });
  }
  if (readyCoolingCount > 0) {
    earlyAlerts.push({
      severity: 'info',
      title: `${readyCoolingCount} ${readyCoolingCount === 1 ? 'compra lista' : 'compras listas'} en Pausa 48h`,
      detail: 'Ya pasaron las 48h: decidí si descartás, redirigís a deuda/meta o comprás.',
      route: '#pausa',
    });
  }
  if (topCategoryAlerts.length > 0) {
    const top = topCategoryAlerts[0];
    earlyAlerts.push({
      severity: 'warn',
      title: `${top.name} va +${top.excessPct}% arriba de tu ritmo`,
      detail: `Llevás ${formatMoney(top.currentAmt, primary)} vs promedio ${formatMoney(top.avg3m, primary)}/mes.`,
      route: '#movimientos',
    });
  }
  if (health.metrics.income > 0 && health.buckets.wantPct > 30) {
    earlyAlerts.push({
      severity: 'warn',
      title: `Deseos en ${Math.round(health.buckets.wantPct)}% de tu ingreso`,
      detail: 'Arriba del 30% recomendado por la regla 50/30/20.',
      route: '#movimientos',
    });
  }

  return {
    primaryCurrency: primary,
    weekKey,
    isCompletedThisWeek,
    lastCheckIn,
    weeklyStreak,
    categoryAlerts: topCategoryAlerts,
    dueThisWeek,
    totalDueThisWeek,
    last7DaysExpenses,
    last7DaysAntCount,
    last7DaysAntTotal,
    weeklyDebtPaid,
    debtPaidOffPercent: health.metrics.paidOffPercent,
    totalDebtPaidOff: health.metrics.totalDebtPaidOff,
    activeDebtsCount: activeDebts.length,
    readyCoolingCount,
    earlyAlerts: earlyAlerts.slice(0, 4),
  };
}

/**
 * 4. Correlates emotional check-in moods with same-day ant & discretionary spending.
 */
export function analyzeMoodSpendingCorrelation(state) {
  const primary = state?.settings?.primaryCurrency || 'USD';
  const rates = state?.settings?.exchangeRates || {};
  const thresholdPrimary = convertAmount(
    Number(state?.settings?.antExpenseThresholdUSD ?? 15),
    'USD',
    primary,
    rates
  );
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const checkIns = Array.isArray(state?.pulseCheckIns) ? state.pulseCheckIns : [];

  // Aggregate daily expenses
  const byDate = new Map();
  for (const tx of transactions) {
    if (tx.type !== 'expense' || !tx.date) continue;
    const amt = convertAmount(tx.amount, tx.currency || primary, primary, rates);
    const cat = getCategoryById(tx.categoryId, state?.customCategories);
    const isWant = (tx.bucket || cat.bucket) === 'want';
    const isAnt = amt > 0 && amt <= thresholdPrimary && (Boolean(cat.isAntCandidate) || isWant);

    const prev = byDate.get(tx.date) || { total: 0, want: 0, ant: 0, count: 0 };
    prev.total += amt;
    if (isWant) prev.want += amt;
    if (isAnt) prev.ant += amt;
    prev.count += 1;
    byDate.set(tx.date, prev);
  }

  // Track unique days per mood so duplicate check-ins on the same day don't skew averages
  const moodDays = new Map();
  Object.keys(MOOD_META).forEach((k) => moodDays.set(k, new Map()));

  for (const p of checkIns) {
    if (!MOOD_META[p.mood] || !p.date) continue;
    const dayStats = byDate.get(p.date) || { total: 0, want: 0, ant: 0, count: 0 };
    moodDays.get(p.mood).set(p.date, dayStats);
  }

  const byMood = Object.values(MOOD_META).map((meta) => {
    const entries = Array.from(moodDays.get(meta.id).values());
    const days = entries.length;
    const sumAnt = entries.reduce((s, e) => s + e.ant, 0);
    const sumWant = entries.reduce((s, e) => s + e.want, 0);
    const sumTotal = entries.reduce((s, e) => s + e.total, 0);
    return {
      ...meta,
      days,
      avgAnt: days > 0 ? sumAnt / days : 0,
      avgWant: days > 0 ? sumWant / days : 0,
      avgTotal: days > 0 ? sumTotal / days : 0,
    };
  });

  const stressEntries = [
    ...Array.from(moodDays.get('estresado').values()),
    ...Array.from(moodDays.get('impulsivo').values()),
  ];
  const calmEntries = [
    ...Array.from(moodDays.get('tranquilo').values()),
    ...Array.from(moodDays.get('control').values()),
  ];

  const stressDays = stressEntries.length;
  const calmDays = calmEntries.length;
  const stressAvgAnt = stressDays ? stressEntries.reduce((s, e) => s + e.ant, 0) / stressDays : 0;
  const calmAvgAnt = calmDays ? calmEntries.reduce((s, e) => s + e.ant, 0) / calmDays : 0;
  const stressAvgWant = stressDays ? stressEntries.reduce((s, e) => s + e.want, 0) / stressDays : 0;
  const calmAvgWant = calmDays ? calmEntries.reduce((s, e) => s + e.want, 0) / calmDays : 0;

  let diffPercent = 0;
  if (calmAvgAnt > 0.01) {
    diffPercent = Math.round(((stressAvgAnt - calmAvgAnt) / calmAvgAnt) * 100);
  } else if (stressAvgAnt > 0.01) {
    diffPercent = 100;
  }

  const hasEnoughData = checkIns.length >= 2 && stressDays > 0 && calmDays > 0;
  let triggerInsight = '';
  let triggerLevel = 'neutral';

  if (!hasEnoughData) {
    triggerInsight =
      'Registrá al menos 1 día "Tranquilo / En control" y 1 día "Estresado / Impulsivo" para detectar si tus emociones disparan gastos hormiga.';
  } else if (stressAvgAnt > calmAvgAnt * 1.2 && stressAvgAnt > 0) {
    triggerLevel = 'warn';
    const compareText =
      calmAvgAnt > 0.01
        ? `(+${diffPercent}% más que en calma: ${formatMoney(calmAvgAnt, primary)}/día)`
        : `(vs ${formatMoney(0, primary)}/día en calma)`;
    triggerInsight = `En días estresado o impulsivo tu gasto hormiga promedia ${formatMoney(stressAvgAnt, primary)}/día ${compareText}. Activá la Pausa de 48h cuando notes ese estado.`;
  } else if (calmAvgAnt > stressAvgAnt * 1.2 && calmAvgAnt > 0) {
    triggerLevel = 'ok';
    triggerInsight = `Buen control bajo presión: en días estresados gastaste menos en hormiga (${formatMoney(stressAvgAnt, primary)}/día) que en calma (${formatMoney(calmAvgAnt, primary)}/día).`;
  } else {
    triggerLevel = 'ok';
    triggerInsight = `Tus gastos hormiga se mantienen estables entre estados de calma (${formatMoney(calmAvgAnt, primary)}/día) y estrés (${formatMoney(stressAvgAnt, primary)}/día).`;
  }

  const recentCheckInsWithSpend = [...checkIns]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 8)
    .map((p) => {
      const dayStats = byDate.get(p.date) || { total: 0, want: 0, ant: 0, count: 0 };
      return {
        ...p,
        dayAntSpend: dayStats.ant,
        dayTotalSpend: dayStats.total,
        dayTxCount: dayStats.count,
      };
    });

  return {
    primaryCurrency: primary,
    byMood,
    stressAvgAnt,
    calmAvgAnt,
    stressAvgWant,
    calmAvgWant,
    diffPercent,
    hasEnoughData,
    triggerLevel,
    triggerInsight,
    recentCheckInsWithSpend,
    totalCheckIns: checkIns.length,
  };
}

/**
 * 5. Computes real monetary progress & debt-acceleration impact for habit challenges.
 */
export function computeChallengesImpact(state) {
  const primary = state?.settings?.primaryCurrency || 'USD';
  const rates = state?.settings?.exchangeRates || {};
  const extraMonthly = Math.max(0, Number(state?.debtExtraMonthly) || 0);
  const rawDebts = Array.isArray(state?.debts) ? state.debts : [];
  const activeDebts = rawDebts.filter((d) => Number(d.balance) > 0);
  const goals = Array.isArray(state?.goals) ? state.goals : [];

  const debtPlan = simulateDebtPayoff(rawDebts, extraMonthly, primary, rates);
  const recStrategy = debtPlan.recommendedStrategy || 'avalanche';
  const basePlan = debtPlan[recStrategy] || debtPlan.avalanche;

  const recommendedDebt = activeDebts.length
    ? [...activeDebts]
        .map((d) => ({
          ...d,
          balancePrimary: convertAmount(d.balance, d.currency || primary, primary, rates),
        }))
        .sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0) || b.balancePrimary - a.balancePrimary)[0]
    : null;
  const recommendedGoal = goals.find((g) => g.isEmergencyFund) || goals[0] || null;

  let totalEarnedPrimary = 0;
  let totalAvailableToRedirectPrimary = 0;
  let totalTransferredPrimary = 0;

  const items = (Array.isArray(state?.challenges) ? state.challenges : []).map((ch) => {
    const doneCount = Array.isArray(ch.completedDates) ? ch.completedDates.length : 0;
    const targetDays = Math.max(1, Number(ch.targetDays) || 1);
    const pct = Math.min(100, Math.round((doneCount / targetDays) * 100));
    const estimatedMonthlySavingPrimary = convertAmount(
      ch.estimatedMonthlySavingUSD || 0,
      'USD',
      primary,
      rates
    );
    const perDaySavingPrimary = estimatedMonthlySavingPrimary / targetDays;
    const earnedSoFarPrimary = Math.min(estimatedMonthlySavingPrimary, doneCount * perDaySavingPrimary);
    const alreadyTransferredPrimary = Math.max(0, Number(ch.transferredAmountPrimary) || 0);
    const availableToRedirectPrimary = Math.max(0, earnedSoFarPrimary - alreadyTransferredPrimary);

    totalEarnedPrimary += earnedSoFarPrimary;
    totalAvailableToRedirectPrimary += availableToRedirectPrimary;
    totalTransferredPrimary += alreadyTransferredPrimary;

    let daysSavedIfFull = 0;
    let interestSavedIfFull = 0;
    if (activeDebts.length > 0 && estimatedMonthlySavingPrimary > 0) {
      const boostPlan = simulateDebtWithCustomSchedule(
        rawDebts,
        () => extraMonthly + estimatedMonthlySavingPrimary,
        recStrategy,
        primary,
        rates
      );
      interestSavedIfFull = Math.max(0, basePlan.totalInterest - boostPlan.totalInterest);
      daysSavedIfFull = Math.max(0, (basePlan.months - boostPlan.months) * 30);
    }

    return {
      ...ch,
      doneCount,
      pct,
      estimatedMonthlySavingPrimary,
      perDaySavingPrimary,
      earnedSoFarPrimary,
      alreadyTransferredPrimary,
      availableToRedirectPrimary,
      daysSavedIfFull,
      interestSavedIfFull,
    };
  });

  return {
    primaryCurrency: primary,
    items,
    totalEarnedPrimary,
    totalAvailableToRedirectPrimary,
    totalTransferredPrimary,
    recommendedDebt,
    recommendedGoal,
  };
}
