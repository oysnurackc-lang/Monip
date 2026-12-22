import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline, getMonthKey, getMonthLabel } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("analytics");

const CATEGORY_PALETTE = [
  "#34b38a",
  "#2f9e6f",
  "#4c9aff",
  "#e09f3e",
  "#d14d5c",
  "#9b5de5",
  "#00bbf9",
  "#8d99ae",
];

const WEEKDAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const WEEKDAY_FULL = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

const accountSwitcher = document.getElementById("accountSwitcher");
const analyticsPanel = document.getElementById("analyticsPanel");
const emptyAccountsBox = document.getElementById("emptyAccountsBox");
const selectedAccountMeta = document.getElementById("selectedAccountMeta");

const kpiBalance = document.getElementById("kpiBalance");
const kpiIncome = document.getElementById("kpiIncome");
const kpiExpense = document.getElementById("kpiExpense");
const kpiSavingsRate = document.getElementById("kpiSavingsRate");

const balanceReadout = document.getElementById("balanceReadout");
const balanceLineChart = document.getElementById("balanceLineChart");
const cashflowBarsChart = document.getElementById("cashflowBarsChart");
const categoryDonutChart = document.getElementById("categoryDonutChart");
const categoryBreakdown = document.getElementById("categoryBreakdown");
const clearCategorySelectionBtn = document.getElementById("clearCategorySelectionBtn");
const weekdayPeakReadout = document.getElementById("weekdayPeakReadout");
const weekdayChart = document.getElementById("weekdayChart");
const chartTooltip = document.getElementById("chartTooltip");

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let selectedAccountId = "";
let periodMonths = 6; // 3 | 6 | 12 | "all"
let flowMode = "grouped"; // "grouped" | "net"
let selectedBalanceIndex = -1;
let selectedCategory = null;

function formatCurrency(val) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Number(val) || 0);
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function showTooltip(event, title, rows) {
  if (!chartTooltip) return;
  chartTooltip.innerHTML = `
    <div class="tooltip-title">${escapeHtml(title)}</div>
    ${rows
      .map(
        (r) => `<div class="tooltip-row"><span>${escapeHtml(r.label)}</span><strong>${escapeHtml(r.value)}</strong></div>`
      )
      .join("")}
  `;
  chartTooltip.hidden = false;
  moveTooltip(event);
}

function moveTooltip(event) {
  if (!chartTooltip || chartTooltip.hidden) return;
  const pad = 14;
  const rect = chartTooltip.getBoundingClientRect();
  const x = Math.min(window.innerWidth - rect.width - pad, event.clientX + pad);
  const y = Math.min(window.innerHeight - rect.height - pad, event.clientY + pad);
  chartTooltip.style.left = `${Math.max(pad, x)}px`;
  chartTooltip.style.top = `${Math.max(pad, y)}px`;
}

function hideTooltip() {
  if (chartTooltip) chartTooltip.hidden = true;
}

function bindTooltipEvents(container) {
  container.querySelectorAll("[data-tip-title]").forEach((el) => {
    const readRows = () => {
      try {
        return JSON.parse(el.dataset.tipRows || "[]");
      } catch {
        return [];
      }
    };
    el.addEventListener("pointerenter", (e) => showTooltip(e, el.dataset.tipTitle, readRows()));
    el.addEventListener("pointermove", moveTooltip);
    el.addEventListener("pointerleave", hideTooltip);
    el.addEventListener("click", (e) => {
      if (e.pointerType === "touch") {
        showTooltip(e, el.dataset.tipTitle, readRows());
      }
    });
  });
}

