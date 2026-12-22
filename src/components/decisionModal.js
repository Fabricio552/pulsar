/**
 * Native <dialog> simulator for real-time financial decisions:
 * - Tab 1: "¿Me lo puedo permitir?" (cash or installments + traffic light + debt delay)
 * - Tab 2: "¿Dónde mando un extra?" (mini-cushion vs Avalanche vs Snowball)
 */

import { CURRENCIES, escapeHtml, formatMoney, getTodayISO } from '../state/currencies.js';
import { store } from '../state/store.js';
import {
  evaluatePurchaseDecision,
  evaluateSurplusAllocation,
} from '../engine/decisionEngine.js';
import { openTransactionModal } from './transactionModal.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';

const INSTALLMENT_PRESETS = [3, 6, 9, 12, 18, 24];

export function openDecisionModal(initialTab = 'purchase', selectedMonthKey = getTodayISO().slice(0, 7)) {
  const dialog = document.getElementById('decision-dialog');
  if (!dialog) return;

  const state = store.getState();
  const primary = state.settings.primaryCurrency || 'USD';

  let currentTab = initialTab === 'surplus' ? 'surplus' : 'purchase';
  let purchaseMode = 'cash'; // 'cash' | 'installments'
  let surplusFrequency = 'once'; // 'once' | 'monthly'

  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${c.code === primary ? 'selected' : ''}>${c.code}</option>`
  ).join('');

  dialog.innerHTML = `
    <div class="dialog-box dialog-box-xl" id="decision-box">
      <div class="dialog-head">
        <div style="display:flex;align-items:center;gap:8px;">
          ${icon('calculator', 20)}
          <h3>Simulador de decisiones</h3>
        </div>
        <button type="button" class="icon-btn" data-close-dec aria-label="Cerrar">${icon('close', 18)}</button>
      </div>

      <div class="tabs" role="tablist" style="margin-bottom:4px;align-self:flex-start;">
        <button type="button" class="tab-btn ${currentTab === 'purchase' ? 'active' : ''}" data-dec-tab="purchase" role="tab" aria-selected="${currentTab === 'purchase'}">
          ¿Me lo puedo permitir?
        </button>
        <button type="button" class="tab-btn ${currentTab === 'surplus' ? 'active' : ''}" data-dec-tab="surplus" role="tab" aria-selected="${currentTab === 'surplus'}">
          ¿Dónde mando un extra?
        </button>
      </div>

      <!-- TAB 1: Purchase -->
      <section id="dec-panel-purchase" ${currentTab !== 'purchase' ? 'hidden' : ''}>
        <div class="form-grid-2" style="margin-bottom:10px;">
          <label class="field">
            <span>Precio total de la compra</span>
            <input type="number" step="0.01" min="0" id="dec-p-amount" class="input-lg money" placeholder="Ej. 300" value="300" autofocus />
          </label>
          <div class="form-grid-2" style="gap:8px;">
            <label class="field">
              <span>Moneda</span>
              <select id="dec-p-currency">${curOptions}</select>
            </label>
            <label class="field">
              <span>Forma de pago</span>
              <div class="segmented-control" style="grid-template-columns:1fr 1fr;height:44px;">
                <button type="button" class="seg-btn active" data-pmode="cash">Contado</button>
                <button type="button" class="seg-btn" data-pmode="installments">Cuotas</button>
              </div>
            </label>
          </div>
        </div>

        <div class="form-grid-2" style="margin-bottom:12px;">
          <label class="field" id="dec-p-inst-wrap" hidden>
            <span>Cantidad de cuotas</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <input type="number" min="2" max="60" step="1" id="dec-p-installments" value="6" class="num" style="max-width:96px;" />
              <div class="quick-amount-chips" style="margin:0;">
                ${INSTALLMENT_PRESETS.map(
                  (n) => `<button type="button" class="chip-btn" data-inst-preset="${n}">${n}</button>`
                ).join('')}
              </div>
            </div>
          </label>
          <label class="field">
            <span>¿Qué pensás comprar? (opcional)</span>
            <input type="text" id="dec-p-desc" maxlength="80" placeholder="Ej. Zapatillas, heladera, viaje..." />
          </label>
        </div>

        <div id="dec-p-result" aria-live="polite"></div>

        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" data-close-dec>Cerrar</button>
          <button type="button" class="btn btn-secondary" id="dec-p-pause48">
            ${icon('clock', 15)} Pausar 48h
          </button>
          <button type="button" class="btn btn-secondary" id="dec-p-register">
            ${icon('plus', 15)} Registrar como gasto
          </button>
        </div>
      </section>

      <!-- TAB 2: Surplus -->
      <section id="dec-panel-surplus" ${currentTab !== 'surplus' ? 'hidden' : ''}>
        <div class="form-grid-2" style="margin-bottom:12px;">
          <label class="field">
            <span>Monto extra disponible</span>
            <input type="number" step="0.01" min="0" id="dec-s-amount" class="input-lg money" placeholder="Ej. 200" value="200" />
          </label>
          <div class="form-grid-2" style="gap:8px;">
            <label class="field">
              <span>Moneda</span>
              <select id="dec-s-currency">${curOptions}</select>
            </label>
            <label class="field">
              <span>Frecuencia</span>
              <div class="segmented-control" style="grid-template-columns:1fr 1fr;height:44px;">
                <button type="button" class="seg-btn active" data-sfreq="once">Único hoy</button>
                <button type="button" class="seg-btn" data-sfreq="monthly">Mensual</button>
              </div>
            </label>
          </div>
        </div>

        <div id="dec-s-result" aria-live="polite"></div>

        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" data-close-dec>Cerrar</button>
          <a href="#deudas" class="btn btn-primary" id="dec-s-goto-debts">Ir a Plan de Deudas</a>
        </div>
      </section>
    </div>
  `;

  const pResult = dialog.querySelector('#dec-p-result');
  const sResult = dialog.querySelector('#dec-s-result');
  const pAmount = dialog.querySelector('#dec-p-amount');
  const pCurrency = dialog.querySelector('#dec-p-currency');
  const pInstWrap = dialog.querySelector('#dec-p-inst-wrap');
  const pInstallments = dialog.querySelector('#dec-p-installments');
  const pDesc = dialog.querySelector('#dec-p-desc');
  const sAmount = dialog.querySelector('#dec-s-amount');
  const sCurrency = dialog.querySelector('#dec-s-currency');

  const renderPurchaseResult = () => {
    const res = evaluatePurchaseDecision(store.getState(), selectedMonthKey, {
      amount: Number(pAmount.value) || 0,
      currency: pCurrency.value,
      installments: purchaseMode === 'installments' ? Math.max(2, Number(pInstallments.value) || 6) : 1,
      description: pDesc.value,
    });

    const p = res.primaryCurrency;
    const verdictIcon = res.verdict === 'red' ? 'alert' : res.verdict === 'yellow' ? 'compass' : 'check';
    const badgeClass =
      res.verdict === 'red' ? 'badge-danger' : res.verdict === 'yellow' ? 'badge-warn' : 'badge-ok';

    const altHTML = res.alternatives.length
      ? `<ul class="leak-list" style="margin-top:10px;">
          ${res.alternatives.map((a) => `<li class="leak-item"><span>${escapeHtml(a)}</span></li>`).join('')}
         </ul>`
      : '';

    pResult.innerHTML = `
      <div class="verdict-card verdict-${res.verdict}">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span class="badge ${badgeClass}">${icon(verdictIcon, 14)} ${escapeHtml(res.verdictLabel)}</span>
          ${
            res.amountPrimary > 0 && res.installments > 1
              ? `<span class="small num muted">${res.installments} cuotas de <strong>${escapeHtml(formatMoney(res.monthlyImpact, p))}/mes</strong></span>`
              : ''
          }
        </div>
        <p style="margin:8px 0 0;font-size:0.93rem;">${escapeHtml(res.summary)}</p>
      </div>

      <div class="decision-metrics">
        <div class="kpi-card">
          <div class="kpi-label">Dinero libre después</div>
          <div class="kpi-value money ${res.freeMoneyAfter >= 0 ? 'text-pos' : 'text-neg'}">${escapeHtml(formatMoney(res.freeMoneyAfter, p))}</div>
          <div class="kpi-note money">Antes: ${escapeHtml(formatMoney(res.freeMoneyBefore, p))}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Impacto mensual</div>
          <div class="kpi-value money">${escapeHtml(formatMoney(res.monthlyImpact, p))}</div>
          <div class="kpi-note">${res.installments > 1 ? `Durante ${res.installments} meses` : 'Pago único este mes'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Impacto en deudas</div>
          <div class="kpi-value num ${res.debtDelayMonths > 0 ? 'text-neg' : ''}">
            ${res.activeDebtCount ? escapeHtml(res.debtDelayLabel) : 'Sin deudas'}
          </div>
          <div class="kpi-note">
            ${
              res.activeDebtCount
                ? `Nueva fecha: ${escapeHtml(res.debtNewPayoffLabel)}`
                : `Colchón: ${res.emergencyMonths.toFixed(1)} meses`
            }
          </div>
        </div>
      </div>

      ${altHTML}
    `;
  };

  const renderSurplusResult = () => {
    const res = evaluateSurplusAllocation(store.getState(), selectedMonthKey, {
      amount: Number(sAmount.value) || 0,
      currency: sCurrency.value,
      frequency: surplusFrequency,
    });

    const cardsHTML = res.options
      .map((opt) => {
        const isRec = opt.id === res.recommendedId;
        return `
          <article class="surplus-card ${isRec ? 'recommended' : ''} ${!opt.available ? 'muted' : ''}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
              <strong>${escapeHtml(opt.title)}</strong>
              ${isRec ? '<span class="badge badge-ok">Recomendado</span>' : ''}
            </div>
            <div class="small muted">${escapeHtml(opt.subtitle)}</div>
            <div class="kpi-value money" style="font-size:1.18rem;margin:6px 0 2px;">${escapeHtml(opt.primaryMetric)}</div>
            <div class="small muted">${escapeHtml(opt.secondaryNote)}</div>
          </article>
        `;
      })
      .join('');

    sResult.innerHTML = `
      <div class="verdict-card verdict-green" style="margin-bottom:12px;">
        <span class="badge badge-ok">${icon('trendingUp', 14)} Recomendación con tus números</span>
        <p style="margin:6px 0 0;font-size:0.92rem;">${escapeHtml(res.recommendationReason)}</p>
      </div>
      <div class="surplus-grid">${cardsHTML}</div>
    `;
  };

  const switchTab = (tab) => {
    currentTab = tab;
    dialog.querySelectorAll('[data-dec-tab]').forEach((btn) => {
      const active = btn.dataset.decTab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    dialog.querySelector('#dec-panel-purchase').hidden = tab !== 'purchase';
    dialog.querySelector('#dec-panel-surplus').hidden = tab !== 'surplus';
    if (tab === 'purchase') renderPurchaseResult();
    else renderSurplusResult();
  };

  dialog.querySelectorAll('[data-close-dec]').forEach((b) =>
    b.addEventListener('click', () => dialog.close())
  );
  dialog.querySelector('#dec-s-goto-debts')?.addEventListener('click', () => dialog.close());

  dialog.querySelectorAll('[data-dec-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.decTab));
  });

  dialog.querySelectorAll('[data-pmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      purchaseMode = btn.dataset.pmode;
      dialog.querySelectorAll('[data-pmode]').forEach((b) => b.classList.toggle('active', b === btn));
      pInstWrap.hidden = purchaseMode !== 'installments';
      renderPurchaseResult();
    });
  });

  dialog.querySelectorAll('[data-inst-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pInstallments.value = btn.dataset.instPreset;
      renderPurchaseResult();
    });
  });

  dialog.querySelectorAll('[data-sfreq]').forEach((btn) => {
    btn.addEventListener('click', () => {
      surplusFrequency = btn.dataset.sfreq;
      dialog.querySelectorAll('[data-sfreq]').forEach((b) => b.classList.toggle('active', b === btn));
      renderSurplusResult();
    });
  });

  [pAmount, pCurrency, pInstallments, pDesc].forEach((el) =>
    el?.addEventListener('input', renderPurchaseResult)
  );
  pCurrency?.addEventListener('change', renderPurchaseResult);

  [sAmount, sCurrency].forEach((el) =>
    el?.addEventListener('input', renderSurplusResult)
  );
  sCurrency?.addEventListener('change', renderSurplusResult);

  dialog.querySelector('#dec-p-pause48')?.addEventListener('click', () => {
    const amt = Number(pAmount.value) || 0;
    if (amt <= 0) {
      showToast('Ingresá un monto mayor a 0 para ponerlo en pausa.', 'warning');
      return;
    }
    const isInst = purchaseMode === 'installments';
    const inst = isInst ? Math.max(2, Math.min(60, Math.round(Number(pInstallments.value) || 6))) : 1;
    const desc = pDesc.value.trim() || 'Compra en evaluación';
    store.addCoolingItem({
      description: desc,
      amount: amt,
      currency: pCurrency.value,
      installments: inst,
      note: 'Agregada desde el simulador',
      hours: 48,
    });
    dialog.close();
    showToast('Compra guardada en Pausa de 48h. En 2 días la decidís con calma.');
  });

  dialog.querySelector('#dec-p-register')?.addEventListener('click', () => {
    const amt = Number(pAmount.value) || 0;
    const isInst = purchaseMode === 'installments';
    const inst = isInst ? Math.max(2, Number(pInstallments.value) || 6) : 1;
    const desc = pDesc.value.trim();
    dialog.close();
    openTransactionModal(null);
    // Pre-fill newly opened modal fields gently
    const txDialog = document.getElementById('tx-dialog');
    const amtInput = txDialog?.querySelector('input[name="amount"]');
    const curSelect = txDialog?.querySelector('select[name="currency"]');
    const descInput = txDialog?.querySelector('input[name="description"]');
    if (amtInput && amt > 0) amtInput.value = String((amt / inst).toFixed(2));
    if (curSelect) curSelect.value = pCurrency.value;
    if (descInput && desc) {
      descInput.value = isInst ? `${desc} (cuota 1/${inst})` : desc;
      descInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (amtInput) amtInput.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Backdrop click dismiss (click directly on <dialog>, outside inner box)
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };

  switchTab(currentTab);
  if (!dialog.open) dialog.showModal();
}
