/**
 * Pulsar Coach: 100% local, private, offline analytical financial coach.
 */

import { convertAmount, formatMoney, formatMonthLabel } from '../state/currencies.js';
import { normalizeText } from '../state/categories.js';
import { computeFinancialHealth } from './healthScore.js';
import { simulateDebtPayoff } from './debtPlanner.js';
import { evaluatePurchaseDecision } from './decisionEngine.js';
import {
  analyzeMoodSpendingCorrelation,
  buildWeeklyCheckInSummary,
  computeDailyFreeBudget,
  evaluateCoolingQueue,
} from './habitsEngine.js';
import {
  computeMonthComparison,
  evaluateCategoryBudgets,
  evaluateRecurringTemplates,
} from './planningEngine.js';
import { evaluateCreditCards } from './creditCardEngine.js';

export function buildFinancialContextSummary(state, selectedMonthKey) {
  const health = computeFinancialHealth(state, selectedMonthKey);
  const p = health.primaryCurrency;
  const debtPlan = simulateDebtPayoff(
    state.debts,
    state.debtExtraMonthly || 0,
    p,
    state.settings.exchangeRates
  );

  const topSubs = health.leaks.subscriptions.items
    .slice(0, 5)
    .map((s) => `${s.displayName} (${formatMoney(s.monthlyEstimate, p)}/mes)`)
    .join(', ');

  const goalsSummary = (state.goals || [])
    .map((g) => {
      const cur = convertAmount(g.currentAmount, g.currency || p, p, state.settings.exchangeRates);
      const tgt = convertAmount(g.targetAmount, g.currency || p, p, state.settings.exchangeRates);
      const pct = tgt > 0 ? Math.round((cur / tgt) * 100) : 0;
      return `${g.name}: ${formatMoney(cur, p)} / ${formatMoney(tgt, p)} (${pct}%)`;
    })
    .join('; ');

  const daily = computeDailyFreeBudget(state, selectedMonthKey);
  const cooling = evaluateCoolingQueue(state, selectedMonthKey);
  const budgets = evaluateCategoryBudgets(state, selectedMonthKey);
  const recurring = evaluateRecurringTemplates(state, selectedMonthKey);
  const cardEval = evaluateCreditCards(state, selectedMonthKey);

  return [
    `Mes analizado: ${formatMonthLabel(selectedMonthKey)} | Moneda principal: ${p}`,
    `Score de Salud Financiera: ${health.score}/100 (${health.tier.label})`,
    `Ingresos del mes: ${formatMoney(health.metrics.income, p)} | Gastos: ${formatMoney(health.metrics.expenses, p)} | Dinero libre real: ${formatMoney(health.metrics.remainingFreeMoney, p)} | Tasa de ahorro: ${Math.round(health.metrics.savingsRate * 100)}%`,
    `Libre hoy: ${formatMoney(daily.freeToday, p)} (cupo diario ${formatMoney(daily.dailyBaseBudget, p)}, faltan ${daily.daysRemaining} días para el cobro del ${daily.nextPaydayLabel})`,
    `Pausa 48h: ${cooling.waiting.length} en espera (${cooling.readyCount} listas) | Salvado de impulsos: ${formatMoney(cooling.totalSavedFromImpulses, p)}`,
    `Tarjetas de crédito: ${cardEval.cards.length} (cupo usado ${formatMoney(cardEval.totalUsedPrimary, p)} / ${formatMoney(cardEval.totalLimitPrimary, p)}, resumen pendiente ${formatMoney(cardEval.totalUnpaidStatementPrimary, p)})`,
    `Presupuestos por categoría: ${budgets.items.length} configurados (${budgets.overCount} excedidos, ${budgets.warnCount} en alerta ≥80%) | Plantillas pendientes: ${recurring.pendingCount}`,
    `Regla 50/30/20 actual: Necesidades ${Math.round(health.buckets.needPct)}% / Deseos ${Math.round(health.buckets.wantPct)}% / Ahorro ${Math.round(health.buckets.savingPct)}%`,
    `Fondo de emergencia: ${formatMoney(health.metrics.emergencyFundTotal, p)} (${health.metrics.emergencyMonths.toFixed(1)} meses de gastos esenciales, meta ${health.metrics.emergencyTargetMonths} meses)`,
    `Gastos hormiga del mes: ${health.leaks.antExpenses.count} compras = ${formatMoney(health.leaks.antExpenses.monthlyTotal, p)} (${formatMoney(health.leaks.antExpenses.annualTotal, p)}/año)`,
    `Suscripciones detectadas: ${health.leaks.subscriptions.count} por ${formatMoney(health.leaks.subscriptions.monthlyTotal, p)}/mes (${topSubs || 'ninguna'})`,
    `Deudas activas: ${debtPlan.activeCount} por ${formatMoney(debtPlan.totalDebtBalance, p)} | Avance pagado: ${Math.round(debtPlan.paidOffPercent)}% | Intereses quemados/mes: ${formatMoney(debtPlan.monthlyInterestBurn, p)} | Estrategia recomendada: ${debtPlan.recommendedStrategy === 'avalanche' ? 'Avalancha' : 'Bola de nieve'} (ahorra ${formatMoney(debtPlan.interestSavedAvalancheVsMin, p)} en intereses vs mínimos)`,
    `Metas: ${goalsSummary || 'Sin metas'}`,
    `Top prioridades: ${health.actionPlan.map((a) => a.title).join(' | ')}`,
  ].join('\n');
}

