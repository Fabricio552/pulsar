/**
 * Native <dialog> modal for creating or editing a transaction with smart category suggestion
 * and live multicurrency conversion preview.
 */

import { CURRENCIES, convertAmount, escapeHtml, formatMoney, formatMonthLabel, getTodayISO, shiftMonth } from '../state/currencies.js';
import {
  BUCKET_LABELS,
  CATEGORY_COLOR_PALETTE,
  getCategoriesByType,
  getCategoryById,
  suggestCategory,
} from '../state/categories.js';
import { computeFirstBillingMonth, evaluateCreditCards } from '../engine/creditCardEngine.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';

const CARD_INSTALLMENT_PRESETS = [1, 3, 6, 9, 12, 18, 24];

export function openTransactionModal(existingTx = null, options = {}) {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;

  const state = store.getState();
  const primary = state.settings.primaryCurrency;
  const rates = state.settings.exchangeRates;
  const isEdit = Boolean(existingTx);

  let currentType = existingTx?.type || 'expense';
  let paymentMethod = !isEdit && options?.paymentMethod === 'credit_card' ? 'credit_card' : 'cash';
  let selectedCardId = options?.cardId || (state.creditCards?.[0]?.id || '');
  let manualCatSelected = isEdit;
  let manualFirstMonth = false;

  const initialCatId = existingTx?.categoryId || suggestCategory('', currentType, state.customCategories);
  const initialBucket = existingTx?.bucket || getCategoryById(initialCatId, state.customCategories).bucket;
  let inlineCatColor = CATEGORY_COLOR_PALETTE[0];

  const currencyOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${(existingTx?.currency || primary) === c.code ? 'selected' : ''}>${c.code} — ${escapeHtml(c.name)}</option>`
  ).join('');
  const shortCurOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${c.code === primary ? 'selected' : ''}>${c.code}</option>`
  ).join('');

  dialog.innerHTML = `
    <form class="dialog-box dialog-box-lg" id="tx-form">
      <div class="dialog-head">
        <h3>${isEdit ? 'Editar movimiento' : 'Registrar movimiento'}</h3>
        <button type="button" class="icon-btn" data-close-tx aria-label="Cerrar">${icon('close', 18)}</button>
      </div>

      <div class="segmented-control" role="group" aria-label="Tipo de movimiento">
        <button type="button" class="seg-btn ${currentType === 'expense' ? 'active' : ''}" data-tx-type="expense">Gasto</button>
        <button type="button" class="seg-btn ${currentType === 'income' ? 'active' : ''}" data-tx-type="income">Ingreso</button>
        <button type="button" class="seg-btn ${currentType === 'saving' ? 'active' : ''}" data-tx-type="saving">Ahorro</button>
      </div>

      ${
        !isEdit
          ? `<div class="field" id="tx-pay-method-wrap" ${currentType === 'expense' ? '' : 'hidden'}>
              <span>Medio de pago</span>
              <div class="segmented-control payment-method-toggle" role="group" aria-label="Medio de pago">
                <button type="button" class="seg-btn ${paymentMethod === 'cash' ? 'active' : ''}" data-pay-method="cash">Contado / Débito</button>
                <button type="button" class="seg-btn ${paymentMethod === 'credit_card' ? 'active' : ''}" data-pay-method="credit_card">${icon('creditCard', 14)} Tarjeta de crédito (cuotas)</button>
              </div>
            </div>`
          : ''
      }

      <div class="form-grid-2">
        <label class="field">
          <span>Monto</span>
          <input type="number" step="0.01" min="0.01" name="amount" required placeholder="0.00" value="${existingTx ? existingTx.amount : ''}" class="input-lg money" autofocus />
        </label>
        <label class="field">
          <span>Moneda</span>
          <select name="currency">${currencyOptions}</select>
        </label>
      </div>

      <p class="conversion-hint muted" id="tx-conversion-hint"></p>

      <label class="field">
        <span>Descripción</span>
        <input type="text" name="description" required maxlength="100" placeholder="Ej. Supermercado, Café, Sueldo, Spotify..." value="${escapeHtml(existingTx?.description || '')}" />
      </label>

      <div class="form-grid-2">
        <div class="field">
          <div class="field-label-row">
            <label for="tx-category-select">Categoría <small class="muted">(auto-sugerida)</small></label>
            <button type="button" class="inline-link-btn" id="btn-toggle-inline-cat">${icon('plus', 13)} Nueva</button>
          </div>
          <select name="categoryId" id="tx-category-select"></select>
        </div>
        <label class="field" id="tx-bucket-wrap">
          <span>Clasificación 50/30/20</span>
          <select name="bucket" id="tx-bucket-select">
            <option value="need" ${initialBucket === 'need' ? 'selected' : ''}>Necesidad (50%)</option>
            <option value="want" ${initialBucket === 'want' ? 'selected' : ''}>Deseo (30%)</option>
            <option value="saving" ${initialBucket === 'saving' ? 'selected' : ''}>Ahorro (20%)</option>
          </select>
        </label>
      </div>

      <div class="inline-cat-creator" id="inline-cat-creator" hidden>
        <div class="inline-cat-head">
          <strong>${icon('tag', 14)} Crear categoría programable</strong>
          <button type="button" class="icon-btn" id="btn-close-inline-cat" aria-label="Cerrar creador de categoría">${icon('close', 14)}</button>
        </div>
        <div class="form-grid-2" style="gap:8px;">
          <label class="field">
            <span>Nombre</span>
            <input type="text" id="inline-cat-name" maxlength="48" placeholder="Ej. Mascotas, Auto, Hobbies..." />
          </label>
          <label class="field" id="inline-cat-bucket-wrap">
            <span>Cubo 50/30/20</span>
            <select id="inline-cat-bucket">
              <option value="want">Deseo (30%)</option>
              <option value="need">Necesidad (50%)</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span>Palabras clave para auto-clasificar (separadas por coma)</span>
          <input type="text" id="inline-cat-keywords" maxlength="160" placeholder="Ej. veterinaria, petshop, alimento" />
        </label>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div class="color-swatches" id="inline-cat-colors" role="group" aria-label="Color de la categoría">
            ${CATEGORY_COLOR_PALETTE.slice(0, 8)
              .map(
                (hex, i) =>
                  `<button type="button" class="color-swatch ${i === 0 ? 'active' : ''}" data-cat-color="${hex}" style="background:${hex}" aria-label="Color ${hex}"></button>`
              )
              .join('')}
          </div>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <label class="small" style="display:inline-flex;align-items:center;gap:5px;font-weight:500;" id="inline-cat-ant-wrap">
              <input type="checkbox" id="inline-cat-ant" checked /> Hormiga
            </label>
            <button type="button" class="btn btn-primary btn-sm" id="btn-save-inline-cat">Crear y usar</button>
          </div>
        </div>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>Fecha</span>
          <input type="date" name="date" id="tx-date-input" required value="${escapeHtml(existingTx?.date || getTodayISO())}" />
        </label>
        <label class="field field-checkbox" id="tx-recurring-wrap" ${paymentMethod === 'credit_card' ? 'hidden' : ''}>
          <input type="checkbox" name="isRecurring" id="tx-is-recurring" ${existingTx?.isRecurring ? 'checked' : ''} />
          <span>Cargo mensual recurrente / suscripción</span>
        </label>
      </div>

      ${
        !isEdit
          ? `<div class="cc-purchase-panel" id="tx-cc-panel" ${currentType === 'expense' && paymentMethod === 'credit_card' ? '' : 'hidden'}>
              <div class="field">
                <div class="field-label-row">
                  <label for="tx-card-select">Tarjeta de crédito</label>
                  <button type="button" class="inline-link-btn" id="btn-toggle-inline-card">${icon('plus', 13)} Nueva tarjeta</button>
                </div>
                <select id="tx-card-select" name="cardId"></select>
              </div>

              <div class="inline-cat-creator" id="inline-card-creator" hidden>
                <div class="inline-cat-head">
                  <strong>${icon('creditCard', 14)} Nueva tarjeta (límite programable)</strong>
                  <button type="button" class="icon-btn" id="btn-close-inline-card" aria-label="Cerrar">${icon('close', 14)}</button>
                </div>
                <div class="form-grid-2" style="gap:8px;">
                  <label class="field">
                    <span>Nombre</span>
                    <input type="text" id="inline-card-name" maxlength="50" placeholder="Ej. Visa, Mastercard..." />
                  </label>
                  <label class="field">
                    <span>Límite total</span>
                    <input type="number" id="inline-card-limit" min="1" step="0.01" class="money" placeholder="Ej. 60000" />
                  </label>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
                  <label class="field">
                    <span>Moneda</span>
                    <select id="inline-card-currency">${shortCurOptions}</select>
                  </label>
                  <label class="field">
                    <span>Día cierre</span>
                    <input type="number" id="inline-card-closing" min="1" max="31" value="20" class="num" />
                  </label>
                  <label class="field">
                    <span>Vence día</span>
                    <input type="number" id="inline-card-due" min="1" max="31" value="5" class="num" />
                  </label>
                </div>
                <div style="display:flex;justify-content:flex-end;">
                  <button type="button" class="btn btn-primary btn-sm" id="btn-save-inline-card">Crear y seleccionar</button>
                </div>
              </div>

              <div class="form-grid-2" style="gap:8px;">
                <label class="field">
                  <span>Cantidad de cuotas</span>
                  <input type="number" id="tx-card-installments" name="installments" min="1" max="60" step="1" value="6" class="num" />
                </label>
                <label class="field">
                  <span>Primera cuota en</span>
                  <select id="tx-card-first-month" name="firstBillingMonth"></select>
                </label>
              </div>
              <div class="quick-amount-chips" style="margin:0;">
                ${CARD_INSTALLMENT_PRESETS.map(
                  (n) => `<button type="button" class="chip-btn" data-cc-inst="${n}">${n === 1 ? '1 pago' : `${n}x`}</button>`
                ).join('')}
              </div>

              <div class="cc-preview-box" id="tx-cc-preview" aria-live="polite"></div>
            </div>`
          : ''
      }

      ${
        !isEdit
          ? `<label class="field field-checkbox" id="tx-save-tpl-wrap" style="padding-top:0;" ${existingTx?.isRecurring && paymentMethod !== 'credit_card' ? '' : 'hidden'}>
              <input type="checkbox" name="saveAsTemplate" id="tx-save-template" />
              <span>Guardar también como plantilla recurrente mensual</span>
            </label>`
          : ''
      }

      <label class="field">
        <span>Nota opcional</span>
        <input type="text" name="note" maxlength="140" placeholder="Detalle adicional..." value="${escapeHtml(existingTx?.note || '')}" />
      </label>

      <div class="dialog-actions">
        <button type="button" class="btn btn-ghost" data-close-tx>Cancelar</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Guardar cambios' : 'Guardar movimiento'}</button>
      </div>
    </form>
  `;

  const form = dialog.querySelector('#tx-form');
  const catSelect = form.querySelector('#tx-category-select');
  const bucketWrap = form.querySelector('#tx-bucket-wrap');
  const bucketSelect = form.querySelector('#tx-bucket-select');
  const amountInput = form.querySelector('input[name="amount"]');
  const currencySelect = form.querySelector('select[name="currency"]');
  const descInput = form.querySelector('input[name="description"]');
  const hintEl = form.querySelector('#tx-conversion-hint');

  const syncCategories = (selectedId) => {
    const customList = store.getState().customCategories;
    const list = getCategoriesByType(currentType, customList);
    catSelect.innerHTML = list
      .map((c) => `<option value="${escapeHtml(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${escapeHtml(c.name)}${c.isCustom ? ' ★' : ''}</option>`)
      .join('');
    bucketWrap.style.display = currentType === 'income' ? 'none' : '';
    const inlineBucketWrap = form.querySelector('#inline-cat-bucket-wrap');
    const inlineAntWrap = form.querySelector('#inline-cat-ant-wrap');
    if (inlineBucketWrap) inlineBucketWrap.style.display = currentType === 'expense' ? '' : 'none';
    if (inlineAntWrap) inlineAntWrap.style.display = currentType === 'expense' ? 'inline-flex' : 'none';
    if (currentType === 'saving') {
      bucketSelect.value = 'saving';
    } else if (currentType === 'expense') {
      const cat = getCategoryById(catSelect.value, customList);
      if (cat && cat.bucket !== 'income') {
        bucketSelect.value = cat.bucket;
      }
    }
  };

  const updateConversionHint = () => {
    const val = Number(amountInput.value);
    const cur = currencySelect.value;
    if (!val || val <= 0 || cur === primary) {
      hintEl.textContent = cur === primary ? `Se registrará en tu moneda principal (${primary}).` : '';
      return;
    }
    const converted = convertAmount(val, cur, primary, rates);
    hintEl.textContent = `Equivalente aproximado: ${formatMoney(converted, primary)} (${primary})`;
  };

  syncCategories(initialCatId);
  if (isEdit && existingTx?.bucket && existingTx.type !== 'income') {
    bucketSelect.value = existingTx.bucket;
  }
  updateConversionHint();

  form.querySelectorAll('[data-tx-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentType = btn.dataset.txType;
      form.querySelectorAll('[data-tx-type]').forEach((b) => b.classList.toggle('active', b === btn));
      manualCatSelected = false;
      const suggested = suggestCategory(descInput.value, currentType, store.getState().customCategories);
      syncCategories(suggested);
    });
  });

  descInput.addEventListener('input', () => {
    if (manualCatSelected) return;
    const customList = store.getState().customCategories;
    const suggested = suggestCategory(descInput.value, currentType, customList);
    catSelect.value = suggested;
    const cat = getCategoryById(suggested, customList);
    if (currentType !== 'income' && cat.bucket !== 'income') {
      bucketSelect.value = cat.bucket;
    }
  });

  catSelect.addEventListener('change', () => {
    manualCatSelected = true;
    const cat = getCategoryById(catSelect.value, store.getState().customCategories);
    if (currentType !== 'income' && cat.bucket !== 'income') {
      bucketSelect.value = cat.bucket;
    }
  });

  // Inline custom category creator
  const inlineBox = form.querySelector('#inline-cat-creator');
  const toggleInlineBtn = form.querySelector('#btn-toggle-inline-cat');
  const closeInlineBtn = form.querySelector('#btn-close-inline-cat');
  const inlineNameInput = form.querySelector('#inline-cat-name');
  const inlineKwInput = form.querySelector('#inline-cat-keywords');
  const inlineBucketSel = form.querySelector('#inline-cat-bucket');
  const inlineAntChk = form.querySelector('#inline-cat-ant');

  toggleInlineBtn?.addEventListener('click', () => {
    if (!inlineBox) return;
    inlineBox.hidden = !inlineBox.hidden;
    if (!inlineBox.hidden && inlineNameInput) inlineNameInput.focus();
  });
  closeInlineBtn?.addEventListener('click', () => {
    if (inlineBox) inlineBox.hidden = true;
  });
  form.querySelectorAll('[data-cat-color]').forEach((sw) => {
    sw.addEventListener('click', () => {
      inlineCatColor = sw.dataset.catColor;
      form.querySelectorAll('[data-cat-color]').forEach((b) => b.classList.toggle('active', b === sw));
    });
  });
  form.querySelector('#btn-save-inline-cat')?.addEventListener('click', () => {
    const name = String(inlineNameInput?.value || '').trim();
    if (!name) {
      showToast('Ingresá un nombre para la categoría.', 'warning');
      inlineNameInput?.focus();
      return;
    }
    const created = store.addCustomCategory({
      name,
      type: currentType,
      bucket: currentType === 'expense' ? inlineBucketSel?.value || 'want' : currentType === 'income' ? 'income' : 'saving',
      color: inlineCatColor,
      keywords: String(inlineKwInput?.value || ''),
      isAntCandidate: currentType === 'expense' ? Boolean(inlineAntChk?.checked) : false,
    });
    manualCatSelected = true;
    syncCategories(created.id);
    if (inlineNameInput) inlineNameInput.value = '';
    if (inlineKwInput) inlineKwInput.value = '';
    if (inlineBox) inlineBox.hidden = true;
    showToast(`Categoría "${created.name}" creada y seleccionada.`);
  });

  // Toggle "save as recurring template" option
  const recurringChk = form.querySelector('#tx-is-recurring');
  const recurringWrap = form.querySelector('#tx-recurring-wrap');
  const saveTplWrap = form.querySelector('#tx-save-tpl-wrap');
  const saveTplChk = form.querySelector('#tx-save-template');
  recurringChk?.addEventListener('change', () => {
    if (!saveTplWrap) return;
    saveTplWrap.hidden = !recurringChk.checked || paymentMethod === 'credit_card';
    if (!recurringChk.checked && saveTplChk) saveTplChk.checked = false;
  });

  // Credit card installment controls
  const payMethodWrap = form.querySelector('#tx-pay-method-wrap');
  const ccPanel = form.querySelector('#tx-cc-panel');
  const cardSelect = form.querySelector('#tx-card-select');
  const cardInstInput = form.querySelector('#tx-card-installments');
  const cardFirstMonthSel = form.querySelector('#tx-card-first-month');
  const ccPreviewEl = form.querySelector('#tx-cc-preview');
  const dateInput = form.querySelector('#tx-date-input');
  const submitBtn = form.querySelector('button[type="submit"]');

  const syncCardSelect = (preferredId = '') => {
    if (!cardSelect) return;
    const cards = store.getState().creditCards || [];
    if (!cards.length) {
      cardSelect.innerHTML = '<option value="">(Creá tu primera tarjeta con + Nueva tarjeta)</option>';
      selectedCardId = '';
      return;
    }
    selectedCardId = cards.some((c) => c.id === preferredId) ? preferredId : cards[0].id;
    cardSelect.innerHTML = cards
      .map(
        (c) =>
          `<option value="${escapeHtml(c.id)}" ${c.id === selectedCardId ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.currency)} · lím. ${escapeHtml(formatMoney(c.creditLimit, c.currency, { compact: true }))})</option>`
      )
      .join('');
  };

  const syncFirstBillingOptions = (forceAuto = false) => {
    if (!cardFirstMonthSel) return;
    const st = store.getState();
    const card = (st.creditCards || []).find((c) => c.id === (cardSelect?.value || selectedCardId));
    const dateVal = dateInput?.value || getTodayISO();
    const baseMonth = dateVal.slice(0, 7);
    const autoMonth = computeFirstBillingMonth(dateVal, card?.closingDay ?? 20);
    const currentVal = cardFirstMonthSel.value;
    const candidates = [baseMonth, shiftMonth(baseMonth, 1), shiftMonth(baseMonth, 2)];
    if (!candidates.includes(autoMonth)) candidates.push(autoMonth);
    const unique = Array.from(new Set(candidates)).sort();
    const targetVal = forceAuto || !manualFirstMonth || !unique.includes(currentVal) ? autoMonth : currentVal;
    cardFirstMonthSel.innerHTML = unique
      .map(
        (m) =>
          `<option value="${m}" ${m === targetVal ? 'selected' : ''}>${escapeHtml(formatMonthLabel(m))}${m === autoMonth ? ' (según cierre)' : ''}</option>`
      )
      .join('');
  };

  const updateCCPreview = () => {
    if (!ccPreviewEl || paymentMethod !== 'credit_card' || currentType !== 'expense') return;
    const st = store.getState();
    const evalCards = evaluateCreditCards(st, dateInput?.value?.slice(0, 7) || getTodayISO().slice(0, 7));
    const card = evalCards.cards.find((c) => c.id === (cardSelect?.value || selectedCardId));
    if (!card) {
      ccPreviewEl.innerHTML = '<span class="muted small">Creá una tarjeta con <strong>+ Nueva tarjeta</strong> para calcular tu cuota y cupo disponible.</span>';
      return;
    }
    const amt = Math.max(0, Number(amountInput.value) || 0);
    const cur = currencySelect.value || card.currency;
    const amtCardCur = convertAmount(amt, cur, card.currency, st.settings.exchangeRates);
    const inst = Math.min(60, Math.max(1, Math.round(Number(cardInstInput?.value) || 1)));
    const instAmt = amt / inst;
    const availAfter = card.availableLimit - amtCardCur;
    const isOver = availAfter < 0;
    const firstLabel = cardFirstMonthSel?.value ? formatMonthLabel(cardFirstMonthSel.value) : '';

    ccPreviewEl.innerHTML = `
      <div class="cc-preview-grid">
        <div>
          <span class="muted small">Cuota mensual</span>
          <strong class="money" style="display:block;font-size:1.05rem;">${inst}× ${escapeHtml(formatMoney(instAmt, cur))}/mes</strong>
        </div>
        <div>
          <span class="muted small">Cupo disponible tras compra</span>
          <strong class="money ${isOver ? 'text-neg' : 'text-pos'}" style="display:block;font-size:1.05rem;">${escapeHtml(formatMoney(availAfter, card.currency))}</strong>
        </div>
      </div>
      <div class="small ${isOver ? 'text-neg' : 'muted'}" style="margin-top:6px;">
        ${
          isOver
            ? `¡Atención! Esta compra supera tu cupo disponible actual (${formatMoney(card.availableLimit, card.currency)}).`
            : `No descuenta caja hoy · Primera cuota en <strong>${escapeHtml(firstLabel)}</strong> (cierre día ${card.closingDay}).`
        }
      </div>
    `;
  };

  const syncPaymentMethodUI = () => {
    const isExpense = currentType === 'expense';
    const isCard = !isEdit && isExpense && paymentMethod === 'credit_card';
    if (payMethodWrap) payMethodWrap.hidden = !isExpense;
    if (ccPanel) ccPanel.hidden = !isCard;
    if (recurringWrap) recurringWrap.hidden = isCard;
    if (saveTplWrap) saveTplWrap.hidden = isCard || !recurringChk?.checked;
    if (submitBtn && !isEdit) {
      submitBtn.textContent = isCard ? 'Registrar compra en cuotas' : 'Guardar movimiento';
    }
    if (isCard) {
      syncCardSelect(selectedCardId);
      syncFirstBillingOptions();
      updateCCPreview();
    }
  };

  form.querySelectorAll('[data-pay-method]').forEach((btn) => {
    btn.addEventListener('click', () => {
      paymentMethod = btn.dataset.payMethod;
      form.querySelectorAll('[data-pay-method]').forEach((b) => b.classList.toggle('active', b === btn));
      syncPaymentMethodUI();
    });
  });

  // Update payment method UI when type changes
  form.querySelectorAll('[data-tx-type]').forEach((btn) => {
    btn.addEventListener('click', () => syncPaymentMethodUI());
  });

  cardSelect?.addEventListener('change', () => {
    selectedCardId = cardSelect.value;
    manualFirstMonth = false;
    const card = (store.getState().creditCards || []).find((c) => c.id === selectedCardId);
    if (card && !amountInput.value) {
      currencySelect.value = card.currency;
      updateConversionHint();
    }
    syncFirstBillingOptions(true);
    updateCCPreview();
  });
  cardInstInput?.addEventListener('input', updateCCPreview);
  cardFirstMonthSel?.addEventListener('change', () => {
    manualFirstMonth = true;
    updateCCPreview();
  });
  dateInput?.addEventListener('change', () => {
    syncFirstBillingOptions(false);
    updateCCPreview();
  });
  form.querySelectorAll('[data-cc-inst]').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (cardInstInput) cardInstInput.value = chip.dataset.ccInst;
      updateCCPreview();
    });
  });

  // Inline card creator inside modal
  const inlineCardBox = form.querySelector('#inline-card-creator');
  form.querySelector('#btn-toggle-inline-card')?.addEventListener('click', () => {
    if (!inlineCardBox) return;
    inlineCardBox.hidden = !inlineCardBox.hidden;
    if (!inlineCardBox.hidden) form.querySelector('#inline-card-name')?.focus();
  });
  form.querySelector('#btn-close-inline-card')?.addEventListener('click', () => {
    if (inlineCardBox) inlineCardBox.hidden = true;
  });
  form.querySelector('#btn-save-inline-card')?.addEventListener('click', () => {
    const name = String(form.querySelector('#inline-card-name')?.value || '').trim();
    const limit = Number(form.querySelector('#inline-card-limit')?.value) || 0;
    const cur = form.querySelector('#inline-card-currency')?.value || primary;
    const closingDay = Number(form.querySelector('#inline-card-closing')?.value) || 20;
    const dueDay = Number(form.querySelector('#inline-card-due')?.value) || 5;
    if (!name || limit <= 0) {
      showToast('Ingresá nombre y límite mayor a 0 para la tarjeta.', 'warning');
      return;
    }
    const created = store.addCreditCard({
      name,
      creditLimit: limit,
      currency: cur,
      closingDay,
      dueDay,
      color: '#0284C7',
    });
    if (created) {
      selectedCardId = created.id;
      currencySelect.value = created.currency;
      updateConversionHint();
      syncCardSelect(created.id);
      syncFirstBillingOptions(true);
      updateCCPreview();
      if (inlineCardBox) inlineCardBox.hidden = true;
      showToast(`Tarjeta "${created.name}" creada.`);
    }
  });

  amountInput.addEventListener('input', () => {
    updateConversionHint();
    updateCCPreview();
  });
  currencySelect.addEventListener('change', () => {
    updateConversionHint();
    updateCCPreview();
  });

  syncPaymentMethodUI();

  dialog.querySelectorAll('[data-close-tx]').forEach((btn) => {
    btn.addEventListener('click', () => dialog.close());
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const payload = {
      type: currentType,
      amount: Number(fd.get('amount')),
      currency: String(fd.get('currency') || primary),
      description: String(fd.get('description') || '').trim(),
      categoryId: String(fd.get('categoryId') || 'otros_gastos'),
      bucket: currentType === 'income' ? 'income' : String(fd.get('bucket') || 'want'),
      date: String(fd.get('date') || getTodayISO()),
      isRecurring: fd.get('isRecurring') === 'on',
      note: String(fd.get('note') || '').trim(),
    };

    if (!payload.amount || payload.amount <= 0 || !payload.description) {
      showToast('Completá monto y descripción válidos.', 'warning');
      return;
    }

    if (!isEdit && currentType === 'expense' && paymentMethod === 'credit_card') {
      const targetCardId = cardSelect?.value || selectedCardId;
      if (!targetCardId) {
        showToast('Creá o seleccioná una tarjeta de crédito primero.', 'warning');
        if (inlineCardBox) inlineCardBox.hidden = false;
        return;
      }
      const installments = Math.min(60, Math.max(1, Math.round(Number(cardInstInput?.value) || 1)));
      const firstBillingMonth = cardFirstMonthSel?.value || computeFirstBillingMonth(payload.date, 20);
      const created = store.addCardPurchase({
        cardId: targetCardId,
        description: payload.description,
        totalAmount: payload.amount,
        currency: payload.currency,
        categoryId: payload.categoryId,
        bucket: payload.bucket === 'need' ? 'need' : 'want',
        date: payload.date,
        installments,
        firstBillingMonth,
        note: payload.note,
      });
      if (created) {
        const card = (store.getState().creditCards || []).find((c) => c.id === targetCardId);
        showToast(
          `Compra en ${installments} ${installments === 1 ? 'pago' : 'cuotas'} registrada en ${card?.name || 'tu tarjeta'}.`
        );
      }
      dialog.close();
      return;
    }

    if (isEdit) {
      store.updateTransaction(existingTx.id, payload);
      showToast('Movimiento actualizado.');
    } else {
      store.addTransaction(payload);
      if (payload.isRecurring && fd.get('saveAsTemplate') === 'on') {
        const dayNum = Number(payload.date.slice(8, 10)) || 1;
        const monthKey = payload.date.slice(0, 7);
        store.addRecurringTemplate({
          description: payload.description,
          type: payload.type,
          amount: payload.amount,
          currency: payload.currency,
          categoryId: payload.categoryId,
          bucket: payload.bucket,
          dayOfMonth: dayNum,
          active: true,
          note: payload.note,
          appliedMonths: [monthKey],
        });
        showToast('Movimiento y plantilla recurrente guardados.');
      } else {
        showToast(`Movimiento guardado (${BUCKET_LABELS[payload.bucket] || payload.type}).`);
      }
    }
    dialog.close();
  });

  dialog.showModal();
}
