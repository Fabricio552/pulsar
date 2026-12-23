/**
 * Pulsar — App Bootstrap, Router, Theme Switcher & Service Worker Registration.
 */

import { getTodayISO } from './state/currencies.js';
import { setCustomCategories } from './state/categories.js';
import { store } from './state/store.js';
import { openTransactionModal } from './components/transactionModal.js';
import {
  canTriggerInstallPrompt,
  initPwaInstallListener,
  onPwaInstallChange,
  triggerInstallPrompt,
} from './components/pwaInstall.js';
import { icon } from './components/icons.js';
import { renderDashboardView } from './views/dashboardView.js';
import { renderTransactionsView } from './views/transactionsView.js';
import { renderGoalsDebtsView } from './views/goalsDebtsView.js';
import { renderHabitsCoachView } from './views/habitsCoachView.js';
import { renderSettingsView } from './views/settingsView.js';

const ROUTES = {
  salud: renderDashboardView,
  movimientos: renderTransactionsView,
  metas: renderGoalsDebtsView,
  deudas: renderGoalsDebtsView,
  tarjetas: renderGoalsDebtsView,
  coach: renderHabitsCoachView,
  pausa: renderHabitsCoachView,
  checkin: renderHabitsCoachView,
  habitos: renderHabitsCoachView,
  configuracion: renderSettingsView,
};

const ROUTE_NAV_MAP = {
  deudas: 'metas',
  tarjetas: 'metas',
  pausa: 'coach',
  checkin: 'coach',
  habitos: 'coach',
};

const NAV_ICONS = {
  salud: 'pulse',
  movimientos: 'list',
  metas: 'target',
  coach: 'spark',
  configuracion: 'settings',
};

let selectedMonthKey = getTodayISO().slice(0, 7);
let lastRawRoute = '';

function getActiveRoute() {
  const hash = window.location.hash.replace(/^#/, '').trim().toLowerCase();
  return ROUTES[hash] ? hash : 'salud';
}

function applyTheme(theme) {
  const mode = theme || 'system';
  document.documentElement.setAttribute('data-theme', mode);

  const isDark =
    mode === 'dark' ||
    (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

  const label = mode === 'dark' ? 'Modo claro' : mode === 'light' ? 'Modo oscuro' : 'Tema automático';
  const desktopBtn = document.getElementById('theme-quick-toggle');
  if (desktopBtn) {
    desktopBtn.innerHTML = `${icon(isDark ? 'sun' : 'moon', 16)} ${label}`;
  }
  const mobileBtn = document.getElementById('mobile-theme-toggle');
  if (mobileBtn) {
    mobileBtn.innerHTML = icon(isDark ? 'sun' : 'moon', 18);
  }
}

function decorateNav() {
  document.querySelectorAll('[data-route]').forEach((link) => {
    const route = link.dataset.route;
    const iconName = NAV_ICONS[route] || 'pulse';
    const text = link.textContent.trim();
    if (!link.querySelector('svg')) {
      link.innerHTML = `${icon(iconName, link.classList.contains('mobile-nav-link') ? 19 : 18)}<span>${text}</span>`;
    }
  });
}

function updateActiveNav(route) {
  document.querySelectorAll('[data-route]').forEach((link) => {
    link.classList.toggle('active', link.dataset.route === route);
  });
}

function renderActiveView() {
  const viewContainer = document.getElementById('app-view');
  if (!viewContainer) return;

  const state = store.getState();
  applyTheme(state.settings.theme);

  const route = getActiveRoute();
  const navRoute = ROUTE_NAV_MAP[route] || route;
  const routeChanged = route !== lastRawRoute;
  lastRawRoute = route;
  updateActiveNav(navRoute);

  let initialSubTab = null;
  if (routeChanged) {
    if (route === 'deudas') initialSubTab = 'debts';
    else if (route === 'tarjetas') initialSubTab = 'cards';
    else if (route === 'pausa') initialSubTab = 'daily';
    else if (route === 'checkin') initialSubTab = 'checkin';
    else if (route === 'habitos') initialSubTab = 'challenges';
  }

  const renderFn = ROUTES[route] || renderDashboardView;
  renderFn(viewContainer, state, {
    selectedMonthKey,
    initialSubTab,
    setSelectedMonth(nextKey) {
      selectedMonthKey = nextKey;
      renderActiveView();
    },
  });
}

async function bootstrap() {
  try {
    decorateNav();

    // Hydrate synchronously first from localStorage or demo state so first paint is instant
    try {
      const raw = localStorage.getItem('pulsar_state_v1') || localStorage.getItem('pulso_state_v1');
      if (raw) {
        store._state = JSON.parse(raw);
        setCustomCategories(store._state?.customCategories || []);
      }
    } catch {
      // ignore localStorage read errors
    }

    store.subscribe(() => {
      renderActiveView();
    });

    window.addEventListener('hashchange', renderActiveView);

    document.getElementById('global-add-btn')?.addEventListener('click', () => openTransactionModal());
    document.getElementById('mobile-add-btn')?.addEventListener('click', () => openTransactionModal());

    const cycleTheme = () => {
      const cur = store.getState().settings.theme;
      const next = cur === 'light' ? 'dark' : cur === 'dark' ? 'system' : 'light';
      store.updateSettings({ theme: next });
    };
    document.getElementById('theme-quick-toggle')?.addEventListener('click', cycleTheme);
    document.getElementById('mobile-theme-toggle')?.addEventListener('click', cycleTheme);

    // Quick keyboard shortcut 'n' when not typing inside an input/textarea
    document.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      openTransactionModal();
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => undefined);
    }

    initPwaInstallListener();
    const sidebarInstallBtn = document.getElementById('sidebar-install-btn');
    const syncInstallButton = () => {
      if (!sidebarInstallBtn) return;
      const available = canTriggerInstallPrompt();
      sidebarInstallBtn.hidden = !available;
      if (available) {
        sidebarInstallBtn.innerHTML = `${icon('download', 16)} Instalar app`;
      }
    };
    syncInstallButton();
    onPwaInstallChange(() => {
      syncInstallButton();
      if (getActiveRoute() === 'configuracion') {
        renderActiveView();
      }
    });
    sidebarInstallBtn?.addEventListener('click', () => {
      void triggerInstallPrompt();
    });

    renderActiveView();
    await store.init();
  } catch (err) {
    console.error('Pulsar bootstrap error:', err);
    const viewContainer = document.getElementById('app-view');
    if (viewContainer) {
      viewContainer.innerHTML = `<div class="card"><h2>Error al iniciar</h2><p>${String(err?.message || err)}</p></div>`;
    }
  }
}

void bootstrap();
