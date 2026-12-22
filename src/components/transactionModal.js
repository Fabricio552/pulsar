/**
 * Native <dialog> modal for creating or editing a transaction with smart category suggestion
 * and live multicurrency conversion preview.
 */

import { CURRENCIES, convertAmount, escapeHtml, formatMoney, getTodayISO } from '../state/currencies.js';
import { BUCKET_LABELS, getCategoriesByType, getCategoryById, suggestCategory } from '../state/categories.js';
import { store } from '../state/store.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';

export function openTransactionModal(existingTx = null) {
  const dialog = document.getElementById('tx-dialog');
  if (!dialog) return;

  const state = store.getState();
  const primary = state.settings.primaryCurrency;
  const rates = state.settings.exchangeRates;
  const isEdit = Boolean(existingTx);

  let currentType = existingTx?.type || 'expense';
  let manualCatSelected = isEdit;

  const initialCatId = existingTx?.categoryId || suggestCategory('', currentType);
  const initialBucket = existingTx?.bucket || getCategoryById(initialCatId).bucket;

  const currencyOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${(existingTx?.currency || primary) === c.code ? 'selected' : ''}>${c.code} — ${escapeHtml(c.name)}</option>`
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
        <label class="field">
          <span>Categoría <small class="muted">(auto-sugerida)</small></span>
          <select name="categoryId" id="tx-category-select"></select>
        </label>
        <label class="field" id="tx-bucket-wrap">
          <span>Clasificación 50/30/20</span>
          <select name="bucket" id="tx-bucket-select">
            <option value="need" ${initialBucket === 'need' ? 'selected' : ''}>Necesidad (50%)</option>
            <option value="want" ${initialBucket === 'want' ? 'selected' : ''}>Deseo (30%)</option>
            <option value="saving" ${initialBucket === 'saving' ? 'selected' : ''}>Ahorro (20%)</option>
          </select>
        </label>
      </div>

      <div class="form-grid-2">
        <label class="field">
          <span>Fecha</span>
          <input type="date" name="date" required value="${escapeHtml(existingTx?.date || getTodayISO())}" />
        </label>
        <label class="field field-checkbox">
          <input type="checkbox" name="isRecurring" ${existingTx?.isRecurring ? 'checked' : ''} />
          <span>Cargo mensual recurrente / suscripción</span>
        </label>
      </div>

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
    const list = getCategoriesByType(currentType);
    catSelect.innerHTML = list
      .map((c) => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
      .join('');
    bucketWrap.style.display = currentType === 'income' ? 'none' : '';
    if (currentType === 'saving') {
      bucketSelect.value = 'saving';
    } else if (currentType === 'expense') {
      const cat = getCategoryById(catSelect.value);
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
      const suggested = suggestCategory(descInput.value, currentType);
      syncCategories(suggested);
    });
  });

  descInput.addEventListener('input', () => {
    if (manualCatSelected) return;
    const suggested = suggestCategory(descInput.value, currentType);
    catSelect.value = suggested;
    const cat = getCategoryById(suggested);
    if (currentType !== 'income' && cat.bucket !== 'income') {
      bucketSelect.value = cat.bucket;
    }
  });

  catSelect.addEventListener('change', () => {
    manualCatSelected = true;
    const cat = getCategoryById(catSelect.value);
    if (currentType !== 'income' && cat.bucket !== 'income') {
      bucketSelect.value = cat.bucket;
    }
  });

  amountInput.addEventListener('input', updateConversionHint);
  currencySelect.addEventListener('change', updateConversionHint);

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

    if (isEdit) {
      store.updateTransaction(existingTx.id, payload);
      showToast('Movimiento actualizado.');
    } else {
      store.addTransaction(payload);
      showToast(`Movimiento guardado (${BUCKET_LABELS[payload.bucket] || payload.type}).`);
    }
    dialog.close();
  });

  dialog.showModal();
}
