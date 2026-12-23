/**
 * Financial categories, 50/30/20 bucket mappings, and Spanish keyword classifier.
 */

export const BUCKET_LABELS = {
  need: 'Necesidad',
  want: 'Deseo',
  saving: 'Ahorro',
  income: 'Ingreso',
};

export const CATEGORIES = [
  // Needs (50%)
  {
    id: 'vivienda',
    name: 'Vivienda y servicios',
    type: 'expense',
    bucket: 'need',
    color: '#0D9468',
    icon: 'home',
    isAntCandidate: false,
    keywords: ['alquiler', 'renta', 'hipoteca', 'luz', 'agua', 'gas', 'internet', 'fibra', 'ute', 'ose', 'antel', 'expensas', 'gastos comunes', 'electricidad', 'condominio'],
  },
  {
    id: 'supermercado',
    name: 'Supermercado',
    type: 'expense',
    bucket: 'need',
    color: '#14B8A6',
    icon: 'cart',
    isAntCandidate: false,
    keywords: ['supermercado', 'super', 'tienda inglesa', 'disco', 'devoto', 'tata', 'carrefour', 'walmart', 'coto', 'almacen', 'verduleria', 'carniceria', 'frutas', 'mercado', 'despensa'],
  },
  {
    id: 'transporte',
    name: 'Transporte',
    type: 'expense',
    bucket: 'need',
    color: '#0284C7',
    icon: 'car',
    isAntCandidate: true,
    keywords: ['transporte', 'nafta', 'combustible', 'gasolina', 'subte', 'metro', 'boleto', 'omnibus', 'stm', 'sube', 'peaje', 'estacionamiento', 'uber', 'cabify', 'taxi', 'didi'],
  },
  {
    id: 'salud',
    name: 'Salud y farmacia',
    type: 'expense',
    bucket: 'need',
    color: '#0EA5E9',
    icon: 'heart',
    isAntCandidate: false,
    keywords: ['farmacia', 'medico', 'clinica', 'dentista', 'odontologo', 'mutualista', 'obra social', 'seguro medico', 'salud', 'remedio', 'medicamento'],
  },
  {
    id: 'educacion',
    name: 'Educación',
    type: 'expense',
    bucket: 'need',
    color: '#6366F1',
    icon: 'book',
    isAntCandidate: false,
    keywords: ['curso', 'universidad', 'colegio', 'libro', 'udemy', 'coursera', 'platzi', 'idiomas', 'ingles', 'educacion', 'taller'],
  },
  {
    id: 'deuda',
    name: 'Pago de deudas',
    type: 'expense',
    bucket: 'need',
    color: '#EF4444',
    icon: 'creditCard',
    isAntCandidate: false,
    keywords: ['tarjeta', 'prestamo', 'cuota', 'visa', 'mastercard', 'amex', 'financiacion', 'credito', 'deuda'],
  },

  // Wants (30%)
  {
    id: 'restaurantes',
    name: 'Restaurantes y delivery',
    type: 'expense',
    bucket: 'want',
    color: '#F59E0B',
    icon: 'utensils',
    isAntCandidate: true,
    keywords: ['restaurante', 'delivery', 'pedidosya', 'rappi', 'uber eats', 'glovo', 'pizza', 'sushi', 'hamburguesa', 'almuerzo', 'cena', 'bar', 'cerveza', 'bodegon'],
  },
  {
    id: 'cafe_snacks',
    name: 'Café y snacks',
    type: 'expense',
    bucket: 'want',
    color: '#F97316',
    icon: 'coffee',
    isAntCandidate: true,
    keywords: ['cafe', 'cafeteria', 'starbucks', 'medialuna', 'panaderia', 'kiosco', 'snack', 'helado', 'merienda', 'desayuno', 'galletitas', 'chocolate', 'agua', 'gaseosa'],
  },
  {
    id: 'suscripciones',
    name: 'Suscripciones y apps',
    type: 'expense',
    bucket: 'want',
    color: '#8B5CF6',
    icon: 'repeat',
    isAntCandidate: true,
    keywords: ['spotify', 'netflix', 'disney', 'hbo', 'max', 'prime', 'youtube', 'icloud', 'google one', 'chatgpt', 'apple', 'suscripcion', 'membresia', 'gimnasio', 'gym', 'fitness', 'patreon'],
  },
  {
    id: 'ocio',
    name: 'Ocio y salidas',
    type: 'expense',
    bucket: 'want',
    color: '#EC4899',
    icon: 'sparkles',
    isAntCandidate: true,
    keywords: ['cine', 'teatro', 'recital', 'concierto', 'entradas', 'viaje', 'hotel', 'juego', 'steam', 'playstation', 'nintendo', 'salida', 'fiesta'],
  },
  {
    id: 'compras',
    name: 'Compras personales',
    type: 'expense',
    bucket: 'want',
    color: '#E11D48',
    icon: 'bag',
    isAntCandidate: true,
    keywords: ['ropa', 'zapatillas', 'zara', 'mercadolibre', 'amazon', 'tienda', 'regalo', 'perfume', 'electronica', 'accesorios', 'peluqueria'],
  },
  {
    id: 'otros_gastos',
    name: 'Otros gastos',
    type: 'expense',
    bucket: 'want',
    color: '#64748B',
    icon: 'tag',
    isAntCandidate: false,
    keywords: ['varios', 'otro', 'comision', 'impuesto', 'tramite'],
  },

  // Savings (20%)
  {
    id: 'fondo_emergencia',
    name: 'Fondo de emergencia',
    type: 'saving',
    bucket: 'saving',
    color: '#059669',
    icon: 'shield',
    isAntCandidate: false,
    keywords: ['emergencia', 'colchon', 'reserva', 'fondo'],
  },
  {
    id: 'ahorro_metas',
    name: 'Ahorro e inversión',
    type: 'saving',
    bucket: 'saving',
    color: '#10B981',
    icon: 'piggy',
    isAntCandidate: false,
    keywords: ['ahorro', 'inversion', 'etf', 'plazo fijo', 'bonos', 'meta', 'vacaciones', 'deposito ahorro'],
  },

  // Income
  {
    id: 'salario',
    name: 'Salario / Sueldo',
    type: 'income',
    bucket: 'income',
    color: '#0D9468',
    icon: 'briefcase',
    isAntCandidate: false,
    keywords: ['sueldo', 'salario', 'nomina', 'haberes', 'aguinaldo', 'empresa', 'pago mensual'],
  },
  {
    id: 'freelance',
    name: 'Ingresos extra / Freelance',
    type: 'income',
    bucket: 'income',
    color: '#0EA5E9',
    icon: 'laptop',
    isAntCandidate: false,
    keywords: ['freelance', 'consultoria', 'honorarios', 'cliente', 'proyecto', 'venta', 'facturacion'],
  },
  {
    id: 'otros_ingresos',
    name: 'Otros ingresos',
    type: 'income',
    bucket: 'income',
    color: '#6366F1',
    icon: 'plusCircle',
    isAntCandidate: false,
    keywords: ['reembolso', 'devolucion', 'regalo', 'dividendo', 'interes'],
  },
];

