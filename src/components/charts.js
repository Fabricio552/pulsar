/**
 * Interactive pure SVG charts for Financial Health, Cashflow, Category Donut,
 * 50/30/20 distribution, and Debt Payoff Curves (hover, keyboard focus & touch).
 */

import { escapeHtml, formatMoney } from '../state/currencies.js';

export function renderScoreGauge(score, tier) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const r = 74;
  const cx = 100;
  const cy = 96;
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
      const slotX = padL + slotW * idx;
      const centerX = slotX + slotW / 2;
      const incH = Math.max(2, (m.income / maxVal) * plotH);
      const expH = Math.max(2, (m.expenses / maxVal) * plotH);
      const incY = padT + plotH - incH;
      const expY = padT + plotH - expH;

      const incLabel = formatMoney(m.income, primaryCurrency);
      const expLabel = formatMoney(m.expenses, primaryCurrency);
      const netLabel = formatMoney(m.net, primaryCurrency, { showSign: true });
      const savingsPct = m.income > 0 ? Math.round((m.net / m.income) * 100) : 0;

      return `
        <g class="chart-group" data-slot-idx="${idx}">
          <rect class="chart-col-highlight" x="${(slotX + 3).toFixed(1)}" y="${padT - 4}" width="${(slotW - 6).toFixed(1)}" height="${plotH + 4}" rx="8" />
          <rect class="chart-bar" x="${(centerX - barW - 2).toFixed(1)}" y="${incY.toFixed(1)}" width="${barW}" height="${incH.toFixed(1)}" rx="5" fill="#10B981" />
          <rect class="chart-bar" x="${(centerX + 2).toFixed(1)}" y="${expY.toFixed(1)}" width="${barW}" height="${expH.toFixed(1)}" rx="5" fill="#F97316" fill-opacity="0.9" />
          <text x="${centerX.toFixed(1)}" y="${height - 10}" text-anchor="middle" class="chart-axis-label">${escapeHtml(m.label)}</text>
          <rect
            class="chart-hit"
            x="${slotX.toFixed(1)}"
            y="${padT - 6}"
            width="${slotW.toFixed(1)}"
            height="${height - padT + 2}"
            rx="8"
            tabindex="0"
            role="button"
            aria-label="${escapeHtml(m.label)}: Ingresos ${escapeHtml(incLabel)}, Gastos ${escapeHtml(expLabel)}, Neto ${escapeHtml(netLabel)}"
            data-label="${escapeHtml(m.label)}"
            data-income="${escapeHtml(incLabel)}"
            data-expenses="${escapeHtml(expLabel)}"
            data-net="${escapeHtml(netLabel)}"
            data-net-pos="${m.net >= 0 ? '1' : '0'}"
            data-savings-pct="${savingsPct}"
          />
        </g>
      `;
    })
    .join('');

  return `
    <div class="chart-container" data-chart="cashflow">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart" role="img" aria-label="Flujo mensual interactivo de ingresos vs gastos de los últimos 6 meses">
        ${gridLines}
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        ${bars}
      </svg>
      <div class="chart-tooltip" role="status" aria-live="polite" hidden></div>
      <div class="chart-legend">
        <span><i class="legend-dot" style="background:#10B981"></i> Ingresos</span>
        <span><i class="legend-dot" style="background:#F97316"></i> Gastos</span>
        <span class="muted small chart-hint">Pasá el mouse o tocá un mes</span>
      </div>
    </div>
  `;
}

