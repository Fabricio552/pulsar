/**
 * Decision Engine — Pure financial calculators for:
 * 1. "¿Me lo puedo permitir?" (cash or installments, traffic light + debt delay impact)
 * 2. "¿Dónde mando un extra?" (mini-cushion vs Avalanche vs Snowball)
 * 3. 6-month installments & upcoming due dates projection
 */

import { convertAmount, formatMoney, formatMonthLabel, getTodayISO, shiftMonth } from '../state/currencies.js';
import { computeFinancialHealth } from './healthScore.js';
import {
  computeDaysUntilDueDay,
  simulateDebtPayoff,
  simulateDebtWithCustomSchedule,
} from './debtPlanner.js';

function formatDelayLabel(months) {
  const m = Math.max(0, Number(months) || 0);
  if (m === 0) return 'Sin atraso';
  if (m === 1) return '+1 mes';
  return `+${m} meses`;
}

/**
 * Evaluates a potential purchase (single payment or installments) against free money,
 * emergency cushion, and debt payoff timeline.
 */
export function evaluatePurchaseDecision(state, selectedMonthKey, input = {}) {
  const health = computeFinancialHealth(state, selectedMonthKey);
  const primary = health.primaryCurrency;
  const rates = state?.settings?.exchangeRates || {};
  const extraMonthly = Math.max(0, Number(state?.debtExtraMonthly) || 0);
  const rawDebts = Array.isArray(state?.debts) ? state.debts : [];
  const activeDebts = rawDebts.filter((d) => Number(d.balance) > 0);

  const amountRaw = Math.max(0, Number(input.amount) || 0);
  const currency = input.currency || primary;
  const amountPrimary = convertAmount(amountRaw, currency, primary, rates);
  const installments = Math.max(1, Math.min(60, Math.round(Number(input.installments) || 1)));
  const description = String(input.description || '').trim();
  const monthlyImpact = amountPrimary / installments;

  const freeMoneyBefore = health.metrics.remainingFreeMoney;
  const freeMoneyAfter = freeMoneyBefore - monthlyImpact;
  const monthlyCapacityBefore = health.metrics.monthlyFreeCapacity;
  const monthlyCapacityAfter = monthlyCapacityBefore - monthlyImpact;
  const emergencyMonths = health.metrics.emergencyMonths;
  const debtToIncomeRatio = health.metrics.debtToIncomeRatio;

  const baseSim = simulateDebtPayoff(rawDebts, extraMonthly, primary, rates);
  const recStrategy = baseSim.recommendedStrategy || 'avalanche';
  const basePlan = baseSim[recStrategy] || baseSim.avalanche;

  let debtDelayMonths = 0;
  let debtDelayDays = 0;
  let debtNewPayoffLabel = basePlan.payoffDateLabel;
  let extraInterestFromDelay = 0;
  let opportunityInterestSaved = 0;
  let opportunityDaysFaster = 0;

  if (activeDebts.length > 0 && amountPrimary > 0) {
    // Purchase scenario: reduces extra debt payment during the installment window.
    // If monthlyImpact exceeds remaining free money, simulate the shortfall as revolving debt at highest APR (or 36%).
    const shortfall = Math.max(0, monthlyImpact - Math.max(0, freeMoneyBefore));
    const purchaseDebts = rawDebts.map((d) => ({ ...d }));
    if (shortfall > 0.01) {
      const targetDebt = [...purchaseDebts]
        .filter((d) => Number(d.balance) > 0)
        .sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0))[0];
      const shortfallInDebtCurrency = targetDebt
        ? convertAmount(shortfall, primary, targetDebt.currency || primary, rates)
        : shortfall;
      if (targetDebt) {
        targetDebt.balance = Number(targetDebt.balance) + shortfallInDebtCurrency;
      } else {
        purchaseDebts.push({
          id: '__sim_shortfall',
          name: 'Financiación estimada',
          balance: shortfall,
          apr: 36,
          minimumPayment: Math.max(10, shortfall * 0.05),
          currency: primary,
        });
      }
    }

    const reducedSchedule = (month) => {
      if (month <= installments) {
        return Math.max(0, extraMonthly - monthlyImpact);
      }
      return extraMonthly;
    };

    const purchaseSim = simulateDebtWithCustomSchedule(
      purchaseDebts,
      reducedSchedule,
      recStrategy,
      primary,
      rates
    );

    debtDelayMonths = Math.max(0, purchaseSim.months - basePlan.months);
    debtDelayDays = Math.round(debtDelayMonths * 30);
    debtNewPayoffLabel = purchaseSim.payoffDateLabel;
    extraInterestFromDelay = Math.max(0, purchaseSim.totalInterest - basePlan.totalInterest);

    // Opportunity scenario: sending that same money to debt instead of buying
    const boostSchedule = (month) => {
      if (installments === 1) {
        return month === 1 ? extraMonthly + amountPrimary : extraMonthly;
      }
      return month <= installments ? extraMonthly + monthlyImpact : extraMonthly;
    };
    const boostSim = simulateDebtWithCustomSchedule(
      rawDebts,
      boostSchedule,
      recStrategy,
      primary,
      rates
    );
    opportunityInterestSaved = Math.max(0, basePlan.totalInterest - boostSim.totalInterest);
    opportunityDaysFaster = Math.max(0, (basePlan.months - boostSim.months) * 30);
  }

  // Traffic light verdict
  let verdict = 'green';
  let verdictLabel = 'Sí, te lo podés permitir';
  let summary = '';

  const isHeavyDebtLoad = activeDebts.length > 0 && debtToIncomeRatio > 0.35;

  if (
    amountPrimary <= 0
  ) {
    verdict = 'green';
    verdictLabel = 'Ingresá un monto para evaluar';
    summary = 'Cargá el precio y si es al contado o en cuotas para ver el impacto real en tus números.';
  } else if (
    freeMoneyAfter < 0 ||
    (installments > 1 && monthlyCapacityAfter < 0) ||
    (isHeavyDebtLoad && monthlyImpact > Math.max(0, freeMoneyBefore) * 0.25)
  ) {
    verdict = 'red';
    verdictLabel = 'Te conviene esperar';
    if (freeMoneyAfter < 0) {
      summary = `Esta ${installments > 1 ? `cuota de ${formatMoney(monthlyImpact, primary)}/mes` : `compra`} supera tu dinero libre actual (${formatMoney(freeMoneyBefore, primary)}) y te dejaría en déficit de ${formatMoney(Math.abs(freeMoneyAfter), primary)}.`;
    } else if (installments > 1 && monthlyCapacityAfter < 0) {
      summary = `Aunque hoy tengas caja, una cuota fija de ${formatMoney(monthlyImpact, primary)}/mes por ${installments} meses deja tu capacidad mensual en negativo.`;
    } else {
      summary = `Tus deudas ya consumen el ${Math.round(debtToIncomeRatio * 100)}% de tus ingresos. Sumar este gasto aumenta el riesgo de refinanciar o atrasarte.`;
    }
  } else if (
    emergencyMonths < 1 ||
    (activeDebts.length > 0 && (debtDelayMonths >= 1 || monthlyImpact > freeMoneyBefore * 0.4)) ||
    monthlyImpact > freeMoneyBefore * 0.5
  ) {
    verdict = 'yellow';
    verdictLabel = 'Con cautela';
    const reasons = [];
    if (emergencyMonths < 1) {
      reasons.push(`tu mini-colchón cubre ${emergencyMonths.toFixed(1)} meses (menos de 1 mes)`);
    }
    if (activeDebts.length > 0 && debtDelayMonths >= 1) {
      reasons.push(`atrasa tu libertad de deudas ${formatDelayLabel(debtDelayMonths)}`);
    }
    if (monthlyImpact > freeMoneyBefore * 0.4) {
      reasons.push(`usa más del 40% de tu dinero libre del mes`);
    }
    summary = `Es pagable sin entrar en negativo, pero ${reasons.join(' y ')}. Te quedarían ${formatMoney(freeMoneyAfter, primary)} libres este mes.`;
  } else {
    verdict = 'green';
    verdictLabel = 'Sí, te lo podés permitir';
    summary = `Después de ${installments > 1 ? `la cuota de ${formatMoney(monthlyImpact, primary)}/mes` : 'este gasto'}, seguirías con ${formatMoney(freeMoneyAfter, primary)} libres y un colchón de ${emergencyMonths.toFixed(1)} meses.`;
  }

  // Concrete alternatives
  const alternatives = [];
  if (amountPrimary > 0) {
    if (activeDebts.length > 0 && opportunityInterestSaved > 1) {
      const targetName = baseSim.highestAprDebt?.name || 'tu deuda más cara';
      alternatives.push(
        `Si mandás ${formatMoney(amountPrimary, primary)} a "${targetName}", ahorrás aprox. ${formatMoney(opportunityInterestSaved, primary)} en intereses${opportunityDaysFaster > 0 ? ` y salís ~${opportunityDaysFaster} días antes` : ''}.`
      );
    }
    if (verdict !== 'green') {
      const saveMonths = Math.max(2, Math.min(6, freeMoneyBefore > 0 ? Math.ceil(amountPrimary / Math.max(1, freeMoneyBefore * 0.4)) : 3));
      const perMonth = amountPrimary / saveMonths;
      alternatives.push(
        `Ahorralo antes de comprar: separando ${formatMoney(perMonth, primary)}/mes lo pagás al contado en ${saveMonths} meses sin sumar riesgo.`
      );
      alternatives.push(
        'Aplicá la pausa de 48 horas antes de confirmar si no es una necesidad urgente.'
      );
    } else if (installments === 1) {
      alternatives.push(
        'Registrá el movimiento apenas lo hagas para mantener tu dinero libre y tu Score al día.'
      );
    } else {
      alternatives.push(
        `Asegurate de que no tenga interés oculto (si el CFT supera ${baseSim.highestAprDebt ? `${baseSim.highestAprDebt.apr}%` : 'la inflación esperada'}, evaluá contado).`
      );
    }
  }

  return {
    description,
    primaryCurrency: primary,
    amountRaw,
    currency,
    amountPrimary,
    installments,
    monthlyImpact,
    freeMoneyBefore,
    freeMoneyAfter,
    monthlyCapacityAfter,
    emergencyMonths,
    activeDebtCount: activeDebts.length,
    debtDelayMonths,
    debtDelayDays,
    debtDelayLabel: formatDelayLabel(debtDelayMonths),
    debtBasePayoffLabel: basePlan.payoffDateLabel,
    debtNewPayoffLabel,
    extraInterestFromDelay,
    opportunityInterestSaved,
    opportunityDaysFaster,
    verdict,
    verdictLabel,
    summary,
    alternatives,
  };
}