function buildPeriodSeries(accountId, account) {
  const movs = Object.values(movementsMap).filter((m) => m.accountId === accountId && m.date);
  const now = new Date();

  let minDate = new Date(now.getFullYear(), now.getMonth() - (periodMonths === "all" ? 11 : periodMonths - 1), 1);
  if (periodMonths === "all" && movs.length) {
    const earliest = movs.reduce((min, m) => {
      const d = new Date(m.date);
      return !Number.isNaN(d.getTime()) && d < min ? d : min;
    }, minDate);
    minDate = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
  }

  const buckets = [];
  const cursor = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
  const endMonth = new Date(now.getFullYear(), now.getMonth(), 1);

  while (cursor <= endMonth) {
    buckets.push({
      key: getMonthKey(cursor),
      label: getMonthLabel(cursor).slice(0, 3),
      fullLabel: getMonthLabel(cursor),
      year: cursor.getFullYear(),
      month: cursor.getMonth(),
      income: 0,
      expense: 0,
      net: 0,
      endBalance: 0,
      count: 0,
    });
    cursor.setMonth(cursor.getMonth() + 1);
  }

  const bucketMap = new Map(buckets.map((b) => [b.key, b]));
  const categoryTotals = new Map();
  const weekdayTotals = new Array(7).fill(0);

  for (const m of movs) {
    const d = new Date(m.date);
    if (Number.isNaN(d.getTime())) continue;
    const key = getMonthKey(d);
    const amt = Number(m.amount) || 0;
    const isIn = m.type === "income" || m.type === "transfer_in";
    const isOut = m.type === "expense" || m.type === "transfer_out";

    const b = bucketMap.get(key);
    if (b) {
      if (isIn) b.income += amt;
      if (isOut) b.expense += amt;
      b.count += 1;
    }

    if (d >= minDate && isOut) {
      const cat = (m.category || "Sin categoría").trim();
      categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + amt);
      weekdayTotals[d.getDay()] += amt;
    }
  }

  const tl = computeAccountTimeline({ id: accountId, ...account }, movementsMap, Math.max(buckets.length, 1));
  let runningEnd = tl.currentBalance;

  for (let i = buckets.length - 1; i >= 0; i--) {
    const b = buckets[i];
    b.net = b.income - b.expense;
    b.endBalance = runningEnd;
    runningEnd = runningEnd - b.net;
  }

  const totalIncome = buckets.reduce((acc, b) => acc + b.income, 0);
  const totalExpense = buckets.reduce((acc, b) => acc + b.expense, 0);
  const savingsRate = totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 100) : 0;

  const categories = [...categoryTotals.entries()]
    .map(([category, amount], i) => ({
      category,
      amount,
      color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length],
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    accountName: account.personalizacion?.nombreCuenta || "Cuenta",
    periodLabel: periodMonths === "all" ? "Todo el historial" : `Últimos ${periodMonths} meses`,
    currentBalance: tl.currentBalance,
    totalIncome,
    totalExpense,
    savingsRate,
    buckets,
    categories,
    weekdayTotals,
  };
}

