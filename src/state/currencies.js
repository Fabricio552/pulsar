/**
 * Currencies, formatting, HTML escaping, and timezone-safe local date helpers.
 */

export const CURRENCIES = [
  { code: 'USD', name: 'Dólar estadounidense', symbol: '$', locale: 'en-US', decimals: 2, defaultRateToUSD: 1 },
  { code: 'EUR', name: 'Euro', symbol: '€', locale: 'es-ES', decimals: 2, defaultRateToUSD: 0.92 },
  { code: 'UYU', name: 'Peso uruguayo', symbol: '$U', locale: 'es-UY', decimals: 0, defaultRateToUSD: 42.5 },
  { code: 'ARS', name: 'Peso argentino', symbol: '$', locale: 'es-AR', decimals: 0, defaultRateToUSD: 1050 },
  { code: 'MXN', name: 'Peso mexicano', symbol: '$', locale: 'es-MX', decimals: 2, defaultRateToUSD: 20.1 },
  { code: 'COP', name: 'Peso colombiano', symbol: '$', locale: 'es-CO', decimals: 0, defaultRateToUSD: 4350 },
  { code: 'CLP', name: 'Peso chileno', symbol: '$', locale: 'es-CL', decimals: 0, defaultRateToUSD: 980 },
  { code: 'BRL', name: 'Real brasileño', symbol: 'R$', locale: 'pt-BR', decimals: 2, defaultRateToUSD: 5.85 },
  { code: 'PEN', name: 'Sol peruano', symbol: 'S/', locale: 'es-PE', decimals: 2, defaultRateToUSD: 3.75 },
  { code: 'GBP', name: 'Libra esterlina', symbol: '£', locale: 'en-GB', decimals: 2, defaultRateToUSD: 0.79 },
];

export const DEFAULT_EXCHANGE_RATES = Object.fromEntries(
  CURRENCIES.map((c) => [c.code, c.defaultRateToUSD])
);

const CURRENCY_MAP = Object.fromEntries(CURRENCIES.map((c) => [c.code, c]));

export function getCurrencyMeta(code) {
  return CURRENCY_MAP[code] || CURRENCY_MAP.USD;
}

/**
 * Converts an amount from one currency to another using units-per-1-USD rates.
 */
export function convertAmount(amount, fromCode, toCode, rates = DEFAULT_EXCHANGE_RATES) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  const from = fromCode || 'USD';
  const to = toCode || 'USD';
  if (from === to) return num;

  const fromRate = Number(rates?.[from] ?? CURRENCY_MAP[from]?.defaultRateToUSD ?? 1);
  const toRate = Number(rates?.[to] ?? CURRENCY_MAP[to]?.defaultRateToUSD ?? 1);

  if (!Number.isFinite(fromRate) || fromRate <= 0 || !Number.isFinite(toRate) || toRate <= 0) {
    return num;
  }

  const inUSD = num / fromRate;
  return inUSD * toRate;
}

/**
 * Formats a numeric amount cleanly with Intl.NumberFormat.
 */
export function formatMoney(amount, currencyCode = 'USD', options = {}) {
  const meta = getCurrencyMeta(currencyCode);
  const num = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const { compact = false, showSign = false, decimals } = options;

  const maxDigits = typeof decimals === 'number' ? decimals : compact ? 1 : meta.decimals;
  const minDigits = compact ? 0 : typeof decimals === 'number' ? decimals : meta.decimals;

  try {
    const formatter = new Intl.NumberFormat(meta.locale, {
      style: 'currency',
      currency: meta.code,
      notation: compact && Math.abs(num) >= 10000 ? 'compact' : 'standard',
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    });
    const formatted = formatter.format(Math.abs(num));
    if (num < 0) return `-${formatted}`;
    if (showSign && num > 0) return `+${formatted}`;
    return formatted;
  } catch {
    const fixed = Math.abs(num).toFixed(meta.decimals);
    const prefix = num < 0 ? '-' : showSign && num > 0 ? '+' : '';
    return `${prefix}${meta.symbol}${fixed}`;
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses YYYY-MM-DD safely into a local Date without UTC midnight drift.
 */
export function parseLocalDate(dateISO) {
  if (typeof dateISO !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateISO.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return dt;
}

export function toLocalISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayISO() {
  return toLocalISODate(new Date());
}

export function getMonthKey(dateISO) {
  if (typeof dateISO === 'string' && /^\d{4}-\d{2}/.test(dateISO)) {
    return dateISO.slice(0, 7);
  }
  return getTodayISO().slice(0, 7);
}

export function shiftMonth(monthKey, deltaMonths) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''));
  if (!match) return getTodayISO().slice(0, 7);
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const dt = new Date(year, month + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDateShort(dateISO) {
  const dt = parseLocalDate(dateISO);
  if (!dt) return dateISO || '';
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

export function formatMonthLabel(monthKey, short = false) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''));
  if (!match) return monthKey || '';
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, 1);
  const label = new Intl.DateTimeFormat('es-ES', {
    month: short ? 'short' : 'long',
    year: short ? '2-digit' : 'numeric',
  }).format(dt);
  return label.charAt(0).toUpperCase() + label.slice(1);
}
