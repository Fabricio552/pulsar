/**
 * Goals & Debts View:
 * - Sub-tab 1: Emergency Fund + Savings Goals with instant contributions
 * - Sub-tab 2: Debt Payoff Planner comparing Snowball vs Avalanche + SVG Curve
 */

import { CURRENCIES, convertAmount, escapeHtml, formatMoney, getTodayISO } from '../state/currencies.js';
import { computeFinancialHealth } from '../engine/healthScore.js';
import { computeDebtMonthlyInterest, simulateDebtPayoff } from '../engine/debtPlanner.js';
import { buildInstallmentsProjection } from '../engine/decisionEngine.js';
import { bindInteractiveCharts, renderDebtCurveChart } from '../components/charts.js';
import { openDecisionModal } from '../components/decisionModal.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { store } from '../state/store.js';
import { icon } from '../components/icons.js';

let activeTab = 'goals'; // 'goals' | 'debts'

function openGoalModal(existing = null, defaultCurrency = 'USD') {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;

  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${(existing?.currency || defaultCurrency) === c.code ? 'selected' : ''}>${c.code}</option>`
  ).join('');

  dialog.innerHTML = `
    <form class="dialog-box" id="goal-form">
      <div class="dialog-head">
        <h3>${existing ? 'Editar meta' : 'Nueva meta de ahorro'}</h3>
        <button type="button" class="icon-btn" data-close-goal aria-label="Cerrar">${icon('close', 18)}</button>
      </div>
      <label class="field">
        <span>Nombre de la meta</span>
        <input type="text" name="name" required maxlength="80" placeholder="Ej. Fondo de emergencia, Viaje, Auto..." value="${escapeHtml(existing?.name || '')}" />
      </label>
      <div class="form-grid-2">
        <label class="field">
          <span>Objetivo</span>
          <input type="number" step="0.01" min="1" name="targetAmount" required value="${existing ? existing.targetAmount : ''}" class="money" />
        </label>
        <label class="field">
          <span>Ahorrado hoy</span>
          <input type="number" step="0.01" min="0" name="currentAmount" required value="${existing ? existing.currentAmount : 0}" class="money" />
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Moneda</span>
          <select name="currency">${curOptions}</select>
        </label>
        <label class="field">
          <span>Fecha objetivo (opcional)</span>
          <input type="date" name="targetDate" value="${escapeHtml(existing?.targetDate || '')}" />
        </label>
      </div>
      <label class="field field-checkbox" style="padding-top:4px;">
        <input type="checkbox" name="isEmergencyFund" ${existing?.isEmergencyFund ? 'checked' : ''} />
        <span>Es parte de mi Fondo de Emergencia</span>
      </label>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-goal>Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar meta</button>
      </div>
    </form>
  `;

  dialog.querySelectorAll('[data-close-goal]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.querySelector('#goal-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      targetAmount: Number(fd.get('targetAmount')),
      currentAmount: Number(fd.get('currentAmount')),
      currency: String(fd.get('currency') || defaultCurrency),
      targetDate: String(fd.get('targetDate') || ''),
      isEmergencyFund: fd.get('isEmergencyFund') === 'on',
    };
    if (existing) {
      store.updateGoal(existing.id, payload);
      showToast('Meta actualizada.');
    } else {
      store.addGoal(payload);
      showToast('Meta creada.');
    }
    dialog.close();
  });
  dialog.showModal();
}

function openContributeModal(goal) {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;
  dialog.innerHTML = `
    <form class="dialog-box" id="contrib-form">
      <div class="dialog-head">
        <h3>Aportar a "${escapeHtml(goal.name)}"</h3>
        <button type="button" class="icon-btn" data-close-c aria-label="Cerrar">${icon('close', 18)}</button>
      </div>
      <label class="field">
        <span>Monto a aportar (${escapeHtml(goal.currency)})</span>
        <input type="number" step="0.01" min="0.01" name="amount" required autofocus placeholder="100" class="input-lg money" />
      </label>
      <label class="field field-checkbox" style="padding-top:4px;">
        <input type="checkbox" name="recordTx" checked />
        <span>Registrar también como movimiento de ahorro del mes</span>
      </label>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-c>Cancelar</button>
        <button type="submit" class="btn btn-primary">Confirmar aporte</button>
      </div>
    </form>
  `;
  dialog.querySelectorAll('[data-close-c]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.querySelector('#contrib-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const amt = Number(fd.get('amount'));
    if (!amt || amt <= 0) return;
    store.contributeToGoal(goal.id, amt, fd.get('recordTx') === 'on');
    dialog.close();
    showToast(`¡Aporte de ${formatMoney(amt, goal.currency)} sumado a ${goal.name}!`);
  });
  dialog.showModal();
}

function openDebtModal(existing = null, defaultCurrency = 'USD') {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;

  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${(existing?.currency || defaultCurrency) === c.code ? 'selected' : ''}>${c.code}</option>`
  ).join('');

  dialog.innerHTML = `
    <form class="dialog-box dialog-box-lg" id="debt-form">
      <div class="dialog-head">
        <h3>${existing ? 'Editar deuda' : 'Agregar deuda'}</h3>
        <button type="button" class="icon-btn" data-close-d aria-label="Cerrar">${icon('close', 18)}</button>
      </div>
      <label class="field">
        <span>Nombre</span>
        <input type="text" name="name" required maxlength="80" placeholder="Ej. Tarjeta Visa, Préstamo..." value="${escapeHtml(existing?.name || '')}" />
      </label>
      <div class="form-grid-2">
        <label class="field">
          <span>Saldo pendiente hoy</span>
          <input type="number" step="0.01" min="0" name="balance" required value="${existing ? existing.balance : ''}" class="money" />
        </label>
        <label class="field">
          <span>Saldo inicial (opcional)</span>
          <input type="number" step="0.01" min="0" name="originalBalance" placeholder="Para ver tu % pagado" value="${existing ? existing.originalBalance ?? existing.balance : ''}" class="money" />
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Moneda</span>
          <select name="currency">${curOptions}</select>
        </label>
        <label class="field">
          <span>Día de vencimiento (1–31, opc.)</span>
          <input type="number" step="1" min="1" max="31" name="dueDay" placeholder="Ej. 10" value="${existing?.dueDay ?? ''}" class="num" />
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Tasa anual (% TNA / APR)</span>
          <input type="number" step="0.1" min="0" max="500" name="apr" required value="${existing ? existing.apr : ''}" class="num" />
        </label>
        <label class="field">
          <span>Pago mínimo / cuota mensual</span>
          <input type="number" step="0.01" min="1" name="minimumPayment" required value="${existing ? existing.minimumPayment : ''}" class="money" />
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Cuotas totales (opcional)</span>
          <input type="number" step="1" min="1" max="360" name="totalInstallments" placeholder="Ej. 12" value="${existing?.totalInstallments ?? ''}" class="num" />
        </label>
        <label class="field">
          <span>Cuotas pagadas (opcional)</span>
          <input type="number" step="1" min="0" max="360" name="paidInstallments" placeholder="Ej. 3" value="${existing?.totalInstallments ? existing.paidInstallments ?? 0 : ''}" class="num" />
        </label>
      </div>
      <p class="muted small" style="margin:-4px 0 0;">
        Si ya pagaste una parte, cargar el saldo inicial te permite ver exactamente cuánto avanzaste.
      </p>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-d>Cancelar</button>
        <button type="submit" class="btn btn-primary">Guardar deuda</button>
      </div>
    </form>
  `;
  dialog.querySelectorAll('[data-close-d]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.querySelector('#debt-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const balance = Math.max(0, Number(fd.get('balance')) || 0);
    const rawOrig = String(fd.get('originalBalance') || '').trim();
    const originalBalance = rawOrig ? Math.max(balance, Number(rawOrig) || 0) : balance;
    const rawDue = String(fd.get('dueDay') || '').trim();
    const dueDay = rawDue ? Math.min(31, Math.max(1, Math.round(Number(rawDue)))) : null;
    const rawTotalInst = String(fd.get('totalInstallments') || '').trim();
    const totalInstallments = rawTotalInst ? Math.max(1, Math.round(Number(rawTotalInst))) : null;
    const rawPaidInst = String(fd.get('paidInstallments') || '').trim();
    const paidInstallments = totalInstallments
      ? Math.min(totalInstallments, Math.max(0, Math.round(Number(rawPaidInst) || 0)))
      : 0;

    const payload = {
      name: String(fd.get('name') || '').trim(),
      balance,
      originalBalance,
      currency: String(fd.get('currency') || defaultCurrency),
      apr: Number(fd.get('apr')),
      minimumPayment: Number(fd.get('minimumPayment')),
      dueDay,
      totalInstallments,
      paidInstallments,
    };
    if (existing) {
      store.updateDebt(existing.id, payload);
      showToast('Deuda actualizada.');
    } else {
      store.addDebt(payload);
      showToast('Deuda agregada al planificador.');
    }
    dialog.close();
  });
  dialog.showModal();
}