function extractRequestedAmount(question) {
  const match = /(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(question);
  if (!match) return null;
  const raw = match[1];
  const cleaned = raw.includes(',') && !raw.includes('.') ? raw.replace(',', '.') : raw.replace(/,/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function extractInstallmentsCount(question) {
  const match = /en\s+(\d{1,2})\s+cuotas?/i.exec(String(question || ''));
  if (!match) return 1;
  const count = Number(match[1]);
  return Number.isInteger(count) && count >= 2 && count <= 60 ? count : 1;
}

export function answerLocally(question, state, selectedMonthKey) {
  const q = normalizeText(question);
  const health = computeFinancialHealth(state, selectedMonthKey);
  const p = health.primaryCurrency;
  const debtPlan = simulateDebtPayoff(
    state.debts,
    state.debtExtraMonthly || 0,
    p,
    state.settings.exchangeRates
  );

  // 1. Affordability check ("¿Puedo gastar / comprar X [en N cuotas]?")
  if (
    q.includes('puedo') ||
    q.includes('permitir') ||
    q.includes('comprar') ||
    q.includes('alcanza') ||
    q.includes('gastar')
  ) {
    const requested = extractRequestedAmount(question);
    if (requested !== null) {
      const installments = extractInstallmentsCount(question);
      const decision = evaluatePurchaseDecision(state, selectedMonthKey, {
        amount: requested,
        currency: p,
        installments,
      });

      const badgeText =
        decision.verdict === 'red'
          ? 'Semáforo Rojo'
          : decision.verdict === 'yellow'
            ? 'Semáforo Amarillo'
            : 'Semáforo Verde';

      const lines = [
        `Diagnóstico para ${formatMoney(requested, p)}${installments > 1 ? ` en ${installments} cuotas (${formatMoney(decision.monthlyImpact, p)}/mes)` : ''}: **${decision.verdictLabel} (${badgeText})**.`,
        decision.summary,
      ];

      if (decision.activeDebtCount > 0) {
        lines.push(
          `**Impacto en tus deudas:** ${decision.debtDelayMonths > 0 ? `te atrasa ${decision.debtDelayLabel} (nueva fecha estimada: ${decision.debtNewPayoffLabel})` : 'no atrasa tu fecha estimada de libertad de deudas'}.`
        );
      }

      if (decision.alternatives.length > 0) {
        lines.push(`**Sugerencia:** ${decision.alternatives[0]}`);
      }

      return lines.join('\n\n');
    }
  }

  // 2. Score improvement
  if (q.includes('score') || q.includes('puntaje') || q.includes('subo') || q.includes('mejorar')) {
    const actions = health.actionPlan
      .map((a, i) => `${i + 1}. **${a.title}** (${a.impact}) — ${a.detail}`)
      .join('\n');
    return (
      `Tu **Score de Salud Financiera es ${health.score}/100 (${health.tier.label})**.\n\n` +
      `Las 3 palancas de mayor impacto para subirlo este mes son:\n${actions}`
    );
  }

  // 3. Leaks / ant expenses / subscriptions
  if (
    q.includes('hormiga') ||
    q.includes('fuga') ||
    q.includes('suscrip') ||
    q.includes('donde se va') ||
    q.includes('plata') ||
    q.includes('dinero')
  ) {
    const ant = health.leaks.antExpenses;
    const subs = health.leaks.subscriptions;
    const topMerchants = ant.topMerchants
      .slice(0, 3)
      .map((m) => `${m.label} (${formatMoney(m.totalPrimary, p)})`)
      .join(', ');
    return (
      `Este mes detectamos **${formatMoney(ant.monthlyTotal + subs.monthlyTotal, p)}** entre fugas hormiga y suscripciones:\n\n` +
      `• **Gastos hormiga:** ${ant.count} compras pequeñas por **${formatMoney(ant.monthlyTotal, p)}** (${formatMoney(ant.annualTotal, p)} al año). Principales: ${topMerchants || 'sin registros menores este mes'}.\n` +
      `• **Suscripciones:** ${subs.count} servicios por **${formatMoney(subs.monthlyTotal, p)}/mes** (${formatMoney(subs.annualTotal, p)}/año).\n\n` +
      `Si reducís solo la mitad de tus gastos hormiga e invertís esa diferencia al 7% anual, en 5 años sumarías cerca de **${formatMoney(ant.fiveYearInvestedValue * 0.5, p)}**.`
    );
  }

  // 3b. Credit cards, available limit & installments
  if (
    q.includes('cupo') ||
    q.includes('limite de') ||
    q.includes('credito') ||
    q.includes('resumen tarjeta') ||
    q.includes('resumen de tarjeta') ||
    q.includes('pagar resumen') ||
    q.includes('cuotas') ||
    q.includes('tarjetas de')
  ) {
    const cardEval = evaluateCreditCards(state, selectedMonthKey);
    if (cardEval.cards.length > 0) {
      const cardLines = cardEval.cards
        .map(
          (c) =>
            `• **${c.name}:** Usado **${formatMoney(c.usedLimit, c.currency)}** / ${formatMoney(c.creditLimit, c.currency)} (${Math.round(c.utilizationPct)}%) · Disponible **${formatMoney(c.availableLimit, c.currency)}** · Resumen ${formatMonthLabel(selectedMonthKey)}: ${c.statementThisMonthUnpaid > 0 ? `${formatMoney(c.statementThisMonthUnpaid, c.currency)} pendiente` : 'sin pendiente'}`
        )
        .join('\n');
      return (
        `**Estado de tus tarjetas de crédito (${cardEval.cards.length}):**\n` +
        `Cupo total usado: **${formatMoney(cardEval.totalUsedPrimary, p)} / ${formatMoney(cardEval.totalLimitPrimary, p)}** (${Math.round(cardEval.overallUtilizationPct)}%) · Resumen pendiente del mes: **${formatMoney(cardEval.totalUnpaidStatementPrimary, p)}**.\n\n` +
        `${cardLines}\n\n` +
        `Podés registrar compras en cuotas y pagar resúmenes en **Metas y Deudas → Tarjetas**.`
      );
    }
  }

  // 4. Debt strategy
  if (q.includes('deuda') || q.includes('avalancha') || q.includes('nieve') || q.includes('tarjeta')) {
    if (!debtPlan.activeCount) {
      return `¡Excelente noticia! No tenés deudas activas registradas. Eso ya te da los 15/15 puntos en carga de deudas y te permite enfocar tu flujo neto en tu Fondo de Emergencia e inversiones.`;
    }
    return (
      `Tenés **${debtPlan.activeCount} deudas activas** por **${formatMoney(debtPlan.totalDebtBalance, p)}** (avance pagado: **${Math.round(debtPlan.paidOffPercent)}%**, mínimos: ${formatMoney(debtPlan.totalMinimumMonthly, p)}/mes, intereses quemados hoy: **${formatMoney(debtPlan.monthlyInterestBurn, p)}/mes**).\n\n` +
      `Con un aporte extra de **${formatMoney(debtPlan.extraMonthlyPayment, p)}/mes**:\n` +
      `• **Avalancha:** salís en **${debtPlan.avalanche.months} meses** (${debtPlan.avalanche.payoffDateLabel}) y ahorrás **${formatMoney(debtPlan.interestSavedAvalancheVsMin, p)}** en intereses frente a pagar solo mínimos.\n` +
      `• **Bola de Nieve:** salís en **${debtPlan.snowball.months} meses** y liquidás tu primera deuda en el mes ${debtPlan.snowball.payoffOrder[0]?.paidOffMonth ?? '-'}.\n\n` +
      `**Recomendación:** ${debtPlan.recommendationReason}`
    );
  }

  // 5. Emergency fund & goals
  if (q.includes('emergencia') || q.includes('colchon') || q.includes('meta') || q.includes('ahorro')) {
    return (
      `Tu **Fondo de Emergencia** actual es de **${formatMoney(health.metrics.emergencyFundTotal, p)}**, equivalente a **${health.metrics.emergencyMonths.toFixed(1)} meses** de gastos esenciales (tu meta configurada es ${health.metrics.emergencyTargetMonths} meses).\n\n` +
      `Tu tasa de ahorro de ${formatMonthLabel(selectedMonthKey)} está en **${Math.round(Math.max(0, health.metrics.savingsRate) * 100)}%** (${formatMoney(health.metrics.effectiveSavings, p)}). ` +
      (health.metrics.emergencyMonths < 3
        ? `Priorizá alcanzar los primeros 3 meses (${formatMoney(health.metrics.essentialMonthlyAvg * 3, p)}) antes de acelerar inversiones de largo plazo.`
        : `Ya superaste el umbral clave de 3 meses: podés repartir tu ahorro entre completar los ${health.metrics.emergencyTargetMonths} meses y tus demás metas.`)
    );
  }

  // 6a. Category budgets & limits
  if (
    q.includes('presupuesto') ||
    q.includes('tope') ||
    q.includes('limite') ||
    q.includes('categoria')
  ) {
    const budgets = evaluateCategoryBudgets(state, selectedMonthKey);
    if (!budgets.items.length) {
      return (
        `Todavía no configuraste topes por categoría.\n\n` +
        `Podés crearlos en **Movimientos y Fugas → Presupuestos del mes** (también funcionan con tus categorías personalizadas). ` +
        `Tu distribución actual **50/30/20** es ${Math.round(health.buckets.needPct)}% necesidades / ${Math.round(health.buckets.wantPct)}% deseos / ${Math.round(health.buckets.savingPct)}% ahorro.`
      );
    }
    const rows = budgets.items
      .slice(0, 5)
      .map((b) => {
        const flag = b.status === 'over' ? ' (EXCEDIDO)' : b.status === 'warn' ? ' (≥80%)' : '';
        return `• **${b.name}:** ${formatMoney(b.spentPrimary, p)} / ${formatMoney(b.limitPrimary, p)} (${Math.round(b.pct)}%)${flag}`;
      })
      .join('\n');
    return (
      `**Estado de tus presupuestos en ${formatMonthLabel(selectedMonthKey)}:**\n` +
      `Total usado: **${formatMoney(budgets.totalSpent, p)} / ${formatMoney(budgets.totalBudgeted, p)} (${Math.round(budgets.overallPct)}%)** · ${budgets.overCount} excedidos · ${budgets.warnCount} en alerta.\n\n` +
      rows
    );
  }

  // 6b. Month comparison & recurring templates
  if (
    q.includes('compar') ||
    q.includes('mes anterior') ||
    q.includes('recurrente') ||
    q.includes('plantilla')
  ) {
    const comp = computeMonthComparison(state, selectedMonthKey);
    const rec = evaluateRecurringTemplates(state, selectedMonthKey);
    const fmtDelta = (m) => {
      const sign = m.delta >= 0 ? '+' : '';
      const pctStr = m.deltaPct === null ? '' : ` (${sign}${Math.round(m.deltaPct)}%)`;
      return `${sign}${formatMoney(m.delta, p)}${pctStr}`;
    };
    return (
      `**Comparativa vs. ${formatMonthLabel(comp.prevMonthKey)}:**\n` +
      (comp.hasPrevData
        ? `• **Ingresos:** ${formatMoney(comp.income.current, p)} (${fmtDelta(comp.income)})\n` +
          `• **Gastos:** ${formatMoney(comp.expenses.current, p)} (${fmtDelta(comp.expenses)})\n` +
          `• **Flujo neto:** ${formatMoney(comp.net.current, p)} (${fmtDelta(comp.net)})\n` +
          `• **Gastos hormiga:** ${formatMoney(comp.antExpenses.current, p)} (${fmtDelta(comp.antExpenses)})\n\n`
        : 'Todavía no hay datos en el mes anterior para comparar.\n\n') +
      `**Plantillas recurrentes:** ${rec.pendingCount} ${rec.pendingCount === 1 ? 'pendiente' : 'pendientes'} de aplicar en ${formatMonthLabel(selectedMonthKey)}.`
    );
  }

  // 6c. 50/30/20 rule
  if (q.includes('50') || q.includes('30') || q.includes('20')) {
    return (
      `Tu distribución **50 / 30 / 20** en ${formatMonthLabel(selectedMonthKey)} es:\n\n` +
      `• **Necesidades:** ${Math.round(health.buckets.needPct)}% (${formatMoney(health.buckets.need, p)}) — Ideal: ≤ 50%\n` +
      `• **Deseos:** ${Math.round(health.buckets.wantPct)}% (${formatMoney(health.buckets.want, p)}) — Ideal: ≤ 30%\n` +
      `• **Ahorro:** ${Math.round(health.buckets.savingPct)}% (${formatMoney(health.buckets.saving, p)}) — Ideal: ≥ 20%\n\n` +
      (health.buckets.wantPct > 30
        ? `El ajuste más rápido está en Deseos: bajando ${Math.round(health.buckets.wantPct - 30)} puntos porcentuales recuperás margen directo para ahorro o deudas.`
        : `Tus porcentajes muestran un buen control de deseos.`)
    );
  }

  // 7. Daily "Libre hoy" budget
  if (
    q.includes('libre hoy') ||
    q.includes('por dia') ||
    q.includes('gastar hoy') ||
    q.includes('cobro')
  ) {
    const daily = computeDailyFreeBudget(state, selectedMonthKey);
    return (
      `Tu presupuesto diario **Libre hoy** es **${formatMoney(daily.freeToday, p)}** (${daily.statusLabel}).\n\n` +
      `• **Cupo diario base:** ${formatMoney(daily.dailyBaseBudget, p)} / día\n` +
      `• **Gastado variable hoy:** ${formatMoney(daily.spentTodayVariable, p)}\n` +
      `• **Próximo cobro:** ${daily.nextPaydayLabel} (faltan ${daily.daysRemaining} ${daily.daysRemaining === 1 ? 'día' : 'días'})\n\n` +
      `${daily.hint}`
    );
  }

  // 8. 48-hour cooling-off queue
  if (q.includes('48') || q.includes('pausa') || q.includes('impulso')) {
    const cooling = evaluateCoolingQueue(state, selectedMonthKey);
    const readyText =
      cooling.readyCount > 0
        ? `Tenés **${cooling.readyCount} ${cooling.readyCount === 1 ? 'compra lista' : 'compras listas'}** para decidir hoy.`
        : 'No tenés compras vencidas para decidir hoy.';
    return (
      `**Pausa de 48 horas (anti-impulso):**\n\n` +
      `• **En espera ahora:** ${cooling.waiting.length} ${cooling.waiting.length === 1 ? 'compra' : 'compras'}\n` +
      `• **Plata salvada de impulsos:** ${formatMoney(cooling.totalSavedFromImpulses, p)} (${cooling.totalRedirectedCount} redirigidas a deuda/meta${cooling.totalDaysSaved > 0 ? `, ~${cooling.totalDaysSaved} días de deuda ganados` : ''})\n\n` +
      `${readyText} Podés gestionarlas en **Hábitos y Coach → Ritmo diario y 48h**.`
    );
  }

  // 9. Weekly check-in & early alerts
  if (q.includes('seman') || q.includes('alerta') || q.includes('vence')) {
    const weekly = buildWeeklyCheckInSummary(state, selectedMonthKey);
    const catLine = weekly.categoryAlerts.length
      ? weekly.categoryAlerts
          .map((c) => `${c.name} (+${c.excessPct}% vs promedio)`)
          .join(', ')
      : 'ninguna categoría se está pasando de ritmo';
    const dueLine = weekly.dueThisWeek.length
      ? weekly.dueThisWeek
          .map((d) => `${d.name} (${d.daysUntilDue === 0 ? 'hoy' : `en ${d.daysUntilDue}d`})`)
          .join(', ')
      : 'sin vencimientos en los próximos 7 días';
    return (
      `**Resumen semanal (${weekly.weekKey}):** ${weekly.isCompletedThisWeek ? 'Check-in completado ✅' : 'Check-in pendiente (2 min)'}${weekly.weeklyStreak > 0 ? ` · Racha: ${weekly.weeklyStreak} sem.` : ''}\n\n` +
      `• **Categorías a vigilar:** ${catLine}\n` +
      `• **Vencimientos (7 días):** ${dueLine}\n` +
      `• **Últimos 7 días:** ${formatMoney(weekly.last7DaysExpenses, p)} gastados (${weekly.last7DaysAntCount} hormiga = ${formatMoney(weekly.last7DaysAntTotal, p)})${weekly.weeklyDebtPaid > 0 ? ` · ${formatMoney(weekly.weeklyDebtPaid, p)} pagados a deuda` : ''}`
    );
  }

  // 10. Emotional spending triggers
  if (
    q.includes('emocion') ||
    q.includes('estres') ||
    q.includes('disparador') ||
    q.includes('animo')
  ) {
    const corr = analyzeMoodSpendingCorrelation(state);
    const rows = corr.byMood
      .filter((m) => m.days > 0)
      .map((m) => `• **${m.label}** (${m.days}d): ${formatMoney(m.avgAnt, p)}/día en hormiga`)
      .join('\n');
    return (
      `**Cruce emocional con tus gastos:**\n\n` +
      `${corr.triggerInsight}\n\n` +
      (rows || 'Todavía no registraste check-ins emocionales.')
    );
  }

  // Default executive pulse check
  return (
    `Resumen rápido de tu salud financiera en **${formatMonthLabel(selectedMonthKey)}**:\n\n` +
    `• **Score:** ${health.score}/100 (${health.tier.label})\n` +
    `• **Flujo del mes:** Ingresos ${formatMoney(health.metrics.income, p)} vs Gastos ${formatMoney(health.metrics.expenses, p)} (neto ${formatMoney(health.metrics.netCashflow, p)})\n` +
    `• **Foco #1:** ${health.actionPlan[0]?.title || 'Seguí registrando tus movimientos.'}\n\n` +
    `Podés preguntarme cosas concretas como *"¿Puedo gastar 200 este mes?"*, *"¿Cómo subo mi score?"*, *"¿Dónde se me va la plata?"* o *"Avalancha vs Bola de Nieve"*.`
  );
}
