/**
 * Settings View:
 * - Primary currency & editable exchange rates
 * - Health score targets & theme preference
 * - PWA installation helper
 * - JSON/CSV Backup, Demo reload, and Reset
 */

import { CURRENCIES, escapeHtml } from '../state/currencies.js';
import { store } from '../state/store.js';
import {
  canTriggerInstallPrompt,
  isIOSBrowser,
  isStandaloneMode,
  triggerInstallPrompt,
} from '../components/pwaInstall.js';
import { confirmDialog, showToast } from '../components/toast.js';
import { icon } from '../components/icons.js';

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function renderSettingsView(container, state) {
  const settings = state.settings;

  const primaryOptions = CURRENCIES.map(
    (c) => `<option value="${c.code}" ${c.code === settings.primaryCurrency ? 'selected' : ''}>${c.code} — ${escapeHtml(c.name)}</option>`
  ).join('');

  const rateRows = CURRENCIES.filter((c) => c.code !== 'USD')
    .map(
      (c) => `
      <tr>
        <td><strong>${c.code}</strong> — ${escapeHtml(c.name)}</td>
        <td style="width:180px;">
          <input
            type="number"
            step="0.0001"
            min="0.0001"
            class="money"
            data-rate-code="${c.code}"
            value="${settings.exchangeRates[c.code] ?? c.defaultRateToUSD}"
            aria-label="Tasa de ${c.code} por 1 USD"
          />
        </td>
      </tr>
    `
    )
    .join('');

  container.innerHTML = `
    <header class="page-header">
      <div>
        <h1 class="page-title">Configuración y Privacidad</h1>
        <p class="page-subtitle">Personalizá tu moneda, parámetros de salud financiera y respaldos locales.</p>
      </div>
    </header>

    <div class="grid-2">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title">Moneda y parámetros</h2>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px;">
          <label class="field">
            <span>Moneda principal de análisis</span>
            <select id="set-primary-currency">${primaryOptions}</select>
          </label>

          <div class="form-grid-2">
            <label class="field">
              <span>Meta Fondo de Emergencia (meses)</span>
              <select id="set-emergency-months">
                <option value="3" ${Number(settings.emergencyMonthsTarget) === 3 ? 'selected' : ''}>3 meses (básico)</option>
                <option value="6" ${Number(settings.emergencyMonthsTarget) === 6 ? 'selected' : ''}>6 meses (recomendado)</option>
                <option value="12" ${Number(settings.emergencyMonthsTarget) === 12 ? 'selected' : ''}>12 meses (conservador)</option>
              </select>
            </label>
            <label class="field">
              <span>Umbral gasto hormiga (equiv. USD)</span>
              <input type="number" id="set-ant-threshold" min="1" step="1" value="${Number(settings.antExpenseThresholdUSD ?? 15)}" class="num" />
            </label>
          </div>

          <div class="form-grid-2">
            <label class="field">
              <span>Día habitual de cobro (1–31)</span>
              <input type="number" id="set-payday-day" min="1" max="31" step="1" value="${Number(settings.paydayDay ?? 1)}" class="num" />
              <span class="muted small" style="font-weight:400;">Usado para calcular tu presupuesto diario "Libre hoy".</span>
            </label>
            <label class="field">
              <span>Apariencia</span>
              <select id="set-theme">
                <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>Automático (según sistema)</option>
                <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Modo claro</option>
                <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Modo oscuro</option>
              </select>
            </label>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <h2 class="card-title">${icon('lock', 18)} Datos y Respaldos (100% Local)</h2>
        </div>
        <p class="muted small" style="margin-top:0;">
          Todos tus movimientos, metas y deudas viven únicamente en este navegador (IndexedDB). Exportá copias de seguridad cuando quieras.
        </p>

        <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:16px;">
          <button type="button" class="btn btn-secondary" id="btn-export-json">${icon('download', 16)} Exportar respaldo JSON</button>
          <label class="btn btn-secondary" style="cursor:pointer;">
            ${icon('upload', 16)} Importar JSON
            <input type="file" accept=".json,application/json" id="input-import-json" class="sr-only" />
          </label>
          <button type="button" class="btn btn-secondary" id="btn-export-csv">${icon('download', 16)} Exportar CSV</button>
        </div>

        <div style="display:flex;flex-wrap:wrap;gap:10px;padding-top:12px;border-top:1px solid var(--border-subtle);">
          <button type="button" class="btn btn-ghost" id="btn-load-demo">Cargar datos de ejemplo</button>
          <button type="button" class="btn btn-danger" id="btn-reset-all">Borrar todo y empezar limpio</button>
        </div>
      </section>
    </div>

    <section class="card" style="margin-bottom:18px;">
      <div class="card-head">
        <h2 class="card-title">${icon('download', 18)} Instalar en tu celular (PWA)</h2>
        ${
          isStandaloneMode()
            ? '<span class="badge badge-ok">Instalada como app</span>'
            : canTriggerInstallPrompt()
              ? '<span class="badge badge-ok">Lista para instalar</span>'
              : '<span class="badge">Requiere HTTPS</span>'
        }
      </div>
      ${
        isStandaloneMode()
          ? '<p class="muted small" style="margin:0;">Ya estás usando Pulsar instalada en modo pantalla completa.</p>'
          : canTriggerInstallPrompt()
            ? `<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;">
                <p class="muted small" style="margin:0;">Instalá Pulsar en tu pantalla de inicio para abrirla sin barra de navegador y usarla offline.</p>
                <button type="button" class="btn btn-primary btn-sm" id="btn-install-pwa">${icon('download', 16)} Instalar Pulsar ahora</button>
              </div>`
            : `<div class="grid-2" style="margin-bottom:0;">
                <div class="challenge-card">
                  <strong>Android (Chrome / Edge)</strong>
                  <p class="muted small" style="margin:0;">Abrí la app publicada por <code>https://</code>, tocá el menú <strong>⋮</strong> y elegí <strong>"Instalar aplicación"</strong>.</p>
                </div>
                <div class="challenge-card" style="${isIOSBrowser() ? 'border-color:var(--accent);border-width:2px;' : ''}">
                  <strong>iPhone / iPad (Safari)</strong>
                  <p class="muted small" style="margin:0;">Abrí la app en <strong>Safari</strong> por <code>https://</code>, tocá <strong>Compartir</strong> y elegí <strong>"Agregar a inicio"</strong>.</p>
                </div>
              </div>`
      }
    </section>

    <section class="card">
      <div class="card-head">
        <h2 class="card-title">Tasas de cambio (unidades por 1 USD)</h2>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-reset-rates">Restaurar referencia</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Divisa</th>
              <th>Valor de 1 USD</th>
            </tr>
          </thead>
          <tbody>${rateRows}</tbody>
        </table>
      </div>
    </section>
  `;

  container.querySelector('#set-primary-currency')?.addEventListener('change', (e) => {
    store.updateSettings({ primaryCurrency: e.target.value });
    showToast(`Moneda principal cambiada a ${e.target.value}.`);
  });

  container.querySelector('#set-emergency-months')?.addEventListener('change', (e) => {
    store.updateSettings({ emergencyMonthsTarget: Number(e.target.value) });
    showToast('Meta de fondo de emergencia actualizada.');
  });

  container.querySelector('#set-ant-threshold')?.addEventListener('change', (e) => {
    const val = Math.max(1, Number(e.target.value) || 15);
    store.updateSettings({ antExpenseThresholdUSD: val });
    showToast('Umbral de gastos hormiga actualizado.');
  });

  container.querySelector('#set-payday-day')?.addEventListener('change', (e) => {
    const val = Math.min(31, Math.max(1, Math.round(Number(e.target.value) || 1)));
    e.target.value = String(val);
    store.updateSettings({ paydayDay: val });
    showToast(`Día de cobro actualizado al día ${val}.`);
  });

  container.querySelector('#set-theme')?.addEventListener('change', (e) => {
    store.updateSettings({ theme: e.target.value });
  });

  container.querySelectorAll('[data-rate-code]').forEach((input) => {
    input.addEventListener('change', (e) => {
      const val = Number(e.target.value);
      if (val > 0) {
        store.updateExchangeRate(input.dataset.rateCode, val);
        showToast(`Tasa de ${input.dataset.rateCode} actualizada.`);
      }
    });
  });

  container.querySelector('#btn-reset-rates')?.addEventListener('click', () => {
    store.resetExchangeRates();
    showToast('Tasas de cambio restauradas.');
  });

  container.querySelector('#btn-export-json')?.addEventListener('click', () => {
    triggerDownload(
      `pulsar-respaldo-${new Date().toISOString().slice(0, 10)}.json`,
      store.exportBackupJSON(),
      'application/json'
    );
    showToast('Respaldo JSON descargado.');
  });

  container.querySelector('#input-import-json')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      store.importBackupJSON(text);
      showToast('Respaldo importado correctamente.');
    } catch (err) {
      showToast(err.message || 'Archivo inválido.', 'error');
    }
  });

  container.querySelector('#btn-export-csv')?.addEventListener('click', () => {
    triggerDownload(
      `pulsar-movimientos-${new Date().toISOString().slice(0, 10)}.csv`,
      store.exportTransactionsCSV(),
      'text/csv;charset=utf-8'
    );
    showToast('Movimientos exportados en CSV.');
  });

  container.querySelector('#btn-load-demo')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Cargar datos de ejemplo',
      message: 'Esto reemplazará tus datos actuales por el perfil demostrativo de Pulsar.',
      confirmText: 'Cargar ejemplo',
    });
    if (ok) {
      store.loadDemoData();
      showToast('Perfil de ejemplo cargado.');
    }
  });

  container.querySelector('#btn-reset-all')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Borrar todos los datos',
      message: 'Se eliminarán todos tus movimientos, metas y deudas de este dispositivo. Esta acción no se puede deshacer.',
      confirmText: 'Sí, borrar todo',
      destructive: true,
    });
    if (ok) {
      store.startFresh(settings.primaryCurrency);
      showToast('Todos los datos fueron eliminados.');
    }
  });

  container.querySelector('#btn-install-pwa')?.addEventListener('click', async () => {
    const accepted = await triggerInstallPrompt();
    if (accepted) {
      showToast('¡Pulsar instalada en tu dispositivo!');
    }
  });
}
