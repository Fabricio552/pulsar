/**
 * Pure SVG responsive charts for Financial Health, Cashflow, Category Donut,
 * 50/30/20 distribution, and Debt Payoff Curves.
 */

import { escapeHtml, formatMoney } from '../state/currencies.js';

export function renderScoreGauge(score, tier) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const r = 74;
  const cx = 100;
  const cy = 96;
  // 220 degree arc from 160deg to 380deg (in radians)
  const startAngle = (160 * Math.PI) / 180;
  const sweepAngle = (220 * Math.PI) / 180;
  const endAngle = startAngle + sweepAngle;

  const polar = (angle) => ({
    x: cx + r * Math.cos(angle),
    y: cy + r * Math.sin(angle),
  });

  const start = polar(startAngle);
  const end = polar(endAngle);
  const arcLength = r * sweepAngle;
  const filledLength = (clamped / 100) * arcLength;

  const trackPath = `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 1 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;

  return `
    <div class="gauge-wrap">
      <svg class="score-gauge" viewBox="0 0 200 164" role="img" aria-label="Score de salud financiera: ${clamped} de 100, ${escapeHtml(tier.label)}">
        <path
          d="${trackPath}"
          fill="none"
          stroke="var(--border-subtle)"
          stroke-width="14"
          stroke-linecap="round"
        />
        <path
          d="${trackPath}"
          fill="none"
          stroke="${escapeHtml(tier.color)}"
          stroke-width="14"
          stroke-linecap="round"
          stroke-dasharray="${filledLength.toFixed(2)} ${arcLength.toFixed(2)}"
        />
        <text x="100" y="92" text-anchor="middle" class="gauge-score-text">${clamped}</text>
        <text x="100" y="114" text-anchor="middle" class="gauge-sub-text">de 100 pts</text>
      </svg>
      <div class="tier-pill" style="--tier-color: ${escapeHtml(tier.color)}">
        <span class="tier-dot"></span>
        <span>${escapeHtml(tier.label)}</span>
      </div>
    </div>
  `;
}

export function renderCashflowChart(monthlySeries, primaryCurrency) {
  if (!monthlySeries || !monthlySeries.length) {
    return '<div class="empty-chart">Sin datos suficientes para graficar.</div>';
  }

  const maxVal = Math.max(
    100,
    ...monthlySeries.flatMap((m) => [m.income || 0, m.expenses || 0])
  );

  const width = 560;
  const height = 220;
  const padL = 14;
  const padR = 14;
  const padT = 18;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / monthlySeries.length;
  const barW = Math.min(24, slotW * 0.28);

  const gridLines = [0.25, 0.5, 0.75, 1]
    .map((frac) => {
      const y = padT + plotH * (1 - frac);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(1)}" stroke="var(--border-subtle)" stroke-dasharray="3 4" />`;
    })
    .join('');

  const bars = monthlySeries
    .map((m, idx) => {
      const centerX = padL + slotW * idx + slotW / 2;
      const incH = Math.max(2, (m.income / maxVal) * plotH);
      const expH = Math.max(2, (m.expenses / maxVal) * plotH);
      const incY = padT + plotH - incH;
      const expY = padT + plotH - expH;

      const incLabel = formatMoney(m.income, primaryCurrency);
      const expLabel = formatMoney(m.expenses, primaryCurrency);
      const netLabel = formatMoney(m.net, primaryCurrency, { showSign: true });

      return `
        <g class="chart-group">
          <title>${escapeHtml(m.label)} — Ingresos: ${escapeHtml(incLabel)} | Gastos: ${escapeHtml(expLabel)} | Neto: ${escapeHtml(netLabel)}</title>
          <rect x="${(centerX - barW - 2).toFixed(1)}" y="${incY.toFixed(1)}" width="${barW}" height="${incH.toFixed(1)}" rx="5" fill="#10B981" />
          <rect x="${(centerX + 2).toFixed(1)}" y="${expY.toFixed(1)}" width="${barW}" height="${expH.toFixed(1)}" rx="5" fill="#F97316" fill-opacity="0.88" />
          <text x="${centerX.toFixed(1)}" y="${height - 10}" text-anchor="middle" class="chart-axis-label">${escapeHtml(m.label)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <div class="chart-container">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Flujo mensual de ingresos vs gastos de los últimos 6 meses">
        ${gridLines}
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        ${bars}
      </svg>
      <div class="chart-legend">
        <span><i class="legend-dot" style="background:#10B981"></i> Ingresos</span>
        <span><i class="legend-dot" style="background:#F97316"></i> Gastos</span>
      </div>
    </div>
  `;
}

export function renderCategoryDonut(categoryBreakdown, primaryCurrency) {
  const total = (categoryBreakdown || []).reduce((s, c) => s + c.amount, 0);
  if (!categoryBreakdown || !categoryBreakdown.length || total <= 0) {
    return '<div class="empty-chart">No hay gastos registrados en este mes.</div>';
  }

  const topItems = categoryBreakdown.slice(0, 6);
  const restAmount = categoryBreakdown.slice(6).reduce((s, c) => s + c.amount, 0);
  const slices =
    restAmount > 0
      ? [
          ...topItems,
          {
            categoryId: 'rest',
            name: 'Otras categorías',
            color: '#94A3B8',
            amount: restAmount,
            percent: (restAmount / total) * 100,
          },
        ]
      : topItems;

  const r = 62;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  const segments = slices
    .map((slice) => {
      const segLen = (slice.amount / total) * circumference;
      const dash = `${Math.max(0, segLen - 1.5).toFixed(2)} ${circumference.toFixed(2)}`;
      const segOffset = (-offset).toFixed(2);
      offset += segLen;
      return `
        <circle
          cx="90"
          cy="90"
          r="${r}"
          fill="none"
          stroke="${escapeHtml(slice.color)}"
          stroke-width="22"
          stroke-dasharray="${dash}"
          stroke-dashoffset="${segOffset}"
          transform="rotate(-90 90 90)"
        >
          <title>${escapeHtml(slice.name)}: ${escapeHtml(formatMoney(slice.amount, primaryCurrency))} (${Math.round(slice.percent)}%)</title>
        </circle>
      `;
    })
    .join('');

  const legend = slices
    .map(
      (s) => `
      <li class="donut-legend-item">
        <span class="donut-legend-left">
          <i class="legend-dot" style="background:${escapeHtml(s.color)}"></i>
          <span>${escapeHtml(s.name)}</span>
        </span>
        <span class="donut-legend-val money">${escapeHtml(formatMoney(s.amount, primaryCurrency))} <small>(${Math.round(s.percent)}%)</small></span>
      </li>
    `
    )
    .join('');

  return `
    <div class="donut-layout">
      <svg viewBox="0 0 180 180" class="donut-svg" role="img" aria-label="Distribución de gastos por categoría">
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="var(--border-subtle)" stroke-width="22" />
        ${segments}
        <text x="90" y="85" text-anchor="middle" class="donut-total-label">Total</text>
        <text x="90" y="104" text-anchor="middle" class="donut-total-val money">${escapeHtml(formatMoney(total, primaryCurrency, { compact: true }))}</text>
      </svg>
      <ul class="donut-legend">${legend}</ul>
    </div>
  `;
}

export function renderRule503020Bar(buckets, primaryCurrency) {
  const total = Math.max(1, buckets.needPct + buckets.wantPct + buckets.savingPct);
  const nW = ((buckets.needPct / total) * 100).toFixed(1);
  const wW = ((buckets.wantPct / total) * 100).toFixed(1);
  const sW = ((buckets.savingPct / total) * 100).toFixed(1);

  return `
    <div class="rule-bars">
      <div class="rule-row">
        <div class="rule-row-head">
          <span>Tu distribución actual</span>
          <span class="num">${Math.round(buckets.needPct)}% / ${Math.round(buckets.wantPct)}% / ${Math.round(buckets.savingPct)}%</span>
        </div>
        <div class="stacked-bar" aria-label="Distribución actual 50 30 20">
          <div class="seg seg-need" style="width:${nW}%" title="Necesidades: ${escapeHtml(formatMoney(buckets.need, primaryCurrency))}"></div>
          <div class="seg seg-want" style="width:${wW}%" title="Deseos: ${escapeHtml(formatMoney(buckets.want, primaryCurrency))}"></div>
          <div class="seg seg-save" style="width:${sW}%" title="Ahorro: ${escapeHtml(formatMoney(buckets.saving, primaryCurrency))}"></div>
        </div>
      </div>
      <div class="rule-row">
        <div class="rule-row-head muted">
          <span>Referencia saludable (50 / 30 / 20)</span>
          <span class="num">50% / 30% / 20%</span>
        </div>
        <div class="stacked-bar stacked-bar-ref" aria-hidden="true">
          <div class="seg seg-need" style="width:50%"></div>
          <div class="seg seg-want" style="width:30%"></div>
          <div class="seg seg-save" style="width:20%"></div>
        </div>
      </div>
      <div class="chart-legend">
        <span><i class="legend-dot seg-need"></i> Necesidades (${escapeHtml(formatMoney(buckets.need, primaryCurrency, { compact: true }))})</span>
        <span><i class="legend-dot seg-want"></i> Deseos (${escapeHtml(formatMoney(buckets.want, primaryCurrency, { compact: true }))})</span>
        <span><i class="legend-dot seg-save"></i> Ahorro (${escapeHtml(formatMoney(buckets.saving, primaryCurrency, { compact: true }))})</span>
      </div>
    </div>
  `;
}

export function renderDebtCurveChart(sim, primaryCurrency) {
  if (!sim || !sim.activeCount) {
    return '<div class="empty-chart">Agregá al menos una deuda activa para visualizar la curva de salida.</div>';
  }

  const maxMonths = Math.max(
    sim.minimumOnly.schedule.length - 1,
    sim.snowball.schedule.length - 1,
    sim.avalanche.schedule.length - 1,
    1
  );
  const displayMaxMonths = Math.min(maxMonths, 120);
  const maxBalance = Math.max(100, sim.totalDebtBalance);

  const width = 560;
  const height = 210;
  const padL = 14;
  const padR = 14;
  const padT = 16;
  const padB = 30;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const toPoints = (schedule) => {
    const pts = [];
    const limit = Math.min(schedule.length - 1, displayMaxMonths);
    for (let m = 0; m <= limit; m += 1) {
      const x = padL + (m / displayMaxMonths) * plotW;
      const y = padT + plotH * (1 - Math.min(1, Math.max(0, schedule[m] / maxBalance)));
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return `
    <div class="chart-container">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Curva de reducción de deuda comparando Solo Mínimos, Bola de Nieve y Avalancha">
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${width - padR}" y2="${padT + plotH * 0.5}" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
        <polyline fill="none" stroke="#94A3B8" stroke-width="2" stroke-dasharray="5 4" points="${toPoints(sim.minimumOnly.schedule)}" />
        <polyline fill="none" stroke="#6366F1" stroke-width="2.5" points="${toPoints(sim.snowball.schedule)}" />
        <polyline fill="none" stroke="#0D9468" stroke-width="3" points="${toPoints(sim.avalanche.schedule)}" />
        <text x="${padL}" y="${height - 8}" class="chart-axis-label">Hoy (${escapeHtml(formatMoney(maxBalance, primaryCurrency, { compact: true }))})</text>
        <text x="${width - padR}" y="${height - 8}" text-anchor="end" class="chart-axis-label">Mes ${displayMaxMonths}</text>
      </svg>
      <div class="chart-legend">
        <span><i class="legend-dot" style="background:#0D9468"></i> Avalancha (${sim.avalanche.months}m)</span>
        <span><i class="legend-dot" style="background:#6366F1"></i> Bola de nieve (${sim.snowball.months}m)</span>
        <span><i class="legend-dot" style="background:#94A3B8"></i> Solo mínimos (${sim.minimumOnly.months}m)</span>
      </div>
    </div>
  `;
}
