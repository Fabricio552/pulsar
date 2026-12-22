/**
 * Habits, Daily Budget, 48h Cooling-off Queue, Weekly Check-in,
 * Emotional Spending Correlation & 100% Local Financial Coach View.
 */

import {
  CURRENCIES,
  escapeHtml,
  formatDateShort,
  formatMoney,
  getTodayISO,
} from '../state/currencies.js';
import { answerLocally } from '../engine/coach.js';
import {
  analyzeMoodSpendingCorrelation,
  buildWeeklyCheckInSummary,
  computeChallengesImpact,
  computeDailyFreeBudget,
  evaluateCoolingQueue,
  MOOD_META,
} from '../engine/habitsEngine.js';
import { openTransactionModal } from '../components/transactionModal.js';
import { store } from '../state/store.js';
import { showToast } from '../components/toast.js';
import { icon } from '../components/icons.js';

const MOODS = Object.values(MOOD_META);

const QUICK_PROMPTS = [
  '¿Cuánto tengo libre hoy?',
  'Resumen de esta semana',
  '¿Cómo influyen mis emociones?',
  '¿Puedo gastar 250 este mes?',
  'Avalancha vs Bola de Nieve',
];

let activeSubTab = 'daily'; // 'daily' | 'challenges' | 'coach'
let selectedMood = 'control';
let weeklyMood = 'control';
let lastSyncedWeekKey = '';
let chatHistory = [];
let chatWelcomeSignature = '';

function formatHoursLabel(hours) {
  if (hours <= 0) return 'Lista';
  if (hours < 24) return `${hours}h restantes`;
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  return rem > 0 ? `${days}d ${rem}h restantes` : `${days}d restantes`;
}