function openDebtPaymentModal(debt) {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog || !debt) return;

  const original = Math.max(debt.balance, Number(debt.originalBalance) || debt.balance);
  const suggested = Math.min(debt.balance, Math.max(0.01, Number(debt.minimumPayment) || debt.balance));
  const plus25 = Math.min(debt.balance, Number((suggested * 1.25).toFixed(2)));

  dialog.innerHTML = `
    <form class="dialog-box dialog-box-lg" id="debt-pay-form">
      <div class="dialog-head">
        <h3>Registrar pago — ${escapeHtml(debt.name)}</h3>
        <button type="button" class="icon-btn" data-close-dp aria-label="Cerrar">${icon('close', 18)}</button>
      </div>

      <div class="kpi-card" style="padding:12px 14px;background:var(--bg-surface-alt);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="small muted">Saldo actual: <strong class="money">${escapeHtml(formatMoney(debt.balance, debt.currency))}</strong></span>
          <span class="small muted">Inicial: <strong class="money">${escapeHtml(formatMoney(original, debt.currency))}</strong></span>
        </div>
        <div id="dp-preview" class="small" style="margin-top:8px;"></div>
      </div>

      <label class="field">
        <span>Monto pagado (${escapeHtml(debt.currency)})</span>
        <input type="number" step="0.01" min="0.01" name="amount" required autofocus value="${suggested}" class="input-lg money" />
      </label>

      <div class="quick-amount-chips">
        <button type="button" class="chip-btn" data-dp-quick="${suggested}">Mínimo (${escapeHtml(formatMoney(suggested, debt.currency))})</button>
        ${plus25 > suggested ? `<button type="button" class="chip-btn" data-dp-quick="${plus25}">+25% (${escapeHtml(formatMoney(plus25, debt.currency))})</button>` : ''}
        <button type="button" class="chip-btn" data-dp-quick="${debt.balance}">Liquidar total (${escapeHtml(formatMoney(debt.balance, debt.currency))})</button>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>Fecha del pago</span>
          <input type="date" name="date" required value="${getTodayISO()}" />
        </label>
        <label class="field">
          <span>Nota (opcional)</span>
          <input type="text" name="note" maxlength="100" placeholder="Ej. Adelanto aguinaldo..." />
        </label>
      </div>

      <label class="field field-checkbox" style="padding-top:2px;">
        <input type="checkbox" name="recordTx" checked />
        <span>Registrar también como gasto en Movimientos</span>
      </label>

      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-dp>Cancelar</button>
        <button type="submit" class="btn btn-primary">${icon('check', 15)} Confirmar pago</button>
      </div>
    </form>
  `;

  const amtInput = dialog.querySelector('input[name="amount"]');
  const previewEl = dialog.querySelector('#dp-preview');

  const updatePreview = () => {
    const val = Math.max(0, Number(amtInput.value) || 0);
    const nextBal = Math.max(0, debt.balance - val);
    const nextPct = original > 0 ? Math.min(100, Math.round(((original - nextBal) / original) * 100)) : 0;
    previewEl.innerHTML =
      nextBal <= 0.005
        ? `<span class="badge badge-ok">¡Deuda liquidada al 100%!</span>`
        : `Nuevo saldo: <strong class="money">${escapeHtml(formatMoney(nextBal, debt.currency))}</strong> · Avance: <strong>${nextPct}%</strong>
           <div class="progress-track" style="margin-top:6px;"><div class="progress-fill" style="width:${nextPct}%"></div></div>`;
  };
  updatePreview();
  amtInput?.addEventListener('input', updatePreview);

  dialog.querySelectorAll('[data-dp-quick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (amtInput) amtInput.value = btn.dataset.dpQuick;
      updatePreview();
    });
  });

  dialog.querySelectorAll('[data-close-dp]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.querySelector('#debt-pay-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const amt = Number(fd.get('amount'));
    if (!amt || amt <= 0) return;
    const res = store.recordDebtPayment(debt.id, amt, {
      recordTransaction: fd.get('recordTx') === 'on',
      date: String(fd.get('date') || getTodayISO()),
      note: String(fd.get('note') || ''),
    });
    dialog.close();
    if (res?.paidOffNow) {
      showToast(`¡Felicitaciones! Liquidaste "${res.debtName}" por completo.`);
    } else if (res) {
      showToast(`Pago registrado. Nuevo saldo de ${res.debtName}: ${formatMoney(res.nextBalance, debt.currency)}.`);
    }
  });
  dialog.showModal();
}