/**
 * Compares putting a surplus (one-time or monthly) into:
 * 1. Emergency mini-cushion / fund
 * 2. Highest-APR debt (Avalanche)
 * 3. Smallest-balance debt (Snowball)
 */
export function evaluateSurplusAllocation(state, selectedMonthKey, input = {}) {
  const health = computeFinancialHealth(state, selectedMonthKey);
  const primary = health.primaryCurrency;
  const rates = state?.settings?.exchangeRates || {};
  const extraMonthly = Math.max(0, Number(state?.debtExtraMonthly) || 0);
  const rawDebts = Array.isArray(state?.debts) ? state.debts : [];
  const activeDebts = rawDebts.filter((d) => Number(d.balance) > 0);

  const amountRaw = Math.max(0, Number(input.amount) || 0);
  const currency = input.currency || primary;
  const amountPrimary = convertAmount(amountRaw, currency, primary, rates);
  const frequency = input.frequency === 'monthly' ? 'monthly' : 'once';

  const essAvg = Math.max(1, health.metrics.essentialMonthlyAvg);
  const curEmerg = health.metrics.emergencyFundTotal;
  const curEmergMonths = health.metrics.emergencyMonths;
  const projectedAddedEmerg = frequency === 'monthly' ? amountPrimary * 3 : amountPrimary;
  const newEmergTotal = curEmerg + projectedAddedEmerg;
  const newEmergMonths = newEmergTotal / essAvg;
  const reachesOneMonth = curEmergMonths < 1 && newEmergMonths >= 1;
  const reachesThreeMonths = curEmergMonths < 3 && newEmergMonths >= 3;

  const extraSchedule =
    frequency === 'monthly'
      ? () => extraMonthly + amountPrimary
      : (month) => (month === 1 ? extraMonthly + amountPrimary : extraMonthly);

  const baseAva = simulateDebtWithCustomSchedule(rawDebts, () => extraMonthly, 'avalanche', primary, rates);
  const boostAva = simulateDebtWithCustomSchedule(rawDebts, extraSchedule, 'avalanche', primary, rates);

  const baseSnow = simulateDebtWithCustomSchedule(rawDebts, () => extraMonthly, 'snowball', primary, rates);
  const boostSnow = simulateDebtWithCustomSchedule(rawDebts, extraSchedule, 'snowball', primary, rates);

  const highestAprDebt = activeDebts.length
    ? [...activeDebts]
        .map((d) => ({
          ...d,
          balancePrimary: convertAmount(d.balance, d.currency || primary, primary, rates),
        }))
        .sort((a, b) => (Number(b.apr) || 0) - (Number(a.apr) || 0) || b.balancePrimary - a.balancePrimary)[0]
    : null;

  const smallestDebt = activeDebts.length
    ? [...activeDebts]
        .map((d) => ({
          ...d,
          balancePrimary: convertAmount(d.balance, d.currency || primary, primary, rates),
          minPrimary: convertAmount(d.minimumPayment, d.currency || primary, primary, rates),
        }))
        .sort((a, b) => a.balancePrimary - b.balancePrimary || (Number(b.apr) || 0) - (Number(a.apr) || 0))[0]
    : null;

  const snowClearsSmallestNow =
    Boolean(smallestDebt) && frequency === 'once' && amountPrimary >= smallestDebt.balancePrimary - 0.01;

  const avaInterestSaved = Math.max(0, baseAva.totalInterest - boostAva.totalInterest);
  const avaMonthsSaved = Math.max(0, baseAva.months - boostAva.months);
  const snowInterestSaved = Math.max(0, baseSnow.totalInterest - boostSnow.totalInterest);
  const snowMonthsSaved = Math.max(0, baseSnow.months - boostSnow.months);

  const options = [
    {
      id: 'emergency',
      title: curEmergMonths < 1 ? 'Mini-colchón anti-recaída' : 'Fondo de emergencia',
      subtitle:
        frequency === 'monthly'
          ? `Proyección en 3 meses: +${formatMoney(projectedAddedEmerg, primary)}`
          : `Suma ${formatMoney(amountPrimary, primary)} líquidos hoy`,
      primaryMetric: `${curEmergMonths.toFixed(1)} → ${newEmergMonths.toFixed(1)} meses`,
      secondaryNote: reachesOneMonth
        ? '¡Completás tu primer mes de gastos esenciales!'
        : reachesThreeMonths
          ? '¡Alcanzás el hito clave de 3 meses!'
          : `Meta actual: ${health.metrics.emergencyTargetMonths} meses (${formatMoney(essAvg * health.metrics.emergencyTargetMonths, primary)}).`,
      available: true,
    },
    {
      id: 'avalanche',
      title: 'Avalancha (deuda más cara)',
      subtitle: highestAprDebt
        ? `Atacar "${highestAprDebt.name}" (${highestAprDebt.apr}% TNA)`
        : 'Sin deudas activas',
      primaryMetric: activeDebts.length ? `Ahorrás ${formatMoney(avaInterestSaved, primary)}` : '—',
      secondaryNote: activeDebts.length
        ? avaMonthsSaved > 0
          ? `Salís ${avaMonthsSaved} ${avaMonthsSaved === 1 ? 'mes' : 'meses'} antes (${boostAva.payoffDateLabel}).`
          : `Reduce intereses y capital desde el mes 1.`
        : 'No tenés deudas activas hoy.',
      interestSaved: avaInterestSaved,
      monthsSaved: avaMonthsSaved,
      available: activeDebts.length > 0,
    },
    {
      id: 'snowball',
      title: 'Bola de Nieve (deuda más chica)',
      subtitle: smallestDebt
        ? `Atacar "${smallestDebt.name}" (${formatMoney(smallestDebt.balancePrimary, primary)})`
        : 'Sin deudas activas',
      primaryMetric: snowClearsSmallestNow
        ? `¡La liquidás hoy!`
        : activeDebts.length
          ? `Ahorrás ${formatMoney(snowInterestSaved, primary)}`
          : '—',
      secondaryNote: snowClearsSmallestNow
        ? `Liberás ${formatMoney(smallestDebt.minPrimary, primary)}/mes fijos de inmediato.`
        : activeDebts.length
          ? snowMonthsSaved > 0
            ? `Salís ${snowMonthsSaved} ${snowMonthsSaved === 1 ? 'mes' : 'meses'} antes (${boostSnow.payoffDateLabel}).`
            : 'Te acerca a cerrar una cuota y ganar impulso.'
          : 'No tenés deudas activas hoy.',
      interestSaved: snowInterestSaved,
      monthsSaved: snowMonthsSaved,
      clearsDebtNow: snowClearsSmallestNow,
      available: activeDebts.length > 0,
    },
  ];

  let recommendedId = 'emergency';
  let recommendationReason = '';

  if (!activeDebts.length) {
    recommendedId = 'emergency';
    recommendationReason = 'Sin deudas activas, fortalecer tu fondo de emergencia es la mejor jugada de seguridad.';
  } else if (curEmergMonths < 1) {
    recommendedId = 'emergency';
    recommendationReason = `Tu colchón cubre menos de 1 mes (${curEmergMonths.toFixed(1)}). Completarlo primero evita que un imprevisto te obligue a endeudarte de nuevo.`;
  } else if (snowClearsSmallestNow) {
    recommendedId = 'snowball';
    recommendationReason = `Con este monto cancelás "${smallestDebt.name}" hoy mismo y liberás ${formatMoney(smallestDebt.minPrimary, primary)}/mes para acelerar el resto.`;
  } else if (
    avaInterestSaved > 0 &&
    (avaInterestSaved - snowInterestSaved) / Math.max(1, avaInterestSaved) < 0.05
  ) {
    recommendedId = 'snowball';
    recommendationReason =
      'La diferencia en intereses entre ambos métodos es menor al 5%; Bola de Nieve te da una victoria más rápida.';
  } else {
    recommendedId = 'avalanche';
    recommendationReason = `Avalancha maximiza tu ahorro: evitás ${formatMoney(avaInterestSaved, primary)} en intereses atacando "${highestAprDebt?.name}".`;
  }

  return {
    primaryCurrency: primary,
    amountRaw,
    amountPrimary,
    frequency,
    recommendedId,
    recommendationReason,
    options,
  };
}

