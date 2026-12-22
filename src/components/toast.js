/**
 * Toast notification helper and accessible native <dialog> confirmation prompt.
 */

import { escapeHtml } from '../state/currencies.js';

let toastContainer = null;

function ensureToastContainer() {
  if (!toastContainer) {
    toastContainer = document.getElementById('toast-container');
  }
  return toastContainer;
}

export function showToast(message, type = 'success', durationMs = 3400) {
  const container = ensureToastContainer();
  if (!container) return;

  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', 'status');
  el.textContent = message;
  container.appendChild(el);

  setTimeout(() => {
    el.classList.add('toast-leave');
    setTimeout(() => el.remove(), 220);
  }, durationMs);
}

export function confirmDialog({
  title = 'Confirmar acción',
  message = '¿Querés continuar?',
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  destructive = false,
} = {}) {
  return new Promise((resolve) => {
    const dialog = document.getElementById('confirm-dialog');
    if (!dialog) {
      resolve(window.confirm(message));
      return;
    }

    dialog.innerHTML = `
      <form method="dialog" class="dialog-box">
        <div class="dialog-head">
          <h3>${escapeHtml(title)}</h3>
        </div>
        <p class="dialog-body-text">${escapeHtml(message)}</p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" data-confirm-cancel>${escapeHtml(cancelText)}</button>
          <button type="submit" class="btn ${destructive ? 'btn-danger' : 'btn-primary'}" data-confirm-ok>${escapeHtml(confirmText)}</button>
        </div>
      </form>
    `;

    const cleanup = (result) => {
      if (dialog.open) dialog.close();
      resolve(result);
    };

    dialog.querySelector('[data-confirm-cancel]')?.addEventListener('click', () => cleanup(false));
    dialog.querySelector('form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      cleanup(true);
    });
    dialog.addEventListener(
      'cancel',
      (e) => {
        e.preventDefault();
        cleanup(false);
      },
      { once: true }
    );

    dialog.showModal();
  });
}
