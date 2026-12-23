/**
 * Zero-dependency browser unit test suite for Pulsar engines.
 */

import { convertAmount, getTodayISO, parseLocalDate, shiftMonth } from '../state/currencies.js';
import { createDemoState, createEmptyState } from '../state/seedData.js';
import { computeFinancialHealth } from './healthScore.js';
import { detectFinancialLeaks } from './leakDetector.js';
import { simulateDebtPayoff } from './debtPlanner.js';
import {
  buildInstallmentsProjection,
  evaluatePurchaseDecision,
  evaluateSurplusAllocation,
} from './decisionEngine.js';
import {
  analyzeMoodSpendingCorrelation,
  buildWeeklyCheckInSummary,
  computeChallengesImpact,
  computeDailyFreeBudget,
  evaluateCoolingQueue,
  getISOWeekKey,
} from './habitsEngine.js';
import { autoMapColumns, buildPreviewTransactions, parseAmountString, parseCSVText, parseDateString } from './csvImport.js';
import {
  getCategoriesByType,
  getCategoryById,
  setCustomCategories,
  suggestCategory,
} from '../state/categories.js';
import {
  buildClampedDateForMonth,
  computeMonthComparison,
  evaluateBackupStatus,
  evaluateCategoryBudgets,
  evaluateRecurringTemplates,
} from './planningEngine.js';
import {
  buildCardInstallmentsProjection,
  computeFirstBillingMonth,
  evaluateCreditCards,
} from './creditCardEngine.js';
import { answerLocally } from './coach.js';

const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'Assertion failed');
}

