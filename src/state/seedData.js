/**
 * Realistic Spanish demo dataset & clean starter state anchored to local today's date.
 */

import { DEFAULT_EXCHANGE_RATES, getTodayISO, shiftMonth } from './currencies.js';

export function createDefaultChallenges() {
  return [
    {
      id: 'ch_no_delivery',
      title: '7 días sin delivery',
      description: 'Cocinar o llevar vianda durante 7 días seguidos para cortar pedidos impulsivos.',
      targetDays: 7,
      estimatedMonthlySavingUSD: 75,
      active: true,
      completedDates: [],
      transferredAmountPrimary: 0,
    },
    {
      id: 'ch_sub_audit',
      title: 'Auditoría de suscripciones',
      description: 'Revisar todos los débitos automáticos y pausar al menos 1 servicio que casi no usás.',
      targetDays: 3,
      estimatedMonthlySavingUSD: 25,
      active: true,
      completedDates: [],
      transferredAmountPrimary: 0,
    },
    {
      id: 'ch_48h_rule',
      title: 'Regla de las 48 horas',
      description: 'Esperar 48 horas antes de cualquier compra no esencial mayor a USD 30.',
      targetDays: 14,
      estimatedMonthlySavingUSD: 60,
      active: false,
      completedDates: [],
      transferredAmountPrimary: 0,
    },
    {
      id: 'ch_pay_yourself',
      title: 'Ahorro el día de cobro',
      description: 'Separar tu ahorro apenas recibís tu ingreso antes de empezar a gastar.',
      targetDays: 3,
      estimatedMonthlySavingUSD: 150,
      active: false,
      completedDates: [],
      transferredAmountPrimary: 0,
    },
    {
      id: 'ch_weekly_10m',
      title: 'Revisión semanal de 10 minutos',
      description: 'Mirar tus movimientos una vez por semana sin juzgarte, solo para tomar claridad.',
      targetDays: 4,
      estimatedMonthlySavingUSD: 40,
      active: false,
      completedDates: [],
      transferredAmountPrimary: 0,
    },
  ];
}

function buildDate(monthKey, dayNum) {
  const [y, m] = monthKey.split('-').map(Number);
  const maxDay = new Date(y, m, 0).getDate();
  const clamped = Math.min(Math.max(1, dayNum), maxDay);
  return `${monthKey}-${String(clamped).padStart(2, '0')}`;
}

