/**
 * Financial Health Score engine (0-100), 50/30/20 breakdown, 6-month series,
 * and top-3 prioritized actionable recommendations.
 */

import { convertAmount, formatMoney, formatMonthLabel, getMonthKey, shiftMonth } from '../state/currencies.js';
import { getCategoryById } from '../state/categories.js';
import { detectFinancialLeaks } from './leakDetector.js';
import { simulateDebtPayoff } from './debtPlanner.js';
import { evaluateCreditCards } from './creditCardEngine.js';

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function getHealthTier(score) {
  if (score >= 80) {
    return {
      key: 'fortaleza',
      label: 'Fortaleza financiera',
      color: '#059669',
      summary: 'Excelente equilibrio entre ahorro, respaldo y control de deudas.',
    };
  }
  if (score >= 60) {
    return {
      key: 'saludable',
      label: 'Saludable',
      color: '#0D9468',
      summary: 'Vas por muy buen camino; pequeños ajustes pueden llevarte al siguiente nivel.',
    };
  }
  if (score >= 40) {
    return {
      key: 'construccion',
      label: 'En construcción',
      color: '#D97706',
      summary: 'Tenés bases armadas, pero hay margen claro para fortalecer ahorro o bajar fugas.',
    };
  }
  return {
    key: 'alerta',
    label: 'En alerta',
    color: '#DC2626',
    summary: 'Priorizá frenar fugas, armar un colchón inicial y ordenar tus compromisos.',
  };
}