function truncateLabel(str, maxLen = 13) {
  const s = String(str || '');
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

export function renderCategoryDonut(categoryBreakdown, primaryCurrency, budgetsByCatId = null) {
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

  const totalCompact = formatMoney(total, primaryCurrency, { compact: true });
  const r = 62;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  const getBudgetNote = (catId) => {
    const b = budgetsByCatId && budgetsByCatId[catId];
    if (!b) return '';
    const pct = Math.round(b.pct);
    const limitFmt = formatMoney(b.limitPrimary, primaryCurrency);
    const tag = b.status === 'over' ? 'Tope superado' : b.status === 'warn' ? 'Cerca del tope' : 'En presupuesto';
    return `${tag}: ${pct}% de ${limitFmt}`;
  };

  const segments = slices
    .map((slice, idx) => {
      const segLen = (slice.amount / total) * circumference;
      const dash = `${Math.max(0, segLen - 1.5).toFixed(2)} ${circumference.toFixed(2)}`;
      const segOffset = (-offset).toFixed(2);
      offset += segLen;
      const amtFmt = formatMoney(slice.amount, primaryCurrency);
      const amtCompact = formatMoney(slice.amount, primaryCurrency, { compact: true });
      const pctRound = Math.round(slice.percent);
      const budgetNote = getBudgetNote(slice.categoryId);

      return `
        <circle
          class="donut-seg"
          cx="90"
          cy="90"
          r="${r}"
          fill="none"
          stroke="${escapeHtml(slice.color)}"
          stroke-width="22"
          stroke-dasharray="${dash}"
          stroke-dashoffset="${segOffset}"
          transform="rotate(-90 90 90)"
          tabindex="0"
          role="button"
          aria-label="${escapeHtml(slice.name)}: ${escapeHtml(amtFmt)} (${pctRound}%)"
          data-slice-idx="${idx}"
          data-name="${escapeHtml(slice.name)}"
          data-short-name="${escapeHtml(truncateLabel(slice.name))}"
          data-amount="${escapeHtml(amtFmt)}"
          data-amount-compact="${escapeHtml(amtCompact)}"
          data-pct="${pctRound}"
          data-color="${escapeHtml(slice.color)}"
          data-budget-note="${escapeHtml(budgetNote)}"
        />
      `;
    })
    .join('');

  const legend = slices
    .map((s, idx) => {
      const amtFmt = formatMoney(s.amount, primaryCurrency);
      const amtCompact = formatMoney(s.amount, primaryCurrency, { compact: true });
      const pctRound = Math.round(s.percent);
      const budgetNote = getBudgetNote(s.categoryId);
      const budgetInfo = budgetsByCatId && budgetsByCatId[s.categoryId];
      const budgetBadge = budgetInfo
        ? `<span class="badge ${budgetInfo.status === 'over' ? 'badge-danger' : budgetInfo.status === 'warn' ? 'badge-warn' : 'badge-ok'}" style="padding:1px 6px;font-size:0.68rem;">${Math.round(budgetInfo.pct)}%</span>`
        : '';

      return `
        <li
          class="donut-legend-item"
          tabindex="0"
          role="button"
          data-slice-idx="${idx}"
          data-name="${escapeHtml(s.name)}"
          data-short-name="${escapeHtml(truncateLabel(s.name))}"
          data-amount="${escapeHtml(amtFmt)}"
          data-amount-compact="${escapeHtml(amtCompact)}"
          data-pct="${pctRound}"
          data-color="${escapeHtml(s.color)}"
          data-budget-note="${escapeHtml(budgetNote)}"
        >
          <span class="donut-legend-left">
            <i class="legend-dot" style="background:${escapeHtml(s.color)}"></i>
            <span>${escapeHtml(s.name)}</span>
            ${budgetBadge}
          </span>
          <span class="donut-legend-val money">${escapeHtml(amtFmt)} <small>(${pctRound}%)</small></span>
        </li>
      `;
    })
    .join('');

  return `
    <div class="donut-layout" data-chart="donut" data-default-label="Total" data-default-val="${escapeHtml(totalCompact)}">
      <svg viewBox="0 0 180 180" class="donut-svg" role="img" aria-label="Distribución interactiva de gastos por categoría">
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="var(--border-subtle)" stroke-width="22" />
        ${segments}
        <text x="90" y="84" text-anchor="middle" class="donut-total-label">Total</text>
        <text x="90" y="103" text-anchor="middle" class="donut-total-val money">${escapeHtml(totalCompact)}</text>
        <text x="90" y="118" text-anchor="middle" class="donut-center-pct"></text>
      </svg>
      <ul class="donut-legend">${legend}</ul>
      <div class="chart-tooltip" role="status" aria-live="polite" hidden></div>
    </div>
  `;
}

export function renderRule503020Bar(buckets, primaryCurrency) {
  const total = Math.max(1, buckets.needPct + buckets.wantPct + buckets.savingPct);
  const nW = ((buckets.needPct / total) * 100).toFixed(1);
  const wW = ((buckets.wantPct / total) * 100).toFixed(1);
  const sW = ((buckets.savingPct / total) * 100).toFixed(1);

  const nPct = Math.round(buckets.needPct);
  const wPct = Math.round(buckets.wantPct);
  const sPct = Math.round(buckets.savingPct);

  const nFmt = formatMoney(buckets.need, primaryCurrency);
  const wFmt = formatMoney(buckets.want, primaryCurrency);
  const sFmt = formatMoney(buckets.saving, primaryCurrency);

  return `
    <div class="rule-bars" data-chart="rule503020">
      <div class="rule-row">
        <div class="rule-row-head">
          <span>Tu distribución actual</span>
          <span class="num">${nPct}% / ${wPct}% / ${sPct}%</span>
        </div>
        <div class="stacked-bar" aria-label="Distribución actual 50 30 20 interactiva">
          <div
            class="seg seg-need"
            style="width:${nW}%"
            tabindex="0"
            role="button"
            aria-label="Necesidades: ${escapeHtml(nFmt)}, ${nPct} por ciento (ideal 50%)"
            data-label="Necesidades"
            data-actual="${escapeHtml(nFmt)}"
            data-pct="${nPct}"
            data-target="50"
            data-color="#0d9468"
          ></div>
          <div
            class="seg seg-want"
            style="width:${wW}%"
            tabindex="0"
            role="button"
            aria-label="Deseos: ${escapeHtml(wFmt)}, ${wPct} por ciento (ideal 30%)"
            data-label="Deseos"
            data-actual="${escapeHtml(wFmt)}"
            data-pct="${wPct}"
            data-target="30"
            data-color="#f59e0b"
          ></div>
          <div
            class="seg seg-save"
            style="width:${sW}%"
            tabindex="0"
            role="button"
            aria-label="Ahorro: ${escapeHtml(sFmt)}, ${sPct} por ciento (ideal 20%)"
            data-label="Ahorro"
            data-actual="${escapeHtml(sFmt)}"
            data-pct="${sPct}"
            data-target="20"
            data-color="#4f46e5"
          ></div>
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
      <div class="chart-tooltip" role="status" aria-live="polite" hidden></div>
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

  const clipSeries = (schedule) => {
    const out = [];
    for (let m = 0; m <= displayMaxMonths; m += 1) {
      const val = m < schedule.length ? Number(schedule[m]) || 0 : 0;
      out.push(Number(val.toFixed(2)));
    }
    return out;
  };

  const payload = {
    primaryCurrency,
    displayMaxMonths,
    maxBalance,
    padL,
    padR,
    padT,
    plotW,
    plotH,
    width,
    min: clipSeries(sim.minimumOnly.schedule),
    snow: clipSeries(sim.snowball.schedule),
    ava: clipSeries(sim.avalanche.schedule),
  };

  return `
    <div class="chart-container" data-chart="debt-curve" data-series="${escapeHtml(JSON.stringify(payload))}">
      <svg viewBox="0 0 ${width} ${height}" class="svg-chart debt-svg" role="img" aria-label="Curva interactiva de reducción de deuda comparando Solo Mínimos, Bola de Nieve y Avalancha">
        <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="var(--border-strong)" />
        <line x1="${padL}" y1="${padT + plotH * 0.5}" x2="${width - padR}" y2="${padT + plotH * 0.5}" stroke="var(--border-subtle)" stroke-dasharray="3 4" />
        <polyline fill="none" stroke="#94A3B8" stroke-width="2" stroke-dasharray="5 4" points="${toPoints(sim.minimumOnly.schedule)}" />
        <polyline fill="none" stroke="#6366F1" stroke-width="2.5" points="${toPoints(sim.snowball.schedule)}" />
        <polyline fill="none" stroke="#0D9468" stroke-width="3" points="${toPoints(sim.avalanche.schedule)}" />
        <g class="debt-crosshair" hidden>
          <line class="debt-cross-line" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="var(--border-strong)" stroke-dasharray="3 3" />
          <circle class="debt-dot-min" r="4" fill="#94A3B8" stroke="var(--bg-surface)" stroke-width="1.5" />
          <circle class="debt-dot-snow" r="4.5" fill="#6366F1" stroke="var(--bg-surface)" stroke-width="1.5" />
          <circle class="debt-dot-ava" r="5" fill="#0D9468" stroke="var(--bg-surface)" stroke-width="1.5" />
        </g>
        <rect
          class="debt-hit-overlay"
          x="${padL}"
          y="${padT - 6}"
          width="${plotW}"
          height="${plotH + 14}"
          fill="transparent"
          tabindex="0"
          role="slider"
          aria-label="Explorar saldo proyectado mes a mes"
          aria-valuemin="0"
          aria-valuemax="${displayMaxMonths}"
          aria-valuenow="0"
        />
        <text x="${padL}" y="${height - 8}" class="chart-axis-label">Hoy (${escapeHtml(formatMoney(maxBalance, primaryCurrency, { compact: true }))})</text>
        <text x="${width - padR}" y="${height - 8}" text-anchor="end" class="chart-axis-label">Mes ${displayMaxMonths}</text>
      </svg>
      <div class="chart-tooltip" role="status" aria-live="polite" hidden></div>
      <div class="chart-legend">
        <span><i class="legend-dot" style="background:#0D9468"></i> Avalancha (${sim.avalanche.months}m)</span>
        <span><i class="legend-dot" style="background:#6366F1"></i> Bola de nieve (${sim.snowball.months}m)</span>
        <span><i class="legend-dot" style="background:#94A3B8"></i> Solo mínimos (${sim.minimumOnly.months}m)</span>
      </div>
    </div>
  `;
}

function positionTooltip(container, tooltip, clientX, clientY, anchorEl = null) {
  tooltip.hidden = false;
  const cRect = container.getBoundingClientRect();
  const tRect = tooltip.getBoundingClientRect();

  let refX = cRect.width / 2;
  let refY = 24;
  if (typeof clientX === 'number' && typeof clientY === 'number' && (clientX !== 0 || clientY !== 0)) {
    refX = clientX - cRect.left;
    refY = clientY - cRect.top;
  } else if (anchorEl) {
    const aRect = anchorEl.getBoundingClientRect();
    refX = aRect.left + aRect.width / 2 - cRect.left;
    refY = aRect.top - cRect.top;
  }

  const maxLeft = Math.max(8, cRect.width - tRect.width - 8);
  const left = Math.min(maxLeft, Math.max(8, refX - tRect.width / 2));
  let top = refY - tRect.height - 12;
  if (top < 4) {
    top = Math.min(Math.max(4, cRect.height - tRect.height - 4), refY + 14);
  }

  tooltip.style.left = `${left.toFixed(1)}px`;
  tooltip.style.top = `${top.toFixed(1)}px`;
}

/**
 * Binds unified hover, keyboard focus, and touch interactions for all charts inside rootEl.
 */
export function bindInteractiveCharts(rootEl) {
  if (!rootEl) return;

  // 1. Cashflow 6-month bars
  rootEl.querySelectorAll('[data-chart="cashflow"]').forEach((container) => {
    if (container.dataset.interactiveBound === '1') return;
    container.dataset.interactiveBound = '1';
    const tooltip = container.querySelector('.chart-tooltip');
    if (!tooltip) return;

    let pinnedIdx = null;
    const clearActive = () => {
      container.querySelectorAll('.chart-group').forEach((g) => g.classList.remove('is-active'));
      tooltip.hidden = true;
    };

    const showForHit = (hit, clientX, clientY) => {
      const group = hit.closest('.chart-group');
      container.querySelectorAll('.chart-group').forEach((g) => g.classList.toggle('is-active', g === group));
      const d = hit.dataset;
      const netCls = d.netPos === '1' ? 'text-pos' : 'text-neg';
      tooltip.innerHTML = `
        <div class="tt-title">${escapeHtml(d.label)}</div>
        <div class="tt-row"><span>Ingresos</span><strong class="money">${escapeHtml(d.income)}</strong></div>
        <div class="tt-row"><span>Gastos</span><strong class="money">${escapeHtml(d.expenses)}</strong></div>
        <div class="tt-row"><span>Flujo neto</span><strong class="money ${netCls}">${escapeHtml(d.net)}</strong></div>
        <div class="tt-row muted"><span>Tasa ahorro</span><span class="num">${escapeHtml(d.savingsPct)}%</span></div>
      `;
      positionTooltip(container, tooltip, clientX, clientY, hit);
    };

    container.querySelectorAll('.chart-hit').forEach((hit) => {
      const idx = hit.closest('.chart-group')?.dataset.slotIdx;
      hit.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') showForHit(hit, e.clientX, e.clientY);
      });
      hit.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') showForHit(hit, e.clientX, e.clientY);
      });
      hit.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && pinnedIdx === null) clearActive();
      });
      hit.addEventListener('focus', () => showForHit(hit, null, null));
      hit.addEventListener('blur', () => {
        if (pinnedIdx === null) clearActive();
      });
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinnedIdx === idx) {
          pinnedIdx = null;
          clearActive();
        } else {
          pinnedIdx = idx;
          showForHit(hit, e.clientX, e.clientY);
        }
      });
    });

    document.addEventListener('click', (e) => {
      if (!container.isConnected) return;
      if (!container.contains(e.target) && pinnedIdx !== null) {
        pinnedIdx = null;
        clearActive();
      }
    });
  });

  // 2. Category Donut
  rootEl.querySelectorAll('[data-chart="donut"]').forEach((container) => {
    if (container.dataset.interactiveBound === '1') return;
    container.dataset.interactiveBound = '1';
    const tooltip = container.querySelector('.chart-tooltip');
    const centerLabel = container.querySelector('.donut-total-label');
    const centerVal = container.querySelector('.donut-total-val');
    const centerPct = container.querySelector('.donut-center-pct');
    if (!tooltip) return;

    const defaultLabel = container.dataset.defaultLabel || 'Total';
    const defaultVal = container.dataset.defaultVal || '';
    let pinnedIdx = null;

    const resetDonut = () => {
      container.classList.remove('has-active');
      container.querySelectorAll('[data-slice-idx]').forEach((el) => el.classList.remove('is-active'));
      if (centerLabel) centerLabel.textContent = defaultLabel;
      if (centerVal) centerVal.textContent = defaultVal;
      if (centerPct) centerPct.textContent = '';
      tooltip.hidden = true;
    };

    const activateSlice = (el, clientX, clientY) => {
      const idx = el.dataset.sliceIdx;
      container.classList.add('has-active');
      container.querySelectorAll('[data-slice-idx]').forEach((node) => {
        node.classList.toggle('is-active', node.dataset.sliceIdx === idx);
      });
      if (centerLabel) centerLabel.textContent = el.dataset.shortName || el.dataset.name;
      if (centerVal) centerVal.textContent = el.dataset.amountCompact || el.dataset.amount;
      if (centerPct) centerPct.textContent = `${el.dataset.pct}% del total`;

      const budgetLine = el.dataset.budgetNote
        ? `<div class="tt-note">${escapeHtml(el.dataset.budgetNote)}</div>`
        : '';
      tooltip.innerHTML = `
        <div class="tt-title"><i class="legend-dot" style="background:${escapeHtml(el.dataset.color)};display:inline-block;margin-right:5px;"></i>${escapeHtml(el.dataset.name)}</div>
        <div class="tt-row"><span>Gastado</span><strong class="money">${escapeHtml(el.dataset.amount)}</strong></div>
        <div class="tt-row"><span>Participación</span><span class="num">${escapeHtml(el.dataset.pct)}%</span></div>
        ${budgetLine}
      `;
      positionTooltip(container, tooltip, clientX, clientY, el);
    };

    container.querySelectorAll('[data-slice-idx]').forEach((el) => {
      const idx = el.dataset.sliceIdx;
      el.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') activateSlice(el, e.clientX, e.clientY);
      });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') positionTooltip(container, tooltip, e.clientX, e.clientY, el);
      });
      el.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && pinnedIdx === null) resetDonut();
      });
      el.addEventListener('focus', () => activateSlice(el, null, null));
      el.addEventListener('blur', () => {
        if (pinnedIdx === null) resetDonut();
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinnedIdx === idx) {
          pinnedIdx = null;
          resetDonut();
        } else {
          pinnedIdx = idx;
          activateSlice(el, e.clientX, e.clientY);
        }
      });
    });

    document.addEventListener('click', (e) => {
      if (!container.isConnected) return;
      if (!container.contains(e.target) && pinnedIdx !== null) {
        pinnedIdx = null;
        resetDonut();
      }
    });
  });

  // 3. Rule 50/30/20 interactive stacked bar
  rootEl.querySelectorAll('[data-chart="rule503020"]').forEach((container) => {
    if (container.dataset.interactiveBound === '1') return;
    container.dataset.interactiveBound = '1';
    const tooltip = container.querySelector('.chart-tooltip');
    if (!tooltip) return;

    let pinnedSeg = null;
    const hideRule = () => {
      container.querySelectorAll('.seg').forEach((s) => s.classList.remove('is-active'));
      tooltip.hidden = true;
    };

    const showRule = (seg, clientX, clientY) => {
      container.querySelectorAll('.seg').forEach((s) => s.classList.toggle('is-active', s === seg));
      const pct = Number(seg.dataset.pct) || 0;
      const target = Number(seg.dataset.target) || 0;
      const diff = pct - target;
      const diffText = diff === 0 ? 'En el ideal' : `${diff > 0 ? '+' : ''}${diff} pts vs. ideal`;
      tooltip.innerHTML = `
        <div class="tt-title"><i class="legend-dot" style="background:${escapeHtml(seg.dataset.color)};display:inline-block;margin-right:5px;"></i>${escapeHtml(seg.dataset.label)}</div>
        <div class="tt-row"><span>Actual</span><strong class="money">${escapeHtml(seg.dataset.actual)} (${pct}%)</strong></div>
        <div class="tt-row muted"><span>Referencia</span><span class="num">${target}% · ${escapeHtml(diffText)}</span></div>
      `;
      positionTooltip(container, tooltip, clientX, clientY, seg);
    };

    container.querySelectorAll('.stacked-bar:not(.stacked-bar-ref) .seg').forEach((seg) => {
      seg.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') showRule(seg, e.clientX, e.clientY);
      });
      seg.addEventListener('pointermove', (e) => {
        if (e.pointerType === 'mouse') positionTooltip(container, tooltip, e.clientX, e.clientY, seg);
      });
      seg.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse' && !pinnedSeg) hideRule();
      });
      seg.addEventListener('focus', () => showRule(seg, null, null));
      seg.addEventListener('blur', () => {
        if (!pinnedSeg) hideRule();
      });
      seg.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinnedSeg === seg) {
          pinnedSeg = null;
          hideRule();
        } else {
          pinnedSeg = seg;
          showRule(seg, e.clientX, e.clientY);
        }
      });
    });

    document.addEventListener('click', (e) => {
      if (!container.isConnected) return;
      if (!container.contains(e.target) && pinnedSeg) {
        pinnedSeg = null;
        hideRule();
      }
    });
  });

  // 4. Debt payoff curve scrubbing with crosshair
  rootEl.querySelectorAll('[data-chart="debt-curve"]').forEach((container) => {
    if (container.dataset.interactiveBound === '1') return;
    container.dataset.interactiveBound = '1';
    const tooltip = container.querySelector('.chart-tooltip');
    const svg = container.querySelector('.debt-svg');
    const overlay = container.querySelector('.debt-hit-overlay');
    const crosshair = container.querySelector('.debt-crosshair');
    if (!tooltip || !svg || !overlay || !crosshair) return;

    let data = null;
    try {
      data = JSON.parse(container.dataset.series || '');
    } catch {
      return;
    }
    if (!data || !data.displayMaxMonths) return;

    const crossLine = crosshair.querySelector('.debt-cross-line');
    const dotMin = crosshair.querySelector('.debt-dot-min');
    const dotSnow = crosshair.querySelector('.debt-dot-snow');
    const dotAva = crosshair.querySelector('.debt-dot-ava');
    let currentMonthIdx = 0;

    const yFor = (val) =>
      data.padT + data.plotH * (1 - Math.min(1, Math.max(0, val / data.maxBalance)));

    const hideCross = () => {
      crosshair.setAttribute('hidden', '');
      tooltip.hidden = true;
    };

    const showAtMonth = (mIdx, clientX, clientY) => {
      const m = Math.max(0, Math.min(data.displayMaxMonths, Math.round(mIdx)));
      currentMonthIdx = m;
      overlay.setAttribute('aria-valuenow', String(m));

      const x = data.padL + (m / data.displayMaxMonths) * data.plotW;
      const vMin = data.min[m] ?? 0;
      const vSnow = data.snow[m] ?? 0;
      const vAva = data.ava[m] ?? 0;

      crosshair.removeAttribute('hidden');
      crossLine.setAttribute('x1', x.toFixed(1));
      crossLine.setAttribute('x2', x.toFixed(1));
      dotMin.setAttribute('cx', x.toFixed(1));
      dotMin.setAttribute('cy', yFor(vMin).toFixed(1));
      dotSnow.setAttribute('cx', x.toFixed(1));
      dotSnow.setAttribute('cy', yFor(vSnow).toFixed(1));
      dotAva.setAttribute('cx', x.toFixed(1));
      dotAva.setAttribute('cy', yFor(vAva).toFixed(1));

      const diff = Math.max(0, vMin - vAva);
      const p = data.primaryCurrency;
      tooltip.innerHTML = `
        <div class="tt-title">${m === 0 ? 'Hoy (Mes 0)' : `Mes ${m}`}</div>
        <div class="tt-row"><span style="color:#0D9468;font-weight:600;">Avalancha</span><strong class="money">${escapeHtml(formatMoney(vAva, p))}</strong></div>
        <div class="tt-row"><span style="color:#6366F1;font-weight:600;">Bola de nieve</span><strong class="money">${escapeHtml(formatMoney(vSnow, p))}</strong></div>
        <div class="tt-row"><span class="muted">Solo mínimos</span><strong class="money">${escapeHtml(formatMoney(vMin, p))}</strong></div>
        ${diff > 0.5 ? `<div class="tt-note text-pos">Avalancha baja ${escapeHtml(formatMoney(diff, p))} más</div>` : ''}
      `;

      const svgRect = svg.getBoundingClientRect();
      const targetX = typeof clientX === 'number' && clientX > 0 ? clientX : svgRect.left + (x / data.width) * svgRect.width;
      const targetY = typeof clientY === 'number' && clientY > 0 ? clientY : svgRect.top + svgRect.height * 0.35;
      positionTooltip(container, tooltip, targetX, targetY, svg);
    };

    const monthFromPointer = (e) => {
      const rect = svg.getBoundingClientRect();
      const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * data.width;
      const frac = Math.min(1, Math.max(0, (svgX - data.padL) / Math.max(1, data.plotW)));
      return Math.round(frac * data.displayMaxMonths);
    };

    overlay.addEventListener('pointermove', (e) => {
      showAtMonth(monthFromPointer(e), e.clientX, e.clientY);
    });
    overlay.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      showAtMonth(monthFromPointer(e), e.clientX, e.clientY);
    });
    overlay.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse') hideCross();
    });
    overlay.addEventListener('focus', () => showAtMonth(currentMonthIdx, null, null));
    overlay.addEventListener('blur', hideCross);
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        showAtMonth(currentMonthIdx + 1, null, null);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        showAtMonth(currentMonthIdx - 1, null, null);
      } else if (e.key === 'Escape') {
        hideCross();
      }
    });

    document.addEventListener('click', (e) => {
      if (!container.isConnected) return;
      if (!container.contains(e.target)) hideCross();
    });
  });
}
