/**
 * Cross-platform PWA installation state & prompt helper (Android Chrome/Edge + iOS Safari).
 */

let deferredPrompt = null;
const listeners = new Set();

export function initPwaInstallListener() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    listeners.forEach((fn) => fn());
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    listeners.forEach((fn) => fn());
  });
}

export function onPwaInstallChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isStandaloneMode() {
  return (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
}

export function isIOSBrowser() {
  const ua = window.navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
}

export function canTriggerInstallPrompt() {
  return Boolean(deferredPrompt);
}

export async function triggerInstallPrompt() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice;
  deferredPrompt = null;
  listeners.forEach((fn) => fn());
  return choice?.outcome === 'accepted';
}