export function renderGoalsDebtsView(container, state, ctx) {
  if (ctx?.initialSubTab === 'debts' || ctx?.initialSubTab === 'goals') {
    activeTab = ctx.initialSubTab;
  }
  const primary = state.settings.primaryCurrency;
  const rates = state.settings.exchangeRates;
  const health = computeFinancialHealth(state, ctx.selectedMonthKey);

  const renderGoalsTab = () => {
    const emergencyTargetAmount = health.metrics.essentialMonthlyAvg * health.metrics.emergencyTargetMonths;
    const emergencyPct =
      emergencyTargetAmount > 0
        ? Math.min(100, Math.round((health.metrics.emergencyFundTotal / emergencyTargetAmount) * 100))
        : 0;

    const emergencyGoal = state.goals.find((g) => g.isEmergencyFund);

    const goalsCards = state.goals
      .map((g) => {
        const curPrimary = convertAmount(g.currentAmount, g.currency || primary, primary, rates);
        const tgtPrimary = convertAmount(g.targetAmount, g.currency || primary, primary, rates);
        const pct = tgtPrimary > 0 ? Math.min(100, Math.round((curPrimary / tgtPrimary) * 100)) : 0;
        const remaining = Math.max(0, g.targetAmount - g.currentAmount);

        return `
          <article class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
            <div>
              <div class="card-head" style="margin-bottom:8px;">
                <h3 class="card-title">${escapeHtml(g.name)}</h3>
                ${g.isEmergencyFund ? '<span class="badge badge-ok">Prioridad #1</span>' : ''}
              </div>
              <div class="kpi-value money">${escapeHtml(formatMoney(g.currentAmount, g.currency))} <span class="muted small">/ ${escapeHtml(formatMoney(g.targetAmount, g.currency))}</span></div>
              <div class="progress-track" style="margin:8px 0;">
                <div class="progress-fill" style="width:${pct}%"></div>
              </div>
              <div class="muted small num">
                ${pct}% completado · Faltan ${escapeHtml(formatMoney(remaining, g.currency))}
                ${g.targetDate ? ` · Meta: ${escapeHtml(g.targetDate)}` : ''}
              </div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;justify-content:space-between;">
              <button type="button" class="btn btn-primary btn-sm" data-contrib-goal="${escapeHtml(g.id)}">${icon('plus', 15)} Aportar</button>
              <div>
                <button type="button" class="icon-btn" data-edit-goal="${escapeHtml(g.id)}" aria-label="Editar meta">${icon('edit', 16)}</button>
                <button type="button" class="icon-btn" data-del-goal="${escapeHtml(g.id)}" aria-label="Eliminar meta">${icon('trash', 16)}</button>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    return `
      <section class="card" style="margin-bottom:18px;">
        <div class="card-head">
          <div>
            <h2 class="card-title">${icon('shield', 18)} Fondo de Emergencia Inteligente</h2>
            <p class="muted small" style="margin:2px 0 0;">
              Calculado automáticamente según tu promedio mensual de gastos esenciales (${escapeHtml(formatMoney(health.metrics.essentialMonthlyAvg, primary))}/mes × ${health.metrics.emergencyTargetMonths} meses).
            </p>
          </div>
          ${
            emergencyGoal
              ? `<button type="button" class="btn btn-primary btn-sm" data-contrib-goal="${escapeHtml(emergencyGoal.id)}">${icon('plus', 15)} Aportar ahora</button>`
              : ''
          }
        </div>
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:baseline;margin-bottom:8px;">
          <strong class="money" style="font-size:1.3rem;">${health.metrics.emergencyMonths.toFixed(1)} meses cubiertos (${escapeHtml(formatMoney(health.metrics.emergencyFundTotal, primary))})</strong>
          <span class="muted money">Objetivo recomendado: ${escapeHtml(formatMoney(emergencyTargetAmount, primary))} (${emergencyPct}%)</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${emergencyPct}%"></div>
        </div>
      </section>

      <div class="card-head">
        <h2 class="card-title">Tus metas de ahorro</h2>
        <button type="button" class="btn btn-primary btn-sm" id="btn-new-goal">${icon('plus', 16)} Nueva meta</button>
      </div>

      <section class="grid-3">
        ${goalsCards || '<div class="card muted">No tenés metas creadas todavía.</div>'}
      </section>
    `;
  };

  const renderDebtSimResultsHTML = (sim) => {
    const payoffOrder = (sim[sim.recommendedStrategy]?.payoffOrder || [])
      .map(
        (item, idx) => `
      <li class="leak-item">
        <span><strong>#${idx + 1} ${escapeHtml(item.name)}</strong> <span class="muted small">(${item.apr}% TNA)</span></span>
        <span class="badge badge-ok">Libre en mes ${item.paidOffMonth}</span>
      </li>
    `
      )
      .join('');

    return `
      <div class="grid-3">
        <div class="kpi-card" style="${sim.recommendedStrategy === 'avalanche' ? 'border-color:var(--accent);border-width:2px;' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="kpi-label">Método Avalancha (mayor TNA)</span>
            ${sim.recommendedStrategy === 'avalanche' ? '<span class="badge badge-ok">Recomendado</span>' : ''}
          </div>
          <div class="kpi-value num">${sim.avalanche.months} meses</div>
          <div class="kpi-note">Libre: <strong>${escapeHtml(sim.avalanche.payoffDateLabel)}</strong></div>
          <div class="kpi-note money">Intereses: ${escapeHtml(formatMoney(sim.avalanche.totalInterest, primary))} · Ahorrás <strong class="text-pos">${escapeHtml(formatMoney(sim.interestSavedAvalancheVsMin, primary))}</strong></div>
        </div>

        <div class="kpi-card" style="${sim.recommendedStrategy === 'snowball' ? 'border-color:var(--info);border-width:2px;' : ''}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="kpi-label">Bola de Nieve (menor saldo)</span>
            ${sim.recommendedStrategy === 'snowball' ? '<span class="badge badge-info">Recomendado</span>' : ''}
          </div>
          <div class="kpi-value num">${sim.snowball.months} meses</div>
          <div class="kpi-note">Libre: <strong>${escapeHtml(sim.snowball.payoffDateLabel)}</strong></div>
          <div class="kpi-note money">Intereses: ${escapeHtml(formatMoney(sim.snowball.totalInterest, primary))} · Ahorrás <strong class="text-pos">${escapeHtml(formatMoney(sim.interestSavedSnowballVsMin, primary))}</strong></div>
        </div>

        <div class="kpi-card">
          <span class="kpi-label">Pagando solo mínimos</span>
          <div class="kpi-value num">${sim.minimumOnly.months} meses</div>
          <div class="kpi-note">Libre: ${escapeHtml(sim.minimumOnly.payoffDateLabel)}</div>
          <div class="kpi-note money">Intereses totales: <strong class="text-neg">${escapeHtml(formatMoney(sim.minimumOnly.totalInterest, primary))}</strong></div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:0;">
        <div>
          <h3 class="card-title" style="margin-bottom:8px;">Curva de saldo restante</h3>
          ${renderDebtCurveChart(sim, primary)}
        </div>
        <div>
          <h3 class="card-title" style="margin-bottom:8px;">Orden de ataque sugerido</h3>
          <ul class="leak-list">${payoffOrder || '<li class="muted small">Sin deudas activas.</li>'}</ul>
        </div>
      </div>
    `;
  };

  const renderDebtsTab = () => {
    const extraVal = Number(state.debtExtraMonthly || 0);
    const maxSlider = Math.max(500, Math.round(Math.max(health.metrics.income * 0.4, extraVal * 2)));
    const sim = simulateDebtPayoff(state.debts, extraVal, primary, rates);
    const projection = buildInstallmentsProjection(state.debts, primary, rates, 6, extraVal);

    const activeDebts = state.debts.filter((d) => Number(d.balance) > 0);
    const paidOffDebts = state.debts.filter((d) => Number(d.balance) <= 0);
    const dtiPct = Math.round(health.metrics.debtToIncomeRatio * 100);

    const debtRows = activeDebts
      .map((d) => {
        const orig = Math.max(d.balance, Number(d.originalBalance) || d.balance);
        const paid = Math.max(0, orig - d.balance);
        const pct = orig > 0 ? Math.min(100, Math.round((paid / orig) * 100)) : 0;
        const monthlyInt = computeDebtMonthlyInterest(d.balance, d.apr);
        const chips = [];
        if (d.totalInstallments && d.totalInstallments > 0) {
          const rem = Math.max(0, d.totalInstallments - (d.paidInstallments || 0));
          chips.push(`<span class="badge badge-info">${rem} cuotas rest.</span>`);
        }
        if (d.dueDay) {
          chips.push(`<span class="badge">Vence día ${Number(d.dueDay)}</span>`);
        }

        return `
      <tr>
        <td>
          <strong>${escapeHtml(d.name)}</strong>
          ${chips.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">${chips.join('')}</div>` : ''}
        </td>
        <td class="debt-progress-cell">
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:0.84rem;">
            <strong class="money">${escapeHtml(formatMoney(d.balance, d.currency))}</strong>
            <span class="muted num">${pct}% pagado</span>
          </div>
          <div class="progress-track mini-progress">
            <div class="progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="muted" style="font-size:0.75rem;">Inicial: ${escapeHtml(formatMoney(orig, d.currency))}</div>
        </td>
        <td>
          <div class="num"><strong>${Number(d.apr).toFixed(1)}%</strong> TNA</div>
          <div class="money text-neg" style="font-size:0.78rem;">-${escapeHtml(formatMoney(monthlyInt, d.currency))}/mes</div>
        </td>
        <td class="money">${escapeHtml(formatMoney(d.minimumPayment, d.currency))}/mes</td>
        <td style="white-space:nowrap;">
          <div style="display:flex;align-items:center;gap:4px;">
            <button type="button" class="btn btn-primary btn-sm" data-pay-debt="${escapeHtml(d.id)}">Registrar pago</button>
            <button type="button" class="icon-btn" data-edit-debt="${escapeHtml(d.id)}" aria-label="Editar deuda">${icon('edit', 16)}</button>
            <button type="button" class="icon-btn" data-del-debt="${escapeHtml(d.id)}" aria-label="Eliminar deuda">${icon('trash', 16)}</button>
          </div>
        </td>
      </tr>
    `;
      })
      .join('');

    const paidOffSectionHTML = paidOffDebts.length
      ? `
        <section class="card" style="margin-top:18px;">
          <div class="card-head">
            <h2 class="card-title">Deudas ya canceladas (${paidOffDebts.length})</h2>
            <span class="badge badge-ok">¡Logros!</span>
          </div>
          <ul class="leak-list" style="margin-top:0;">
            ${paidOffDebts
              .map(
                (d) => `
              <li class="leak-item">
                <span><strong>${escapeHtml(d.name)}</strong> <span class="muted small money">(${escapeHtml(formatMoney(d.originalBalance || 0, d.currency))} liquidados)</span></span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="badge badge-ok">${icon('check', 13)} 100% libre</span>
                  <button type="button" class="icon-btn" data-del-debt="${escapeHtml(d.id)}" aria-label="Eliminar deuda cancelada">${icon('trash', 15)}</button>
                </div>
              </li>
            `
              )
              .join('')}
          </ul>
        </section>
      `
      : '';

    const upcomingHTML = projection.upcomingDueDebts.length
      ? projection.upcomingDueDebts
          .map((item) => {
            const label =
              item.daysUntilDue === 0
                ? 'Vence hoy'
                : item.daysUntilDue === 1
                  ? 'En 1 día'
                  : `En ${item.daysUntilDue} días`;
            const badgeCls =
              item.daysUntilDue <= 5 ? 'badge-danger' : item.daysUntilDue <= 10 ? 'badge-warn' : '';
            return `
              <li class="leak-item">
                <div>
                  <strong>${escapeHtml(item.name)}</strong>
                  <div class="muted small">Día ${item.dueDay} · Mínimo ${escapeHtml(formatMoney(item.minimumPayment, item.currency))}</div>
                </div>
                <span class="badge ${badgeCls}">${label}</span>
              </li>
            `;
          })
          .join('')
      : '<li class="muted small">Agregá día de vencimiento en tus deudas para ver alertas aquí.</li>';

    const projectionRowsHTML = projection.months
      .map((m) => {
        const w = Math.round((m.totalCommitted / projection.maxCommitted) * 100);
        const endBadges = m.endingDebts
          .map(
            (e) =>
              `<span class="badge badge-ok">Finaliza: ${escapeHtml(e.name)} (-${escapeHtml(formatMoney(e.freedMonthly, primary, { compact: true }))}/mes)</span>`
          )
          .join(' ');
        return `
          <div class="projection-row">
            <div class="projection-row-head">
              <strong>${escapeHtml(m.fullLabel)}</strong>
              <span class="money"><strong>${escapeHtml(formatMoney(m.totalCommitted, primary))}</strong> <span class="muted small">(${m.activeDebtsCount})</span></span>
            </div>
            <div class="projection-bar-track">
              <div class="projection-bar-fill" style="width:${m.totalCommitted > 0 ? Math.max(4, w) : 0}%"></div>
            </div>
            ${endBadges ? `<div style="margin-top:5px;display:flex;flex-wrap:wrap;gap:4px;">${endBadges}</div>` : ''}
          </div>
        `;
      })
      .join('');

    return `
      <section class="grid-4" aria-label="Resumen rápido de deudas">
        <div class="kpi-card">
          <div class="kpi-label">Deuda total pendiente</div>
          <div class="kpi-value money">${escapeHtml(formatMoney(sim.totalDebtBalance, primary))}</div>
          <div class="kpi-note">${sim.activeCount} ${sim.activeCount === 1 ? 'deuda activa' : 'deudas activas'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Avance total pagado</div>
          <div class="kpi-value num">${Math.round(sim.paidOffPercent)}%</div>
          <div class="progress-track" style="margin:6px 0;">
            <div class="progress-fill" style="width:${Math.round(sim.paidOffPercent)}%"></div>
          </div>
          <div class="kpi-note money">${escapeHtml(formatMoney(sim.totalPaidOff, primary, { compact: true }))} de ${escapeHtml(formatMoney(sim.totalOriginalBalance, primary, { compact: true }))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Intereses quemados / mes</div>
          <div class="kpi-value money ${sim.monthlyInterestBurn > 0 ? 'text-neg' : ''}">${escapeHtml(formatMoney(sim.monthlyInterestBurn, primary))}</div>
          <div class="kpi-note money">~${escapeHtml(formatMoney(sim.annualInterestBurn, primary, { compact: true }))}/año sin bajar capital</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Carga sobre ingresos (DTI)</div>
          <div class="kpi-value num">${dtiPct}%</div>
          <div class="kpi-note">${health.metrics.debtZone === 'danger' ? 'Alerta: >35% del ingreso' : health.metrics.debtZone === 'warn' ? 'Ajustado: 15–35%' : 'Zona sana: <15%'}</div>
        </div>
      </section>

      <section class="card" style="margin-bottom:18px;">
        <div class="card-head" style="flex-wrap:wrap;">
          <div>
            <h2 class="card-title">Simulador de Salida de Deudas: Bola de Nieve vs Avalancha</h2>
            <p class="muted small" style="margin:2px 0 0;" id="debt-sim-reason">${escapeHtml(sim.recommendationReason)}</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-debt-surplus">${icon('compass', 15)} ¿Dónde mando un extra?</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-new-debt">${icon('plus', 16)} Agregar deuda</button>
          </div>
        </div>

        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px;padding:12px 14px;border-radius:12px;background:var(--bg-surface-alt);border:1px solid var(--border-subtle);margin-bottom:16px;">
          <label for="debt-extra-slider" style="font-weight:600;font-size:0.9rem;">Pago extra mensual (${escapeHtml(primary)}):</label>
          <input type="range" id="debt-extra-slider" min="0" max="${maxSlider}" step="10" value="${extraVal}" style="flex:1;min-width:180px;accent-color:var(--accent);" />
          <input type="number" id="debt-extra-number" min="0" step="10" value="${extraVal}" style="width:120px;" class="money" aria-label="Monto extra mensual" />
        </div>

        <div id="debt-sim-results">
          ${renderDebtSimResultsHTML(sim)}
        </div>
      </section>

      <section class="card" style="margin-bottom:18px;">
        <div class="card-head">
          <h2 class="card-title">Tus deudas activas (${sim.activeCount})</h2>
          <span class="badge money">Total: ${escapeHtml(formatMoney(sim.totalDebtBalance, primary))}</span>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Deuda</th>
                <th>Avance</th>
                <th>Tasa e interés/mes</th>
                <th>Mínimo</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${debtRows || '<tr><td colspan="5" class="muted" style="text-align:center;padding:24px;">No tenés deudas activas cargadas. ¡Excelente!</td></tr>'}
            </tbody>
          </table>
        </div>
      </section>

      <section class="grid-2" style="margin-bottom:0;">
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">${icon('calendar', 17)} Próximos vencimientos</h2>
            ${
              projection.totalDueNext10Days > 0
                ? `<span class="badge badge-warn money">Prox. 10d: ${escapeHtml(formatMoney(projection.totalDueNext10Days, primary))}</span>`
                : ''
            }
          </div>
          <ul class="leak-list" style="margin-top:0;">${upcomingHTML}</ul>
        </div>
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Mapa de cuotas (próximos 6 meses)</h2>
          </div>
          <div class="projection-list">${projectionRowsHTML}</div>
        </div>
      </section>

      ${paidOffSectionHTML}
    `;
  };

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Metas y Plan de Deudas</h1>
        <p class="page-subtitle">Construí tu colchón de tranquilidad y salí de deudas con estrategia matemática.</p>
      </div>
    </header>

    <div class="tabs" role="tablist">
      <button type="button" class="tab-btn ${activeTab === 'goals' ? 'active' : ''}" data-gd-tab="goals" role="tab" aria-selected="${activeTab === 'goals'}">
        Metas de Ahorro
      </button>
      <button type="button" class="tab-btn ${activeTab === 'debts' ? 'active' : ''}" data-gd-tab="debts" role="tab" aria-selected="${activeTab === 'debts'}">
        Plan para Salir de Deudas
      </button>
    </div>

    <div id="gd-tab-content">
      ${activeTab === 'goals' ? renderGoalsTab() : renderDebtsTab()}
    </div>
  `;

  container.querySelectorAll('[data-gd-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.gdTab;
      renderGoalsDebtsView(container, store.getState(), ctx);
    });
  });

  // Goal listeners
  container.querySelector('#btn-new-goal')?.addEventListener('click', () => openGoalModal(null, primary));
  container.querySelectorAll('[data-contrib-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = store.getState().goals.find((item) => item.id === btn.dataset.contribGoal);
      if (g) openContributeModal(g);
    });
  });
  container.querySelectorAll('[data-edit-goal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const g = store.getState().goals.find((item) => item.id === btn.dataset.editGoal);
      if (g) openGoalModal(g, primary);
    });
  });
  container.querySelectorAll('[data-del-goal]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Eliminar meta',
        message: '¿Seguro que querés eliminar esta meta?',
        confirmText: 'Eliminar',
        destructive: true,
      });
      if (ok) {
        store.deleteGoal(btn.dataset.delGoal);
        showToast('Meta eliminada.');
      }
    });
  });

  // Debt listeners
  container.querySelector('#btn-new-debt')?.addEventListener('click', () => openDebtModal(null, primary));
  container.querySelector('#btn-debt-surplus')?.addEventListener('click', () =>
    openDecisionModal('surplus', ctx.selectedMonthKey)
  );
  container.querySelectorAll('[data-pay-debt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = store.getState().debts.find((item) => item.id === btn.dataset.payDebt);
      if (d) openDebtPaymentModal(d);
    });
  });
  container.querySelectorAll('[data-edit-debt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = store.getState().debts.find((item) => item.id === btn.dataset.editDebt);
      if (d) openDebtModal(d, primary);
    });
  });
  container.querySelectorAll('[data-del-debt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Eliminar deuda',
        message: '¿Seguro que querés eliminar esta deuda?',
        confirmText: 'Eliminar',
        destructive: true,
      });
      if (ok) {
        store.deleteDebt(btn.dataset.delDebt);
        showToast('Deuda eliminada.');
      }
    });
  });

  bindInteractiveCharts(container);

  // Smooth slider/number sync in-place without losing input focus
  const slider = container.querySelector('#debt-extra-slider');
  const numInput = container.querySelector('#debt-extra-number');
  const resultsEl = container.querySelector('#debt-sim-results');
  const reasonEl = container.querySelector('#debt-sim-reason');
  const updateLiveSimulation = (val) => {
    const clean = Math.max(0, Number(val) || 0);
    if (slider && document.activeElement !== slider) slider.value = String(clean);
    if (numInput && document.activeElement !== numInput) numInput.value = String(clean);
    const liveSim = simulateDebtPayoff(store.getState().debts, clean, primary, rates);
    if (resultsEl) {
      resultsEl.innerHTML = renderDebtSimResultsHTML(liveSim);
      bindInteractiveCharts(resultsEl);
    }
    if (reasonEl) reasonEl.textContent = liveSim.recommendationReason;
  };
  const commitSimulation = (val) => {
    const clean = Math.max(0, Number(val) || 0);
    store.setDebtExtraMonthly(clean);
  };
  slider?.addEventListener('input', (e) => updateLiveSimulation(e.target.value));
  slider?.addEventListener('change', (e) => commitSimulation(e.target.value));
  numInput?.addEventListener('input', (e) => updateLiveSimulation(e.target.value));
  numInput?.addEventListener('change', (e) => commitSimulation(e.target.value));
}