/**
 * Projects monthly minimum debt commitments over the next N months,
 * honoring remaining installments and simulated payoff timing.
 */
export function buildInstallmentsProjection(
  debts,
  primaryCurrency = 'USD',
  exchangeRates = {},
  monthsAhead = 6,
  extraMonthlyPayment = 0
) {
  const safeMonths = Math.max(1, Math.min(24, Math.round(Number(monthsAhead) || 6)));
  const baseMonthKey = getTodayISO().slice(0, 7);
  const activeDebts = (Array.isArray(debts) ? debts : [])
    .filter((d) => Number(d.balance) > 0)
    .map((d) => {
      const minPrimary = convertAmount(d.minimumPayment, d.currency || primaryCurrency, primaryCurrency, exchangeRates);
      const balancePrimary = convertAmount(d.balance, d.currency || primaryCurrency, primaryCurrency, exchangeRates);
      const totalInst =
        Number.isInteger(Number(d.totalInstallments)) && Number(d.totalInstallments) > 0
          ? Number(d.totalInstallments)
          : null;
      const paidInst = totalInst ? Math.min(totalInst, Math.max(0, Number(d.paidInstallments) || 0)) : 0;
      const remainingInst = totalInst ? Math.max(0, totalInst - paidInst) : null;
      return {
        id: d.id,
        name: d.name,
        currency: d.currency || primaryCurrency,
        rawMinimumPayment: Math.max(0, Number(d.minimumPayment) || 0),
        minPrimary: Math.max(0, minPrimary),
        balancePrimary: Math.max(0, balancePrimary),
        dueDay: d.dueDay ?? null,
        totalInstallments: totalInst,
        paidInstallments: paidInst,
        remainingInstallments: remainingInst,
      };
    });

  // Also get payoff month estimates for debts without fixed installments
  const sim = simulateDebtPayoff(debts, extraMonthlyPayment, primaryCurrency, exchangeRates);
  const recOrder = sim[sim.recommendedStrategy]?.payoffOrder || [];
  const payoffMonthMap = new Map(recOrder.map((p) => [p.id, p.paidOffMonth]));

  const months = [];
  for (let idx = 1; idx <= safeMonths; idx += 1) {
    const monthKey = shiftMonth(baseMonthKey, idx - 1);
    let totalCommitted = 0;
    let activeCount = 0;
    const endingDebts = [];
    let freedNextMonth = 0;

    for (const d of activeDebts) {
      const endByInstallments = d.remainingInstallments !== null ? d.remainingInstallments : null;
      const endBySim = payoffMonthMap.get(d.id) ?? null;
      const effectiveEnd =
        endByInstallments !== null && endBySim !== null
          ? Math.min(endByInstallments, endBySim)
          : endByInstallments !== null
            ? endByInstallments
            : endBySim;

      const isActiveThisMonth = effectiveEnd === null || idx <= effectiveEnd;
      if (isActiveThisMonth) {
        totalCommitted += d.minPrimary;
        activeCount += 1;
        if (effectiveEnd === idx) {
          endingDebts.push({
            id: d.id,
            name: d.name,
            freedMonthly: d.minPrimary,
          });
          freedNextMonth += d.minPrimary;
        }
      }
    }

    months.push({
      monthIndex: idx,
      monthKey,
      label: formatMonthLabel(monthKey, true),
      fullLabel: formatMonthLabel(monthKey, false),
      totalCommitted,
      activeDebtsCount: activeCount,
      endingDebts,
      freedNextMonth,
    });
  }

  const today = new Date();
  const upcomingDueDebts = activeDebts
    .filter((d) => d.dueDay !== null && Number.isInteger(Number(d.dueDay)))
    .map((d) => ({
      id: d.id,
      name: d.name,
      dueDay: Number(d.dueDay),
      daysUntilDue: computeDaysUntilDueDay(d.dueDay, today),
      minimumPayment: d.rawMinimumPayment,
      currency: d.currency,
      minPrimary: d.minPrimary,
      remainingInstallments: d.remainingInstallments,
    }))
    .sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  const totalDueNext10Days = upcomingDueDebts
    .filter((d) => d.daysUntilDue <= 10)
    .reduce((s, d) => s + d.minPrimary, 0);

  const maxCommitted = Math.max(1, ...months.map((m) => m.totalCommitted));

  return {
    primaryCurrency,
    months,
    maxCommitted,
    upcomingDueDebts,
    totalDueNext10Days,
  };
}
