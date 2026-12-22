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
import { BUCKET_LABELS, CATEGORIES, getCategoryById, normalizeText } from '../state/categories.js';
import { detectFinancialLeaks } from '../engine/leakDetector.js';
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
  const leaks = detectFinancialLeaks(state, ctx.selectedMonthKey);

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
        const cat = getCategoryById(tx.categoryId);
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

  const catOptions = CATEGORIES.map(
    (c) => `<option value="${c.id}" ${filters.categoryId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
  ).join('');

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
}