function renderBalanceLineChart(buckets) {
  if (!buckets.length) {
    balanceLineChart.innerHTML = `<span class="meta-note">Sin datos en este periodo.</span>`;
    balanceReadout.textContent = "—";
    return;
  }

  const activeIdx =
    selectedBalanceIndex >= 0 && selectedBalanceIndex < buckets.length
      ? selectedBalanceIndex
      : buckets.length - 1;
  const activeBucket = buckets[activeIdx];
  balanceReadout.textContent = `${activeBucket.label}: ${formatCurrency(activeBucket.endBalance)}`;

  const width = 560;
  const height = 216;
  const padX = 44;
  const padY = 26;
  const baseY = height - padY;
  const values = buckets.map((b) => b.endBalance);
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 1);
  const span = maxVal - minVal || 1;

  const points = buckets.map((b, idx) => {
    const x =
      buckets.length === 1
        ? width / 2
        : padX + (idx / (buckets.length - 1)) * (width - padX * 2);
    const y = baseY - ((b.endBalance - minVal) / span) * (baseY - padY);
    return { x, y, idx, bucket: b };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPoints = [
    `${points[0].x.toFixed(1)},${baseY.toFixed(1)}`,
    ...points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
    `${points[points.length - 1].x.toFixed(1)},${baseY.toFixed(1)}`,
  ].join(" ");

  const zeroY = baseY - ((0 - minVal) / span) * (baseY - padY);
  const zeroLine =
    minVal < 0 && maxVal > 0
      ? `<line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${width - padX}" y2="${zeroY.toFixed(1)}" stroke="#d14d5c" stroke-opacity="0.45" stroke-dasharray="4 4" />`
      : "";

  const guideLines = points
    .map((p) => {
      const isSelected = p.idx === activeIdx;
      const rows = JSON.stringify([
        { label: "Saldo cierre", value: formatCurrency(p.bucket.endBalance) },
        { label: "Ingresos", value: formatCurrency(p.bucket.income) },
        { label: "Gastos", value: formatCurrency(p.bucket.expense) },
      ]);
      return `
        <g class="chart-hit" data-balance-idx="${p.idx}" data-tip-title="${escapeHtml(p.bucket.fullLabel)}" data-tip-rows="${escapeHtml(rows)}">
          <line x1="${p.x.toFixed(1)}" y1="${padY - 8}" x2="${p.x.toFixed(1)}" y2="${baseY}" stroke="currentColor" stroke-opacity="${isSelected ? "0.28" : "0.06"}" stroke-dasharray="${isSelected ? "0" : "3 4"}" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isSelected ? "9" : "6"}" fill="var(--accent)" opacity="${isSelected ? "0.26" : "0.14"}" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isSelected ? "4.8" : "3.6"}" fill="var(--accent)" stroke="var(--surface)" stroke-width="1.5" />
          <rect x="${(p.x - 18).toFixed(1)}" y="0" width="36" height="${height}" fill="transparent" />
        </g>
      `;
    })
    .join("");

  const labels = points
    .map(
      (p) =>
        `<text x="${p.x.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" font-weight="${p.idx === activeIdx ? "700" : "500"}" opacity="${p.idx === activeIdx ? "1" : "0.7"}">${p.bucket.label}</text>`
    )
    .join("");

  balanceLineChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolución del saldo">
      <defs>
        <linearGradient id="balanceAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.3" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${baseY}" x2="${width - padX}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      ${zeroLine}
      <polygon points="${areaPoints}" fill="url(#balanceAreaGrad)" />
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${polyline}" />
      ${guideLines}
      ${labels}
    </svg>
  `;

  bindTooltipEvents(balanceLineChart);
  balanceLineChart.querySelectorAll("[data-balance-idx]").forEach((el) => {
    el.addEventListener("click", () => {
      selectedBalanceIndex = Number(el.dataset.balanceIdx);
      renderBalanceLineChart(buckets);
    });
  });
}

function renderCashflowBarsChart(buckets) {
  if (!buckets.length) {
    cashflowBarsChart.innerHTML = `<span class="meta-note">Sin datos en este periodo.</span>`;
    return;
  }

  const width = 560;
  const height = 216;
  const padX = 28;
  const padY = 26;
  const baseY = height - padY;
  const slotW = (width - padX * 2) / buckets.length;

  let shapes = "";
  if (flowMode === "net") {
    const maxAbs = Math.max(...buckets.map((b) => Math.abs(b.net)), 1);
    const midY = (padY + baseY) / 2;
    const halfH = (baseY - padY) / 2 - 4;
    const barW = Math.max(10, Math.min(30, slotW * 0.52));

    shapes = buckets
      .map((b, idx) => {
        const cx = padX + idx * slotW + slotW / 2;
        const h = (Math.abs(b.net) / maxAbs) * halfH;
        const isPos = b.net >= 0;
        const y = isPos ? midY - h : midY;
        const color = isPos ? "#2f9e6f" : "#d14d5c";
        const rows = JSON.stringify([
          { label: "Neto", value: `${isPos ? "+" : ""}${formatCurrency(b.net)}` },
          { label: "Ingresos", value: formatCurrency(b.income) },
          { label: "Gastos", value: formatCurrency(b.expense) },
        ]);
        return `
          <g class="chart-hit" data-tip-title="${escapeHtml(b.fullLabel)}" data-tip-rows="${escapeHtml(rows)}">
            <rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW}" height="${Math.max(2, h).toFixed(1)}" rx="4" fill="${color}" />
            <text x="${cx.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" opacity="0.72">${b.label}</text>
          </g>
        `;
      })
      .join("");

    shapes =
      `<line x1="${padX}" y1="${midY.toFixed(1)}" x2="${width - padX}" y2="${midY.toFixed(1)}" stroke="currentColor" stroke-opacity="0.22" stroke-dasharray="3 3" />` +
      shapes;
  } else {
    const maxVal = Math.max(...buckets.flatMap((b) => [b.income, b.expense]), 1);
    const barW = Math.max(6, Math.min(18, slotW * 0.34));

    shapes = buckets
      .map((b, idx) => {
        const baseX = padX + idx * slotW + slotW / 2;
        const incH = (b.income / maxVal) * (baseY - padY);
        const expH = (b.expense / maxVal) * (baseY - padY);
        const rows = JSON.stringify([
          { label: "Ingresos", value: formatCurrency(b.income) },
          { label: "Gastos", value: formatCurrency(b.expense) },
          { label: "Neto", value: `${b.net >= 0 ? "+" : ""}${formatCurrency(b.net)}` },
        ]);
        return `
          <g class="chart-hit" data-tip-title="${escapeHtml(b.fullLabel)}" data-tip-rows="${escapeHtml(rows)}">
            <rect x="${(baseX - barW - 1.5).toFixed(1)}" y="${(baseY - incH).toFixed(1)}" width="${barW}" height="${incH.toFixed(1)}" rx="3.5" fill="#2f9e6f" />
            <rect x="${(baseX + 1.5).toFixed(1)}" y="${(baseY - expH).toFixed(1)}" width="${barW}" height="${expH.toFixed(1)}" rx="3.5" fill="#d14d5c" />
            <text x="${baseX.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" opacity="0.72">${b.label}</text>
          </g>
        `;
      })
      .join("");
  }

  cashflowBarsChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Flujo de caja mensual">
      <line x1="${padX}" y1="${baseY}" x2="${width - padX}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      ${shapes}
    </svg>
  `;

  bindTooltipEvents(cashflowBarsChart);
}