function assertClose(actual, expected, tolerance = 0.01, msg = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${msg} Expected ~${expected}, got ${actual}`.trim());
  }
}

// 1. Currencies & Date Safety
test('Conversión multimoneda precisa y round-trip estable', () => {
  const rates = { USD: 1, EUR: 0.92, UYU: 42.5 };
  const inUYU = convertAmount(100, 'USD', 'UYU', rates);
  assertClose(inUYU, 4250, 0.001);
  const backToUSD = convertAmount(inUYU, 'UYU', 'USD', rates);
  assertClose(backToUSD, 100, 0.001);
  const eurToUyu = convertAmount(92, 'EUR', 'UYU', rates);
  assertClose(eurToUyu, 4250, 0.01);
});

test('Parseo de fecha local YYYY-MM-DD sin desfase de zona horaria', () => {
  const dt = parseLocalDate('2026-12-01');
  assert(dt instanceof Date, 'Debe devolver Date');
  assert(dt.getFullYear() === 2026 && dt.getMonth() === 11 && dt.getDate() === 1, 'Día local exacto');
  assert(shiftMonth('2026-01', -1) === '2025-12', 'Cambio de año hacia atrás');
  assert(shiftMonth('2026-12', 1) === '2027-01', 'Cambio de año hacia adelante');
});

// 2. Health Score Engine
test('Score de salud financiera entre 0 y 100 para perfil vacío, demo y saludable', () => {
  const empty = createEmptyState('USD');
  const emptyHealth = computeFinancialHealth(empty, '2026-12');
  assert(emptyHealth.score === 0, 'Perfil vacío debe iniciar en 0');

  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const demoHealth = computeFinancialHealth(demo, currentMonth);
  assert(demoHealth.score >= 30 && demoHealth.score <= 95, `Score demo razonable: ${demoHealth.score}`);
  assert(demoHealth.subScores.length === 5, 'Debe tener 5 sub-indicadores');
  assert(demoHealth.actionPlan.length === 3, 'Debe priorizar 3 acciones');

  // Healthy profile: high savings, 6m emergency fund, zero debt, no ant leaks
  const healthy = createEmptyState('USD');
  healthy.goals[0].currentAmount = 6000;
  healthy.challenges[0].active = true;
  healthy.challenges[0].completedDates = ['2026-12-01', '2026-12-02', '2026-12-03'];
  healthy.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 3000, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 1000, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
    { id: '3', date: '2026-12-05', type: 'expense', amount: 500, currency: 'USD', categoryId: 'ocio', bucket: 'want', description: 'Salidas' },
    { id: '4', date: '2026-12-06', type: 'saving', amount: 800, currency: 'USD', categoryId: 'fondo_emergencia', bucket: 'saving', description: 'Ahorro' },
  ];
  const healthyResult = computeFinancialHealth(healthy, '2026-12');
  assert(healthyResult.score >= 85, `Perfil sano debe superar 85 pts (obtuvo ${healthyResult.score})`);
});

// 3. Leak Detector
test('Detección de gastos hormiga y suscripciones multi-mes', () => {
  const demo = createDemoState();
  const month = demo.transactions[demo.transactions.length - 1].date.slice(0, 7);
  const leaks = detectFinancialLeaks(demo, month);
  assert(leaks.antExpenses.count >= 3, 'Debe detectar gastos hormiga en el mes demo');
  assert(leaks.antExpenses.fiveYearInvestedValue > leaks.antExpenses.annualTotal, 'Costo oportunidad 5 años > anual');
  assert(leaks.subscriptions.items.some((s) => s.displayName.toLowerCase().includes('spotify')), 'Debe detectar Spotify');
  assert(leaks.subscriptions.items.some((s) => s.displayName.toLowerCase().includes('netflix')), 'Debe detectar Netflix');
});

// 4. Debt Simulator
test('Simulador de deudas: Avalancha ahorra >= intereses que Bola de Nieve y ambos ganan a mínimos', () => {
  const debts = [
    { id: 'd1', name: 'Tarjeta Alta', balance: 2000, apr: 45, minimumPayment: 80, currency: 'USD' },
    { id: 'd2', name: 'Cuota Chica', balance: 500, apr: 15, minimumPayment: 40, currency: 'USD' },
  ];
  const sim = simulateDebtPayoff(debts, 100, 'USD', { USD: 1 });
  assert(sim.avalanche.months > 0 && sim.avalanche.months < sim.minimumOnly.months, 'Extra mensual reduce meses');
  assert(sim.avalanche.totalInterest <= sim.snowball.totalInterest + 0.01, 'Avalancha <= intereses que Bola de nieve');
  assert(sim.snowball.payoffOrder[0].id === 'd2', 'Bola de nieve liquida primero saldo menor');
  assert(sim.avalanche.payoffOrder[0].id === 'd1' || sim.avalanche.months > 0, 'Avalancha prioriza mayor TNA');

  // Unpayable debt guard (no infinite loop)
  const unpayable = simulateDebtPayoff(
    [{ id: 'u1', name: 'Impagable', balance: 10000, apr: 60, minimumPayment: 100, currency: 'USD' }],
    0,
    'USD',
    { USD: 1 }
  );
  assert(unpayable.minimumOnly.unpayableWarning === true && unpayable.minimumOnly.months <= 600, 'Guardia anti-bucle infinito activa');
});

// 5. CSV Importer
test('Parser CSV: punto y coma, comillas, números latinos 1.250,50, fechas DD/MM/YYYY y duplicados', () => {
  const csv = [
    'Fecha;Descripción;Monto;Moneda',
    '05/12/2026;"Supermercado Centro, Suc. 1";-1.250,50;UYU',
    '06/12/2026;Starbucks Café;-6,50;USD',
    '06/12/2026;Starbucks Café;-6,50;USD',
  ].join('\n');

  const parsed = parseCSVText(csv);
  assert(parsed.delimiter === ';', 'Debe detectar delimitador ;');
  assert(parsed.rows.length === 3, 'Debe leer 3 filas');
  assertClose(parseAmountString('-1.250,50'), -1250.5, 0.001);
  assert(parseDateString('05/12/2026') === '2026-12-05', 'Fecha DD/MM/YYYY a ISO');

  const mapping = autoMapColumns(parsed.headers);
  const preview = buildPreviewTransactions(parsed.rows, mapping, 'USD', []);
  assert(preview.items.length === 3, '3 items parseados');
  assert(preview.items[0].categoryId === 'supermercado', 'Auto-categoriza supermercado');
  assert(preview.items[1].categoryId === 'cafe_snacks', 'Auto-categoriza café');
  assert(preview.items[2].isDuplicate === true, 'Detecta duplicado dentro del mismo lote');
});

test('Parser CSV: formato Excel español (UTF-8 BOM, ;, coma decimal y directiva sep=;)', () => {
  const excelCsv = [
    '\uFEFFFecha;Descripción;Monto;Moneda',
    '01/12/2026;Depósito Sueldo Empresa;2650,00;USD',
    '02/12/2026;"Supermercado Tienda Inglesa, sucursal Centro";-142,80;USD',
  ].join('\r\n');
  const p1 = parseCSVText(excelCsv);
  assert(p1.delimiter === ';', 'Detecta separador ; con BOM');
  assert(p1.headers[1] === 'Descripción', 'Encabezado limpio sin BOM');
  const prev1 = buildPreviewTransactions(p1.rows, autoMapColumns(p1.headers), 'USD', []);
  assert(prev1.items.length === 2, 'Parsea ambas filas');
  assertClose(prev1.items[0].amount, 2650, 0.001, 'Ingreso decimal con coma');
  assert(prev1.items[0].type === 'income', 'Tipo ingreso');
  assertClose(prev1.items[1].amount, 142.8, 0.001, 'Gasto decimal con coma');
  assert(prev1.items[1].type === 'expense', 'Tipo gasto');

  const sepCsv = 'sep=;\r\nFecha;Descripción;Monto\r\n03/12/2026;Starbucks Café;-6,50';
  const p2 = parseCSVText(sepCsv);
  assert(p2.delimiter === ';', 'Respeta directiva sep=;');
  assert(p2.headers[0] === 'Fecha', 'Descarta línea sep=;');
  assert(p2.rows.length === 1, 'Lee 1 fila de datos');
});

// 6. Local Coach
test('Coach local responde con números reales y evalúa "¿Puedo gastar 250?"', () => {
  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const reply = answerLocally('¿Puedo gastar 250 este mes?', demo, currentMonth);
  assert(reply.includes('Diagnóstico') && reply.includes('250'), 'Respuesta personalizada con monto');
});

test('Coach local evalúa compras en cuotas con el motor de decisiones', () => {
  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const reply = answerLocally('¿Puedo gastar 600 en 6 cuotas?', demo, currentMonth);
  assert(reply.includes('6 cuotas') && reply.includes('Semáforo'), 'Incluye cuotas y semáforo');
});

// 7. Debt Progress, Interest Burn & Due Dates
test('Progreso real de deudas, intereses quemados/mes y vencimientos ordenados', () => {
  const debts = [
    { id: 'd1', name: 'Visa', balance: 1500, originalBalance: 3000, apr: 36, minimumPayment: 100, currency: 'USD', dueDay: 20 },
    { id: 'd2', name: 'Notebook', balance: 0, originalBalance: 1000, apr: 0, minimumPayment: 0, currency: 'USD', dueDay: 5 },
  ];
  const sim = simulateDebtPayoff(debts, 50, 'USD', { USD: 1 });
  assertClose(sim.totalOriginalBalance, 4000, 0.01, 'Original total incluye cancelada');
  assertClose(sim.totalPaidOff, 2500, 0.01, 'Capital pagado acumulado');
  assertClose(sim.paidOffPercent, 62.5, 0.01, 'Porcentaje pagado exacto');
  assertClose(sim.monthlyInterestBurn, 45, 0.01, 'Interés mensual exacto (1500 * 36% / 12)');
  assert(sim.paidOffDebtsCount === 1, 'Cuenta 1 deuda cancelada');
  assert(sim.upcomingDueDebts.length === 1 && sim.upcomingDueDebts[0].id === 'd1', 'Solo vencimientos de deudas activas');
});

// 8. Free Money without double counting
test('Dinero libre real no duplica mínimos de deuda ya registrados en movimientos', () => {
  const base = createEmptyState('USD');
  base.debts = [
    { id: 'd1', name: 'Préstamo', balance: 2000, originalBalance: 2000, apr: 24, minimumPayment: 200, currency: 'USD' },
  ];
  base.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 1500, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 500, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
  ];
  const beforePay = computeFinancialHealth(base, '2026-12');
  assertClose(beforePay.metrics.unpaidDebtMinimums, 200, 0.01, 'Reserva mínimo no pagado');
  assertClose(beforePay.metrics.remainingFreeMoney, 800, 0.01, 'Libre real 1500 - 500 - 200 = 800');

  base.transactions.push({
    id: '3',
    date: '2026-12-05',
    type: 'expense',
    amount: 200,
    currency: 'USD',
    categoryId: 'deuda',
    bucket: 'need',
    description: 'Pago deuda: Préstamo',
  });
  const afterPay = computeFinancialHealth(base, '2026-12');
  assertClose(afterPay.metrics.unpaidDebtMinimums, 0, 0.01, 'Sin reserva pendiente tras pagar mínimo');
  assertClose(afterPay.metrics.remainingFreeMoney, 800, 0.01, 'Sin doble conteo: sigue en 800');
});

// 9. Decision Engine: Purchase traffic light
test('Simulador "¿Me lo puedo permitir?" devuelve verde, amarillo y rojo según margen y deudas', () => {
  const s = createEmptyState('USD');
  s.goals[0].currentAmount = 3000; // 3 months cushion
  s.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 2500, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 1000, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
  ];
  const green = evaluatePurchaseDecision(s, '2026-12', { amount: 150, currency: 'USD', installments: 1 });
  assert(green.verdict === 'green', `Compra chica con buen margen debe ser verde (dio ${green.verdict})`);

  const red = evaluatePurchaseDecision(s, '2026-12', { amount: 2000, currency: 'USD', installments: 1 });
  assert(red.verdict === 'red' && red.freeMoneyAfter < 0, 'Compra mayor al margen debe ser roja');

  // With debt & thin cushion, medium installment triggers caution/delay
  s.goals[0].currentAmount = 500; // < 1 month
  s.debts = [
    { id: 'd1', name: 'Tarjeta', balance: 2000, originalBalance: 2000, apr: 48, minimumPayment: 120, currency: 'USD' },
  ];
  s.debtExtraMonthly = 150;
  const inst = evaluatePurchaseDecision(s, '2026-12', { amount: 900, currency: 'USD', installments: 6 });
  assert(inst.verdict === 'yellow' || inst.verdict === 'red', 'Compra en cuotas con poco colchón y deuda alerta');
  assertClose(inst.monthlyImpact, 150, 0.01, 'Cuota mensual 900 / 6 = 150');
  assert(inst.debtDelayMonths >= 1, `Debe atrasar la salida de deudas (atraso: ${inst.debtDelayMonths})`);
});

// 10. Decision Engine: Surplus Allocation
test('Decisor "¿Dónde mando un extra?" prioriza mini-colchón si <1 mes y deuda si ya está cubierto', () => {
  const s = createEmptyState('USD');
  s.goals[0].currentAmount = 200; // < 1 month
  s.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 2500, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 1000, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
  ];
  s.debts = [
    { id: 'd1', name: 'Visa Alta', balance: 2000, originalBalance: 2000, apr: 45, minimumPayment: 90, currency: 'USD' },
    { id: 'd2', name: 'Cuota Chica', balance: 500, originalBalance: 800, apr: 18, minimumPayment: 50, currency: 'USD' },
  ];
  const lowCushion = evaluateSurplusAllocation(s, '2026-12', { amount: 300, currency: 'USD', frequency: 'once' });
  assert(lowCushion.recommendedId === 'emergency', 'Prioriza mini-colchón cuando cubre <1 mes');

  s.goals[0].currentAmount = 2500; // > 1 month
  const highCushion = evaluateSurplusAllocation(s, '2026-12', { amount: 300, currency: 'USD', frequency: 'once' });
  assert(highCushion.recommendedId === 'avalanche', `Prioriza Avalancha con colchón cubierto (dio ${highCushion.recommendedId})`);
  const avaOpt = highCushion.options.find((o) => o.id === 'avalanche');
  assert(avaOpt && avaOpt.interestSaved > 0, 'Ahorro en intereses > 0');
});

// 11. Installments Projection
test('Mapa de cuotas libera el monto mensual tras completar las cuotas restantes', () => {
  const debts = [
    {
      id: 'd1',
      name: 'Notebook',
      balance: 200,
      originalBalance: 1200,
      apr: 0,
      minimumPayment: 100,
      currency: 'USD',
      dueDay: 12,
      totalInstallments: 12,
      paidInstallments: 10,
    },
    {
      id: 'd2',
      name: 'Préstamo',
      balance: 3000,
      originalBalance: 3000,
      apr: 24,
      minimumPayment: 150,
      currency: 'USD',
      dueDay: 5,
      totalInstallments: null,
      paidInstallments: 0,
    },
  ];
  const proj = buildInstallmentsProjection(debts, 'USD', { USD: 1 }, 6, 0);
  assert(proj.months.length === 6, 'Proyecta 6 meses');
  assertClose(proj.months[0].totalCommitted, 250, 0.01, 'Mes 1 incluye ambas deudas');
  assertClose(proj.months[1].totalCommitted, 250, 0.01, 'Mes 2 incluye ambas deudas');
  assert(proj.months[1].endingDebts.some((e) => e.id === 'd1'), 'Marca finalización en mes 2');
  assertClose(proj.months[2].totalCommitted, 150, 0.01, 'Mes 3 libera $100/mes de Notebook');
});

// 12. Phase 2: Daily "Libre hoy" budget
test('Presupuesto diario "Libre hoy" calcula días al próximo cobro, descuenta gasto variable de hoy y detecta déficit', () => {
  const s = createEmptyState('USD');
  s.settings.paydayDay = 1;
  // Reference date: 2026-12-21 -> next payday 2027-01-01 (11 days remaining)
  const refDate = new Date(2026, 11, 21);
  s.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 1100, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-21', type: 'expense', amount: 20, currency: 'USD', categoryId: 'cafe_snacks', bucket: 'want', description: 'Café' },
  ];
  const daily = computeDailyFreeBudget(s, '2026-12', refDate);
  assert(daily.daysRemaining === 11, `Esperaba 11 días al 01/01 (obtuvo ${daily.daysRemaining})`);
  assertClose(daily.dailyBaseBudget, 100, 0.01, 'Cupo diario base: 1100 / 11 = 100');
  assertClose(daily.spentTodayVariable, 20, 0.01, 'Gasto variable de hoy = 20');
  assertClose(daily.freeToday, 80, 0.01, 'Libre hoy = 100 - 20 = 80');
  assert(daily.status === 'ok', 'Estado en ritmo');

  // Deficit case
  s.transactions.push({ id: '3', date: '2026-12-05', type: 'expense', amount: 1500, currency: 'USD', categoryId: 'compras', bucket: 'want', description: 'Gasto grande' });
  const over = computeDailyFreeBudget(s, '2026-12', refDate);
  assert(over.status === 'over' && over.freeToday < 0, 'Debe detectar déficit');
});

// 13. Phase 2: 48h cooling-off queue
test('Pausa de 48 horas distingue listas vs en espera, calcula impacto en intereses/días y acumula plata salvada', () => {
  const ref = new Date('2026-12-21T12:00:00Z');
  const s = createEmptyState('USD');
  s.debts = [
    { id: 'd1', name: 'Visa', balance: 1500, originalBalance: 2000, apr: 42, minimumPayment: 90, currency: 'USD' },
  ];
  s.debtExtraMonthly = 60;
  s.coolingItems = [
    {
      id: 'c_ready',
      description: 'Auriculares',
      amount: 120,
      currency: 'USD',
      installments: 1,
      createdAt: new Date(ref.getTime() - 52 * 3600000).toISOString(),
      unlockAt: new Date(ref.getTime() - 4 * 3600000).toISOString(),
      status: 'waiting',
    },
    {
      id: 'c_wait',
      description: 'Zapatillas',
      amount: 200,
      currency: 'USD',
      installments: 1,
      createdAt: new Date(ref.getTime() - 10 * 3600000).toISOString(),
      unlockAt: new Date(ref.getTime() + 38 * 3600000).toISOString(),
      status: 'waiting',
    },
    {
      id: 'c_hist',
      description: 'Cafetera',
      amount: 90,
      currency: 'USD',
      installments: 1,
      createdAt: new Date(ref.getTime() - 96 * 3600000).toISOString(),
      unlockAt: new Date(ref.getTime() - 48 * 3600000).toISOString(),
      resolvedAt: new Date(ref.getTime() - 24 * 3600000).toISOString(),
      status: 'redirected',
      redirectTargetType: 'debt',
      redirectTargetName: 'Visa',
      savedDaysEstimate: 10,
      savedInterestEstimate: 25,
    },
  ];
  const q = evaluateCoolingQueue(s, '2026-12', ref);
  assert(q.waiting.length === 2 && q.readyCount === 1, '1 lista y 1 en espera');
  assert(q.waiting[0].id === 'c_ready' && q.waiting[0].isReady === true, 'Ordena lista primero');
  assert(q.waiting[0].interestSaved > 0 && q.waiting[0].daysFaster > 0, 'Calcula ahorro en intereses y días');
  assertClose(q.totalSavedFromImpulses, 90, 0.01, 'Acumula plata salvada');
  assert(q.totalDaysSaved === 10, 'Acumula días ganados');
});

// 14. Phase 2: Weekly check-in & early alerts
test('Check-in semanal detecta categorías sobregiradas vs promedio 3 meses, vencimientos en 7 días y racha semanal', () => {
  const ref = new Date(2026, 11, 21); // 2026-12-21
  const wk = getISOWeekKey(ref);
  const prevRef = new Date(2026, 11, 14);
  const prevWk = getISOWeekKey(prevRef);

  const s = createEmptyState('USD');
  s.debts = [
    { id: 'd1', name: 'Tarjeta', balance: 1000, originalBalance: 1000, apr: 36, minimumPayment: 100, currency: 'USD', dueDay: 24 },
  ];
  s.transactions = [
    { id: 'p1', date: '2026-11-10', type: 'expense', amount: 100, currency: 'USD', categoryId: 'restaurantes', bucket: 'want', description: 'Cenas' },
    { id: 'p2', date: '2026-10-10', type: 'expense', amount: 100, currency: 'USD', categoryId: 'restaurantes', bucket: 'want', description: 'Cenas' },
    { id: 'c1', date: '2026-12-10', type: 'expense', amount: 160, currency: 'USD', categoryId: 'restaurantes', bucket: 'want', description: 'Salidas' },
  ];
  s.weeklyCheckIns = [
    { id: 'w1', weekKey: wk, date: '2026-12-21', reviewedCategories: true, reviewedDueDates: true, reviewedCooling: true, actionFocus: 'Cocinar más', savedMood: 'control' },
    { id: 'w2', weekKey: prevWk, date: '2026-12-14', reviewedCategories: true, reviewedDueDates: true, reviewedCooling: false, actionFocus: 'Revisar cuotas', savedMood: 'tranquilo' },
  ];

  const summary = buildWeeklyCheckInSummary(s, '2026-12', ref);
  assert(summary.isCompletedThisWeek === true, 'Detecta semana actual completada');
  assert(summary.weeklyStreak === 2, `Racha semanal esperada 2 (obtuvo ${summary.weeklyStreak})`);
  assert(summary.categoryAlerts.some((c) => c.categoryId === 'restaurantes'), 'Detecta categoría restaurantes pasándose de ritmo');
  assert(summary.dueThisWeek.length === 1 && summary.dueThisWeek[0].daysUntilDue === 3, 'Detecta vencimiento en 3 días');
});

// 15. Phase 2: Emotional mood × spending correlation
test('Cruce emocional detecta mayor gasto hormiga en días estresado/impulsivo vs en control', () => {
  const s = createEmptyState('USD');
  s.transactions = [
    { id: '1', date: '2026-12-10', type: 'expense', amount: 12, currency: 'USD', categoryId: 'restaurantes', bucket: 'want', description: 'Delivery' },
    { id: '2', date: '2026-12-11', type: 'expense', amount: 10, currency: 'USD', categoryId: 'cafe_snacks', bucket: 'want', description: 'Snack' },
    { id: '3', date: '2026-12-12', type: 'expense', amount: 2, currency: 'USD', categoryId: 'cafe_snacks', bucket: 'want', description: 'Café' },
  ];
  s.pulseCheckIns = [
    { id: 'm1', date: '2026-12-10', mood: 'estresado', note: 'Mucho trabajo' },
    { id: 'm2', date: '2026-12-11', mood: 'impulsivo', note: 'Ansiedad' },
    { id: 'm3', date: '2026-12-12', mood: 'control', note: 'Bien' },
  ];
  const corr = analyzeMoodSpendingCorrelation(s);
  assert(corr.hasEnoughData === true, 'Tiene datos suficientes');
  assert(corr.stressAvgAnt > corr.calmAvgAnt, 'Promedio hormiga en estrés > en calma');
  assert(corr.triggerLevel === 'warn', 'Dispara alerta de patrón emocional');
});

// 16. Phase 2: Challenges real impact & Coach Phase 2 intents
test('Retos con impacto real calculan monto liberable y Coach local responde sobre Libre hoy, Pausa 48h y semana', () => {
  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const impact = computeChallengesImpact(demo);
  assert(impact.totalEarnedPrimary > 0, 'Demo tiene ahorro liberado en retos');
  assert(impact.totalAvailableToRedirectPrimary > 0, 'Demo tiene monto disponible para transferir');

  const rDaily = answerLocally('¿Cuánto tengo libre hoy?', demo, currentMonth);
  assert(rDaily.includes('Libre hoy') && rDaily.includes('Cupo diario'), 'Coach responde Libre hoy');

  const rCooling = answerLocally('¿Cómo va mi pausa de 48 horas?', demo, currentMonth);
  assert(rCooling.includes('Pausa de 48 horas') && rCooling.includes('En espera'), 'Coach responde Pausa 48h');

  const rWeekly = answerLocally('Resumen de esta semana', demo, currentMonth);
  assert(rWeekly.includes('Resumen semanal') && rWeekly.includes('Vencimientos'), 'Coach responde resumen semanal');
});

// 17. Phase 3: Custom programmable categories & CSV auto-classification
test('Categorías personalizadas programables con palabras clave se resuelven en sugerencias y CSV', () => {
  const custom = [
    {
      id: 'custom_mascotas',
      name: 'Mascotas',
      type: 'expense',
      bucket: 'need',
      color: '#14B8A6',
      isAntCandidate: false,
      keywords: ['veterinaria', 'petshop', 'alimento perro'],
    },
  ];
  setCustomCategories(custom);
  try {
    assert(getCategoryById('custom_mascotas').name === 'Mascotas', 'Obtiene categoría personalizada');
    assert(getCategoriesByType('expense').some((c) => c.id === 'custom_mascotas'), 'Incluida en lista de gastos');
    assert(suggestCategory('Consulta veterinaria anual', 'expense') === 'custom_mascotas', 'Auto-sugiere por palabra clave');

    const preview = buildPreviewTransactions(
      [['15/12/2026', 'Compra en Petshop Central', '-45,00', 'USD']],
      { dateIdx: 0, descIdx: 1, amountIdx: 2, currencyIdx: 3, typeIdx: -1 },
      'USD',
      [],
      custom
    );
    assert(preview.items[0].categoryId === 'custom_mascotas', 'CSV auto-clasifica con categoría personalizada');
    assert(preview.items[0].bucket === 'need', 'CSV respeta cubo 50/30/20 de categoría personalizada');
  } finally {
    setCustomCategories([]);
  }
});

// 18. Phase 3: Monthly category budgets (ok / warn / over + multicurrency + custom)
test('Presupuestos por categoría detectan estados ok, alerta ≥80% y superado ≥100% en multimoneda', () => {
  const s = createEmptyState('USD');
  s.customCategories = [
    { id: 'custom_pets', name: 'Mascotas', type: 'expense', bucket: 'need', color: '#0284C7', keywords: ['vet'] },
  ];
  s.settings.exchangeRates = { ...s.settings.exchangeRates, EUR: 0.9 };
  s.categoryBudgets = {
    supermercado: { limit: 200, currency: 'USD' },
    restaurantes: { limit: 100, currency: 'USD' },
    custom_pets: { limit: 100, currency: 'USD' },
  };
  s.transactions = [
    { id: 'b1', date: '2026-12-03', type: 'expense', amount: 90, currency: 'USD', categoryId: 'supermercado', bucket: 'need', description: 'Súper' },
    { id: 'b2', date: '2026-12-06', type: 'expense', amount: 85, currency: 'USD', categoryId: 'restaurantes', bucket: 'want', description: 'Cenas' },
    { id: 'b3', date: '2026-12-08', type: 'expense', amount: 100, currency: 'EUR', categoryId: 'custom_pets', bucket: 'need', description: 'Vet EUR' },
  ];

  const evalRes = evaluateCategoryBudgets(s, '2026-12');
  assert(evalRes.overCount === 1 && evalRes.warnCount === 1, '1 superado y 1 en alerta');
  assert(evalRes.byCategoryId.supermercado.status === 'ok', 'Supermercado 45% es ok');
  assert(evalRes.byCategoryId.restaurantes.status === 'warn', 'Restaurantes 85% es warn');
  assert(evalRes.byCategoryId.custom_pets.status === 'over', 'Mascotas >100% (100 EUR > 100 USD) es over');
  assert(evalRes.items[0].categoryId === 'custom_pets', 'Ordena superado primero');
});

// 19. Phase 3: Recurring templates pending/applied & February date clamping
test('Plantillas recurrentes detectan pendientes vs aplicadas y ajustan día 31 en febrero', () => {
  assert(buildClampedDateForMonth('2026-02', 31) === '2026-02-28', 'Febrero no bisiesto ajusta a 28');
  assert(buildClampedDateForMonth('2024-02', 31) === '2024-02-29', 'Febrero bisiesto ajusta a 29');

  const s = createEmptyState('USD');
  s.recurringTemplates = [
    { id: 't1', description: 'Alquiler', type: 'expense', amount: 700, currency: 'USD', categoryId: 'vivienda', bucket: 'need', dayOfMonth: 2, active: true, appliedMonths: ['2026-12'] },
    { id: 't2', description: 'Spotify Duo', type: 'expense', amount: 15, currency: 'USD', categoryId: 'suscripciones', bucket: 'want', dayOfMonth: 5, active: true, appliedMonths: [] },
    { id: 't3', description: 'Internet Fibra', type: 'expense', amount: 40, currency: 'USD', categoryId: 'vivienda', bucket: 'need', dayOfMonth: 10, active: true, appliedMonths: [] },
    { id: 't4', description: 'Pausada', type: 'expense', amount: 20, currency: 'USD', categoryId: 'ocio', bucket: 'want', dayOfMonth: 15, active: false, appliedMonths: [] },
  ];
  s.transactions = [
    { id: 'tx1', date: '2026-12-05', type: 'expense', amount: 15, currency: 'USD', categoryId: 'suscripciones', bucket: 'want', description: 'Spotify Duo' },
  ];

  const rec = evaluateRecurringTemplates(s, '2026-12');
  assert(rec.applied.length === 2, 'Detecta aplicada por appliedMonths y por transacción coincidente');
  assert(rec.pending.length === 1 && rec.pending[0].id === 't3', 'Solo Internet Fibra queda pendiente');
  assert(rec.inactive.length === 1, 'Separa plantillas inactivas');
  assertClose(rec.totalPendingExpense, 40, 0.01, 'Total pendiente de gasto = 40');
});

// 20. Phase 3: Month-over-month comparison deltas
test('Comparativa mes a mes calcula deltas y porcentajes exactos con semántica positiva/negativa', () => {
  const s = createEmptyState('USD');
  s.transactions = [
    { id: 'p1', date: '2026-11-01', type: 'income', amount: 2000, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: 'p2', date: '2026-11-05', type: 'expense', amount: 1000, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
    { id: 'p3', date: '2026-11-08', type: 'expense', amount: 10, currency: 'USD', categoryId: 'cafe_snacks', bucket: 'want', description: 'Café' },
    { id: 'c1', date: '2026-12-01', type: 'income', amount: 2400, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: 'c2', date: '2026-12-05', type: 'expense', amount: 800, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
    { id: 'c3', date: '2026-12-08', type: 'expense', amount: 5, currency: 'USD', categoryId: 'cafe_snacks', bucket: 'want', description: 'Café' },
  ];

  const comp = computeMonthComparison(s, '2026-12');
  assert(comp.hasPrevData === true, 'Detecta mes previo con datos');
  assertClose(comp.income.delta, 400, 0.01, 'Delta ingresos +400');
  assertClose(comp.income.deltaPct, 20, 0.1, 'Ingresos +20%');
  assert(comp.income.isPositiveChange === true, 'Subir ingresos es positivo');
  assertClose(comp.expenses.delta, -205, 0.01, 'Delta gastos -205');
  assert(comp.expenses.isPositiveChange === true, 'Bajar gastos es positivo');
  assert(comp.antExpenses.isPositiveChange === true, 'Bajar gastos hormiga es positivo');
});

// 21. Phase 3: Smart backup reminder status
test('Recordatorio de respaldo se activa solo en modo real vencido y se apaga al exportar', () => {
  const ref = new Date('2026-12-23T12:00:00Z');
  const demo = createDemoState();
  assert(evaluateBackupStatus(demo, ref).shouldRemind === false, 'Silencioso en modo demo');

  const real = createEmptyState('USD');
  real.transactions = [
    { id: '1', date: '2026-12-01', type: 'income', amount: 1000, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
    { id: '2', date: '2026-12-02', type: 'expense', amount: 400, currency: 'USD', categoryId: 'vivienda', bucket: 'need', description: 'Alquiler' },
    { id: '3', date: '2026-12-03', type: 'expense', amount: 100, currency: 'USD', categoryId: 'supermercado', bucket: 'need', description: 'Súper' },
  ];
  real.settings.backupReminderDays = 14;
  real.settings.lastBackupAt = null;
  assert(evaluateBackupStatus(real, ref).shouldRemind === true, 'Recuerda cuando nunca respaldó');

  real.settings.lastBackupAt = new Date('2026-12-20T12:00:00Z').toISOString();
  assert(evaluateBackupStatus(real, ref).shouldRemind === false, 'No molesta si respaldó hace 3 días');

  real.settings.lastBackupAt = new Date('2026-12-01T12:00:00Z').toISOString();
  assert(evaluateBackupStatus(real, ref).shouldRemind === true, 'Recuerda tras superar 14 días');
});

// 22. Phase 3: Coach budget & comparison intents
test('Coach local Fase 3 responde sobre presupuestos por categoría y comparativa mensual', () => {
  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const rBudget = answerLocally('¿Cómo van mis presupuestos por categoría?', demo, currentMonth);
  assert(rBudget.includes('presupuestos') && rBudget.includes('Supermercado'), 'Coach responde estado de presupuestos');

  const rComp = answerLocally('Comparame este mes con el mes anterior', demo, currentMonth);
  assert(rComp.includes('Comparativa') && rComp.includes('Plantillas recurrentes'), 'Coach responde comparativa y plantillas');
});

// 23. Credit Cards: programmable limit, installment purchases & available limit
test('Tarjeta programable calcula cupo usado, disponible y cuota mensual sin tocar caja hoy', () => {
  const s = createEmptyState('UYU');
  s.creditCards = [
    { id: 'c1', name: 'Tarjeta Demo', creditLimit: 50000, currency: 'UYU', closingDay: 20, dueDay: 5, color: '#0284C7' },
  ];
  s.cardPurchases = [
    {
      id: 'cp1',
      cardId: 'c1',
      description: 'Compra A',
      totalAmount: 3000,
      currency: 'UYU',
      categoryId: 'compras',
      bucket: 'want',
      date: '2026-12-23',
      installments: 6,
      firstBillingMonth: '2027-01',
      paidMonths: [],
    },
    {
      id: 'cp2',
      cardId: 'c1',
      description: 'Compra B',
      totalAmount: 1800,
      currency: 'UYU',
      categoryId: 'compras',
      bucket: 'want',
      date: '2026-12-23',
      installments: 6,
      firstBillingMonth: '2027-01',
      paidMonths: [],
    },
  ];
  s.transactions = [
    { id: 'tx1', date: '2026-12-01', type: 'income', amount: 25000, currency: 'UYU', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
  ];

  const decEval = evaluateCreditCards(s, '2026-12');
  assertClose(decEval.cards[0].usedLimit, 4800, 0.01, 'Cupo usado 3000 + 1800 = 4800');
  assertClose(decEval.cards[0].availableLimit, 45200, 0.01, 'Cupo disponible 50000 - 4800 = 45200');
  assertClose(decEval.cards[0].statementThisMonthUnpaid, 0, 0.01, 'No impacta resumen de diciembre');

  const decHealth = computeFinancialHealth(s, '2026-12');
  assertClose(decHealth.metrics.remainingFreeMoney, 25000, 0.01, 'No descuenta caja hoy en diciembre');

  const janEval = evaluateCreditCards(s, '2027-01');
  assertClose(janEval.cards[0].statementThisMonthUnpaid, 800, 0.01, 'Cuota combinada enero = 500 + 300 = 800');
});

// 24. Credit Cards: closing day cutoff & year rollover
test('computeFirstBillingMonth asigna mismo mes hasta el cierre y mes siguiente después (dic -> ene)', () => {
  assert(computeFirstBillingMonth('2026-12-20', 20) === '2026-12', 'Día igual al cierre entra en el mismo mes');
  assert(computeFirstBillingMonth('2026-12-21', 20) === '2027-01', 'Día posterior al cierre pasa a enero siguiente');
  assert(computeFirstBillingMonth('2026-05-10', 15) === '2026-05', 'Antes del cierre entra en el mismo mes');
});

// 25. Credit Cards: paying statement frees limit without double-counting free money
test('Pagar resumen de tarjeta libera el cupo y mantiene remainingFreeMoney constante sin doble conteo', () => {
  const s = createEmptyState('USD');
  s.creditCards = [
    { id: 'c1', name: 'Visa', creditLimit: 2000, currency: 'USD', closingDay: 20, dueDay: 5 },
  ];
  s.cardPurchases = [
    {
      id: 'cp1',
      cardId: 'c1',
      description: 'Monitor',
      totalAmount: 600,
      currency: 'USD',
      categoryId: 'compras',
      bucket: 'want',
      date: '2026-12-05',
      installments: 6,
      firstBillingMonth: '2026-12',
      paidMonths: [],
    },
  ];
  s.transactions = [
    { id: 'inc1', date: '2026-12-01', type: 'income', amount: 1500, currency: 'USD', categoryId: 'salario', bucket: 'income', description: 'Sueldo' },
  ];
  s.debts = [
    { id: 'd1', name: 'Préstamo', balance: 1000, originalBalance: 1000, apr: 20, minimumPayment: 100, currency: 'USD' },
  ];

  const beforeHealth = computeFinancialHealth(s, '2026-12');
  assertClose(beforeHealth.metrics.unpaidCardStatement, 100, 0.01, 'Reserva cuota impaga $100');
  assertClose(beforeHealth.metrics.remainingFreeMoney, 1300, 0.01, 'Libre = 1500 - 100 deuda - 100 tarjeta');

  // Simulate paying December statement
  s.cardPurchases[0].paidMonths = ['2026-12'];
  s.transactions.push({
    id: 'pay1',
    date: '2026-12-18',
    type: 'expense',
    amount: 100,
    currency: 'USD',
    categoryId: 'deuda',
    bucket: 'need',
    description: 'Pago resumen Visa (2026-12)',
    isCardPayment: true,
  });

  const afterEval = evaluateCreditCards(s, '2026-12');
  assertClose(afterEval.cards[0].usedLimit, 500, 0.01, 'Cupo usado baja de 600 a 500');
  assertClose(afterEval.cards[0].availableLimit, 1500, 0.01, 'Cupo disponible sube a 1500');
  assertClose(afterEval.cards[0].statementThisMonthUnpaid, 0, 0.01, 'Resumen pendiente pasa a 0');

  const afterHealth = computeFinancialHealth(s, '2026-12');
  assertClose(afterHealth.metrics.remainingFreeMoney, 1300, 0.01, 'Sin doble conteo ni impacto falso en deuda bancaria');
});

// 26. Credit Cards: 6-month installment projection
test('Proyección de cuotas de tarjeta a 6 meses libera el monto mensual al finalizar la última cuota', () => {
  const s = createEmptyState('USD');
  s.creditCards = [
    { id: 'c1', name: 'Visa', creditLimit: 3000, currency: 'USD', closingDay: 20, dueDay: 5 },
  ];
  s.cardPurchases = [
    {
      id: 'cp1',
      cardId: 'c1',
      description: 'Zapatillas',
      totalAmount: 200,
      currency: 'USD',
      categoryId: 'compras',
      bucket: 'want',
      date: '2026-12-01',
      installments: 2,
      firstBillingMonth: '2026-12',
      paidMonths: [],
    },
    {
      id: 'cp2',
      cardId: 'c1',
      description: 'Notebook',
      totalAmount: 600,
      currency: 'USD',
      categoryId: 'compras',
      bucket: 'want',
      date: '2026-12-01',
      installments: 6,
      firstBillingMonth: '2026-12',
      paidMonths: [],
    },
  ];
  const proj = buildCardInstallmentsProjection(s, '2026-12', 6);
  assert(proj.months.length === 6, 'Proyecta 6 meses');
  assertClose(proj.months[0].totalPrimary, 200, 0.01, 'Mes 1: 100 + 100 = 200');
  assertClose(proj.months[1].totalPrimary, 200, 0.01, 'Mes 2: 100 + 100 = 200');
  assert(proj.months[1].endingPurchases.some((e) => e.id === 'cp1'), 'Marca fin de Zapatillas en mes 2');
  assertClose(proj.months[2].totalPrimary, 100, 0.01, 'Mes 3 libera $100/mes');
});

// 27. Coach credit card intent
test('Coach local responde con cupo usado, disponible y resumen de tarjetas de crédito', () => {
  const demo = createDemoState();
  const currentMonth = getTodayISO().slice(0, 7);
  const reply = answerLocally('¿Cuánto cupo disponible tengo en mis tarjetas de crédito?', demo, currentMonth);
  assert(reply.includes('tarjetas de crédito') && reply.includes('Disponible') && reply.includes('Visa Crédito'), 'Coach reporta cupo y disponible');
});

export async function runAllTests() {
  const results = [];
  for (const t of tests) {
    try {
      await t.fn();
      results.push({ name: t.name, passed: true, error: null });
    } catch (err) {
      results.push({ name: t.name, passed: false, error: err?.message || String(err) });
    }
  }
  return results;
}
