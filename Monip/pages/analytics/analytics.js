import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline, getMonthKey, getMonthLabel } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("analytics");

const accountSwitcher = document.getElementById("accountSwitcher");
const analyticsPanel = document.getElementById("analyticsPanel");
const emptyAccountsBox = document.getElementById("emptyAccountsBox");
const selectedAccountMeta = document.getElementById("selectedAccountMeta");

const kpiBalance = document.getElementById("kpiBalance");
const kpiIncome = document.getElementById("kpiIncome");
const kpiExpense = document.getElementById("kpiExpense");
const kpiSavingsRate = document.getElementById("kpiSavingsRate");

const balanceLineChart = document.getElementById("balanceLineChart");
const cashflowBarsChart = document.getElementById("cashflowBarsChart");
const categoryBreakdown = document.getElementById("categoryBreakdown");

const generateAiBtn = document.getElementById("generateAiBtn");
const aiStatus = document.getElementById("aiStatus");
const aiOutput = document.getElementById("aiOutput");

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let selectedAccountId = "";
let periodMonths = 6; // 3 | 6 | 12 | "all"
let latestContext = null;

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

  let periodMovCount = 0;
  let expenseMovCount = 0;
  let expenseSum = 0;
  let transferInSum = 0;
  let transferOutSum = 0;
  const periodMovs = [];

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

    if (d >= minDate) {
      periodMovCount += 1;
      periodMovs.push({ ...m, parsedDate: d, amountNum: amt });

      if (m.type === "transfer_in") transferInSum += amt;
      if (m.type === "transfer_out") transferOutSum += amt;

      if (isOut) {
        const cat = (m.category || "Sin categoría").trim();
        categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + amt);
        weekdayTotals[d.getDay()] += amt;
        if (m.type === "expense") {
          expenseMovCount += 1;
          expenseSum += amt;
        }
      }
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
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);

  return {
    accountId,
    account,
    accountName: account.personalizacion?.nombreCuenta || "Cuenta",
    bank: account.personalizacion?.banco || "",
    initialBalance: Number(account.saldoInicial?.cantidad) || 0,
    anchorDay: tl.anchorDay,
    periodLabel: periodMonths === "all" ? "Todo el historial" : `Últimos ${periodMonths} meses`,
    currentBalance: tl.currentBalance,
    totalIncome,
    totalExpense,
    savingsRate,
    buckets,
    categories,
    periodMovCount,
    expenseMovCount,
    avgExpenseTicket: expenseMovCount > 0 ? expenseSum / expenseMovCount : 0,
    transferInSum,
    transferOutSum,
    weekdayTotals,
    largestExpense:
      periodMovs
        .filter((m) => m.type === "expense" || m.type === "transfer_out")
        .sort((a, b) => b.amountNum - a.amountNum)[0] || null,
  };
}

function renderBalanceLineChart(buckets) {
  if (!buckets.length) {
    balanceLineChart.innerHTML = `<span class="meta-note">Sin datos en este periodo.</span>`;
    return;
  }

  const width = 560;
  const height = 212;
  const padX = 44;
  const padY = 24;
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
    return { x, y, label: b.label, val: b.endBalance };
  });

  const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPoints = [
    `${points[0].x.toFixed(1)},${baseY.toFixed(1)}`,
    ...points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`),
    `${points[points.length - 1].x.toFixed(1)},${baseY.toFixed(1)}`,
  ].join(" ");

  const gridLines = [0.25, 0.5, 0.75]
    .map((ratio) => {
      const y = (baseY - ratio * (baseY - padY)).toFixed(1);
      return `<line x1="${padX}" y1="${y}" x2="${width - padX}" y2="${y}" stroke="currentColor" stroke-opacity="0.08" stroke-dasharray="3 4" />`;
    })
    .join("");

  const labels = points
    .map(
      (p) =>
        `<text x="${p.x.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" opacity="0.72">${p.label}</text>`
    )
    .join("");

  const dots = points
    .map(
      (p) => `
        <g>
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="7" fill="var(--accent)" opacity="0.18" />
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.8" fill="var(--accent)" />
          <title>${escapeHtml(p.label)}: ${formatCurrency(p.val)}</title>
        </g>
      `
    )
    .join("");

  balanceLineChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Evolución del saldo">
      <defs>
        <linearGradient id="balanceAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.28" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.0" />
        </linearGradient>
      </defs>
      ${gridLines}
      <line x1="${padX}" y1="${baseY}" x2="${width - padX}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      <polygon points="${areaPoints}" fill="url(#balanceAreaGrad)" />
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" points="${polyline}" />
      ${dots}
      ${labels}
    </svg>
  `;
}