function renderCategoriesAndDonut(categories, totalExpense) {
  clearCategorySelectionBtn.hidden = !selectedCategory;

  if (!categories.length) {
    categoryDonutChart.innerHTML = "";
    categoryBreakdown.innerHTML = `<span class="meta-note">No hay gastos registrados en este periodo.</span>`;
    return;
  }

  const topCategories = categories.slice(0, 7);
  const sumTop = topCategories.reduce((s, c) => s + c.amount, 0) || 1;
  const activeCatObj = topCategories.find((c) => c.category === selectedCategory) || null;

  const size = 190;
  const cx = size / 2;
  const cy = size / 2;
  const r = 64;
  const circumference = 2 * Math.PI * r;
  let offset = 0;

  const segments = topCategories
    .map((c) => {
      const frac = c.amount / sumTop;
      const len = frac * circumference;
      const isActive = selectedCategory === c.category;
      const isDimmed = Boolean(selectedCategory) && !isActive;
      const pct = totalExpense > 0 ? Math.round((c.amount / totalExpense) * 100) : 0;
      const rows = JSON.stringify([
        { label: "Importe", value: formatCurrency(c.amount) },
        { label: "Peso", value: `${pct}%` },
      ]);
      const seg = `
        <circle
          class="donut-segment ${isActive ? "is-active" : ""} ${isDimmed ? "is-dimmed" : ""}"
          data-cat-select="${escapeHtml(c.category)}"
          data-tip-title="${escapeHtml(c.category)}"
          data-tip-rows="${escapeHtml(rows)}"
          cx="${cx}" cy="${cy}" r="${r}"
          fill="none"
          stroke="${c.color}"
          stroke-width="20"
          stroke-dasharray="${len.toFixed(2)} ${(circumference - len).toFixed(2)}"
          stroke-dashoffset="${(-offset).toFixed(2)}"
          transform="rotate(-90 ${cx} ${cy})"
        />
      `;
      offset += len;
      return seg;
    })
    .join("");

  const centerTitle = activeCatObj ? activeCatObj.category : "Total salidas";
  const centerValue = activeCatObj ? formatCurrency(activeCatObj.amount) : formatCurrency(totalExpense);

  categoryDonutChart.innerHTML = `
    <svg viewBox="0 0 ${size} ${size}" role="img" aria-label="Distribución de gastos por categoría">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--border)" stroke-width="20" opacity="0.35" />
      ${segments}
      <text x="${cx}" y="${cy - 6}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-weight="600">${escapeHtml(centerTitle.slice(0, 16))}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="var(--text)" font-size="13" font-weight="700">${escapeHtml(centerValue)}</text>
    </svg>
  `;

  const maxAmt = topCategories[0].amount || 1;
  categoryBreakdown.innerHTML = topCategories
    .map((c) => {
      const pct = totalExpense > 0 ? Math.round((c.amount / totalExpense) * 100) : 0;
      const barPct = Math.round((c.amount / maxAmt) * 100);
      const isActive = selectedCategory === c.category;
      const isDimmed = Boolean(selectedCategory) && !isActive;
      return `
        <div class="cat-item ${isActive ? "is-active" : ""} ${isDimmed ? "is-dimmed" : ""}" data-cat-select="${escapeHtml(c.category)}">
          <div class="cat-top">
            <span class="cat-label">
              <span class="cat-swatch" style="background:${c.color};"></span>
              <strong>${escapeHtml(c.category)}</strong>
              <span class="cat-pct">${pct}%</span>
            </span>
            <span>${formatCurrency(c.amount)}</span>
          </div>
          <div class="cat-track">
            <div class="cat-fill" style="width:${barPct}%; background:${c.color};"></div>
          </div>
        </div>
      `;
    })
    .join("");

  bindTooltipEvents(categoryDonutChart);

  analyticsPanel.querySelectorAll("[data-cat-select]").forEach((el) => {
    el.addEventListener("click", () => {
      const cat = el.dataset.catSelect;
      selectedCategory = selectedCategory === cat ? null : cat;
      renderCategoriesAndDonut(categories, totalExpense);
    });
  });
}

