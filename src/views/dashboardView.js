/**
 * Dashboard View — Salud Financiera (Score 0-100, 5 sub-metrics, KPIs,
 * top 3 action items, 50/30/20 distribution, 6-month flow & category donut).
 */

import { escapeHtml, formatMoney, formatMonthLabel, shiftMonth } from '../state/currencies.js';
import { computeFinancialHealth } from '../engine/healthScore.js';
import { simulateDebtPayoff } from '../engine/debtPlanner.js';
import {
  buildWeeklyCheckInSummary,
  computeDailyFreeBudget,
} from '../engine/habitsEngine.js';
import {
  computeMonthComparison,
  evaluateBackupStatus,
  evaluateCategoryBudgets,
} from '../engine/planningEngine.js';
import { evaluateCreditCards } from '../engine/creditCardEngine.js';
import {
  bindInteractiveCharts,
  renderCashflowChart,
  renderCategoryDonut,
  renderRule503020Bar,
  renderScoreGauge,
} from '../components/charts.js';
import { openTransactionModal } from '../components/transactionModal.js';
import { openDecisionModal } from '../components/decisionModal.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { store } from '../state/store.js';
import { icon } from '../components/icons.js';

export function renderDashboardView(container, state, ctx) {
  const health = computeFinancialHealth(state, ctx.selectedMonthKey);
  const p = health.primaryCurrency;
  const debtPlan = simulateDebtPayoff(
    state.debts,
    state.debtExtraMonthly || 0,
    p,
    state.settings.exchangeRates
  );
  const recStrategyKey = debtPlan.recommendedStrategy || 'avalanche';
  const recDebtPlan = debtPlan[recStrategyKey] || debtPlan.avalanche;

  const focusSetting = state.settings.dashboardFocus || 'auto';
  const isDebtFocus = focusSetting === 'debt' || (focusSetting === 'auto' && debtPlan.activeCount > 0);
  const daily = computeDailyFreeBudget(state, ctx.selectedMonthKey);
  const weekly = buildWeeklyCheckInSummary(state, ctx.selectedMonthKey);
  const budgets = evaluateCategoryBudgets(state, ctx.selectedMonthKey);
  const comparison = computeMonthComparison(state, ctx.selectedMonthKey);
  const backupStatus = evaluateBackupStatus(state);
  const cardEval = evaluateCreditCards(state, ctx.selectedMonthKey);

  const cardsSummaryHTML = cardEval.cards.length
    ? `
      <section class="card" style="margin-bottom:18px;" aria-label="Resumen de tarjetas de crédito">
        <div class="card-head" style="margin-bottom:8px;">
          <h2 class="card-title">${icon('creditCard', 17)} Tarjetas de crédito (${cardEval.cards.length})</h2>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <span class="badge ${cardEval.overallUtilizationPct > 70 ? 'badge-danger' : cardEval.overallUtilizationPct >= 30 ? 'badge-warn' : 'badge-ok'} num">${Math.round(cardEval.overallUtilizationPct)}% cupo usado</span>
            <button type="button" class="btn btn-secondary btn-sm" id="dash-add-cc-purchase">${icon('plus', 14)} Compra en cuotas</button>
            <a href="#tarjetas" class="btn btn-ghost btn-sm">Ver tarjetas →</a>
          </div>
        </div>
        <div class="progress-track" style="margin-bottom:8px;">
          <div class="progress-fill ${cardEval.overallUtilizationPct > 70 ? 'fill-danger' : cardEval.overallUtilizationPct >= 30 ? 'fill-warn' : ''}" style="width:${Math.min(100, Math.round(cardEval.overallUtilizationPct))}%"></div>
        </div>
        <div class="grid-3" style="margin-bottom:0;gap:10px;">
          <div class="kpi-card" style="padding:10px 12px;">
            <div class="kpi-label">Cupo disponible</div>
            <div class="kpi-value money text-pos" style="font-size:1.15rem;">${escapeHtml(formatMoney(cardEval.totalAvailablePrimary, p))}</div>
          </div>
          <div class="kpi-card" style="padding:10px 12px;">
            <div class="kpi-label">Cupo usado</div>
            <div class="kpi-value money" style="font-size:1.15rem;">${escapeHtml(formatMoney(cardEval.totalUsedPrimary, p))} <span class="muted small" style="font-weight:400;">/ ${escapeHtml(formatMoney(cardEval.totalLimitPrimary, p, { compact: true }))}</span></div>
          </div>
          <div class="kpi-card" style="padding:10px 12px;">
            <div class="kpi-label">Resumen pendiente (${escapeHtml(formatMonthLabel(ctx.selectedMonthKey, true))})</div>
            <div class="kpi-value money ${cardEval.totalUnpaidStatementPrimary > 0 ? 'text-neg' : ''}" style="font-size:1.15rem;">${escapeHtml(formatMoney(cardEval.totalUnpaidStatementPrimary, p))}</div>
          </div>
        </div>
      </section>
    `
    : '';

  const backupBannerHTML = backupStatus.shouldRemind
    ? `
      <div class="backup-banner" role="region" aria-label="Recordatorio de respaldo local">
        <span>
          ${icon('lock', 15)} <strong>Recordatorio de respaldo:</strong> ${escapeHtml(backupStatus.statusLabel)}. Como tus datos viven 100% en este dispositivo, exportá una copia JSON para no perderlos.
        </span>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-dash-backup-now">
          ${icon('download', 14)} Exportar respaldo ahora
        </button>
      </div>
    `
    : '';

  const renderCompCard = (label, metric) => {
    const sign = metric.delta > 0 ? '+' : '';
    const pctText =
      metric.deltaPct === null
        ? 'nuevo'
        : `${sign}${Math.round(metric.deltaPct)}%`;
    const badgeCls =
      metric.isPositiveChange === true
        ? 'badge-ok'
        : metric.isPositiveChange === false
          ? 'badge-warn'
          : '';
    return `
      <div class="kpi-card comp-card">
        <div class="kpi-label">${escapeHtml(label)}</div>
        <div class="kpi-value money" style="font-size:1.18rem;">${escapeHtml(formatMoney(metric.current, p))}</div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:4px;">
          ${
            comparison.hasPrevData
              ? `<span class="badge ${badgeCls} num" style="padding:1px 7px;font-size:0.72rem;">${escapeHtml(pctText)}</span>
                 <span class="muted small money">${sign}${escapeHtml(formatMoney(metric.delta, p, { compact: true }))}</span>`
              : `<span class="muted small">Sin mes previo</span>`
          }
        </div>
      </div>
    `;
  };

  const comparisonHTML = `
    <section class="card" style="margin-bottom:18px;" aria-label="Comparativa mensual">
      <div class="card-head" style="margin-bottom:10px;">
        <h2 class="card-title">${icon('trendingUp', 17)} Comparativa vs. ${escapeHtml(formatMonthLabel(comparison.prevMonthKey))}</h2>
        <span class="badge">${escapeHtml(formatMonthLabel(comparison.currentMonthKey))}</span>
      </div>
      <div class="comparison-grid">
        ${renderCompCard('Ingresos', comparison.income)}
        ${renderCompCard('Gastos', comparison.expenses)}
        ${renderCompCard('Flujo neto', comparison.net)}
        ${renderCompCard('Gastos hormiga', comparison.antExpenses)}
      </div>
    </section>
  `;

  const dailyBadgeClass =
    daily.status === 'over'
      ? 'badge-danger'
      : daily.status === 'warn' || daily.status === 'caution'
        ? 'badge-warn'
        : 'badge-ok';

  const earlyAlertsHTML = weekly.earlyAlerts.length
    ? `<ul class="leak-list" style="margin:8px 0 12px;">
        ${weekly.earlyAlerts
          .slice(0, 3)
          .map((al) => {
            const bClass =
              al.severity === 'danger' ? 'badge-danger' : al.severity === 'warn' ? 'badge-warn' : 'badge-ok';
            const bLabel =
              al.severity === 'danger' ? 'Urgente' : al.severity === 'warn' ? 'Atención' : 'Listo';
            return `
              <li class="leak-item" style="align-items:flex-start;">
                <div>
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="badge ${bClass}" style="padding:1px 7px;font-size:0.7rem;">${bLabel}</span>
                    <strong>${escapeHtml(al.title)}</strong>
                  </div>
                  <div class="muted small" style="margin-top:2px;">${escapeHtml(al.detail)}</div>
                </div>
              </li>
            `;
          })
          .join('')}
      </ul>`
    : `<div class="verdict-card verdict-green" style="margin:8px 0 12px;padding:10px 12px;">
        <span class="small">Sin alertas tempranas: tus categorías y vencimientos vienen en ritmo.</span>
      </div>`;

  const habitPulseRowHTML = `
    <section class="grid-2 habit-pulse-row" aria-label="Ritmo diario y alertas tempranas">
      <div class="card habit-pulse-card">
        <div class="card-head" style="margin-bottom:8px;">
          <h2 class="card-title">${icon('clock', 16)} Libre hoy</h2>
          <span class="badge ${dailyBadgeClass}">${escapeHtml(daily.statusLabel)}</span>
        </div>
        <div class="kpi-value money ${daily.freeToday >= 0 ? 'text-pos' : 'text-neg'}" style="font-size:1.75rem;">
          ${escapeHtml(formatMoney(daily.freeToday, daily.primaryCurrency, { showSign: daily.freeToday < 0 }))}
        </div>
        <div class="kpi-note money" style="margin:2px 0 8px;">
          Cupo diario: <strong>${escapeHtml(formatMoney(daily.dailyBaseBudget, daily.primaryCurrency))}</strong> · Faltan ${daily.daysRemaining} ${daily.daysRemaining === 1 ? 'día' : 'días'} (cobro día ${daily.paydayDay})
        </div>
        <div class="progress-track" style="margin-bottom:6px;">
          <div class="progress-fill ${daily.status === 'over' || daily.status === 'warn' ? 'fill-danger' : daily.status === 'caution' ? 'fill-warn' : ''}" style="width:${daily.usedTodayPercent}%"></div>
        </div>
        <div class="muted small" style="margin-bottom:10px;">
          Gastado variable hoy: <strong class="money">${escapeHtml(formatMoney(daily.spentTodayVariable, daily.primaryCurrency))}</strong>${
            !daily.isViewingCurrentMonth ? ' · Calculado sobre el mes actual' : ''
          }
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <a href="#pausa" class="btn btn-secondary btn-sm">${icon('clock', 14)} Pausa 48h${weekly.readyCoolingCount > 0 ? ` (${weekly.readyCoolingCount})` : ''}</a>
          <a href="#configuracion" class="btn btn-ghost btn-sm">Día cobro: ${daily.paydayDay}</a>
        </div>
      </div>

      <div class="card habit-pulse-card">
        <div class="card-head" style="margin-bottom:4px;">
          <h2 class="card-title">${icon('clipboardCheck', 16)} Pulso semanal</h2>
          <span class="badge ${weekly.isCompletedThisWeek ? 'badge-ok' : 'badge-warn'}">
            ${weekly.isCompletedThisWeek ? 'Al día ✓' : 'Pendiente · 2 min'}
          </span>
        </div>
        ${earlyAlertsHTML}
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
          <span class="muted small num">${weekly.weeklyStreak > 0 ? `Racha: ${weekly.weeklyStreak} sem.` : `Semana ${escapeHtml(weekly.weekKey)}`}</span>
          <a href="#checkin" class="btn ${weekly.isCompletedThisWeek ? 'btn-secondary' : 'btn-primary'} btn-sm">
            ${weekly.isCompletedThisWeek ? 'Ver resumen semanal →' : 'Hacer check-in (2 min) →'}
          </a>
        </div>
      </div>
    </section>
  `;

  const subScoresHTML = health.subScores
    .map((s) => {
      const pct = s.maxPoints > 0 ? Math.round((s.points / s.maxPoints) * 100) : 0;
      return `
        <div class="subscore-item">
          <div class="subscore-item-head">
            <strong>${escapeHtml(s.label)}</strong>
            <span class="subscore-meta">
              <span>${escapeHtml(s.valueLabel)}</span>
              <span class="num"><strong>${s.points}</strong>/${s.maxPoints} pts</span>
            </span>
          </div>
          <div class="progress-track" title="${escapeHtml(s.targetLabel)}">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join('');

  const actionsHTML = health.actionPlan
    .map(
      (a, idx) => `
      <article class="action-card">
        <div>
          <span class="badge badge-ok">Prioridad #${idx + 1} · ${escapeHtml(a.impact)}</span>
          <h4>${escapeHtml(a.title)}</h4>
          <p>${escapeHtml(a.detail)}</p>
        </div>
        <div>
          <a href="${escapeHtml(a.route)}" class="btn btn-secondary btn-sm">${escapeHtml(a.ctaLabel)}</a>
        </div>
      </article>
    `
    )
    .join('');

  const demoBanner = state.isDemoMode
    ? `
      <div class="demo-banner" role="region" aria-label="Modo demostración">
        <span>
          <strong>Modo ejemplo activo:</strong> estás explorando Pulsar con datos de muestra para ver cómo funciona el diagnóstico.
        </span>
        <button type="button" class="btn btn-primary btn-sm" id="btn-start-real-data">
          Empezar con mis datos reales
        </button>
      </div>
    `
    : '';

  const miniPct = Math.min(100, Math.round(Math.min(1, health.metrics.emergencyMonths) * 100));
  const miniMissing = Math.max(0, health.metrics.miniEmergencyTarget - health.metrics.emergencyFundTotal);
  const dtiPct = Math.round(health.metrics.debtToIncomeRatio * 100);
  const dtiBadge =
    health.metrics.debtZone === 'danger'
      ? '<span class="badge badge-danger">Alerta &gt;35%</span>'
      : health.metrics.debtZone === 'warn'
        ? '<span class="badge badge-warn">Ajustado 15–35%</span>'
        : '<span class="badge badge-ok">Sano &lt;15%</span>';

  const debtFocusBlockHTML =
    debtPlan.activeCount > 0
      ? `
        <section class="grid-4" aria-label="Indicadores clave de salida de deudas">
          <div class="kpi-card">
            <div class="kpi-label">Dinero libre real</div>
            <div class="kpi-value money ${health.metrics.remainingFreeMoney >= 0 ? 'text-pos' : 'text-neg'}">
              ${escapeHtml(formatMoney(health.metrics.remainingFreeMoney, p, { showSign: true }))}
            </div>
            <div class="kpi-note">Tras esenciales y mínimos de deuda</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Intereses quemados / mes</div>
            <div class="kpi-value money ${debtPlan.monthlyInterestBurn > 0 ? 'text-neg' : ''}">
              ${escapeHtml(formatMoney(debtPlan.monthlyInterestBurn, p))}
            </div>
            <div class="kpi-note money">
              ~${escapeHtml(formatMoney(debtPlan.annualInterestBurn, p, { compact: true }))}/año${
                debtPlan.highestAprDebt
                  ? ` · Más cara: ${escapeHtml(debtPlan.highestAprDebt.name)} (${debtPlan.highestAprDebt.apr}%)`
                  : ''
              }
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Fecha libre de deudas</div>
            <div class="kpi-value" style="font-size:1.25rem;">${escapeHtml(recDebtPlan.payoffDateLabel)}</div>
            <div class="kpi-note num">
              ${recDebtPlan.months} meses · <a href="#deudas" class="inline-link">Ver ${recStrategyKey === 'avalanche' ? 'Avalancha' : 'Bola de Nieve'} →</a>
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Avance real pagado</div>
            <div class="kpi-value num">${Math.round(debtPlan.paidOffPercent)}%</div>
            <div class="progress-track" style="margin:6px 0;">
              <div class="progress-fill" style="width:${Math.round(debtPlan.paidOffPercent)}%"></div>
            </div>
            <div class="kpi-note money">${escapeHtml(formatMoney(debtPlan.totalPaidOff, p, { compact: true }))} de ${escapeHtml(formatMoney(debtPlan.totalOriginalBalance, p, { compact: true }))}</div>
          </div>
        </section>

        <section class="grid-2" aria-label="Pulso anti-recaída y carga de deudas">
          <div class="card" style="padding:16px 18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
            <div>
              <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px;">
                <span class="kpi-label">Carga de deudas sobre ingresos (DTI)</span>
                ${dtiBadge}
              </div>
              <div class="num" style="font-size:1.25rem;font-weight:750;">${dtiPct}% <span class="muted small" style="font-weight:400;">(${escapeHtml(formatMoney(debtPlan.totalMinimumMonthly, p))}/mes en mínimos)</span></div>
            </div>
            <a href="#deudas" class="btn btn-primary btn-sm">${icon('creditCard', 15)} Registrar pago</a>
          </div>
          <div class="card" style="padding:16px 18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
              <span class="kpi-label">Mini-colchón anti-recaída (1 mes)</span>
              ${
                health.metrics.miniEmergencyCompleted
                  ? '<span class="badge badge-ok">¡Listo!</span>'
                  : `<span class="badge badge-warn">Faltan ${escapeHtml(formatMoney(miniMissing, p, { compact: true }))}</span>`
              }
            </div>
            <div class="progress-track" style="margin-bottom:6px;">
              <div class="progress-fill" style="width:${miniPct}%"></div>
            </div>
            <div class="kpi-note num">
              Cubrís <strong>${health.metrics.emergencyMonths.toFixed(1)}</strong> / 1.0 mes de gastos esenciales (${escapeHtml(formatMoney(health.metrics.miniEmergencyTarget, p, { compact: true }))}).
            </div>
          </div>
        </section>
      `
      : `
        <section class="card" style="margin-bottom:18px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
          <div>
            <h2 class="card-title" style="margin-bottom:4px;">¡No tenés deudas activas registradas!</h2>
            <p class="muted small" style="margin:0;">Si querés hacer seguimiento de tarjetas, préstamos o cuotas, cargá la primera para ver tu fecha de libertad y avance real.</p>
          </div>
          <a href="#deudas" class="btn btn-primary btn-sm">${icon('plus', 15)} Agregar primera deuda</a>
        </section>
      `;

  const generalFocusBlockHTML = `
    <section class="grid-4" aria-label="Indicadores clave del mes">
      <div class="kpi-card">
        <div class="kpi-label">Ingresos del mes</div>
        <div class="kpi-value money">${escapeHtml(formatMoney(health.metrics.income, p))}</div>
        <div class="kpi-note">En moneda principal (${escapeHtml(p)})</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Gastos del mes</div>
        <div class="kpi-value money">${escapeHtml(formatMoney(health.metrics.expenses, p))}</div>
        <div class="kpi-note">Necesidades + deseos</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Dinero libre / Ahorro neto</div>
        <div class="kpi-value money ${health.metrics.remainingFreeMoney >= 0 ? 'text-pos' : 'text-neg'}">
          ${escapeHtml(formatMoney(health.metrics.remainingFreeMoney, p, { showSign: true }))}
        </div>
        <div class="kpi-note num">Tasa de ahorro: <strong>${Math.round(Math.max(0, health.metrics.savingsRate) * 100)}%</strong></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Fondo de emergencia</div>
        <div class="kpi-value num">${health.metrics.emergencyMonths.toFixed(1)} meses</div>
        <div class="kpi-note money">${escapeHtml(formatMoney(health.metrics.emergencyFundTotal, p))} / meta ${health.metrics.emergencyTargetMonths}m</div>
      </div>
    </section>
  `;

  container.innerHTML = `
    ${demoBanner}
    ${backupBannerHTML}

    <header class="page-header">
      <div>
        <h1 class="page-title">${isDebtFocus ? 'Salida de Deudas' : 'Salud Financiera'}</h1>
        <p class="page-subtitle">${
          isDebtFocus
            ? 'Tu dinero libre real, intereses quemados, fecha de libertad y avance de cada pago.'
            : 'Tu diagnóstico integral, flujo mensual y próximos pasos de mayor impacto.'
        }</p>
      </div>
      <div class="header-actions">
        <div class="month-switcher" aria-label="Selector de mes">
          <button type="button" class="icon-btn" id="dash-prev-month" aria-label="Mes anterior">${icon('chevronLeft', 18)}</button>
          <span class="month-label">${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}</span>
          <button type="button" class="icon-btn" id="dash-next-month" aria-label="Mes siguiente">${icon('chevronRight', 18)}</button>
        </div>
        <button type="button" class="btn btn-secondary" id="dash-open-purchase">
          ${icon('calculator', 16)} ¿Me lo puedo permitir?
        </button>
        <button type="button" class="btn btn-primary" id="dash-add-tx">
          ${icon('plus', 17)} Registrar movimiento
        </button>
      </div>
    </header>

    <div class="focus-bar" role="region" aria-label="Enfoque del tablero">
      <div class="focus-toggle" role="group" aria-label="Cambiar modo de vista">
        <button type="button" class="focus-btn ${!isDebtFocus ? 'active' : ''}" data-dash-focus="general">
          ${icon('pulse', 15)} Salud general
        </button>
        <button type="button" class="focus-btn ${isDebtFocus ? 'active' : ''}" data-dash-focus="debt">
          ${icon('creditCard', 15)} Salida de deudas
          ${debtPlan.activeCount > 0 ? `<span class="badge ${isDebtFocus ? '' : 'badge-warn'}" style="padding:1px 7px;font-size:0.72rem;">${debtPlan.activeCount}</span>` : ''}
        </button>
      </div>
      <button type="button" class="btn btn-ghost btn-sm" id="dash-open-surplus">
        ${icon('compass', 15)} ¿Dónde mando un extra?
      </button>
    </div>

    ${isDebtFocus ? debtFocusBlockHTML : generalFocusBlockHTML}

    ${habitPulseRowHTML}

    ${cardsSummaryHTML}

    ${comparisonHTML}

    <section class="card hero-health">
      <div>
        ${renderScoreGauge(health.score, health.tier)}
        <p class="muted small" style="text-align:center;margin:10px 0 0;">
          ${escapeHtml(health.tier.summary)}
        </p>
      </div>
      <div class="subscore-list">
        ${subScoresHTML}
      </div>
    </section>

    <section style="margin-bottom:18px;">
      <div class="card-head">
        <h2 class="card-title">Tus 3 próximos pasos de mayor impacto</h2>
      </div>
      <div class="grid-3">
        ${actionsHTML}
      </div>
    </section>

    <section class="card" style="margin-bottom:18px;">
      <div class="card-head">
        <h2 class="card-title">Regla 50 / 30 / 20 — Equilibrio de tus ingresos</h2>
        <span class="badge">${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}</span>
      </div>
      ${renderRule503020Bar(health.buckets, p)}
    </section>

    <section class="grid-2">
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">Flujo de los últimos 6 meses</h2>
        </div>
        ${renderCashflowChart(health.monthlySeries, p)}
      </div>
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">Gastos por categoría</h2>
        </div>
        ${renderCategoryDonut(health.categoryBreakdown, p, budgets.byCategoryId)}
      </div>
    </section>
  `;

  bindInteractiveCharts(container);

  container.querySelector('#dash-prev-month')?.addEventListener('click', () => {
    ctx.setSelectedMonth(shiftMonth(ctx.selectedMonthKey, -1));
  });
  container.querySelector('#dash-next-month')?.addEventListener('click', () => {
    ctx.setSelectedMonth(shiftMonth(ctx.selectedMonthKey, 1));
  });
  container.querySelector('#dash-add-tx')?.addEventListener('click', () => openTransactionModal());
  container.querySelector('#dash-add-cc-purchase')?.addEventListener('click', () =>
    openTransactionModal(null, { paymentMethod: 'credit_card' })
  );
  container.querySelector('#dash-open-purchase')?.addEventListener('click', () =>
    openDecisionModal('purchase', ctx.selectedMonthKey)
  );
  container.querySelector('#dash-open-surplus')?.addEventListener('click', () =>
    openDecisionModal('surplus', ctx.selectedMonthKey)
  );
  container.querySelectorAll('[data-dash-focus]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.updateSettings({ dashboardFocus: btn.dataset.dashFocus });
    });
  });
  container.querySelector('#btn-dash-backup-now')?.addEventListener('click', () => {
    const blob = new Blob([store.exportBackupJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulsar-respaldo-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    store.recordBackupExport();
    showToast('Respaldo JSON descargado.');
  });
  container.querySelector('#btn-start-real-data')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Empezar con tus datos reales',
      message: 'Se borrarán los movimientos de ejemplo para que cargues tus propios ingresos, gastos y metas.',
      confirmText: 'Sí, empezar limpio',
    });
    if (ok) {
      store.startFresh(p);
      showToast('Listo. Ahora estás viendo tu espacio limpio para tus datos reales.');
    }
  });
}
