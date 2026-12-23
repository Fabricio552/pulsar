/**
 * Transactions & Leak Radar View:
 * - Ant-expense radar & 5-year opportunity cost
 * - Detected recurring subscriptions with Keep / Review-Cancel toggle
 * - Searchable, filterable multicurrency transaction table
 */

import {
  CURRENCIES,
  convertAmount,
  escapeHtml,
  formatDateShort,
  formatMoney,
  formatMonthLabel,
  getMonthKey,
  shiftMonth,
} from '../state/currencies.js';
import {
  BUCKET_LABELS,
  getAllCategories,
  getCategoriesByType,
  getCategoryById,
  normalizeText,
} from '../state/categories.js';
import { detectFinancialLeaks } from '../engine/leakDetector.js';
import {
  evaluateCategoryBudgets,
  evaluateRecurringTemplates,
} from '../engine/planningEngine.js';
import { store } from '../state/store.js';
import { openTransactionModal } from '../components/transactionModal.js';
import { openCSVImportModal } from '../components/csvImportModal.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { icon } from '../components/icons.js';

const filters = {
  search: '',
  type: 'all',
  categoryId: 'all',
  currency: 'all',
};

export function renderTransactionsView(container, state, ctx) {
  const primary = state.settings.primaryCurrency;
  const rates = state.settings.exchangeRates;
  const customCats = state.customCategories;
  const allCats = getAllCategories(customCats);
  const expenseCats = getCategoriesByType('expense', customCats);
  const leaks = detectFinancialLeaks(state, ctx.selectedMonthKey);
  const budgets = evaluateCategoryBudgets(state, ctx.selectedMonthKey);
  const recurring = evaluateRecurringTemplates(state, ctx.selectedMonthKey);

  const monthTxs = state.transactions
    .filter((t) => getMonthKey(t.date) === ctx.selectedMonthKey)
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : 0));

  const applyFilters = () => {
    const q = normalizeText(filters.search);
    return monthTxs.filter((tx) => {
      if (filters.type !== 'all' && tx.type !== filters.type) return false;
      if (filters.categoryId !== 'all' && tx.categoryId !== filters.categoryId) return false;
      if (filters.currency !== 'all' && tx.currency !== filters.currency) return false;
      if (q && !normalizeText(`${tx.description} ${tx.note || ''}`).includes(q)) return false;
      return true;
    });
  };

  const renderTableBody = () => {
    const tbody = container.querySelector('#tx-table-body');
    const countBadge = container.querySelector('#tx-filtered-count');
    if (!tbody) return;

    const rows = applyFilters();
    if (countBadge) countBadge.textContent = `${rows.length} movimientos`;

    if (!rows.length) {
      tbody.innerHTML = `
        <tr>
          <td colspan="6" class="muted" style="text-align:center;padding:28px;">
            No hay movimientos que coincidan con este filtro en ${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = rows
      .map((tx) => {
        const cat = getCategoryById(tx.categoryId, customCats);
        const amountPrimary = convertAmount(tx.amount, tx.currency, primary, rates);
        const isForeign = tx.currency !== primary;
        const sign = tx.type === 'income' ? '+' : tx.type === 'saving' ? '' : '-';
        const amountClass = tx.type === 'income' ? 'text-pos' : tx.type === 'saving' ? '' : 'text-neg';

        return `
          <tr>
            <td class="num">${escapeHtml(formatDateShort(tx.date))}</td>
            <td>
              <div style="font-weight:600;">${escapeHtml(tx.description)}</div>
              <div class="muted small">
                ${tx.isRecurring ? '<span class="badge badge-info">Recurrente</span> ' : ''}
                ${tx.note ? escapeHtml(tx.note) : ''}
              </div>
            </td>
            <td>
              <span class="cat-chip" style="--cat-color:${escapeHtml(cat.color)}">${escapeHtml(cat.name)}</span>
            </td>
            <td>
              <span class="badge">${escapeHtml(BUCKET_LABELS[tx.bucket || cat.bucket] || tx.type)}</span>
            </td>
            <td class="money ${amountClass}">
              <div>${sign}${escapeHtml(formatMoney(tx.amount, tx.currency))}</div>
              ${isForeign ? `<div class="muted small">≈ ${sign}${escapeHtml(formatMoney(amountPrimary, primary))}</div>` : ''}
            </td>
            <td style="white-space:nowrap;">
              <button type="button" class="icon-btn" data-edit-tx="${escapeHtml(tx.id)}" aria-label="Editar">${icon('edit', 16)}</button>
              <button type="button" class="icon-btn" data-delete-tx="${escapeHtml(tx.id)}" aria-label="Eliminar">${icon('trash', 16)}</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-edit-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tx = store.getState().transactions.find((t) => t.id === btn.dataset.editTx);
        if (tx) openTransactionModal(tx);
      });
    });

    tbody.querySelectorAll('[data-delete-tx]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Eliminar movimiento',
          message: '¿Seguro que querés eliminar este movimiento de tu historial?',
          confirmText: 'Eliminar',
          destructive: true,
        });
        if (ok) {
          store.deleteTransaction(btn.dataset.deleteTx);
          showToast('Movimiento eliminado.');
        }
      });
    });
  };

  const antMerchantsHTML = leaks.antExpenses.topMerchants.length
    ? leaks.antExpenses.topMerchants
        .map(
          (m) => `
        <li class="leak-item">
          <span><strong>${escapeHtml(m.label)}</strong> <span class="muted">(${m.count}x este mes)</span></span>
          <span class="money">${escapeHtml(formatMoney(m.totalPrimary, primary))}</span>
        </li>
      `
        )
        .join('')
    : '<li class="muted small">Sin gastos hormiga detectados en este mes.</li>';

  const subsHTML = leaks.subscriptions.items.length
    ? leaks.subscriptions.items
        .map((sub) => {
          const isReview = sub.status === 'review' || sub.status === 'cancel';
          return `
          <li class="leak-item">
            <div>
              <strong>${escapeHtml(sub.displayName)}</strong>
              <div class="muted small money">${escapeHtml(formatMoney(sub.monthlyEstimate, primary))}/mes · ${sub.distinctMonths} mes(es)</div>
            </div>
            <button
              type="button"
              class="btn btn-sm ${isReview ? 'btn-primary' : 'btn-secondary'}"
              data-flag-sub="${escapeHtml(sub.merchantKey)}"
              data-next-status="${isReview ? 'keep' : 'review'}"
            >
              ${isReview ? 'Marcada p/ revisar' : 'Revisar / cancelar'}
            </button>
          </li>
        `;
        })
        .join('')
    : '<li class="muted small">No se detectaron suscripciones recurrentes todavía.</li>';

  const catOptions = allCats
    .map(
      (c) => `<option value="${escapeHtml(c.id)}" ${filters.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}${c.isCustom ? ' ★' : ''}</option>`
    )
    .join('');

  const expenseCatOptions = expenseCats
    .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.isCustom ? ' ★' : ''}</option>`)
    .join('');

  const budgetRowsHTML = budgets.items.length
    ? budgets.items
        .map((b) => {
          const fillCls = b.status === 'over' ? 'fill-danger' : b.status === 'warn' ? 'fill-warn' : '';
          const badgeCls = b.status === 'over' ? 'badge-danger' : b.status === 'warn' ? 'badge-warn' : 'badge-ok';
          const badgeTxt = b.status === 'over' ? `${Math.round(b.pct)}% · Superado` : b.status === 'warn' ? `${Math.round(b.pct)}% · Alerta` : `${Math.round(b.pct)}%`;
          return `
            <div class="budget-item">
              <div class="budget-item-head">
                <span class="cat-chip" style="--cat-color:${escapeHtml(b.color)}">${escapeHtml(b.name)}</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span class="badge ${badgeCls} num" style="padding:1px 7px;font-size:0.72rem;">${badgeTxt}</span>
                  <button type="button" class="icon-btn" data-del-budget="${escapeHtml(b.categoryId)}" aria-label="Eliminar presupuesto de ${escapeHtml(b.name)}">${icon('trash', 14)}</button>
                </div>
              </div>
              <div class="progress-track mini-progress">
                <div class="progress-fill ${fillCls}" style="width:${Math.min(100, Math.round(b.pct))}%"></div>
              </div>
              <div class="muted small money" style="display:flex;justify-content:space-between;">
                <span>${escapeHtml(formatMoney(b.spentPrimary, primary))} / ${escapeHtml(formatMoney(b.limitPrimary, primary))}</span>
                <span>${b.remainingPrimary >= 0 ? `Queda ${escapeHtml(formatMoney(b.remainingPrimary, primary))}` : `Exceso ${escapeHtml(formatMoney(Math.abs(b.remainingPrimary), primary))}`}</span>
              </div>
            </div>
          `;
        })
        .join('')
    : '<p class="muted small" style="margin:6px 0 0;">Definí topes mensuales por categoría para recibir alertas al 80% y 100%.</p>';

  const renderTemplateRow = (tpl, isPending) => {
    const sign = tpl.type === 'income' ? '+' : tpl.type === 'saving' ? '' : '-';
    const amtCls = tpl.type === 'income' ? 'text-pos' : tpl.type === 'saving' ? '' : 'text-neg';
    return `
      <li class="leak-item recurring-item">
        <div style="min-width:0;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>${escapeHtml(tpl.description)}</strong>
            <span class="muted small num">Día ${tpl.dayOfMonth}</span>
          </div>
          <div class="muted small">
            <span class="cat-chip" style="--cat-color:${escapeHtml(tpl.categoryColor)};padding:1px 7px;font-size:0.72rem;">${escapeHtml(tpl.categoryName)}</span>
            <span class="money ${amtCls}" style="font-weight:600;margin-left:4px;">${sign}${escapeHtml(formatMoney(tpl.amount, tpl.currency))}</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
          ${
            isPending
              ? `<button type="button" class="btn btn-primary btn-sm" data-apply-tpl="${escapeHtml(tpl.id)}">Cargar</button>`
              : `<span class="badge badge-ok" style="padding:2px 8px;font-size:0.72rem;">Cargado ✓</span>`
          }
          <button type="button" class="icon-btn" data-del-tpl="${escapeHtml(tpl.id)}" aria-label="Eliminar plantilla ${escapeHtml(tpl.description)}">${icon('trash', 14)}</button>
        </div>
      </li>
    `;
  };

  const recurringListHTML =
    recurring.pending.length || recurring.applied.length
      ? `<ul class="leak-list" style="margin-top:8px;">
          ${recurring.pending.map((t) => renderTemplateRow(t, true)).join('')}
          ${recurring.applied.map((t) => renderTemplateRow(t, false)).join('')}
        </ul>`
      : '<p class="muted small" style="margin:6px 0 0;">Todavía no creaste plantillas recurrentes (sueldo, alquiler, suscripciones).</p>';

  const curOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${filters.currency === c.code ? 'selected' : ''}>${c.code}</option>`
  ).join('');

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Movimientos y Radar de Fugas</h1>
        <p class="page-subtitle">Detectá gastos hormiga, auditá suscripciones y controlá cada peso o dólar.</p>
      </div>
      <div class="header-actions">
        <div class="month-switcher">
          <button type="button" class="icon-btn" id="tx-prev-month" aria-label="Mes anterior">${icon('chevronLeft', 18)}</button>
          <span class="month-label">${escapeHtml(formatMonthLabel(ctx.selectedMonthKey))}</span>
          <button type="button" class="icon-btn" id="tx-next-month" aria-label="Mes siguiente">${icon('chevronRight', 18)}</button>
        </div>
        <button type="button" class="btn btn-secondary" id="tx-import-csv">${icon('upload', 16)} Importar CSV</button>
        <button type="button" class="btn btn-primary" id="tx-add-new">${icon('plus', 16)} Nuevo</button>
      </div>
    </header>

    <section class="grid-2">
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('coffee', 18)} Radar de Gastos Hormiga</h2>
          <span class="badge badge-warn">${leaks.antExpenses.count} compras ≤ ${escapeHtml(formatMoney(leaks.thresholdPrimary, primary))}</span>
        </div>
        <div class="kpi-value money">${escapeHtml(formatMoney(leaks.antExpenses.monthlyTotal, primary))}<span class="muted small" style="font-weight:500;"> / mes</span></div>
        <p class="muted small" style="margin:4px 0 8px;">
          Equivale a <strong class="money">${escapeHtml(formatMoney(leaks.antExpenses.annualTotal, primary))}</strong> al año.
          Si invirtieras este monto al 7% anual, en 5 años serían <strong class="money">${escapeHtml(formatMoney(leaks.antExpenses.fiveYearInvestedValue, primary))}</strong>.
        </p>
        <ul class="leak-list">${antMerchantsHTML}</ul>
      </div>

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('repeat', 18)} Suscripciones Detectadas</h2>
          <span class="badge badge-info">${leaks.subscriptions.count} activas</span>
        </div>
        <div class="kpi-value money">${escapeHtml(formatMoney(leaks.subscriptions.monthlyTotal, primary))}<span class="muted small" style="font-weight:500;"> / mes</span></div>
        <p class="muted small" style="margin:4px 0 8px;">
          Total anual: <strong class="money">${escapeHtml(formatMoney(leaks.subscriptions.annualTotal, primary))}</strong>.
          ${
            leaks.subscriptions.potentialSavingsMonthly > 0
              ? `Ahorro potencial si cancelás las marcadas: <strong class="text-pos money">${escapeHtml(formatMoney(leaks.subscriptions.potentialSavingsMonthly, primary))}/mes</strong>.`
              : 'Marcá las que casi no uses para calcular tu ahorro potencial.'
          }
        </p>
        <ul class="leak-list">${subsHTML}</ul>
      </div>
    </section>

    <section class="grid-2" aria-label="Presupuestos y plantillas recurrentes">
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('sliders', 17)} Presupuestos del mes</h2>
          ${
            budgets.overCount > 0
              ? `<span class="badge badge-danger">${budgets.overCount} superado${budgets.overCount === 1 ? '' : 's'}</span>`
              : budgets.warnCount > 0
                ? `<span class="badge badge-warn">${budgets.warnCount} alerta ≥80%</span>`
                : `<span class="badge badge-ok">${budgets.items.length} activo${budgets.items.length === 1 ? '' : 's'}</span>`
          }
        </div>
        <div class="budget-list">${budgetRowsHTML}</div>
        <form id="budget-add-form" class="budget-form">
          <select name="categoryId" aria-label="Categoría del presupuesto">${expenseCatOptions}</select>
          <input type="number" name="limit" min="1" step="0.01" class="money" placeholder="Tope mensual" required />
          <select name="currency" aria-label="Moneda">${curOptions}</select>
          <button type="submit" class="btn btn-secondary btn-sm">Guardar tope</button>
        </form>
      </div>

      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('calendar', 17)} Plantillas recurrentes</h2>
          ${
            recurring.pendingCount > 0
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-apply-all-tpl">Aplicar pendientes (${recurring.pendingCount})</button>`
              : `<span class="badge badge-ok">Al día</span>`
          }
        </div>
        ${recurringListHTML}
        <details class="tpl-details">
          <summary class="btn btn-ghost btn-sm" style="margin-top:10px;display:inline-flex;">${icon('plus', 14)} Nueva plantilla recurrente</summary>
          <form id="tpl-add-form" class="tpl-form">
            <input type="text" name="description" maxlength="100" placeholder="Ej. Alquiler, Internet, Sueldo..." required />
            <div class="form-grid-2" style="gap:8px;">
              <select name="type" id="tpl-type-select" aria-label="Tipo">
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
                <option value="saving">Ahorro</option>
              </select>
              <input type="number" name="amount" min="0.01" step="0.01" class="money" placeholder="Monto" required />
            </div>
            <div class="form-grid-2" style="gap:8px;">
              <select name="categoryId" id="tpl-cat-select" aria-label="Categoría">${allCats.map((c) => `<option value="${escapeHtml(c.id)}" data-cat-type="${c.type}">${escapeHtml(c.name)}</option>`).join('')}</select>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                <select name="currency" aria-label="Moneda">${curOptions}</select>
                <input type="number" name="dayOfMonth" min="1" max="31" value="1" class="num" title="Día del mes" aria-label="Día del mes" />
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Guardar plantilla</button>
          </form>
        </details>
      </div>
    </section>

    <section class="card">
      <div class="card-head">
        <h2 class="card-title">Historial de movimientos</h2>
        <span class="badge" id="tx-filtered-count"></span>
      </div>

      <div class="filter-bar">
        <input type="search" id="tx-filter-search" placeholder="Buscar comercio o descripción..." value="${escapeHtml(filters.search)}" />
        <select id="tx-filter-type" aria-label="Filtrar por tipo">
          <option value="all" ${filters.type === 'all' ? 'selected' : ''}>Todos los tipos</option>
          <option value="expense" ${filters.type === 'expense' ? 'selected' : ''}>Gastos</option>
          <option value="income" ${filters.type === 'income' ? 'selected' : ''}>Ingresos</option>
          <option value="saving" ${filters.type === 'saving' ? 'selected' : ''}>Ahorros</option>
        </select>
        <select id="tx-filter-cat" aria-label="Filtrar por categoría">
          <option value="all">Todas las categorías</option>
          ${catOptions}
        </select>
        <select id="tx-filter-cur" aria-label="Filtrar por moneda">
          <option value="all">Todas las monedas</option>
          ${curOptions}
        </select>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th>Descripción</th>
              <th>Categoría</th>
              <th>50/30/20</th>
              <th>Monto</th>
              <th>Acciones</th>
            </tr>
          </thead>
          <tbody id="tx-table-body"></tbody>
        </table>
      </div>
    </section>
  `;

  renderTableBody();

  container.querySelector('#tx-prev-month')?.addEventListener('click', () => {
    ctx.setSelectedMonth(shiftMonth(ctx.selectedMonthKey, -1));
  });
  container.querySelector('#tx-next-month')?.addEventListener('click', () => {
    ctx.setSelectedMonth(shiftMonth(ctx.selectedMonthKey, 1));
  });
  container.querySelector('#tx-add-new')?.addEventListener('click', () => openTransactionModal());
  container.querySelector('#tx-import-csv')?.addEventListener('click', () => openCSVImportModal());

  container.querySelector('#tx-filter-search')?.addEventListener('input', (e) => {
    filters.search = e.target.value;
    renderTableBody();
  });
  container.querySelector('#tx-filter-type')?.addEventListener('change', (e) => {
    filters.type = e.target.value;
    renderTableBody();
  });
  container.querySelector('#tx-filter-cat')?.addEventListener('change', (e) => {
    filters.categoryId = e.target.value;
    renderTableBody();
  });
  container.querySelector('#tx-filter-cur')?.addEventListener('change', (e) => {
    filters.currency = e.target.value;
    renderTableBody();
  });

  container.querySelectorAll('[data-flag-sub]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.flagSubscription(btn.dataset.flagSub, btn.dataset.nextStatus);
    });
  });

  // Budgets handlers
  container.querySelector('#budget-add-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const catId = String(fd.get('categoryId') || '');
    const limit = Number(fd.get('limit')) || 0;
    const cur = String(fd.get('currency') || primary);
    if (!catId || limit <= 0) return;
    store.setCategoryBudget(catId, limit, cur);
    showToast('Presupuesto mensual guardado.');
  });

  container.querySelectorAll('[data-del-budget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteCategoryBudget(btn.dataset.delBudget);
      showToast('Tope eliminado.');
    });
  });

  // Recurring templates handlers
  const tplTypeSel = container.querySelector('#tpl-type-select');
  const tplCatSel = container.querySelector('#tpl-cat-select');
  const syncTplCats = () => {
    if (!tplTypeSel || !tplCatSel) return;
    const list = getCategoriesByType(tplTypeSel.value, store.getState().customCategories);
    tplCatSel.innerHTML = list
      .map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}${c.isCustom ? ' ★' : ''}</option>`)
      .join('');
  };
  if (tplTypeSel) {
    syncTplCats();
    tplTypeSel.addEventListener('change', syncTplCats);
  }

  container.querySelector('#tpl-add-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const type = String(fd.get('type') || 'expense');
    const catId = String(fd.get('categoryId') || 'otros_gastos');
    const cat = getCategoryById(catId, store.getState().customCategories);
    const created = store.addRecurringTemplate({
      description: String(fd.get('description') || '').trim(),
      type,
      amount: Number(fd.get('amount')) || 0,
      currency: String(fd.get('currency') || primary),
      categoryId: catId,
      bucket: type === 'income' ? 'income' : type === 'saving' ? 'saving' : cat.bucket || 'want',
      dayOfMonth: Number(fd.get('dayOfMonth')) || 1,
      active: true,
    });
    if (created) {
      showToast(`Plantilla "${created.description}" creada.`);
    }
  });

  container.querySelectorAll('[data-apply-tpl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const res = store.applyRecurringTemplate(btn.dataset.applyTpl, ctx.selectedMonthKey);
      if (res?.ok) showToast('Movimiento recurrente cargado en este mes.');
    });
  });

  container.querySelector('#btn-apply-all-tpl')?.addEventListener('click', () => {
    const ids = recurring.pending.map((t) => t.id);
    const count = store.applyAllPendingRecurring(ctx.selectedMonthKey, ids);
    if (count > 0) showToast(`Se cargaron ${count} movimientos recurrentes en el mes.`);
  });

  container.querySelectorAll('[data-del-tpl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteRecurringTemplate(btn.dataset.delTpl);
      showToast('Plantilla eliminada.');
    });
  });
}