function renderWeekdayChart(weekdayTotals) {
  const ordered = [1, 2, 3, 4, 5, 6, 0].map((dayIdx, i) => ({
    dayIdx,
    label: WEEKDAY_LABELS[i],
    fullLabel: WEEKDAY_FULL[dayIdx],
    amount: weekdayTotals[dayIdx] || 0,
  }));

  const maxVal = Math.max(...ordered.map((d) => d.amount), 1);
  const peak = ordered.reduce((best, item) => (item.amount > best.amount ? item : best), ordered[0]);
  weekdayPeakReadout.textContent = peak.amount > 0 ? `Pico: ${peak.label}` : "Sin salidas";

  const width = 560;
  const height = 216;
  const padX = 24;
  const padY = 26;
  const baseY = height - padY;
  const slotW = (width - padX * 2) / ordered.length;
  const barW = Math.min(44, slotW * 0.56);

  const bars = ordered
    .map((d) => {
      const cx = padX + ordered.indexOf(d) * slotW + slotW / 2;
      const h = (d.amount / maxVal) * (baseY - padY);
      const isPeak = d.amount > 0 && d.dayIdx === peak.dayIdx;
      const rows = JSON.stringify([{ label: "Salidas", value: formatCurrency(d.amount) }]);
      return `
        <g class="chart-hit" data-tip-title="${escapeHtml(d.fullLabel)}" data-tip-rows="${escapeHtml(rows)}">
          <rect
            x="${(cx - barW / 2).toFixed(1)}"
            y="${(baseY - h).toFixed(1)}"
            width="${barW}"
            height="${Math.max(2, h).toFixed(1)}"
            rx="6"
            fill="${isPeak ? "var(--accent)" : "color-mix(in srgb, var(--accent) 42%, var(--border))"}"
          />
          <text x="${cx.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" font-weight="${isPeak ? "700" : "500"}" opacity="${isPeak ? "1" : "0.72"}">${d.label}</text>
        </g>
      `;
    })
    .join("");

  weekdayChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Gastos por día de la semana">
      <line x1="${padX}" y1="${baseY}" x2="${width - padX}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      ${bars}
    </svg>
  `;

  bindTooltipEvents(weekdayChart);
}

function renderSwitcher() {
  const entries = Object.entries(accountsMap);
  if (!entries.length) {
    accountSwitcher.innerHTML = "";
    analyticsPanel.hidden = true;
    emptyAccountsBox.hidden = false;
    return;
  }

  emptyAccountsBox.hidden = true;
  analyticsPanel.hidden = false;

  accountSwitcher.innerHTML = entries
    .map(([id, acc]) => {
      const p = acc.personalizacion || {};
      const color = getCardColor(p.colorId);
      const tl = computeAccountTimeline({ id, ...acc }, movementsMap, 1);
      return `
        <button
          type="button"
          class="mini-account-pill ${id === selectedAccountId ? "is-active" : ""}"
          data-account-id="${id}"
        >
          <span class="mini-swatch" style="background:${color.bg};"></span>
          <span class="mini-meta">
            <span class="mini-name">${escapeHtml(p.nombreCuenta || "Cuenta")}</span>
            <span class="mini-balance">${formatCurrency(tl.currentBalance)}</span>
          </span>
        </button>
      `;
    })
    .join("");

  accountSwitcher.querySelectorAll("[data-account-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedAccountId = btn.dataset.accountId;
      selectedBalanceIndex = -1;
      selectedCategory = null;
      renderAnalytics();
    });
  });
}

function renderAnalytics() {
  renderSwitcher();
  const acc = accountsMap[selectedAccountId];
  if (!acc) return;

  const ctx = buildPeriodSeries(selectedAccountId, acc);

  selectedAccountMeta.textContent = `${ctx.accountName} · ${ctx.periodLabel}`;
  kpiBalance.textContent = formatCurrency(ctx.currentBalance);
  kpiIncome.textContent = formatCurrency(ctx.totalIncome);
  kpiExpense.textContent = formatCurrency(ctx.totalExpense);
  kpiSavingsRate.textContent = `${ctx.savingsRate}%`;

  renderBalanceLineChart(ctx.buckets);
  renderCashflowBarsChart(ctx.buckets);
  renderCategoriesAndDonut(ctx.categories, ctx.totalExpense);
  renderWeekdayChart(ctx.weekdayTotals);
}

document.querySelectorAll("[data-period]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const raw = btn.dataset.period;
    periodMonths = raw === "all" ? "all" : Number(raw);
    selectedBalanceIndex = -1;
    selectedCategory = null;
    document.querySelectorAll("[data-period]").forEach((b) => b.classList.toggle("is-active", b === btn));
    renderAnalytics();
  });
});

document.querySelectorAll("[data-flow-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    flowMode = btn.dataset.flowMode;
    document.querySelectorAll("[data-flow-mode]").forEach((b) => b.classList.toggle("is-active", b === btn));
    const acc = accountsMap[selectedAccountId];
    if (acc) renderCashflowBarsChart(buildPeriodSeries(selectedAccountId, acc).buckets);
  });
});

clearCategorySelectionBtn?.addEventListener("click", () => {
  selectedCategory = null;
  const acc = accountsMap[selectedAccountId];
  if (acc) {
    const ctx = buildPeriodSeries(selectedAccountId, acc);
    renderCategoriesAndDonut(ctx.categories, ctx.totalExpense);
  }
});

async function loadData() {
  if (!currentUser) return;
  const [accSnap, movSnap] = await Promise.all([
    get(ref(db, `users/${currentUser.uid}/accounts`)),
    get(ref(db, `users/${currentUser.uid}/movements`)),
  ]);
  accountsMap = accSnap.exists() ? accSnap.val() : {};
  movementsMap = movSnap.exists() ? movSnap.val() : {};

  if (!selectedAccountId || !accountsMap[selectedAccountId]) {
    selectedAccountId = Object.keys(accountsMap)[0] || "";
  }
  renderAnalytics();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await loadData();
});