export const CATEGORY_COLOR_PALETTE = [
  '#0D9468',
  '#0284C7',
  '#6366F1',
  '#8B5CF6',
  '#EC4899',
  '#E11D48',
  '#F97316',
  '#F59E0B',
  '#14B8A6',
  '#64748B',
];

const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
let customCategoriesRegistry = [];

export function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCustomCategory(raw) {
  const name = String(raw?.name || '').trim().slice(0, 48);
  const validTypes = ['expense', 'income', 'saving'];
  const type = validTypes.includes(raw?.type) ? raw.type : 'expense';
  let bucket = raw?.bucket;
  if (type === 'income') bucket = 'income';
  else if (type === 'saving') bucket = 'saving';
  else bucket = bucket === 'need' ? 'need' : 'want';

  const rawId = String(raw?.id || '').trim();
  const slugBase = normalizeText(name)
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const safeId =
    rawId && !CATEGORY_MAP[rawId]
      ? rawId
      : `custom_${slugBase || 'cat'}_${Math.random().toString(36).slice(2, 6)}`;

  const rawColor = String(raw?.color || '').trim();
  const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.toUpperCase() : CATEGORY_COLOR_PALETTE[0];

  const rawKeywords = Array.isArray(raw?.keywords)
    ? raw.keywords
    : typeof raw?.keywords === 'string'
      ? raw.keywords.split(',')
      : [];
  const normName = normalizeText(name);
  const kwSet = new Set();
  for (const kw of rawKeywords) {
    const clean = normalizeText(kw);
    if (clean) kwSet.add(clean);
  }
  if (normName && kwSet.size === 0) kwSet.add(normName);

  return {
    id: safeId,
    name: name || 'Categoría personalizada',
    type,
    bucket,
    color,
    icon: 'tag',
    isAntCandidate: type === 'expense' ? Boolean(raw?.isAntCandidate) : false,
    keywords: Array.from(kwSet),
    isCustom: true,
  };
}

export function setCustomCategories(list) {
  customCategoriesRegistry = Array.isArray(list) ? list.map(normalizeCustomCategory) : [];
}

function resolveCustomList(customList) {
  return Array.isArray(customList) ? customList : customCategoriesRegistry;
}

export function getAllCategories(customList = undefined) {
  return [...CATEGORIES, ...resolveCustomList(customList)];
}

export function getCategoryById(id, customList = undefined) {
  const list = resolveCustomList(customList);
  const foundCustom = list.find((c) => c.id === id);
  if (foundCustom) return foundCustom;
  return CATEGORY_MAP[id] || CATEGORY_MAP.otros_gastos;
}

export function getCategoriesByType(type, customList = undefined) {
  return getAllCategories(customList).filter((c) => c.type === type);
}

/**
 * Suggests the best matching category ID from a transaction description and type.
 */
export function suggestCategory(description, type = 'expense', customList = undefined) {
  const norm = normalizeText(description);
  if (!norm) {
    if (type === 'income') return 'salario';
    if (type === 'saving') return 'ahorro_metas';
    return 'otros_gastos';
  }

  const candidates = getCategoriesByType(type, customList);
  let best = null;
  let bestScore = 0;

  for (const cat of candidates) {
    const customBonus = cat.isCustom ? 2 : 0;
    const kwList = Array.isArray(cat.keywords) ? cat.keywords : [];
    for (const kw of kwList) {
      const normKw = normalizeText(kw);
      if (normKw && norm.includes(normKw)) {
        const score = normKw.length + (norm === normKw ? 10 : 0) + customBonus;
        if (score > bestScore) {
          bestScore = score;
          best = cat.id;
        }
      }
    }
  }

  if (best) return best;
  if (type === 'income') return 'otros_ingresos';
  if (type === 'saving') return 'ahorro_metas';
  return 'otros_gastos';
}
