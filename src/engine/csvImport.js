/**
 * Resilient CSV parser, Spanish/US number parser, date normalizer, and duplicate checker.
 */

import { CURRENCIES } from '../state/currencies.js';
import { getCategoryById, normalizeText, suggestCategory } from '../state/categories.js';

const VALID_CURRENCY_CODES = new Set(CURRENCIES.map((c) => c.code));

export function detectDelimiter(sampleLine) {
  const candidates = [',', ';', '\t'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = (sampleLine.match(new RegExp(delim === '\t' ? '\\t' : `\\${delim}`, 'g')) || []).length;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

function parseCSVRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell !== '')) rows.push(row);
  return rows;
}

export function parseCSVText(rawText) {
  let clean = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!clean) {
    return { delimiter: ',', headers: [], rows: [] };
  }

  let explicitDelimiter = null;
  const sepMatch = /^sep=(.)(?:\r?\n|$)/i.exec(clean);
  if (sepMatch) {
    explicitDelimiter = sepMatch[1];
    clean = clean.slice(sepMatch[0].length).trim();
    if (!clean) {
      return { delimiter: explicitDelimiter, headers: [], rows: [] };
    }
  }

  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter = explicitDelimiter || detectDelimiter(firstLine);
  const matrix = parseCSVRows(clean, delimiter);
  if (!matrix.length) {
    return { delimiter, headers: [], rows: [] };
  }

  const headers = matrix[0].map((h, idx) => h || `Columna ${idx + 1}`);
  const rows = matrix.slice(1);
  return { delimiter, headers, rows };
}

export function parseAmountString(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  let str = String(raw || '').trim();
  if (!str) return NaN;

  let negative = false;
  if (str.startsWith('(') && str.endsWith(')')) {
    negative = true;
    str = str.slice(1, -1);
  }
  if (str.includes('-')) {
    negative = true;
  }

  // Strip currency codes, symbols, spaces, and signs
  str = str.replace(/[^0-9.,]/g, '');
  if (!str) return NaN;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Latin format: 1.250,50
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: 1,250.50
      str = str.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    const parts = str.split(',');
    if (parts[parts.length - 1].length <= 2) {
      str = str.replace(/,/g, '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (hasDot && !hasComma) {
    const parts = str.split('.');
    if (parts.length > 2) {
      // Multiple dots as thousand separators: 1.250.000
      str = str.replace(/\./g, '');
    }
  }

  const num = Number(str);
  if (!Number.isFinite(num)) return NaN;
  return negative ? -Math.abs(num) : num;
}

export function parseDateString(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(str);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY (preferred for Spanish bank exports; fallback if middle > 12 -> MM/DD/YYYY)
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(str);
  if (m) {
    let first = Number(m[1]);
    let second = Number(m[2]);
    let y = Number(m[3]);
    if (y < 100) y += 2000;

    let day = first;
    let month = second;
    if (second > 12 && first <= 12) {
      // US MM/DD/YYYY
      month = first;
      day = second;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return null;
}

export function autoMapColumns(headers) {
  const norm = headers.map((h) => normalizeText(h));
  const findIdx = (patterns) =>
    norm.findIndex((h) => patterns.some((p) => h.includes(p)));

  let dateIdx = findIdx(['fecha', 'date', 'dia', 'operacion']);
  let descIdx = findIdx(['descripcion', 'concepto', 'detalle', 'comercio', 'description', 'merchant', 'memo']);
  let amountIdx = findIdx(['monto', 'importe', 'valor', 'amount', 'total', 'cargo']);
  let currencyIdx = findIdx(['moneda', 'divisa', 'currency']);
  let typeIdx = findIdx(['tipo', 'type', 'naturaleza']);

  if (dateIdx === -1 && headers.length >= 1) dateIdx = 0;
  if (descIdx === -1 && headers.length >= 2) descIdx = 1;
  if (amountIdx === -1 && headers.length >= 3) amountIdx = 2;

  return {
    dateIdx,
    descIdx,
    amountIdx,
    currencyIdx,
    typeIdx,
  };
}

function makeDuplicateSignature(dateISO, amountAbs, description) {
  return `${dateISO}|${amountAbs.toFixed(2)}|${normalizeText(description)}`;
}

export function buildPreviewTransactions(rows, mapping, defaultCurrency = 'USD', existingTransactions = [], customCategories = undefined) {
  const existingSet = new Set(
    existingTransactions.map((tx) =>
      makeDuplicateSignature(tx.date, Math.abs(Number(tx.amount) || 0), tx.description)
    )
  );
  const seenInBatch = new Set();

  const items = [];
  let skippedCount = 0;

  for (const row of rows) {
    const rawDate = mapping.dateIdx >= 0 ? row[mapping.dateIdx] : '';
    const rawDesc = mapping.descIdx >= 0 ? row[mapping.descIdx] : '';
    const rawAmt = mapping.amountIdx >= 0 ? row[mapping.amountIdx] : '';
    const rawCur = mapping.currencyIdx >= 0 ? row[mapping.currencyIdx] : '';
    const rawType = mapping.typeIdx >= 0 ? row[mapping.typeIdx] : '';

    const dateISO = parseDateString(rawDate);
    const parsedAmt = parseAmountString(rawAmt);
    const description = String(rawDesc || '').trim();

    if (!dateISO || !Number.isFinite(parsedAmt) || parsedAmt === 0 || !description) {
      skippedCount += 1;
      continue;
    }

    let type = parsedAmt > 0 ? 'income' : 'expense';
    const normType = normalizeText(rawType);
    if (normType.includes('gasto') || normType.includes('egreso') || normType.includes('debito')) {
      type = 'expense';
    } else if (normType.includes('ingreso') || normType.includes('abono') || normType.includes('credito')) {
      type = 'income';
    } else if (normType.includes('ahorro')) {
      type = 'saving';
    }

    const amountAbs = Math.abs(parsedAmt);
    const upperCur = String(rawCur || '').trim().toUpperCase();
    const currency = VALID_CURRENCY_CODES.has(upperCur) ? upperCur : defaultCurrency;

    const categoryId = suggestCategory(description, type, customCategories);
    const cat = getCategoryById(categoryId, customCategories);
    const sig = makeDuplicateSignature(dateISO, amountAbs, description);
    const isDuplicate = existingSet.has(sig) || seenInBatch.has(sig);
    seenInBatch.add(sig);

    items.push({
      date: dateISO,
      type,
      amount: amountAbs,
      currency,
      categoryId,
      bucket: cat.bucket,
      description,
      isRecurring: categoryId === 'suscripciones',
      note: 'Importado desde CSV',
      isDuplicate,
    });
  }

  return { items, skippedCount };
}
