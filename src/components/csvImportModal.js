/**
 * 3-step CSV Bank Statement Import Wizard using native <dialog>.
 */

import { CURRENCIES, escapeHtml, formatDateShort, formatMoney } from '../state/currencies.js';
import { getCategoryById } from '../state/categories.js';
import { store } from '../state/store.js';
import { autoMapColumns, buildPreviewTransactions, parseCSVText } from '../engine/csvImport.js';
import { showToast } from './toast.js';
import { icon } from './icons.js';

export function openCSVImportModal() {
  const dialog = document.getElementById('csv-dialog');
  if (!dialog) return;

  const state = store.getState();
  const primary = state.settings.primaryCurrency;

  let parsed = null;
  let mapping = null;
  let defaultCurrency = primary;
  let previewResult = { items: [], skippedCount: 0 };

  const renderStep1 = () => {
    dialog.innerHTML = `
      <div class="dialog-box dialog-box-lg">
        <div class="dialog-head">
          <h3>Importar extracto CSV</h3>
          <button type="button" class="icon-btn" data-close-csv aria-label="Cerrar">${icon('close', 18)}</button>
        </div>
        <p class="muted">
          Subí el archivo CSV de tu banco o tarjeta. Todo se procesa localmente en tu navegador sin enviar datos a ningún servidor.
        </p>

        <label class="dropzone" id="csv-dropzone">
          <input type="file" accept=".csv,text/csv,.txt" id="csv-file-input" class="sr-only" />
          ${icon('upload', 28)}
          <strong>Elegí un archivo CSV o arrastralo acá</strong>
          <span class="muted">Soporta separadores coma (,), punto y coma (;) y tabulación</span>
        </label>

        <div class="csv-sample-bar">
          <button type="button" class="btn btn-secondary" id="csv-load-sample">
            Probar con extracto de ejemplo (18 movimientos)
          </button>
          <a href="./assets/ejemplo-extracto.csv" download="ejemplo-extracto.csv" class="btn btn-ghost">
            ${icon('download', 16)} Descargar CSV ejemplo
          </a>
        </div>
      </div>
    `;

    dialog.querySelector('[data-close-csv]')?.addEventListener('click', () => dialog.close());

    const handleText = (text) => {
      parsed = parseCSVText(text);
      if (!parsed.headers.length || !parsed.rows.length) {
        showToast('El archivo CSV no contiene filas válidas.', 'warning');
        return;
      }
      mapping = autoMapColumns(parsed.headers);
      renderStep2();
    };

    const fileInput = dialog.querySelector('#csv-file-input');
    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      handleText(text);
    });

    const dropzone = dialog.querySelector('#csv-dropzone');
    dropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
    dropzone?.addEventListener('drop', async (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) handleText(await file.text());
    });

    dialog.querySelector('#csv-load-sample')?.addEventListener('click', async () => {
      try {
        const res = await fetch('./assets/ejemplo-extracto.csv');
        if (!res.ok) throw new Error('No se pudo leer el archivo de ejemplo');
        const text = await res.text();
        handleText(text);
      } catch (err) {
        showToast(err.message || 'Error al cargar el ejemplo', 'error');
      }
    });
  };

  const renderStep2 = () => {
    const existing = store.getState().transactions;
    const customCats = store.getState().customCategories;
    previewResult = buildPreviewTransactions(parsed.rows, mapping, defaultCurrency, existing, customCats);
    const importable = previewResult.items.filter((i) => !i.isDuplicate);
    const dupCount = previewResult.items.length - importable.length;

    const colOptions = (selectedIdx, includeNone = false) => {
      const noneOpt = includeNone ? `<option value="-1" ${selectedIdx < 0 ? 'selected' : ''}>(No usar)</option>` : '';
      return (
        noneOpt +
        parsed.headers
          .map((h, i) => `<option value="${i}" ${i === selectedIdx ? 'selected' : ''}>${escapeHtml(h)}</option>`)
          .join('')
      );
    };

    const curOptions = CURRENCIES.map(
      (c) => `<option value="${c.code}" ${c.code === defaultCurrency ? 'selected' : ''}>${c.code}</option>`
    ).join('');

    const previewRows = previewResult.items
      .slice(0, 12)
      .map((item) => {
        const cat = getCategoryById(item.categoryId, customCats);
        return `
          <tr class="${item.isDuplicate ? 'row-duplicate' : ''}">
            <td>${escapeHtml(formatDateShort(item.date))}</td>
            <td>
              <div class="tx-desc">${escapeHtml(item.description)}</div>
              ${item.isDuplicate ? '<span class="badge badge-warn">Posible duplicado</span>' : ''}
            </td>
            <td><span class="cat-chip" style="--cat-color:${escapeHtml(cat.color)}">${escapeHtml(cat.name)}</span></td>
            <td class="money ${item.type === 'income' ? 'text-pos' : 'text-neg'}">
              ${item.type === 'income' ? '+' : '-'}${escapeHtml(formatMoney(item.amount, item.currency))}
            </td>
          </tr>
        `;
      })
      .join('');

    dialog.innerHTML = `
      <div class="dialog-box dialog-box-xl">
        <div class="dialog-head">
          <h3>Mapear columnas y previsualizar</h3>
          <button type="button" class="icon-btn" data-close-csv aria-label="Cerrar">${icon('close', 18)}</button>
        </div>

        <div class="csv-mapping-grid">
          <label class="field">
            <span>Fecha</span>
            <select data-map-col="dateIdx">${colOptions(mapping.dateIdx)}</select>
          </label>
          <label class="field">
            <span>Descripción</span>
            <select data-map-col="descIdx">${colOptions(mapping.descIdx)}</select>
          </label>
          <label class="field">
            <span>Monto</span>
            <select data-map-col="amountIdx">${colOptions(mapping.amountIdx)}</select>
          </label>
          <label class="field">
            <span>Columna Moneda</span>
            <select data-map-col="currencyIdx">${colOptions(mapping.currencyIdx, true)}</select>
          </label>
          <label class="field">
            <span>Moneda por defecto</span>
            <select id="csv-default-cur">${curOptions}</select>
          </label>
        </div>

        <div class="csv-summary-bar">
          <span class="badge badge-ok">${importable.length} nuevos para importar</span>
          ${dupCount > 0 ? `<span class="badge badge-warn">${dupCount} duplicados omitidos</span>` : ''}
          ${previewResult.skippedCount > 0 ? `<span class="badge">${previewResult.skippedCount} filas sin formato válido</span>` : ''}
        </div>

        <div class="table-wrap csv-preview-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Descripción</th>
                <th>Categoría sugerida</th>
                <th>Monto</th>
              </tr>
            </thead>
            <tbody>
              ${previewRows || '<tr><td colspan="4" class="muted">No se detectaron movimientos válidos con este mapeo.</td></tr>'}
            </tbody>
          </table>
        </div>
        ${previewResult.items.length > 12 ? `<p class="muted small">Mostrando 12 de ${previewResult.items.length} filas detectadas.</p>` : ''}

        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" id="csv-back">Elegir otro archivo</button>
          <button type="button" class="btn btn-primary" id="csv-confirm-import" ${importable.length === 0 ? 'disabled' : ''}>
            Importar ${importable.length} movimientos
          </button>
        </div>
      </div>
    `;

    dialog.querySelector('[data-close-csv]')?.addEventListener('click', () => dialog.close());
    dialog.querySelector('#csv-back')?.addEventListener('click', renderStep1);

    dialog.querySelectorAll('[data-map-col]').forEach((sel) => {
      sel.addEventListener('change', () => {
        mapping[sel.dataset.mapCol] = Number(sel.value);
        renderStep2();
      });
    });

    dialog.querySelector('#csv-default-cur')?.addEventListener('change', (e) => {
      defaultCurrency = e.target.value;
      renderStep2();
    });

    dialog.querySelector('#csv-confirm-import')?.addEventListener('click', () => {
      const count = store.importTransactions(importable);
      dialog.close();
      showToast(`Se importaron ${count} movimientos correctamente.`);
    });
  };

  renderStep1();
  dialog.showModal();
}
