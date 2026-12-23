/**
 * Goals & Debts View:
 * - Sub-tab 1: Emergency Fund + Savings Goals with instant contributions
 * - Sub-tab 2: Debt Payoff Planner comparing Snowball vs Avalanche + SVG Curve
 */

import { CURRENCIES, convertAmount, escapeHtml, formatDateShort, formatMoney, formatMonthLabel, getTodayISO } from '../state/currencies.js';
import { CATEGORY_COLOR_PALETTE, getCategoryById } from '../state/categories.js';
import { computeFinancialHealth } from '../engine/healthScore.js';
import { computeDebtMonthlyInterest, simulateDebtPayoff } from '../engine/debtPlanner.js';
import { buildInstallmentsProjection } from '../engine/decisionEngine.js';
import {
  buildCardInstallmentsProjection,
  evaluateCreditCards,
} from '../engine/creditCardEngine.js';
import { bindInteractiveCharts, renderDebtCurveChart } from '../components/charts.js';
import { openDecisionModal } from '../components/decisionModal.js';
import { openTransactionModal } from '../components/transactionModal.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { store } from '../state/store.js';
import { icon } from '../components/icons.js';

let activeTab = 'goals'; // 'goals' | 'debts' | 'cards'
let cardFilterId = 'all';

function openCreditCardModal(existing = null, defaultCurrency = 'USD') {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;

  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${(existing?.currency || defaultCurrency) === c.code ? 'selected' : ''}>${c.code} — ${escapeHtml(c.name)}</option>`
  ).join('');
  let chosenColor = existing?.color || '#0284C7';

  dialog.innerHTML = `
    <form class="dialog-box" id="cc-card-form">
      <div class="dialog-head">
        <h3>${existing ? 'Editar tarjeta de crédito' : 'Nueva tarjeta de crédito'}</h3>
        <button type="button" class="icon-btn" data-close-cc aria-label="Cerrar">${icon('close', 18)}</button>
      </div>
      <label class="field">
        <span>Nombre de la tarjeta</span>
        <input type="text" name="name" required maxlength="50" placeholder="Ej. Visa Crédito, Mastercard, Oca..." value="${escapeHtml(existing?.name || '')}" />
      </label>
      <div class="form-grid-2">
        <label class="field">
          <span>Límite de crédito total</span>
          <input type="number" step="0.01" min="1" name="creditLimit" required class="money input-lg" placeholder="Ej. 60000" value="${existing ? existing.creditLimit : ''}" />
        </label>
        <label class="field">
          <span>Moneda</span>
          <select name="currency">${curOptions}</select>
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field">
          <span>Día de cierre (1–31)</span>
          <input type="number" min="1" max="31" step="1" name="closingDay" required class="num" value="${existing?.closingDay ?? 20}" />
        </label>
        <label class="field">
          <span>Día de vencimiento (1–31)</span>
          <input type="number" min="1" max="31" step="1" name="dueDay" required class="num" value="${existing?.dueDay ?? 5}" />
        </label>
      </div>
      <div class="field">
        <span>Color</span>
        <div class="color-swatches" id="cc-modal-colors">
          ${CATEGORY_COLOR_PALETTE.slice(0, 8)
            .map(
              (hex) =>
                `<button type="button" class="color-swatch ${hex.toLowerCase() === chosenColor.toLowerCase() ? 'active' : ''}" data-cc-color="${hex}" style="background:${hex}" aria-label="Color ${hex}"></button>`
            )
            .join('')}
        </div>
      </div>
      <label class="field">
        <span>Nota opcional</span>
        <input type="text" name="note" maxlength="120" placeholder="Ej. Banco emisor o último 4 dígitos" value="${escapeHtml(existing?.note || '')}" />
      </label>
      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-cc>Cancelar</button>
        <button type="submit" class="btn btn-primary">${existing ? 'Guardar cambios' : 'Crear tarjeta'}</button>
      </div>
    </form>
  `;

  dialog.querySelectorAll('[data-cc-color]').forEach((sw) => {
    sw.addEventListener('click', () => {
      chosenColor = sw.dataset.ccColor;
      dialog.querySelectorAll('[data-cc-color]').forEach((b) => b.classList.toggle('active', b === sw));
    });
  });
  dialog.querySelectorAll('[data-close-cc]').forEach((b) => b.addEventListener('click', () => dialog.close()));
  dialog.querySelector('#cc-card-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      name: String(fd.get('name') || '').trim(),
      creditLimit: Number(fd.get('creditLimit')) || 0,
      currency: String(fd.get('currency') || defaultCurrency),
      closingDay: Number(fd.get('closingDay')) || 20,
      dueDay: Number(fd.get('dueDay')) || 5,
      color: chosenColor,
      note: String(fd.get('note') || '').trim(),
    };
    if (!payload.name || payload.creditLimit <= 0) {
      showToast('Ingresá nombre y límite mayor a 0.', 'warning');
      return;
    }
    if (existing) {
      store.updateCreditCard(existing.id, payload);
      showToast('Tarjeta actualizada.');
    } else {
      store.addCreditCard(payload);
      showToast(`Tarjeta "${createdLabel(payload.name)}" agregada.`);
    }
    dialog.close();
  });
  dialog.showModal();
}

function createdLabel(name) {
  return String(name || 'Tarjeta').trim();
}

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
  if (ctx?.initialSubTab === 'debts' || ctx?.initialSubTab === 'goals' || ctx?.initialSubTab === 'cards') {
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

  const renderCardsTab = () => {
    const cardEval = evaluateCreditCards(state, ctx.selectedMonthKey);
    const projection = buildCardInstallmentsProjection(state, ctx.selectedMonthKey, 6);
    const cards = cardEval.cards;

    if (cardFilterId !== 'all' && !cards.some((c) => c.id === cardFilterId)) {
      cardFilterId = 'all';
    }

    const cardsGridHTML = cards.length
      ? `<div class="credit-card-grid">
          ${cards
            .map((c) => {
              const fillCls =
                c.utilizationStatus === 'danger' ? 'fill-danger' : c.utilizationStatus === 'warn' ? 'fill-warn' : '';
              const utilBadgeCls =
                c.utilizationStatus === 'danger' ? 'badge-danger' : c.utilizationStatus === 'warn' ? 'badge-warn' : 'badge-ok';
              return `
                <article class="credit-card-box" style="--card-accent:${escapeHtml(c.color)}">
                  <div class="credit-card-top">
                    <div style="min-width:0;">
                      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                        <h3 style="margin:0;font-size:1.05rem;">${escapeHtml(c.name)}</h3>
                        <span class="badge ${utilBadgeCls} num" style="padding:1px 7px;font-size:0.72rem;">${Math.round(c.utilizationPct)}% usado</span>
                      </div>
                      <div class="muted small" style="margin-top:2px;">
                        ${escapeHtml(c.currency)} · Cierre día ${c.closingDay} · Vence día ${c.dueDay}${c.note ? ` · ${escapeHtml(c.note)}` : ''}
                      </div>
                    </div>
                    <div style="display:flex;gap:4px;flex-shrink:0;">
                      <button type="button" class="icon-btn" data-edit-cc="${escapeHtml(c.id)}" aria-label="Editar ${escapeHtml(c.name)}">${icon('edit', 15)}</button>
                      <button type="button" class="icon-btn" data-del-cc="${escapeHtml(c.id)}" aria-label="Eliminar ${escapeHtml(c.name)}">${icon('trash', 15)}</button>
                    </div>
                  </div>

                  <div class="progress-track" style="margin:10px 0 8px;">
                    <div class="progress-fill ${fillCls}" style="width:${Math.min(100, Math.round(c.utilizationPct))}%"></div>
                  </div>

                  <div class="card-stats-row">
                    <div>
                      <span class="muted small">Cupo usado</span>
                      <strong class="money" style="display:block;">${escapeHtml(formatMoney(c.usedLimit, c.currency))}</strong>
                    </div>
                    <div>
                      <span class="muted small">Disponible</span>
                      <strong class="money ${c.overLimitAmount > 0 ? 'text-neg' : 'text-pos'}" style="display:block;">${escapeHtml(formatMoney(c.availableLimit, c.currency))}</strong>
                    </div>
                    <div>
                      <span class="muted small">Límite total</span>
                      <strong class="money" style="display:block;">${escapeHtml(formatMoney(c.creditLimit, c.currency))}</strong>
                    </div>
                  </div>

                  <div class="card-statement-box">
                    <div>
                      <div class="muted small">Resumen ${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}</div>
                      <div class="money" style="font-weight:700;">
                        ${
                          c.statementThisMonthUnpaid > 0
                            ? `${escapeHtml(formatMoney(c.statementThisMonthUnpaid, c.currency))} <span class="muted small" style="font-weight:400;">pendiente</span>`
                            : c.statementThisMonthPaid > 0
                              ? `<span class="text-pos">Pagado ✓</span> (${escapeHtml(formatMoney(c.statementThisMonthPaid, c.currency))})`
                              : `Sin cuotas este mes`
                        }
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
                      ${
                        c.statementThisMonthUnpaid > 0
                          ? `<button type="button" class="btn btn-primary btn-sm" data-pay-stmt="${escapeHtml(c.id)}">Pagar resumen</button>`
                          : ''
                      }
                      <button type="button" class="btn btn-secondary btn-sm" data-add-cc-purchase="${escapeHtml(c.id)}">${icon('plus', 14)} Compra</button>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>`
      : `<section class="card" style="text-align:center;padding:28px 18px;margin-bottom:18px;">
          <h3 style="margin:0 0 6px;">Cargá tu primera tarjeta de crédito</h3>
          <p class="muted small" style="max-width:480px;margin:0 auto 14px;">Definí tu límite de crédito en cualquier moneda (ej. UYU, ARS, USD), tu día de cierre y vencimiento, y registrá tus compras en cuotas para saber siempre cuánto cupo te queda.</p>
          <button type="button" class="btn btn-primary" id="btn-empty-new-cc">${icon('plus', 16)} Agregar mi tarjeta</button>
        </section>`;

    const filteredCards = cardFilterId === 'all' ? cards : cards.filter((c) => c.id === cardFilterId);
    const activePurchases = filteredCards.flatMap((c) => c.activePurchases);

    const purchasesRowsHTML = activePurchases.length
      ? activePurchases
          .map((p) => {
            const cat = getCategoryById(p.categoryId, state.customCategories);
            return `
              <li class="leak-item card-purchase-row">
                <div style="min-width:0;flex:1;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong>${escapeHtml(p.description)}</strong>
                    <span class="badge" style="padding:1px 7px;font-size:0.7rem;">${escapeHtml(p.cardName)}</span>
                    <span class="cat-chip" style="--cat-color:${escapeHtml(cat.color)};padding:1px 7px;font-size:0.72rem;">${escapeHtml(cat.name)}</span>
                  </div>
                  <div class="muted small money" style="margin-top:4px;">
                    <strong>${p.installments} cuotas de ${escapeHtml(formatMoney(p.installmentAmount, p.currency))}/mes</strong>
                    · Total ${escapeHtml(formatMoney(p.totalAmount, p.currency))}
                    · Pagadas ${p.paidCount}/${p.installments}
                    · Ocupa cupo: <strong>${escapeHtml(formatMoney(p.remainingAmount, p.currency))}</strong>
                  </div>
                  <div class="progress-track mini-progress" style="max-width:340px;margin-top:5px;">
                    <div class="progress-fill" style="width:${p.progressPct}%"></div>
                  </div>
                  <div class="muted small">
                    Compra: ${escapeHtml(formatDateShort(p.date))} · Próx. cuota: <strong>${escapeHtml(p.nextUnpaidMonth ? formatMonthLabel(p.nextUnpaidMonth) : '—')}</strong>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <button type="button" class="btn btn-secondary btn-sm" data-pay-cp="${escapeHtml(p.id)}" data-pay-month="${escapeHtml(p.nextUnpaidMonth || '')}">
                    Pagar 1 cuota
                  </button>
                  <button type="button" class="icon-btn" data-del-cp="${escapeHtml(p.id)}" aria-label="Eliminar ${escapeHtml(p.description)}">
                    ${icon('trash', 15)}
                  </button>
                </div>
              </li>
            `;
          })
          .join('')
      : `<div class="empty-chart" style="padding:18px 12px;">No tenés compras en cuotas activas${cards.length ? ' en esta tarjeta' : ''}.</div>`;

    const projectionHTML = projection.months
      .map((m) => {
        const displayAmt = m.unpaidPrimary;
        const paidAmt = Math.max(0, m.totalPrimary - m.unpaidPrimary);
        const pct = Math.round((displayAmt / projection.maxMonthlyPrimary) * 100);
        const endText = m.endingPurchases.length
          ? `<div class="small text-pos" style="margin-top:3px;">Termina: ${m.endingPurchases.map((e) => `${escapeHtml(e.description)} (libera ${escapeHtml(formatMoney(e.freedMonthlyPrimary, primary))}/mes)`).join(' · ')}</div>`
          : '';
        return `
          <div class="projection-row">
            <div class="projection-row-head">
              <strong>${escapeHtml(m.label)}</strong>
              <span class="money">${escapeHtml(formatMoney(displayAmt, primary))} <small class="muted">(${paidAmt > 0.01 ? `${escapeHtml(formatMoney(paidAmt, primary))} pagado` : `${m.itemsCount} ${m.itemsCount === 1 ? 'cuota' : 'cuotas'}`})</small></span>
            </div>
            <div class="projection-bar-track">
              <div class="projection-bar-fill" style="width:${pct}%"></div>
            </div>
            ${endText}
          </div>
        `;
      })
      .join('');

    return `
      <div class="card-head" style="margin-bottom:14px;">
        <div>
          <h2 class="card-title">Tarjetas de Crédito y Compras en Cuotas</h2>
          <p class="muted small" style="margin:2px 0 0;">Registrá compras en cuotas sin descontar caja hoy: seguí tu cupo usado, disponible y próximos resúmenes.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="btn-new-cc">${icon('plus', 15)} Nueva tarjeta</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-new-cc-purchase">${icon('creditCard', 15)} Compra en cuotas</button>
        </div>
      </div>

      ${
        cards.length
          ? `<section class="grid-4" style="margin-bottom:18px;">
              <div class="kpi-card">
                <div class="kpi-label">Límite total</div>
                <div class="kpi-value money">${escapeHtml(formatMoney(cardEval.totalLimitPrimary, primary))}</div>
                <div class="kpi-note">${cards.length} tarjeta${cards.length === 1 ? '' : 's'} · en ${escapeHtml(primary)}</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Cupo usado</div>
                <div class="kpi-value money">${escapeHtml(formatMoney(cardEval.totalUsedPrimary, primary))}</div>
                <div class="kpi-note num">${Math.round(cardEval.overallUtilizationPct)}% del límite</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Cupo disponible</div>
                <div class="kpi-value money text-pos">${escapeHtml(formatMoney(cardEval.totalAvailablePrimary, primary))}</div>
                <div class="kpi-note">Libre para nuevas compras</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Resumen pendiente</div>
                <div class="kpi-value money ${cardEval.totalUnpaidStatementPrimary > 0 ? 'text-neg' : ''}">${escapeHtml(formatMoney(cardEval.totalUnpaidStatementPrimary, primary))}</div>
                <div class="kpi-note">${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}</div>
              </div>
            </section>`
          : ''
      }

      ${cardsGridHTML}

      ${
        cards.length
          ? `<section class="grid-2">
              <div class="card">
                <div class="card-head">
                  <h2 class="card-title">Compras en cuotas activas (${activePurchases.length})</h2>
                  ${
                    cards.length > 1
                      ? `<select id="cc-filter-select" style="width:auto;padding:4px 8px;font-size:0.82rem;" aria-label="Filtrar por tarjeta">
                          <option value="all" ${cardFilterId === 'all' ? 'selected' : ''}>Todas</option>
                          ${cards.map((c) => `<option value="${escapeHtml(c.id)}" ${cardFilterId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                        </select>`
                      : ''
                  }
                </div>
                <ul class="leak-list" style="margin-top:0;">${purchasesRowsHTML}</ul>
              </div>

              <div class="card">
                <div class="card-head">
                  <h2 class="card-title">Proyección de cuotas (6 meses)</h2>
                </div>
                <div class="projection-list">${projectionHTML}</div>
              </div>
            </section>`
          : ''
      }
    `;
  };

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Metas, Deudas y Tarjetas</h1>
        <p class="page-subtitle">Construí tu colchón, salí de deudas y controlá el cupo y cuotas de tus tarjetas de crédito.</p>
      </div>
    </header>

    <div class="tabs" role="tablist">
      <button type="button" class="tab-btn ${activeTab === 'goals' ? 'active' : ''}" data-gd-tab="goals" role="tab" aria-selected="${activeTab === 'goals'}">
        Metas
      </button>
      <button type="button" class="tab-btn ${activeTab === 'debts' ? 'active' : ''}" data-gd-tab="debts" role="tab" aria-selected="${activeTab === 'debts'}">
        Deudas
      </button>
      <button type="button" class="tab-btn ${activeTab === 'cards' ? 'active' : ''}" data-gd-tab="cards" role="tab" aria-selected="${activeTab === 'cards'}">
        Tarjetas
      </button>
    </div>

    <div id="gd-tab-content">
      ${activeTab === 'goals' ? renderGoalsTab() : activeTab === 'cards' ? renderCardsTab() : renderDebtsTab()}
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

  // Credit cards listeners
  const openAddCard = () => openCreditCardModal(null, primary);
  container.querySelector('#btn-new-cc')?.addEventListener('click', openAddCard);
  container.querySelector('#btn-empty-new-cc')?.addEventListener('click', openAddCard);
  container.querySelector('#btn-new-cc-purchase')?.addEventListener('click', () =>
    openTransactionModal(null, { paymentMethod: 'credit_card', cardId: cardFilterId !== 'all' ? cardFilterId : undefined })
  );
  container.querySelectorAll('[data-add-cc-purchase]').forEach((btn) => {
    btn.addEventListener('click', () =>
      openTransactionModal(null, { paymentMethod: 'credit_card', cardId: btn.dataset.addCcPurchase })
    );
  });
  container.querySelectorAll('[data-edit-cc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = (store.getState().creditCards || []).find((item) => item.id === btn.dataset.editCc);
      if (c) openCreditCardModal(c, primary);
    });
  });
  container.querySelectorAll('[data-del-cc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cardId = btn.dataset.delCc;
      const st = store.getState();
      const card = (st.creditCards || []).find((item) => item.id === cardId);
      const count = (st.cardPurchases || []).filter((p) => p.cardId === cardId).length;
      const ok = await confirmDialog({
        title: `Eliminar "${card?.name || 'tarjeta'}"`,
        message: count > 0 ? `También se eliminarán sus ${count} compra${count === 1 ? '' : 's'} en cuotas registradas.` : '¿Seguro que querés eliminar esta tarjeta?',
        confirmText: 'Eliminar',
        destructive: true,
      });
      if (ok) {
        store.deleteCreditCard(cardId);
        showToast('Tarjeta eliminada.');
      }
    });
  });
  container.querySelectorAll('[data-pay-stmt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const cardId = btn.dataset.payStmt;
      const st = store.getState();
      const card = evaluateCreditCards(st, ctx.selectedMonthKey).cards.find((c) => c.id === cardId);
      if (!card || card.statementThisMonthUnpaid <= 0) return;
      const ok = await confirmDialog({
        title: `Pagar resumen de ${card.name}`,
        message: `Se marcarán como pagadas las cuotas de ${formatMonthLabel(ctx.selectedMonthKey)} (${formatMoney(card.statementThisMonthUnpaid, card.currency)}), liberando cupo y registrando el gasto en Movimientos.`,
        confirmText: 'Confirmar pago',
      });
      if (ok) {
        const res = store.payCreditCardStatement(cardId, ctx.selectedMonthKey, true);
        if (res?.ok) {
          showToast(`Resumen pagado (${formatMoney(res.totalCardCurrency, res.currency)}). ¡Cupo liberado!`);
        }
      }
    });
  });
  container.querySelectorAll('[data-pay-cp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.payCardPurchaseInstallment(btn.dataset.payCp, btn.dataset.payMonth || null, true);
      if (res?.ok) {
        showToast(`Cuota ${res.installmentNumber} pagada (${formatMonthLabel(res.monthKey)}). Cupo liberado.`);
      }
    });
  });
  container.querySelectorAll('[data-del-cp]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Eliminar compra en cuotas',
        message: 'Se liberará el cupo ocupado por esta compra en tu tarjeta.',
        confirmText: 'Eliminar',
        destructive: true,
      });
      if (ok) {
        store.deleteCardPurchase(btn.dataset.delCp);
        showToast('Compra eliminada.');
      }
    });
  });
  container.querySelector('#cc-filter-select')?.addEventListener('change', (e) => {
    cardFilterId = e.target.value;
    renderGoalsDebtsView(container, store.getState(), ctx);
  });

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