export function renderHabitsCoachView(container, state, ctx) {
  const primary = state.settings.primaryCurrency || 'USD';
  const today = getTodayISO();

  let shouldScrollWeekly = false;
  if (ctx.initialSubTab === 'daily') {
    activeSubTab = 'daily';
  } else if (ctx.initialSubTab === 'checkin') {
    activeSubTab = 'daily';
    shouldScrollWeekly = true;
  } else if (ctx.initialSubTab === 'challenges') {
    activeSubTab = 'challenges';
  }

  const welcomeSig = [
    ctx.selectedMonthKey,
    state.isDemoMode ? 'demo' : 'real',
    (state.transactions || []).length,
    (state.debts || []).length,
  ].join('|');
  if (chatHistory.length === 0 || (chatHistory.length === 1 && chatHistory[0].role === 'assistant' && welcomeSig !== chatWelcomeSignature)) {
    chatHistory = [
      {
        role: 'assistant',
        text: answerLocally('resumen', state, ctx.selectedMonthKey),
      },
    ];
    chatWelcomeSignature = welcomeSig;
  }

  const daily = computeDailyFreeBudget(state, ctx.selectedMonthKey);
  const cooling = evaluateCoolingQueue(state, ctx.selectedMonthKey);
  const weekly = buildWeeklyCheckInSummary(state, ctx.selectedMonthKey);
  const moodCorr = analyzeMoodSpendingCorrelation(state);
  const challengeImpact = computeChallengesImpact(state);

  if (weekly.isCompletedThisWeek && weekly.lastCheckIn?.savedMood && lastSyncedWeekKey !== weekly.weekKey) {
    weeklyMood = weekly.lastCheckIn.savedMood;
    lastSyncedWeekKey = weekly.weekKey;
  } else if (!weekly.isCompletedThisWeek && lastSyncedWeekKey !== weekly.weekKey) {
    weeklyMood = 'control';
    lastSyncedWeekKey = weekly.weekKey;
  }

  const activeDebts = (state.debts || []).filter((d) => Number(d.balance) > 0);
  const goals = state.goals || [];
  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${c.code === primary ? 'selected' : ''}>${c.code}</option>`
  ).join('');
  const paydayOptions = Array.from({ length: 31 }, (_, i) => i + 1)
    .map(
      (d) => `<option value="${d}" ${d === daily.paydayDay ? 'selected' : ''}>Día ${d}</option>`
    )
    .join('');

  // --- SUBTAB 1: Daily Budget + 48h Cooling-off + Weekly Check-in ---
  const dailyBadgeClass =
    daily.status === 'over'
      ? 'badge-danger'
      : daily.status === 'warn' || daily.status === 'caution'
        ? 'badge-warn'
        : 'badge-ok';

  const coolingWaitingHTML = cooling.waiting.length
    ? cooling.waiting
        .map((item) => {
          const defaultDebtId = cooling.recommendedDebt?.id || '';
          const defaultGoalId = cooling.recommendedGoal?.id || '';
          const impactText =
            activeDebts.length > 0 && cooling.recommendedDebt
              ? `Si la mandás a "${cooling.recommendedDebt.name}" ahorrás aprox. ${formatMoney(item.interestSaved, primary)} en intereses${item.daysFaster > 0 ? ` y ~${item.daysFaster} días de deuda` : ''}.`
              : `Si no la comprás, equivale a ~${item.extraEmergencyDays} ${item.extraEmergencyDays === 1 ? 'día' : 'días'} extra de gastos esenciales.`;

          const hasMultipleTargets = activeDebts.length + goals.length > 1;
          const defaultTargetType = activeDebts.length > 0 ? 'debt' : 'goal';
          const defaultTargetId = defaultTargetType === 'debt' ? defaultDebtId : defaultGoalId;
          const defaultTargetValue = `${defaultTargetType}:${defaultTargetId}`;

          const targetSelectHTML = hasMultipleTargets
            ? `<select class="cooling-target-select" data-cooling-target="${escapeHtml(item.id)}" aria-label="Destino del aporte">
                ${activeDebts
                  .map(
                    (d) =>
                      `<option value="debt:${escapeHtml(d.id)}" data-target-name="${escapeHtml(d.name)}" ${defaultTargetValue === `debt:${d.id}` ? 'selected' : ''}>Deuda: ${escapeHtml(d.name)} (${d.apr}%)</option>`
                  )
                  .join('')}
                ${goals
                  .map(
                    (g) =>
                      `<option value="goal:${escapeHtml(g.id)}" data-target-name="${escapeHtml(g.name)}" ${defaultTargetValue === `goal:${g.id}` ? 'selected' : ''}>Meta: ${escapeHtml(g.name)}</option>`
                  )
                  .join('')}
              </select>`
            : '';

          const defaultTargetName =
            defaultTargetType === 'debt'
              ? cooling.recommendedDebt?.name || activeDebts[0]?.name || 'deuda'
              : cooling.recommendedGoal?.name || goals[0]?.name || 'meta';
          const redirectLabel = `Aportar a ${escapeHtml(defaultTargetName)}`;

          return `
            <article class="cooling-item ${item.isReady ? 'cooling-ready' : ''}">
              <div class="cooling-item-head">
                <div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                    <strong>${escapeHtml(item.description)}</strong>
                    <span class="badge ${item.isReady ? 'badge-ok' : 'badge-warn'}">
                      ${item.isReady ? '¡Pasaron 48h! Decidí hoy' : escapeHtml(formatHoursLabel(item.hoursRemaining))}
                    </span>
                  </div>
                  <div class="muted small" style="margin-top:2px;">
                    <strong class="money">${escapeHtml(formatMoney(item.amount, item.currency))}</strong>${
                      item.installments > 1 ? ` · en ${item.installments} cuotas` : ''
                    }${item.note ? ` · ${escapeHtml(item.note)}` : ''}
                  </div>
                </div>
                <button type="button" class="icon-btn" data-cool-delete="${escapeHtml(item.id)}" aria-label="Eliminar compra en pausa">
                  ${icon('trash', 16)}
                </button>
              </div>
              <div class="progress-track mini-progress">
                <div class="progress-fill ${item.isReady ? '' : 'fill-warn'}" style="width:${item.progressPercent}%"></div>
              </div>
              <div class="small muted">${escapeHtml(impactText)}</div>
              <div class="cooling-actions">
                ${targetSelectHTML}
                <button type="button" class="btn btn-primary btn-sm" data-cool-redirect="${escapeHtml(item.id)}">
                  ${icon('arrowRight', 14)} <span data-cool-redirect-label="${escapeHtml(item.id)}">${redirectLabel}</span>
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-cool-discard="${escapeHtml(item.id)}">
                  No la compro
                </button>
                <button type="button" class="btn btn-ghost btn-sm" data-cool-buy="${escapeHtml(item.id)}">
                  La compré
                </button>
              </div>
            </article>
          `;
        })
        .join('')
    : `<div class="empty-chart" style="padding:18px 12px;">No tenés compras en espera. Cuando dudes de una compra, guardala acá 48 horas antes de pagar.</div>`;

  const coolingHistoryHTML = cooling.history.length
    ? `<div style="margin-top:14px;">
        <div class="muted small" style="font-weight:600;margin-bottom:6px;">Últimas decisiones tomadas</div>
        <ul class="leak-list" style="margin-top:0;">
          ${cooling.history
            .slice(0, 5)
            .map((h) => {
              const label =
                h.status === 'redirected'
                  ? `Redirigida a ${h.redirectTargetName || (h.redirectTargetType === 'debt' ? 'deuda' : 'meta')}`
                  : h.status === 'discarded'
                    ? 'Descartada (ahorrada)'
                    : 'Comprada';
              const badgeCls =
                h.status === 'redirected'
                  ? 'badge-ok'
                  : h.status === 'discarded'
                    ? 'badge-ok'
                    : 'badge-warn';
              return `
                <li class="leak-item">
                  <div>
                    <strong>${escapeHtml(h.description)}</strong>
                    <div class="muted small">${escapeHtml(label)}${
                      h.status === 'redirected' && h.savedDaysEstimate > 0
                        ? ` · ~${h.savedDaysEstimate} días de deuda ganados`
                        : ''
                    }</div>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <span class="badge ${badgeCls} money">${escapeHtml(formatMoney(h.amountPrimary, primary))}</span>
                  </div>
                </li>
              `;
            })
            .join('')}
        </ul>
      </div>`
    : '';

  const categoryAlertsHTML = weekly.categoryAlerts.length
    ? weekly.categoryAlerts
        .map(
          (c) => `
          <div class="weekly-mini-item">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <span class="cat-chip" style="--cat-color:${escapeHtml(c.color)};">${escapeHtml(c.name)}</span>
              <span class="badge badge-warn num">+${c.excessPct}%</span>
            </div>
            <div class="muted small money" style="margin-top:4px;">
              ${escapeHtml(formatMoney(c.currentAmt, primary))} hoy vs ${escapeHtml(formatMoney(c.avg3m, primary))}/mes prom.
            </div>
          </div>
        `
        )
        .join('')
    : `<div class="muted small">Todas tus categorías variables vienen dentro del promedio de los últimos 3 meses.</div>`;

  const dueThisWeekHTML = weekly.dueThisWeek.length
    ? weekly.dueThisWeek
        .map(
          (d) => `
          <div class="weekly-mini-item">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${escapeHtml(d.name)}</strong>
              <span class="badge ${d.daysUntilDue <= 2 ? 'badge-danger' : 'badge-warn'} num">
                ${d.daysUntilDue === 0 ? 'Hoy' : `En ${d.daysUntilDue}d`}
              </span>
            </div>
            <div class="muted small money" style="margin-top:4px;">
              Mínimo: ${escapeHtml(formatMoney(d.minimumPayment, d.currency))} (día ${d.dueDay})
            </div>
          </div>
        `
        )
        .join('')
    : `<div class="muted small">Sin vencimientos de deuda en los próximos 7 días.</div>`;

  const dailyTabHTML = `
    <section class="card daily-budget-hero" style="margin-bottom:18px;">
      <div class="card-head" style="margin-bottom:8px;">
        <div>
          <h2 class="card-title">${icon('clock', 18)} Presupuesto diario "Libre hoy"</h2>
          <p class="muted small" style="margin:2px 0 0;">Tu dinero libre del mes dividido por los días que faltan hasta tu próximo cobro.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge ${dailyBadgeClass}">${escapeHtml(daily.statusLabel)}</span>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;color:var(--text-secondary);white-space:nowrap;">
            <span>Cobro:</span>
            <select id="habit-payday-select" style="width:auto;min-width:86px;padding:5px 8px;font-size:0.82rem;white-space:nowrap;">${paydayOptions}</select>
          </label>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:10px;">
        <div class="kpi-card">
          <div class="kpi-label">Libre hoy</div>
          <div class="kpi-value money ${daily.freeToday >= 0 ? 'text-pos' : 'text-neg'}">
            ${escapeHtml(formatMoney(daily.freeToday, primary, { showSign: daily.freeToday < 0 }))}
          </div>
          <div class="kpi-note">Después del gasto de hoy</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Cupo base diario</div>
          <div class="kpi-value money">${escapeHtml(formatMoney(daily.dailyBaseBudget, primary))}</div>
          <div class="kpi-note">Promedio hasta el ${escapeHtml(daily.nextPaydayLabel)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Gastado variable hoy</div>
          <div class="kpi-value money">${escapeHtml(formatMoney(daily.spentTodayVariable, primary))}</div>
          <div class="kpi-note">Sin cuotas fijas ni deudas</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Días al próximo cobro</div>
          <div class="kpi-value num">${daily.daysRemaining}</div>
          <div class="kpi-note">Margen mes: ${escapeHtml(formatMoney(daily.remainingFreeMoney, primary))}</div>
        </div>
      </div>

      <div class="progress-track" style="margin-bottom:6px;">
        <div class="progress-fill ${daily.status === 'over' || daily.status === 'warn' ? 'fill-danger' : daily.status === 'caution' ? 'fill-warn' : ''}" style="width:${daily.usedTodayPercent}%"></div>
      </div>
      <div class="small muted">${escapeHtml(daily.hint)}</div>
    </section>

    <section class="card" style="margin-bottom:18px;">
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('shield', 18)} Pausa de 48 horas (anti-impulso)</h2>
          <p class="muted small" style="margin:2px 0 0;">Anotá compras tentativas en espera. Si a los 2 días no la necesitás, convertila en aporte directo a tu deuda o meta.</p>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:14px;">
        <div class="kpi-card">
          <div class="kpi-label">En pausa</div>
          <div class="kpi-value num">${cooling.waiting.length}</div>
          <div class="kpi-note">Esperando decisión</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Listas para decidir</div>
          <div class="kpi-value num ${cooling.readyCount > 0 ? 'text-pos' : ''}">${cooling.readyCount}</div>
          <div class="kpi-note">Cumplieron 48h</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Salvado de impulsos</div>
          <div class="kpi-value money text-pos">${escapeHtml(formatMoney(cooling.totalSavedFromImpulses, primary))}</div>
          <div class="kpi-note">${cooling.totalRedirectedCount} redirigidas</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Días de deuda ganados</div>
          <div class="kpi-value num">${cooling.totalDaysSaved}</div>
          <div class="kpi-note">Estimado acumulado</div>
        </div>
      </div>

      <form id="cooling-add-form" class="cooling-form">
        <input type="text" name="description" maxlength="80" placeholder="¿Qué querés pausar? Ej. Zapatillas, café caro..." required />
        <input type="number" name="amount" min="0.01" step="0.01" class="money" placeholder="Monto" required />
        <select name="currency" aria-label="Moneda">${curOptions}</select>
        <input type="number" name="installments" min="1" max="60" step="1" value="1" class="num" placeholder="Cuotas" title="Cuotas (1 = contado)" aria-label="Cuotas" />
        <button type="submit" class="btn btn-primary btn-sm">${icon('clock', 14)} Pausar 48h</button>
      </form>

      <div class="cooling-list">${coolingWaitingHTML}</div>
      ${coolingHistoryHTML}
    </section>

    <section class="card" id="weekly-checkin-card">
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('clipboardCheck', 18)} Check-in semanal de 2 minutos</h2>
          <p class="muted small" style="margin:2px 0 0;">Corregí a mitad de mes qué se está pasando, qué vence y cuál es tu micro-ajuste de esta semana.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          ${weekly.weeklyStreak > 0 ? `<span class="badge badge-ok">${icon('flame', 13)} Racha ${weekly.weeklyStreak} sem.</span>` : ''}
          <span class="badge ${weekly.isCompletedThisWeek ? 'badge-ok' : 'badge-warn'}">
            ${weekly.isCompletedThisWeek ? `Completado · ${escapeHtml(weekly.weekKey)}` : `Pendiente · ${escapeHtml(weekly.weekKey)}`}
          </span>
        </div>
      </div>

      <div class="weekly-grid">
        <div class="weekly-box">
          <strong class="small" style="display:block;margin-bottom:8px;">Ritmo de categorías</strong>
          ${categoryAlertsHTML}
        </div>
        <div class="weekly-box">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong class="small">Vencimientos (7 días)</strong>
            <a href="#deudas" class="inline-link small">Ver deudas →</a>
          </div>
          ${dueThisWeekHTML}
        </div>
        <div class="weekly-box">
          <strong class="small" style="display:block;margin-bottom:8px;">Últimos 7 días</strong>
          <div class="small" style="display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;justify-content:space-between;"><span class="muted">Gastado</span><strong class="money">${escapeHtml(formatMoney(weekly.last7DaysExpenses, primary))}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="muted">Hormiga (${weekly.last7DaysAntCount})</span><strong class="money">${escapeHtml(formatMoney(weekly.last7DaysAntTotal, primary))}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="muted">Pagado a deuda</span><strong class="money text-pos">${escapeHtml(formatMoney(weekly.weeklyDebtPaid, primary))}</strong></div>
            <div style="display:flex;justify-content:space-between;"><span class="muted">Avance total deuda</span><strong class="num">${Math.round(weekly.debtPaidOffPercent)}%</strong></div>
          </div>
        </div>
      </div>

      <form id="weekly-checkin-form" class="weekly-checklist">
        <div class="weekly-checks">
          <label class="field-checkbox" style="padding-top:0;">
            <input type="checkbox" name="reviewedCategories" ${weekly.isCompletedThisWeek && weekly.lastCheckIn?.reviewedCategories ? 'checked' : ''} />
            <span>Revisé mis categorías arriba de ritmo</span>
          </label>
          <label class="field-checkbox" style="padding-top:0;">
            <input type="checkbox" name="reviewedDueDates" ${weekly.isCompletedThisWeek && weekly.lastCheckIn?.reviewedDueDates ? 'checked' : ''} />
            <span>Revisé vencimientos de esta semana</span>
          </label>
          <label class="field-checkbox" style="padding-top:0;">
            <input type="checkbox" name="reviewedCooling" ${weekly.isCompletedThisWeek && weekly.lastCheckIn?.reviewedCooling ? 'checked' : ''} />
            <span>Decidí mis compras en Pausa 48h</span>
          </label>
        </div>

        <div class="form-grid-2" style="align-items:end;margin-top:10px;">
          <label class="field">
            <span>Mi micro-ajuste para esta semana</span>
            <input type="text" name="actionFocus" maxlength="120" value="${escapeHtml(weekly.isCompletedThisWeek ? weekly.lastCheckIn?.actionFocus || '' : '')}" placeholder="Ej. Cocinar 3 noches, frenar delivery viernes..." />
          </label>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <select name="savedMood" id="weekly-mood-select" aria-label="¿Cómo te sentís esta semana?" style="flex:1;min-width:140px;">
              ${MOODS.map(
                (m) =>
                  `<option value="${m.id}" ${weeklyMood === m.id ? 'selected' : ''}>Ánimo: ${escapeHtml(m.label)}</option>`
              ).join('')}
            </select>
            <button type="submit" class="btn btn-primary">
              ${icon('check', 15)} ${weekly.isCompletedThisWeek ? 'Actualizar check-in' : 'Completar check-in semanal'}
            </button>
          </div>
        </div>
      </form>
    </section>
  `;

  // --- SUBTAB 2: Challenges with real monetary impact & Emotional Spending Correlation ---
  const targetLabel =
    activeDebts.length > 0 && challengeImpact.recommendedDebt
      ? challengeImpact.recommendedDebt.name
      : challengeImpact.recommendedGoal?.name || 'Fondo de Emergencia';
  const targetType = activeDebts.length > 0 && challengeImpact.recommendedDebt ? 'debt' : 'goal';
  const targetId =
    targetType === 'debt' ? challengeImpact.recommendedDebt?.id || '' : challengeImpact.recommendedGoal?.id || '';

  const challengesHTML = challengeImpact.items
    .map((ch) => {
      const doneToday = ch.completedDates?.includes(today);
      const canRedirect = ch.availableToRedirectPrimary >= 0.5;
      const debtHint =
        activeDebts.length > 0 && ch.daysSavedIfFull > 0
          ? ` · Completa: ~${ch.daysSavedIfFull} días menos de deuda (${formatMoney(ch.interestSavedIfFull, primary)} intereses)`
          : '';

      return `
        <div class="challenge-card">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <strong>${escapeHtml(ch.title)}</strong>
              <p class="muted small" style="margin:3px 0 0;">${escapeHtml(ch.description)}</p>
            </div>
            <button type="button" class="btn btn-sm ${ch.active ? 'btn-secondary' : 'btn-ghost'}" data-toggle-ch="${escapeHtml(ch.id)}">
              ${ch.active ? 'Activo' : 'Activar'}
            </button>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${ch.pct}%"></div>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="muted small num">
              ${icon('flame', 14)} ${ch.doneCount}/${ch.targetDays} días · Est. ${escapeHtml(formatMoney(ch.estimatedMonthlySavingPrimary, primary))}/mes${escapeHtml(debtHint)}
            </span>
            <button type="button" class="btn btn-sm ${doneToday ? 'btn-secondary' : 'btn-primary'}" data-log-ch="${escapeHtml(ch.id)}">
              ${doneToday ? `${icon('check', 14)} Cumplido hoy` : 'Marcar día hoy'}
            </button>
          </div>
          ${
            canRedirect || ch.alreadyTransferredPrimary > 0
              ? `<div class="challenge-impact-bar">
                  <span class="small money">
                    Liberado: <strong>${escapeHtml(formatMoney(ch.earnedSoFarPrimary, primary))}</strong>${
                      ch.alreadyTransferredPrimary > 0
                        ? ` · Enviado: ${escapeHtml(formatMoney(ch.alreadyTransferredPrimary, primary))}`
                        : ''
                    }
                  </span>
                  ${
                    canRedirect
                      ? `<button type="button" class="btn btn-secondary btn-sm" data-ch-transfer="${escapeHtml(ch.id)}" data-ch-amount="${ch.availableToRedirectPrimary.toFixed(2)}">
                          ${icon('arrowRight', 13)} Mandar ${escapeHtml(formatMoney(ch.availableToRedirectPrimary, primary))} a ${escapeHtml(targetLabel)}
                        </button>`
                      : `<span class="badge badge-ok">Enviado ✓</span>`
                  }
                </div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  const maxMoodAnt = Math.max(1, ...moodCorr.byMood.map((m) => m.avgAnt));
  const moodBarsHTML = moodCorr.byMood
    .map((m) => {
      const pct = m.days > 0 ? Math.max(4, Math.round((m.avgAnt / maxMoodAnt) * 100)) : 0;
      return `
        <div class="mood-corr-row">
          <div class="mood-corr-label">
            <span><strong>${escapeHtml(m.label)}</strong></span>
            <span class="muted small num">${m.days} ${m.days === 1 ? 'día' : 'días'}</span>
          </div>
          <div class="mood-bar-track">
            <div class="mood-bar-fill" style="width:${pct}%;background:${escapeHtml(m.color)};"></div>
          </div>
          <div class="money small" style="text-align:right;font-weight:600;min-width:86px;">
            ${m.days > 0 ? `${escapeHtml(formatMoney(m.avgAnt, primary))}/d` : '—'}
          </div>
        </div>
      `;
    })
    .join('');

  const pulseHistoryHTML = moodCorr.recentCheckInsWithSpend
    .map((pItem) => {
      const moodObj = MOOD_META[pItem.mood];
      const badgeCls = moodObj?.group === 'stress' ? 'badge-warn' : 'badge-ok';
      return `
        <li class="leak-item">
          <div>
            <span class="badge ${badgeCls}">${escapeHtml(moodObj?.label || pItem.mood)}</span>
            <span class="muted small"> · ${escapeHtml(formatDateShort(pItem.date))}</span>
            ${pItem.note ? `<div class="small" style="margin-top:4px;">${escapeHtml(pItem.note)}</div>` : ''}
          </div>
          <div style="text-align:right;white-space:nowrap;">
            <div class="small money"><strong>${escapeHtml(formatMoney(pItem.dayAntSpend, primary))}</strong> hormiga</div>
            <div class="muted small money">${escapeHtml(formatMoney(pItem.dayTotalSpend, primary))} total</div>
          </div>
        </li>
      `;
    })
    .join('');

  const challengesTabHTML = `
    <div class="coach-layout coach-layout-habits">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('flame', 18)} Retos con impacto real</h2>
        </div>

        <div class="grid-3" style="margin-bottom:14px;">
          <div class="kpi-card">
            <div class="kpi-label">Ahorro liberado</div>
            <div class="kpi-value money" style="font-size:1.25rem;">${escapeHtml(formatMoney(challengeImpact.totalEarnedPrimary, primary))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Ya transferido</div>
            <div class="kpi-value money" style="font-size:1.25rem;">${escapeHtml(formatMoney(challengeImpact.totalTransferredPrimary, primary))}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Disponible hoy</div>
            <div class="kpi-value money text-pos" style="font-size:1.25rem;">${escapeHtml(formatMoney(challengeImpact.totalAvailableToRedirectPrimary, primary))}</div>
          </div>
        </div>

        ${challengesHTML}
      </section>

      <div style="display:flex;flex-direction:column;gap:18px;">
        <section class="card">
          <div class="card-head">
            <h2 class="card-title">${icon('heart', 18)} Check-in emocional y disparadores</h2>
          </div>
          <p class="muted small" style="margin:0 0 10px;">Cruzamos cómo te sentís con tus gastos hormiga del mismo día para detectar patrones.</p>

          <div class="verdict-card ${moodCorr.triggerLevel === 'warn' ? 'verdict-yellow' : moodCorr.triggerLevel === 'ok' ? 'verdict-green' : ''}" style="padding:11px 13px;margin-bottom:12px;">
            <span class="small">${escapeHtml(moodCorr.triggerInsight)}</span>
          </div>

          <div class="mood-corr-list" style="margin-bottom:14px;">
            ${moodBarsHTML}
          </div>

          <div class="mood-grid" id="mood-selector">
            ${MOODS.map(
              (m) =>
                `<button type="button" class="mood-btn ${selectedMood === m.id ? 'active' : ''}" data-mood="${m.id}">${escapeHtml(m.label)}</button>`
            ).join('')}
          </div>
          <form id="pulse-form" style="display:flex;gap:8px;">
            <input type="text" name="note" maxlength="140" placeholder="¿Qué notaste hoy con tus gastos?" />
            <button type="submit" class="btn btn-primary btn-sm">Guardar</button>
          </form>
          <ul class="leak-list">${pulseHistoryHTML}</ul>
        </section>
      </div>
    </div>
  `;

  // --- SUBTAB 3: Local Coach Chat ---
  const formatCoachText = (text) =>
    escapeHtml(text)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  const renderMessages = () => {
    const box = container.querySelector('#coach-messages');
    if (!box) return;
    box.innerHTML = chatHistory
      .map(
        (m) => `
        <div class="chat-bubble ${m.role === 'user' ? 'user' : 'assistant'}">${
          m.role === 'user' ? escapeHtml(m.text) : formatCoachText(m.text)
        }</div>
      `
      )
      .join('');
    box.scrollTop = box.scrollHeight;
  };

  const coachTabHTML = `
    <section class="card chat-box" style="max-width:860px;height:560px;">
      <div class="card-head">
        <div>
          <h2 class="card-title">${icon('spark', 18)} Pulsar Coach</h2>
          <p class="muted small" style="margin:2px 0 0;">Consultá tu "Libre hoy", pausas 48h, resumen semanal, emociones o deudas.</p>
        </div>
        <span class="badge badge-ok">100% Local · Privado</span>
      </div>

      <div class="prompt-chips">
        ${QUICK_PROMPTS.map(
          (q) => `<button type="button" class="chip-btn" data-quick-prompt="${escapeHtml(q)}">${escapeHtml(q)}</button>`
        ).join('')}
      </div>

      <div class="chat-messages" id="coach-messages" aria-live="polite"></div>

      <form class="chat-input-row" id="coach-form">
        <input type="text" id="coach-input" placeholder="Preguntá ej: ¿Cuánto tengo libre hoy? o ¿Puedo gastar 200?" autocomplete="off" />
        <button type="submit" class="btn btn-primary" id="coach-send-btn" aria-label="Enviar pregunta">
          ${icon('send', 16)} Enviar
        </button>
      </form>
    </section>
  `;

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Hábitos y Coach Financiero</h1>
        <p class="page-subtitle">Sostené el cambio día a día: cupo diario, pausa de 48h, check-in semanal, retos y emociones.</p>
      </div>
    </header>

    <div class="tabs" role="tablist" aria-label="Secciones de hábitos y coach">
      <button type="button" class="tab-btn ${activeSubTab === 'daily' ? 'active' : ''}" data-hc-tab="daily" role="tab" aria-selected="${activeSubTab === 'daily'}">
        Diario y 48h
        ${cooling.readyCount > 0 ? `<span class="badge badge-warn" style="margin-left:6px;padding:1px 7px;font-size:0.7rem;">${cooling.readyCount}</span>` : ''}
      </button>
      <button type="button" class="tab-btn ${activeSubTab === 'challenges' ? 'active' : ''}" data-hc-tab="challenges" role="tab" aria-selected="${activeSubTab === 'challenges'}">
        Retos y Emociones
      </button>
      <button type="button" class="tab-btn ${activeSubTab === 'coach' ? 'active' : ''}" data-hc-tab="coach" role="tab" aria-selected="${activeSubTab === 'coach'}">
        Pulsar Coach
      </button>
    </div>

    ${activeSubTab === 'daily' ? dailyTabHTML : activeSubTab === 'challenges' ? challengesTabHTML : coachTabHTML}
  `;

  // Sub-tab switcher
  container.querySelectorAll('[data-hc-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeSubTab = btn.dataset.hcTab;
      renderHabitsCoachView(container, store.getState(), { ...ctx, initialSubTab: null });
    });
  });

  if (shouldScrollWeekly) {
    requestAnimationFrame(() => {
      container.querySelector('#weekly-checkin-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // --- Handlers for Daily tab ---
  container.querySelector('#habit-payday-select')?.addEventListener('change', (e) => {
    const val = Math.min(31, Math.max(1, Math.round(Number(e.target.value) || 1)));
    store.updateSettings({ paydayDay: val });
    showToast(`Día de cobro actualizado al día ${val}.`);
  });

  container.querySelector('#cooling-add-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const description = String(fd.get('description') || '').trim();
    const amount = Number(fd.get('amount')) || 0;
    const currency = String(fd.get('currency') || primary);
    const installments = Math.max(1, Math.min(60, Math.round(Number(fd.get('installments')) || 1)));
    if (!description || amount <= 0) return;

    store.addCoolingItem({ description, amount, currency, installments, hours: 48 });
    showToast('Compra agregada a Pausa de 48h.');
  });

  container.querySelectorAll('[data-cooling-target]').forEach((selectEl) => {
    selectEl.addEventListener('change', () => {
      const id = selectEl.dataset.coolingTarget;
      const opt = selectEl.options[selectEl.selectedIndex];
      const targetName = opt?.dataset?.targetName || '';
      const labelEl = container.querySelector(`[data-cool-redirect-label="${CSS.escape(id)}"]`);
      if (labelEl && targetName) {
        labelEl.textContent = `Aportar a ${targetName}`;
      }
    });
  });

  container.querySelectorAll('[data-cool-redirect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.coolRedirect;
      const item = cooling.waiting.find((i) => i.id === id);
      if (!item) return;

      const selectEl = container.querySelector(`[data-cooling-target="${CSS.escape(id)}"]`);
      let chosenType = activeDebts.length > 0 ? 'debt' : 'goal';
      let chosenId = chosenType === 'debt' ? cooling.recommendedDebt?.id : cooling.recommendedGoal?.id;
      if (selectEl && selectEl.value) {
        const [t, tid] = selectEl.value.split(':');
        if (t === 'debt' || t === 'goal') {
          chosenType = t;
          chosenId = tid;
        }
      }

      const action = chosenType === 'debt' ? 'redirect_debt' : 'redirect_goal';
      const res = store.resolveCoolingItem(id, action, {
        debtId: chosenType === 'debt' ? chosenId : undefined,
        goalId: chosenType === 'goal' ? chosenId : undefined,
        savedDaysEstimate: chosenType === 'debt' ? item.daysFaster : 0,
        savedInterestEstimate: chosenType === 'debt' ? item.interestSaved : 0,
      });
      if (res?.ok) {
        showToast(
          res.paidOffNow
            ? `¡Excelente! Redirigiste la pausa y liquidaste "${res.targetName}" al 100%.`
            : `¡Bien hecho! Aporte enviado a "${res.targetName}".`
        );
      }
    });
  });

  container.querySelectorAll('[data-cool-discard]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.resolveCoolingItem(btn.dataset.coolDiscard, 'discard');
      showToast('Compra descartada. ¡Tu bolsillo lo agradece!');
    });
  });

  container.querySelectorAll('[data-cool-buy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.coolBuy;
      const item = cooling.waiting.find((i) => i.id === id);
      if (!item) return;
      store.resolveCoolingItem(id, 'buy');
      openTransactionModal(null);
      const txDialog = document.getElementById('tx-dialog');
      const amtInput = txDialog?.querySelector('input[name="amount"]');
      const curSelect = txDialog?.querySelector('select[name="currency"]');
      const descInput = txDialog?.querySelector('input[name="description"]');
      const inst = Math.max(1, item.installments || 1);
      if (amtInput) amtInput.value = String((item.amount / inst).toFixed(2));
      if (curSelect) curSelect.value = item.currency || primary;
      if (descInput) {
        descInput.value = inst > 1 ? `${item.description} (cuota 1/${inst})` : item.description;
        descInput.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (amtInput) amtInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  container.querySelectorAll('[data-cool-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteCoolingItem(btn.dataset.coolDelete);
      showToast('Ítem eliminado de la cola de espera.');
    });
  });

  container.querySelector('#weekly-mood-select')?.addEventListener('change', (e) => {
    weeklyMood = e.target.value;
  });

  container.querySelector('#weekly-checkin-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const moodVal = String(fd.get('savedMood') || weeklyMood || 'control');
    weeklyMood = moodVal;
    store.saveWeeklyCheckIn({
      weekKey: weekly.weekKey,
      reviewedCategories: fd.get('reviewedCategories') === 'on',
      reviewedDueDates: fd.get('reviewedDueDates') === 'on',
      reviewedCooling: fd.get('reviewedCooling') === 'on',
      actionFocus: String(fd.get('actionFocus') || '').trim(),
      savedMood: moodVal,
    });
    showToast('¡Check-in semanal guardado! Racha actualizada.');
  });

  // --- Handlers for Challenges & Mood tab ---
  container.querySelectorAll('[data-toggle-ch]').forEach((btn) => {
    btn.addEventListener('click', () => store.toggleChallenge(btn.dataset.toggleCh));
  });

  container.querySelectorAll('[data-log-ch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chId = btn.dataset.logCh;
      const ch = (store.getState().challenges || []).find((c) => c.id === chId);
      const wasDoneToday = Boolean(ch?.completedDates?.includes(today));
      store.logChallengeDay(chId, today);
      showToast(wasDoneToday ? 'Día desmarcado del reto.' : '¡Día registrado en tu reto!');
    });
  });

  container.querySelectorAll('[data-ch-transfer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chId = btn.dataset.chTransfer;
      const amt = Number(btn.dataset.chAmount) || 0;
      const res = store.transferChallengeSaving(chId, amt, targetType, targetId);
      if (res?.ok) {
        showToast(
          res.paidOffNow
            ? `¡Increíble! Con tu reto liquidaste "${res.targetName}".`
            : `Enviado ${formatMoney(res.amountPrimary, primary)} desde tu reto a "${res.targetName}".`
        );
      }
    });
  });

  container.querySelectorAll('[data-mood]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedMood = btn.dataset.mood;
      container.querySelectorAll('[data-mood]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  container.querySelector('#pulse-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const noteInput = e.target.querySelector('input[name="note"]');
    store.addPulseCheckIn(selectedMood, noteInput?.value || '');
    showToast('Check-in emocional guardado.');
  });

  // --- Handlers for Coach tab ---
  if (activeSubTab === 'coach') {
    renderMessages();
    const sendQuestion = (rawText) => {
      const question = String(rawText || '').trim();
      if (!question) return;
      chatHistory.push({ role: 'user', text: question });
      const reply = answerLocally(question, store.getState(), ctx.selectedMonthKey);
      chatHistory.push({ role: 'assistant', text: reply });
      renderMessages();
      const inputEl = container.querySelector('#coach-input');
      if (inputEl) inputEl.value = '';
    };

    container.querySelectorAll('[data-quick-prompt]').forEach((btn) => {
      btn.addEventListener('click', () => sendQuestion(btn.dataset.quickPrompt));
    });

    container.querySelector('#coach-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = container.querySelector('#coach-input')?.value || '';
      sendQuestion(val);
    });
  }
}