export function computeFinancialHealth(state, selectedMonthKey) {
  const settings = state?.settings || {};
  const primary = settings.primaryCurrency || 'USD';
  const rates = settings.exchangeRates || {};
  const emergencyTargetMonths = Math.max(1, Number(settings.emergencyMonthsTarget || 6));
  const transactions = Array.isArray(state?.transactions) ? state.transactions : [];
  const goals = Array.isArray(state?.goals) ? state.goals : [];
  const debts = Array.isArray(state?.debts) ? state.debts : [];
  const challenges = Array.isArray(state?.challenges) ? state.challenges : [];
  const checkIns = Array.isArray(state?.pulseCheckIns) ? state.pulseCheckIns : [];

  const monthTxs = transactions.filter((t) => getMonthKey(t.date) === selectedMonthKey);

  let income = 0;
  let expenses = 0;
  let explicitSavings = 0;
  let need = 0;
  let want = 0;
  let monthlyDebtPaidInTxs = 0;
  const catTotals = new Map();

  for (const tx of monthTxs) {
    const amountPrimary = convertAmount(tx.amount, tx.currency, primary, rates);
    const cat = getCategoryById(tx.categoryId, state?.customCategories);
    const bucket = tx.bucket || cat.bucket;

    if (tx.type === 'income') {
      income += amountPrimary;
    } else if (tx.type === 'saving') {
      explicitSavings += amountPrimary;
    } else {
      expenses += amountPrimary;
      if (tx.categoryId === 'deuda' && !tx.isCardPayment) monthlyDebtPaidInTxs += amountPrimary;
      if (bucket === 'need') need += amountPrimary;
      else if (bucket === 'saving') explicitSavings += amountPrimary;
      else want += amountPrimary;

      const prev = catTotals.get(cat.id) || {
        categoryId: cat.id,
        name: cat.name,
        color: cat.color,
        bucket,
        amount: 0,
      };
      prev.amount += amountPrimary;
      catTotals.set(cat.id, prev);
    }
  }

  const netCashflow = income - expenses;
  const effectiveSavings = Math.max(explicitSavings, netCashflow);
  const savingsRate = income > 0 ? clamp(effectiveSavings / income, -1, 1) : 0;

  // Compute 3-month average essential (need) spending for emergency fund coverage
  const recent3Months = [
    shiftMonth(selectedMonthKey, -2),
    shiftMonth(selectedMonthKey, -1),
    selectedMonthKey,
  ];
  const monthlyEssentials = [];
  for (const mKey of recent3Months) {
    const mNeeds = transactions
      .filter((t) => t.type === 'expense' && getMonthKey(t.date) === mKey)
      .reduce((sum, t) => {
        const cat = getCategoryById(t.categoryId, state?.customCategories);
        const b = t.bucket || cat.bucket;
        return b === 'need' ? sum + convertAmount(t.amount, t.currency, primary, rates) : sum;
      }, 0);
    if (mNeeds > 0) monthlyEssentials.push(mNeeds);
  }
  const essentialMonthlyAvg = monthlyEssentials.length
    ? monthlyEssentials.reduce((a, b) => a + b, 0) / monthlyEssentials.length
    : need > 0
      ? need
      : expenses > 0
        ? expenses * 0.65
        : 1000;

  const emergencyGoalTotal = goals
    .filter((g) => g.isEmergencyFund)
    .reduce((sum, g) => sum + convertAmount(g.currentAmount, g.currency || primary, primary, rates), 0);

  const emergencyCategorySavings = transactions
    .filter((t) => t.type === 'saving' && t.categoryId === 'fondo_emergencia')
    .reduce((sum, t) => sum + convertAmount(t.amount, t.currency, primary, rates), 0);

  const emergencyFundTotal = emergencyGoalTotal > 0 ? emergencyGoalTotal : emergencyCategorySavings;
  const emergencyMonths = essentialMonthlyAvg > 0 ? emergencyFundTotal / essentialMonthlyAvg : 0;

  // Monthly debt minimums vs income
  const activeDebts = debts.filter((d) => Number(d.balance) > 0);
  const monthlyDebtMinimums = activeDebts.reduce(
    (sum, d) => sum + convertAmount(d.minimumPayment, d.currency || primary, primary, rates),
    0
  );
  const totalDebtBalance = activeDebts.reduce(
    (sum, d) => sum + convertAmount(d.balance, d.currency || primary, primary, rates),
    0
  );
  const debtToIncomeRatio = income > 0 ? monthlyDebtMinimums / income : monthlyDebtMinimums > 0 ? 1 : 0;
  const debtZone = debtToIncomeRatio > 0.35 ? 'danger' : debtToIncomeRatio >= 0.15 ? 'warn' : 'ok';

  // Credit card unpaid statement for this month (no double-counting once paid)
  const cardEval = evaluateCreditCards(state, selectedMonthKey);
  const unpaidCardStatement = cardEval.totalUnpaidStatementPrimary;

  // Free-money & anti-relapse mini-cushion calculations without double-counting paid debts
  const essentialNonDebt = Math.max(0, need - monthlyDebtPaidInTxs);
  const unpaidDebtMinimums = Math.max(0, monthlyDebtMinimums - monthlyDebtPaidInTxs);
  const committedMonthlyOutflow = essentialNonDebt + Math.max(monthlyDebtMinimums, monthlyDebtPaidInTxs) + unpaidCardStatement;
  const monthlyFreeCapacity = income - committedMonthlyOutflow;
  const remainingFreeMoney = income - expenses - unpaidDebtMinimums - unpaidCardStatement;
  const miniEmergencyTarget = essentialMonthlyAvg;
  const miniEmergencyCompleted = emergencyMonths >= 1;

  const debtPlan = simulateDebtPayoff(debts, state?.debtExtraMonthly || 0, primary, rates);
  const recommendedPlan = debtPlan[debtPlan.recommendedStrategy] || debtPlan.avalanche;
  const debtPayoffDateLabel = activeDebts.length ? recommendedPlan.payoffDateLabel : 'Sin deudas activas';
  const debtPayoffMonths = activeDebts.length ? recommendedPlan.months : 0;

  // Leaks & Habits
  const leaks = detectFinancialLeaks(state, selectedMonthKey);
  const antShareOfIncome =
    income > 0 ? leaks.antExpenses.monthlyTotal / income : leaks.antExpenses.monthlyTotal > 0 ? 0.2 : 0;

  // 50/30/20 proportions relative to income (or total outflow if income = 0)
  const baseOut = income > 0 ? income : Math.max(1, need + want + explicitSavings);
  const needPct = (need / baseOut) * 100;
  const wantPct = (want / baseOut) * 100;
  const savingPct = (Math.max(0, effectiveSavings) / baseOut) * 100;

  // --- Sub-scores (sum = 0..100) ---
  const hasAnyData = monthTxs.length > 0 || emergencyFundTotal > 0 || activeDebts.length > 0;

  // 1. Tasa de ahorro (0 - 25 pts): 20%+ gets full 25
  const savingsScore = !hasAnyData
    ? 0
    : Math.round(clamp(savingsRate / 0.2, 0, 1) * 25);

  // 2. Fondo de emergencia (0 - 25 pts): reaching emergencyTargetMonths gets 25; 3m already gets ~15
  const emergencyRatio = emergencyMonths / emergencyTargetMonths;
  const emergencyScore = Math.round(clamp(emergencyRatio, 0, 1) * 25);

  // 3. Equilibrio 50/30/20 (0 - 20 pts)
  let balanceScore = 0;
  if (monthTxs.length > 0 && income > 0) {
    const needExcess = Math.max(0, needPct - 50);
    const wantExcess = Math.max(0, wantPct - 30);
    const savingGap = Math.max(0, 20 - savingPct);
    const penalty = needExcess * 0.45 + wantExcess * 0.5 + savingGap * 0.4;
    balanceScore = Math.round(clamp(20 - penalty, 0, 20));
  }

  // 4. Carga de deudas (0 - 15 pts): <= 10% DTI = 15, >= 40% DTI = 0
  let debtScore = 15;
  if (!hasAnyData) {
    debtScore = 0;
  } else if (activeDebts.length > 0) {
    if (debtToIncomeRatio <= 0.1) debtScore = 15;
    else if (debtToIncomeRatio >= 0.4) debtScore = 0;
    else debtScore = Math.round(15 * (1 - (debtToIncomeRatio - 0.1) / 0.3));
  }

  // 5. Hábitos y control de fugas (0 - 15 pts): 10 pts ant-expense control + 5 pts active habits
  let leakControlScore = 0;
  if (monthTxs.length > 0) {
    leakControlScore = antShareOfIncome <= 0.03 ? 10 : Math.round(clamp(10 * (1 - (antShareOfIncome - 0.03) / 0.12), 0, 10));
  }
  const activeChallengesCount = challenges.filter((c) => c.active).length;
  const redirectedCoolingCount = (Array.isArray(state?.coolingItems) ? state.coolingItems : []).filter(
    (c) => c.status === 'redirected'
  ).length;
  const weeklyDoneCount = Array.isArray(state?.weeklyCheckIns) ? state.weeklyCheckIns.length : 0;
  const totalCheckInDays =
    challenges.reduce((s, c) => s + (c.completedDates?.length || 0), 0) +
    checkIns.length +
    redirectedCoolingCount +
    weeklyDoneCount;
  const habitActivityScore = Math.min(5, (activeChallengesCount > 0 ? 2 : 0) + Math.min(3, totalCheckInDays));
  const habitsScore = hasAnyData ? clamp(leakControlScore + habitActivityScore, 0, 15) : 0;

  const score = clamp(
    savingsScore + emergencyScore + balanceScore + debtScore + habitsScore,
    0,
    100
  );
  const tier = getHealthTier(score);

  const subScores = [
    {
      id: 'savings',
      label: 'Tasa de ahorro',
      points: savingsScore,
      maxPoints: 25,
      valueLabel: `${Math.round(Math.max(0, savingsRate) * 100)}%`,
      targetLabel: 'Meta: 20%+',
    },
    {
      id: 'emergency',
      label: 'Fondo de emergencia',
      points: emergencyScore,
      maxPoints: 25,
      valueLabel: `${emergencyMonths.toFixed(1)} meses`,
      targetLabel: `Meta: ${emergencyTargetMonths} meses`,
    },
    {
      id: 'balance',
      label: 'Equilibrio 50/30/20',
      points: balanceScore,
      maxPoints: 20,
      valueLabel: `${Math.round(needPct)}/${Math.round(wantPct)}/${Math.round(savingPct)}`,
      targetLabel: 'Ideal: 50/30/20',
    },
    {
      id: 'debt',
      label: 'Carga de deudas',
      points: debtScore,
      maxPoints: 15,
      valueLabel: activeDebts.length ? `${Math.round(debtToIncomeRatio * 100)}% del ingreso` : 'Sin deudas',
      targetLabel: 'Ideal: <10%',
    },
    {
      id: 'habits',
      label: 'Control de fugas y hábitos',
      points: habitsScore,
      maxPoints: 15,
      valueLabel: `${Math.round(antShareOfIncome * 100)}% hormiga`,
      targetLabel: 'Ideal: <3% + hábitos',
    },
  ];

  // --- Top 3 Prioritized Action Items ---
  const candidates = [];

  if (!hasAnyData) {
    candidates.push({
      priority: 100,
      title: 'Registrá tus primeros ingresos y gastos del mes',
      detail: 'Cargá tu sueldo y tus gastos fijos o importá un extracto CSV para calcular tu diagnóstico real.',
      ctaLabel: 'Ir a Movimientos',
      route: '#movimientos',
      impact: 'Activa tu Score 0–100',
    });
  } else {
    if (activeDebts.length > 0 && emergencyMonths < 1) {
      const missing1m = Math.max(0, essentialMonthlyAvg - emergencyFundTotal);
      candidates.push({
        priority: 96,
        title: `Armá tu mini-colchón de 1 mes (${formatMoney(essentialMonthlyAvg, primary, { compact: true })})`,
        detail: `Hoy cubrís ${emergencyMonths.toFixed(1)} meses. Juntar ${formatMoney(missing1m, primary)} evita volver a tarjetear ante un imprevisto.`,
        ctaLabel: 'Aportar a Emergencia',
        route: '#metas',
        impact: 'Anti-recaída · +6 pts',
      });
    } else if (emergencyMonths < 3) {
      const target3m = essentialMonthlyAvg * 3;
      const missing = Math.max(0, target3m - emergencyFundTotal);
      candidates.push({
        priority: 95 - emergencyScore,
        title: `Fortalecé tu colchón hacia 3 meses de gastos (${formatMoney(target3m, primary, { compact: true })})`,
        detail: `Hoy cubrís ${emergencyMonths.toFixed(1)} meses. Te faltan ${formatMoney(missing, primary)} para tu primer gran hito de tranquilidad.`,
        ctaLabel: 'Aportar a Emergencia',
        route: '#metas',
        impact: '+8 a +12 pts',
      });
    }

    if (leaks.antExpenses.monthlyTotal > 0 && (antShareOfIncome > 0.03 || leaks.antExpenses.count >= 4)) {
      candidates.push({
        priority: 85 - leakControlScore,
        title: `Recortá ${formatMoney(leaks.antExpenses.monthlyTotal * 0.4, primary)}/mes en gastos hormiga`,
        detail: `Detectamos ${leaks.antExpenses.count} compras pequeñas este mes (${formatMoney(leaks.antExpenses.annualTotal, primary)}/año).`,
        ctaLabel: 'Ver Radar de Fugas',
        route: '#movimientos',
        impact: '+4 a +7 pts',
      });
    }

    if (leaks.subscriptions.items.length > 0) {
      const reviewSubs = leaks.subscriptions.items.filter((s) => s.status !== 'keep');
      candidates.push({
        priority: reviewSubs.length > 0 ? 82 : 68,
        title:
          reviewSubs.length > 0
            ? `Cancelá las ${reviewSubs.length} suscripciones marcadas para revisar`
            : `Auditá tus ${leaks.subscriptions.items.length} suscripciones (${formatMoney(leaks.subscriptions.monthlyTotal, primary)}/mes)`,
        detail:
          reviewSubs.length > 0
            ? `Podés liberar ${formatMoney(leaks.subscriptions.potentialSavingsMonthly, primary)} al mes (${formatMoney(leaks.subscriptions.potentialSavingsMonthly * 12, primary)} al año).`
            : `Representan ${formatMoney(leaks.subscriptions.annualTotal, primary)} al año. Marcá las que menos uses.`,
        ctaLabel: 'Auditar suscripciones',
        route: '#movimientos',
        impact: '+3 a +6 pts',
      });
    }

    if (activeDebts.length > 0) {
      const topAprDebt = [...activeDebts].sort((a, b) => b.apr - a.apr)[0];
      candidates.push({
        priority: 90 - debtScore,
        title: `Acelerá "${topAprDebt.name}" (${topAprDebt.apr}% TNA)`,
        detail: `Estás quemando ${formatMoney(debtPlan.monthlyInterestBurn, primary)}/mes en intereses sobre ${formatMoney(totalDebtBalance, primary)}. Registrá tu próximo pago o simulá un extra.`,
        ctaLabel: 'Ver plan de deudas',
        route: '#deudas',
        impact: '+5 a +10 pts',
      });
    }

    if (savingsRate < 0.2 && income > 0) {
      const gapTo20 = Math.max(0, income * 0.2 - effectiveSavings);
      candidates.push({
        priority: 80 - savingsScore,
        title: `Subí tu ahorro en ${formatMoney(gapTo20, primary)}/mes para llegar al 20%`,
        detail: `Tu tasa de ahorro actual es ${Math.round(Math.max(0, savingsRate) * 100)}%. Automatizar un monto apenas cobrás reduce el esfuerzo.`,
        ctaLabel: 'Activar reto de ahorro',
        route: '#coach',
        impact: '+5 a +9 pts',
      });
    }

    if (wantPct > 32 && income > 0) {
      candidates.push({
        priority: 72,
        title: `Bajá deseos del ${Math.round(wantPct)}% hacia el 30% recomendado`,
        detail: `Un ajuste moderado en salidas o compras libera margen directo para tus metas.`,
        ctaLabel: 'Consultar al Coach',
        route: '#coach',
        impact: '+3 a +5 pts',
      });
    }
  }

  const actionPlan = candidates
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);

  // --- 6-month series ending at selectedMonthKey ---
  const monthlySeries = [];
  for (let i = 5; i >= 0; i -= 1) {
    const mKey = shiftMonth(selectedMonthKey, -i);
    let mInc = 0;
    let mExp = 0;
    for (const tx of transactions) {
      if (getMonthKey(tx.date) !== mKey) continue;
      const amt = convertAmount(tx.amount, tx.currency, primary, rates);
      if (tx.type === 'income') mInc += amt;
      else if (tx.type === 'expense') mExp += amt;
    }
    monthlySeries.push({
      monthKey: mKey,
      label: formatMonthLabel(mKey, true),
      income: mInc,
      expenses: mExp,
      net: mInc - mExp,
    });
  }

  const categoryBreakdown = Array.from(catTotals.values())
    .sort((a, b) => b.amount - a.amount)
    .map((item) => ({
      ...item,
      percent: expenses > 0 ? (item.amount / expenses) * 100 : 0,
    }));

  return {
    selectedMonthKey,
    primaryCurrency: primary,
    hasAnyData,
    score,
    tier,
    subScores,
    metrics: {
      income,
      expenses,
      explicitSavings,
      effectiveSavings,
      netCashflow,
      savingsRate,
      essentialMonthlyAvg,
      emergencyFundTotal,
      emergencyMonths,
      emergencyTargetMonths,
      totalDebtBalance,
      totalOriginalDebtBalance: debtPlan.totalOriginalBalance,
      totalDebtPaidOff: debtPlan.totalPaidOff,
      paidOffPercent: debtPlan.paidOffPercent,
      monthlyInterestBurn: debtPlan.monthlyInterestBurn,
      monthlyDebtMinimums,
      monthlyDebtPaidInTxs,
      unpaidDebtMinimums,
      unpaidCardStatement,
      creditCardUsedPrimary: cardEval.totalUsedPrimary,
      committedMonthlyOutflow,
      monthlyFreeCapacity,
      remainingFreeMoney,
      miniEmergencyTarget,
      miniEmergencyCompleted,
      debtZone,
      debtToIncomeRatio,
      debtPayoffDateLabel,
      debtPayoffMonths,
    },
    buckets: {
      need,
      want,
      saving: Math.max(0, effectiveSavings),
      needPct,
      wantPct,
      savingPct,
    },
    leaks,
    actionPlan,
    monthlySeries,
    categoryBreakdown,
  };
}