function renderCashflowBarsChart(buckets) {
  if (!buckets.length) {
    cashflowBarsChart.innerHTML = `<span class="meta-note">Sin datos en este periodo.</span>`;
    return;
  }

  const width = 560;
  const height = 212;
  const padX = 28;
  const padY = 24;
  const baseY = height - padY;
  const maxVal = Math.max(...buckets.flatMap((b) => [b.income, b.expense]), 1);
  const slotW = (width - padX * 2) / buckets.length;
  const barW = Math.max(6, Math.min(18, slotW * 0.32));

  const bars = buckets
    .map((b, idx) => {
      const baseX = padX + idx * slotW + slotW / 2;
      const incH = (b.income / maxVal) * (baseY - padY);
      const expH = (b.expense / maxVal) * (baseY - padY);
      const incY = baseY - incH;
      const expY = baseY - expH;

      return `
        <g>
          <rect x="${(baseX - barW - 1.5).toFixed(1)}" y="${incY.toFixed(1)}" width="${barW}" height="${incH.toFixed(1)}" rx="3.5" fill="#2f9e6f">
            <title>${escapeHtml(b.fullLabel)} · Ingresos: ${formatCurrency(b.income)}</title>
          </rect>
          <rect x="${(baseX + 1.5).toFixed(1)}" y="${expY.toFixed(1)}" width="${barW}" height="${expH.toFixed(1)}" rx="3.5" fill="#d14d5c">
            <title>${escapeHtml(b.fullLabel)} · Gastos: ${formatCurrency(b.expense)}</title>
          </rect>
          <text x="${baseX.toFixed(1)}" y="${height - 4}" text-anchor="middle" fill="currentColor" font-size="11" opacity="0.72">${b.label}</text>
        </g>
      `;
    })
    .join("");

  cashflowBarsChart.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Ingresos vs gastos por mes">
      <line x1="${padX}" y1="${baseY}" x2="${width - padX}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      ${bars}
    </svg>
  `;
}

function renderCategories(categories) {
  if (!categories.length) {
    categoryBreakdown.innerHTML = `<span class="meta-note">No hay gastos registrados en este periodo.</span>`;
    return;
  }

  const maxAmt = categories[0].amount || 1;
  categoryBreakdown.innerHTML = categories
    .slice(0, 8)
    .map((c) => {
      const pct = Math.round((c.amount / maxAmt) * 100);
      return `
        <div class="cat-item">
          <div class="cat-top">
            <strong>${escapeHtml(c.category)}</strong>
            <span>${formatCurrency(c.amount)}</span>
          </div>
          <div class="cat-track">
            <div class="cat-fill" style="width:${pct}%;"></div>
          </div>
        </div>
      `;
    })
    .join("");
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
      renderAnalytics();
    });
  });
}

function renderAnalytics() {
  renderSwitcher();
  const acc = accountsMap[selectedAccountId];
  if (!acc) return;

  const ctx = buildPeriodSeries(selectedAccountId, acc);
  latestContext = ctx;

  selectedAccountMeta.textContent = `${ctx.accountName} · ${ctx.periodLabel}`;
  kpiBalance.textContent = formatCurrency(ctx.currentBalance);
  kpiIncome.textContent = formatCurrency(ctx.totalIncome);
  kpiExpense.textContent = formatCurrency(ctx.totalExpense);
  kpiSavingsRate.textContent = `${ctx.savingsRate}%`;

  renderBalanceLineChart(ctx.buckets);
  renderCashflowBarsChart(ctx.buckets);
  renderCategories(ctx.categories);
}

function buildElaborateLocalAnalysis(ctx) {
  const net = ctx.totalIncome - ctx.totalExpense;
  const monthCount = Math.max(ctx.buckets.length, 1);
  const avgIncome = ctx.totalIncome / monthCount;
  const avgExpense = ctx.totalExpense / monthCount;

  const sortedByNet = [...ctx.buckets].sort((a, b) => b.net - a.net);
  const bestMonth = sortedByNet[0];
  const worstMonth = sortedByNet[sortedByNet.length - 1];

  const surplusMonths = ctx.buckets.filter((b) => b.net > 0).length;
  const deficitMonths = ctx.buckets.filter((b) => b.net < 0).length;

  const weekdayNames = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
  let peakDayIdx = 0;
  for (let i = 1; i < ctx.weekdayTotals.length; i++) {
    if (ctx.weekdayTotals[i] > ctx.weekdayTotals[peakDayIdx]) peakDayIdx = i;
  }

  const top3 = ctx.categories.slice(0, 3);
  const top3Sum = top3.reduce((s, c) => s + c.amount, 0);
  const top3Share = ctx.totalExpense > 0 ? Math.round((top3Sum / ctx.totalExpense) * 100) : 0;
  const topCat = ctx.categories[0];

  const cashflowItems = [
    `Balance del periodo (${ctx.periodLabel.toLowerCase()}): <strong>${net >= 0 ? "+" : ""}${formatCurrency(net)}</strong> (${formatCurrency(ctx.totalIncome)} entradas frente a ${formatCurrency(ctx.totalExpense)} salidas).`,
    `Promedio mensual: <strong>${formatCurrency(avgIncome)}</strong> de ingresos y <strong>${formatCurrency(avgExpense)}</strong> de gastos.`,
    `Consistencia: <strong>${surplusMonths}</strong> meses con superávit y <strong>${deficitMonths}</strong> con déficit.`,
  ];
  if (bestMonth && worstMonth && ctx.buckets.length > 1) {
    cashflowItems.push(
      `Mejor mes: <strong>${bestMonth.fullLabel}</strong> (${bestMonth.net >= 0 ? "+" : ""}${formatCurrency(bestMonth.net)}). Peor mes: <strong>${worstMonth.fullLabel}</strong> (${worstMonth.net >= 0 ? "+" : ""}${formatCurrency(worstMonth.net)}).`
    );
  }

  const categoryItems = ctx.categories.length
    ? [
        `Las 3 categorías principales suman <strong>${formatCurrency(top3Sum)}</strong> (${top3Share}% del gasto total del periodo).`,
        `Detalle top: ${top3.map((c) => `<strong>${escapeHtml(c.category)}</strong> (${formatCurrency(c.amount)})`).join(", ")}.`,
        ctx.largestExpense
          ? `Mayor salida individual: <strong>${formatCurrency(ctx.largestExpense.amountNum)}</strong> en <em>${escapeHtml(ctx.largestExpense.category || "Movimiento")}</em>.`
          : "Sin salidas destacadas registradas.",
      ]
    : ["No se registraron gastos ni transferencias salientes en el periodo seleccionado."];

  const activityItems = [
    `Volumen: <strong>${ctx.periodMovCount}</strong> movimientos registrados; ticket medio de gasto en <strong>${formatCurrency(ctx.avgExpenseTicket)}</strong>.`,
    `Transferencias: <strong>+${formatCurrency(ctx.transferInSum)}</strong> recibidas y <strong>-${formatCurrency(ctx.transferOutSum)}</strong> enviadas.`,
    ctx.totalExpense > 0
      ? `Día de la semana con mayor carga de salidas: <strong>${weekdayNames[peakDayIdx]}</strong> (${formatCurrency(ctx.weekdayTotals[peakDayIdx])}).`
      : "Sin patrón semanal de gasto que destacar.",
  ];

  const recommendations = [];
  if (net < 0) {
    recommendations.push(
      `Déficit de ${formatCurrency(Math.abs(net))}: recorta al menos un 10%–15% en las partidas discrecionales antes de recurrir al colchón.`
    );
  } else if (ctx.savingsRate >= 25) {
    recommendations.push(
      `Tasa de ahorro sólida (${ctx.savingsRate}%): programa una transferencia automática periódica hacia una cuenta de reserva o fondo familiar.`
    );
  } else {
    recommendations.push(
      `Tasa de ahorro moderada (${ctx.savingsRate}%): fija un límite mensual explícito para elevarla al 20%–25%.`
    );
  }

  if (topCat && ctx.totalExpense > 0 && topCat.amount / ctx.totalExpense >= 0.4) {
    recommendations.push(
      `Alta dependencia de "${topCat.category}" (${Math.round((topCat.amount / ctx.totalExpense) * 100)}%): revisa si hay suscripciones, cuotas o compras evitables.`
    );
  }

  if (deficitMonths >= 2 && ctx.buckets.length >= 3) {
    recommendations.push(
      `Se repiten meses en negativo (${deficitMonths}): separa gastos fijos esenciales de variables en el calendario para anticipar picos.`
    );
  }

  if (!recommendations.length) {
    recommendations.push("Mantén el ritmo actual y revisa el desglose mensual al cierre de cada mes.");
  }

  const healthTone =
    net >= 0 && ctx.savingsRate >= 15
      ? "is-good"
      : net < 0
      ? "is-warn"
      : "";

  return [
    { title: "Flujo de caja y tendencia", badge: `${ctx.savingsRate}% ahorro`, tone: healthTone, items: cashflowItems },
    { title: "Estructura de categorías", badge: `${ctx.categories.length} cat.`, tone: "", items: categoryItems },
    { title: "Operativa y transferencias", badge: `${ctx.periodMovCount} mov.`, tone: "", items: activityItems },
    { title: "Plan de acción sugerido", badge: "Prioridades", tone: "", items: recommendations },
  ];
}

function renderReport(sections) {
  aiStatus.innerHTML = `Informe local generado para <strong>${escapeHtml(latestContext.accountName)}</strong> (${escapeHtml(latestContext.periodLabel)}).`;
  aiOutput.innerHTML = sections
    .map(
      (s, idx) => `
        <section class="ai-section" style="--stagger:${idx};">
          <div class="ai-section-head">
            <h3>${escapeHtml(s.title)}</h3>
            <span class="ai-badge ${s.tone || ""}">${escapeHtml(s.badge)}</span>
          </div>
          <ul>${s.items.map((item) => `<li>${item}</li>`).join("")}</ul>
        </section>
      `
    )
    .join("");
}

document.querySelectorAll("[data-period]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const raw = btn.dataset.period;
    periodMonths = raw === "all" ? "all" : Number(raw);
    document.querySelectorAll("[data-period]").forEach((b) => b.classList.toggle("is-active", b === btn));
    renderAnalytics();
  });
});

generateAiBtn.addEventListener("click", () => {
  if (!latestContext) return;
  const sections = buildElaborateLocalAnalysis(latestContext);
  renderReport(sections);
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