export function createDemoState() {
  const todayISO = getTodayISO();
  const currentMonth = todayISO.slice(0, 7);
  const todayDay = Number(todayISO.slice(8, 10));

  const months = [
    shiftMonth(currentMonth, -5),
    shiftMonth(currentMonth, -4),
    shiftMonth(currentMonth, -3),
    shiftMonth(currentMonth, -2),
    shiftMonth(currentMonth, -1),
    currentMonth,
  ];

  const transactions = [];
  let txIdx = 1;
  const pushTx = (monthKey, day, data) => {
    // Keep current month dates <= today so demo looks natural on any day of the month.
    const safeDay = monthKey === currentMonth ? Math.min(day, Math.max(1, todayDay)) : day;
    transactions.push({
      id: `demo_tx_${txIdx++}`,
      date: buildDate(monthKey, safeDay),
      isRecurring: false,
      note: '',
      ...data,
    });
  };

  months.forEach((mKey, idx) => {
    const isCurrent = idx === months.length - 1;
    // Income
    pushTx(mKey, 1, {
      type: 'income',
      amount: 2450,
      currency: 'USD',
      categoryId: 'salario',
      bucket: 'income',
      description: 'Sueldo mensual neto',
      isRecurring: true,
    });

    if (idx % 2 === 1) {
      pushTx(mKey, 12, {
        type: 'income',
        amount: 340 + idx * 15,
        currency: 'USD',
        categoryId: 'freelance',
        bucket: 'income',
        description: 'Proyecto freelance diseño',
      });
    }

    // Core needs
    pushTx(mKey, 2, {
      type: 'expense',
      amount: 760,
      currency: 'USD',
      categoryId: 'vivienda',
      bucket: 'need',
      description: 'Alquiler y gastos comunes',
      isRecurring: true,
    });
    pushTx(mKey, 5, {
      type: 'expense',
      amount: 78 + (idx % 3) * 6,
      currency: 'USD',
      categoryId: 'vivienda',
      bucket: 'need',
      description: 'Luz, agua e internet fibra',
      isRecurring: true,
    });
    pushTx(mKey, 4, {
      type: 'expense',
      amount: 185 + idx * 4,
      currency: 'USD',
      categoryId: 'supermercado',
      bucket: 'need',
      description: 'Supermercado compra quincenal',
    });
    if (!isCurrent || todayDay >= 14) {
      pushTx(mKey, 14, {
        type: 'expense',
        amount: 148,
        currency: 'USD',
        categoryId: 'supermercado',
        bucket: 'need',
        description: 'Supermercado y verdulería',
      });
    }
    pushTx(mKey, 7, {
      type: 'expense',
      amount: 54,
      currency: 'USD',
      categoryId: 'transporte',
      bucket: 'need',
      description: 'Carga tarjeta transporte y nafta',
    });

    // Debt minimum payments
    pushTx(mKey, 8, {
      type: 'expense',
      amount: 145,
      currency: 'USD',
      categoryId: 'deuda',
      bucket: 'need',
      description: 'Pago mínimo Tarjeta Visa',
      isRecurring: true,
    });

    // Subscriptions (appear across months for automatic detection)
    pushTx(mKey, 3, {
      type: 'expense',
      amount: 14.99,
      currency: 'USD',
      categoryId: 'suscripciones',
      bucket: 'want',
      description: 'Spotify Duo',
      isRecurring: true,
    });
    pushTx(mKey, 6, {
      type: 'expense',
      amount: 15.99,
      currency: 'USD',
      categoryId: 'suscripciones',
      bucket: 'want',
      description: 'Netflix Plan Estándar',
      isRecurring: true,
    });
    pushTx(mKey, 9, {
      type: 'expense',
      amount: 38,
      currency: 'USD',
      categoryId: 'suscripciones',
      bucket: 'want',
      description: 'Gimnasio Fit Club',
      isRecurring: true,
    });
    pushTx(mKey, 11, {
      type: 'expense',
      amount: 9.99,
      currency: 'USD',
      categoryId: 'suscripciones',
      bucket: 'want',
      description: 'iCloud+ y almacenamiento',
      isRecurring: true,
    });

    // Ant expenses & lifestyle wants
    pushTx(mKey, 3, {
      type: 'expense',
      amount: 6.2,
      currency: 'USD',
      categoryId: 'cafe_snacks',
      bucket: 'want',
      description: 'Café de especialidad',
    });
    pushTx(mKey, 6, {
      type: 'expense',
      amount: 13.5,
      currency: 'USD',
      categoryId: 'restaurantes',
      bucket: 'want',
      description: 'PedidosYa almuerzo',
    });
    pushTx(mKey, 8, {
      type: 'expense',
      amount: 5.5,
      currency: 'USD',
      categoryId: 'cafe_snacks',
      bucket: 'want',
      description: 'Café de especialidad',
    });
    pushTx(mKey, 10, {
      type: 'expense',
      amount: 11.8,
      currency: 'USD',
      categoryId: 'transporte',
      bucket: 'want',
      description: 'Uber viaje corto',
    });
    pushTx(mKey, 12, {
      type: 'expense',
      amount: 14.2,
      currency: 'USD',
      categoryId: 'restaurantes',
      bucket: 'want',
      description: 'PedidosYa cena rápida',
    });
    if (!isCurrent || todayDay >= 13) {
      pushTx(mKey, 13, {
        type: 'expense',
        amount: 4.8,
        currency: 'USD',
        categoryId: 'cafe_snacks',
        bucket: 'want',
        description: 'Kiosco snacks tarde',
      });
    }

    // Multicurrency example in current month
    if (isCurrent) {
      pushTx(mKey, 9, {
        type: 'expense',
        amount: 24,
        currency: 'EUR',
        categoryId: 'educacion',
        bucket: 'need',
        description: 'Libro finanzas prácticas (EUR)',
      });
      pushTx(mKey, 11, {
        type: 'expense',
        amount: 1950,
        currency: 'UYU',
        categoryId: 'restaurantes',
        bucket: 'want',
        description: 'Cena con amigos (UYU)',
      });
    } else {
      pushTx(mKey, 19, {
        type: 'expense',
        amount: 65 + (idx % 2) * 20,
        currency: 'USD',
        categoryId: 'ocio',
        bucket: 'want',
        description: 'Cine y salidas fin de semana',
      });
      pushTx(mKey, 22, {
        type: 'expense',
        amount: 42,
        currency: 'USD',
        categoryId: 'compras',
        bucket: 'want',
        description: 'Compras personales varias',
      });
    }

    // Savings transfer
    pushTx(mKey, 4, {
      type: 'saving',
      amount: 280,
      currency: 'USD',
      categoryId: 'fondo_emergencia',
      bucket: 'saving',
      description: 'Aporte Fondo de Emergencia',
      isRecurring: true,
    });
  });

  const challenges = createDefaultChallenges();
  // Seed recent streak days for the active challenge
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const twoDaysAgoDate = new Date();
  twoDaysAgoDate.setDate(twoDaysAgoDate.getDate() - 2);
  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  challenges[0].completedDates = [fmt(twoDaysAgoDate), fmt(yesterdayDate)];
  challenges[1].completedDates = [fmt(yesterdayDate)];

  const nowMs = Date.now();
  const isoFromOffsetHours = (hours) => new Date(nowMs + hours * 3600000).toISOString();

  // Align mood check-ins with current-month demo spending days (ensuring distinct dates when todayDay < 12)
  const moodDatesUsed = new Set();
  const pickDistinctDay = (preferredDay) => {
    let candidate = Math.min(preferredDay, Math.max(1, todayDay));
    while (moodDatesUsed.has(candidate) && candidate > 1) candidate -= 1;
    while (moodDatesUsed.has(candidate) && candidate < todayDay) candidate += 1;
    moodDatesUsed.add(candidate);
    return buildDate(currentMonth, candidate);
  };

  const pulseCheckIns = [
    {
      id: 'pulse_demo_1',
      date: pickDistinctDay(12),
      mood: 'impulsivo',
      note: 'Cansancio a la noche y compra rápida desde el celular.',
    },
    {
      id: 'pulse_demo_2',
      date: pickDistinctDay(7),
      mood: 'tranquilo',
      note: 'Semana ordenada, respetando el presupuesto diario.',
    },
    {
      id: 'pulse_demo_3',
      date: pickDistinctDay(6),
      mood: 'estresado',
      note: 'Día largo de trabajo, pedí delivery sin pensarlo.',
    },
    {
      id: 'pulse_demo_4',
      date: pickDistinctDay(4),
      mood: 'control',
      note: 'Aporté al fondo de emergencia y organicé compras.',
    },
  ];

  const coolingItems = [
    {
      id: 'cool_demo_ready',
      description: 'Auriculares Bluetooth',
      amount: 110,
      currency: 'USD',
      installments: 1,
      note: 'Vi una promo online',
      createdAt: isoFromOffsetHours(-54),
      unlockAt: isoFromOffsetHours(-6),
      status: 'waiting',
      resolvedAt: null,
      redirectTargetType: null,
      redirectTargetName: '',
      savedDaysEstimate: 0,
      savedInterestEstimate: 0,
    },
    {
      id: 'cool_demo_wait',
      description: 'Zapatillas edición limitada',
      amount: 180,
      currency: 'USD',
      installments: 6,
      note: 'En 6 cuotas sin interés',
      createdAt: isoFromOffsetHours(-14),
      unlockAt: isoFromOffsetHours(34),
      status: 'waiting',
      resolvedAt: null,
      redirectTargetType: null,
      redirectTargetName: '',
      savedDaysEstimate: 0,
      savedInterestEstimate: 0,
    },
    {
      id: 'cool_demo_hist',
      description: 'Cafetera espresso',
      amount: 95,
      currency: 'USD',
      installments: 1,
      note: '',
      createdAt: isoFromOffsetHours(-7 * 24),
      unlockAt: isoFromOffsetHours(-5 * 24),
      status: 'redirected',
      resolvedAt: isoFromOffsetHours(-5 * 24),
      redirectTargetType: 'debt',
      redirectTargetName: 'Tarjeta Visa',
      savedDaysEstimate: 12,
      savedInterestEstimate: 34,
    },
  ];

  return {
    version: 1,
    isDemoMode: true,
    settings: {
      primaryCurrency: 'USD',
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      emergencyMonthsTarget: 6,
      antExpenseThresholdUSD: 15,
      paydayDay: 1,
      theme: 'system',
      dashboardFocus: 'auto',
      lastBackupAt: null,
      backupReminderDays: 14,
    },
    customCategories: [],
    categoryBudgets: {
      supermercado: { limit: 360, currency: 'USD' },
      restaurantes: { limit: 100, currency: 'USD' },
      cafe_snacks: { limit: 30, currency: 'USD' },
    },
    recurringTemplates: [
      {
        id: 'tpl_demo_sueldo',
        description: 'Sueldo mensual neto',
        type: 'income',
        amount: 2450,
        currency: 'USD',
        categoryId: 'salario',
        bucket: 'income',
        dayOfMonth: 1,
        active: true,
        note: '',
        appliedMonths: [currentMonth],
      },
      {
        id: 'tpl_demo_alquiler',
        description: 'Alquiler y gastos comunes',
        type: 'expense',
        amount: 760,
        currency: 'USD',
        categoryId: 'vivienda',
        bucket: 'need',
        dayOfMonth: 2,
        active: true,
        note: '',
        appliedMonths: [currentMonth],
      },
      {
        id: 'tpl_demo_spotify',
        description: 'Spotify Duo',
        type: 'expense',
        amount: 14.99,
        currency: 'USD',
        categoryId: 'suscripciones',
        bucket: 'want',
        dayOfMonth: 3,
        active: true,
        note: '',
        appliedMonths: [currentMonth],
      },
      {
        id: 'tpl_demo_netflix',
        description: 'Netflix Plan Estándar',
        type: 'expense',
        amount: 15.99,
        currency: 'USD',
        categoryId: 'suscripciones',
        bucket: 'want',
        dayOfMonth: 6,
        active: true,
        note: '',
        appliedMonths: [currentMonth],
      },
      {
        id: 'tpl_demo_seguro',
        description: 'Seguro hogar / respaldo',
        type: 'expense',
        amount: 28,
        currency: 'USD',
        categoryId: 'vivienda',
        bucket: 'need',
        dayOfMonth: 25,
        active: true,
        note: 'Plantilla pendiente para aplicar',
        appliedMonths: [],
      },
    ],
    transactions,
    goals: [
      {
        id: 'goal_emergency',
        name: 'Fondo de Emergencia',
        targetAmount: 6600,
        currentAmount: 2450,
        currency: 'USD',
        targetDate: `${Number(currentMonth.slice(0, 4)) + 1}-08-01`,
        isEmergencyFund: true,
      },
      {
        id: 'goal_travel',
        name: 'Viaje de descanso sin deudas',
        targetAmount: 1800,
        currentAmount: 720,
        currency: 'USD',
        targetDate: `${Number(currentMonth.slice(0, 4)) + 1}-03-15`,
        isEmergencyFund: false,
      },
      {
        id: 'goal_invest',
        name: 'Portafolio inicial ETF / Reserva',
        targetAmount: 3000,
        currentAmount: 600,
        currency: 'USD',
        targetDate: `${Number(currentMonth.slice(0, 4)) + 1}-12-01`,
        isEmergencyFund: false,
      },
    ],
    debts: [
      {
        id: 'debt_visa',
        name: 'Tarjeta Visa',
        balance: 2150,
        originalBalance: 2800,
        apr: 42,
        minimumPayment: 95,
        currency: 'USD',
        dueDay: 10,
        totalInstallments: null,
        paidInstallments: 0,
        paymentHistory: [],
      },
      {
        id: 'debt_notebook',
        name: 'Cuotas Notebook',
        balance: 680,
        originalBalance: 1080,
        apr: 18,
        minimumPayment: 65,
        currency: 'USD',
        dueDay: 15,
        totalInstallments: 12,
        paidInstallments: 5,
        paymentHistory: [],
      },
      {
        id: 'debt_personal',
        name: 'Préstamo Personal',
        balance: 3200,
        originalBalance: 4500,
        apr: 26,
        minimumPayment: 135,
        currency: 'USD',
        dueDay: 5,
        totalInstallments: 36,
        paidInstallments: 11,
        paymentHistory: [],
      },
    ],
    challenges,
    pulseCheckIns,
    coolingItems,
    weeklyCheckIns: [],
    subscriptionFlags: {
      'icloud+ y almacenamiento': 'review',
    },
    debtExtraMonthly: 120,
    creditCards: [
      {
        id: 'card_demo_visa',
        name: 'Visa Crédito',
        creditLimit: 2500,
        currency: 'USD',
        closingDay: 20,
        dueDay: 5,
        color: '#0284C7',
        note: 'Tarjeta principal de ejemplo',
      },
    ],
    cardPurchases: [
      {
        id: 'cp_demo_1',
        cardId: 'card_demo_visa',
        description: 'Electrodoméstico cocina',
        totalAmount: 480,
        currency: 'USD',
        categoryId: 'compras',
        bucket: 'want',
        date: buildDate(shiftMonth(currentMonth, -3), 10),
        installments: 12,
        firstBillingMonth: shiftMonth(currentMonth, -3),
        paidMonths: [
          shiftMonth(currentMonth, -3),
          shiftMonth(currentMonth, -2),
          shiftMonth(currentMonth, -1),
        ],
        note: '12 cuotas sin recargo',
      },
      {
        id: 'cp_demo_2',
        cardId: 'card_demo_visa',
        description: 'Indumentaria temporada',
        totalAmount: 300,
        currency: 'USD',
        categoryId: 'compras',
        bucket: 'want',
        date: buildDate(currentMonth, Math.min(25, todayDay)),
        installments: 6,
        firstBillingMonth: shiftMonth(currentMonth, 1),
        paidMonths: [],
        note: 'Primera cuota el próximo resumen',
      },
    ],
  };
}

export function createEmptyState(primaryCurrency = 'USD') {
  return {
    version: 1,
    isDemoMode: false,
    settings: {
      primaryCurrency,
      exchangeRates: { ...DEFAULT_EXCHANGE_RATES },
      emergencyMonthsTarget: 6,
      antExpenseThresholdUSD: 15,
      paydayDay: 1,
      theme: 'system',
      dashboardFocus: 'auto',
      lastBackupAt: null,
      backupReminderDays: 14,
    },
    customCategories: [],
    categoryBudgets: {},
    recurringTemplates: [],
    transactions: [],
    goals: [
      {
        id: 'goal_emergency',
        name: 'Fondo de Emergencia',
        targetAmount: 3000,
        currentAmount: 0,
        currency: primaryCurrency,
        targetDate: '',
        isEmergencyFund: true,
      },
    ],
    debts: [],
    challenges: createDefaultChallenges().map((c) => ({
      ...c,
      active: false,
      completedDates: [],
      transferredAmountPrimary: 0,
    })),
    pulseCheckIns: [],
    coolingItems: [],
    weeklyCheckIns: [],
    subscriptionFlags: {},
    debtExtraMonthly: 50,
    creditCards: [],
    cardPurchases: [],
  };
}
