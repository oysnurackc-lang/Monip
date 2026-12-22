import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline, getMonthKey, getMonthLabel } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("insights");

const MIN_DISTINCT_MONTHS = 3;
const MONTH_SHORT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const accountSwitcher = document.getElementById("accountSwitcher");
const lockBox = document.getElementById("lockBox");
const lockDescription = document.getElementById("lockDescription");
const lockScopeLabel = document.getElementById("lockScopeLabel");
const lockProgressText = document.getElementById("lockProgressText");
const lockProgressFill = document.getElementById("lockProgressFill");
const lockMonthsChips = document.getElementById("lockMonthsChips");

const insightsPanel = document.getElementById("insightsPanel");
const emptyBox = document.getElementById("emptyBox");
const chartTooltip = document.getElementById("chartTooltip");

const kpiProjectedBalance = document.getElementById("kpiProjectedBalance");
const kpiProjectedBand = document.getElementById("kpiProjectedBand");
const kpiSlope = document.getElementById("kpiSlope");
const kpiConfidence = document.getElementById("kpiConfidence");
const kpiHhi = document.getElementById("kpiHhi");
const kpiHhiLabel = document.getElementById("kpiHhiLabel");
const kpiHealthScore = document.getElementById("kpiHealthScore");
const kpiRunway = document.getElementById("kpiRunway");

const forecastChart = document.getElementById("forecastChart");
const forecastConclusions = document.getElementById("forecastConclusions");
const seasonalityChart = document.getElementById("seasonalityChart");
const seasonalityConclusions = document.getElementById("seasonalityConclusions");
const anomaliesList = document.getElementById("anomaliesList");
const anomaliesConclusions = document.getElementById("anomaliesConclusions");

const simExpenseCut = document.getElementById("simExpenseCut");
const simIncomeBoost = document.getElementById("simIncomeBoost");
const simOneOff = document.getElementById("simOneOff");
const simExpenseCutVal = document.getElementById("simExpenseCutVal");
const simIncomeBoostVal = document.getElementById("simIncomeBoostVal");
const simOneOffVal = document.getElementById("simOneOffVal");
const simChart = document.getElementById("simChart");
const simSummary = document.getElementById("simSummary");
const resetSimBtn = document.getElementById("resetSimBtn");

const chatLog = document.getElementById("chatLog");
const clearChatBtn = document.getElementById("clearChatBtn");

const recomputeBtn = document.getElementById("recomputeBtn");

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let selectedAccountId = null;
let horizonMonths = 6;
let activeTab = "forecast";
let modelSnapshot = null;
let welcomeShown = false;

function fmtEur(v) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Number(v) || 0);
}

function formatHorizonPhrase(months) {
  if (months === 12) return "1 año";
  return `${months} meses`;
}

function describeConfidence(r2) {
  if (r2 >= 0.65) return "Alta (patrón bastante constante)";
  if (r2 >= 0.3) return "Media (con cierta variación)";
  return "Baja (movimientos irregulares)";
}

function describeSeverity(severity) {
  if (severity === "high") return "Subida notable";
  if (severity === "med") return "Por encima de lo habitual";
  return "Dentro de lo normal";
}

function describeHealth(score) {
  if (score >= 75) return "Muy sana";
  if (score >= 50) return "Estable";
  return "Conviene vigilar";
}

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseMonthKey(key) {
  const [y, m] = String(key).split("-").map(Number);
  return { year: y || 1970, monthIndex: Math.max(0, (m || 1) - 1) };
}

function monthDiff(startKey, endKey) {
  const a = parseMonthKey(startKey);
  const b = parseMonthKey(endKey);
  return (b.year - a.year) * 12 + (b.monthIndex - a.monthIndex);
}

function showTip(e, title, rows) {
  if (!chartTooltip) return;
  chartTooltip.innerHTML = `<div class="tooltip-title">${esc(title)}</div>${rows
    .map((r) => `<div class="tooltip-row"><span>${esc(r.label)}</span><strong>${esc(r.value)}</strong></div>`)
    .join("")}`;
  chartTooltip.hidden = false;
  moveTip(e);
}
function moveTip(e) {
  if (!chartTooltip || chartTooltip.hidden) return;
  const r = chartTooltip.getBoundingClientRect();
  chartTooltip.style.left = `${Math.max(12, Math.min(window.innerWidth - r.width - 12, e.clientX + 14))}px`;
  chartTooltip.style.top = `${Math.max(12, Math.min(window.innerHeight - r.height - 12, e.clientY + 14))}px`;
}
function hideTip() {
  if (chartTooltip) chartTooltip.hidden = true;
}

function bindTips(root) {
  root.querySelectorAll("[data-tip-title]").forEach((el) => {
    const rows = () => {
      try { return JSON.parse(el.dataset.tipRows || "[]"); } catch { return []; }
    };
    el.addEventListener("pointerenter", (e) => showTip(e, el.dataset.tipTitle, rows()));
    el.addEventListener("pointermove", moveTip);
    el.addEventListener("pointerleave", hideTip);
  });
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function fitWeightedLinearTrend(values) {
  const n = values.length;
  if (n < 2) {
    return { slope: 0, intercept: values[0] || 0, rmse: 0, r2: 0 };
  }
  const weights = values.map((_, i) => Math.pow(1.22, i));
  const sumW = weights.reduce((a, b) => a + b, 0);
  const meanX = values.reduce((a, _, i) => a + weights[i] * i, 0) / sumW;
  const meanY = values.reduce((a, v, i) => a + weights[i] * v, 0) / sumW;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    num += weights[i] * dx * (values[i] - meanY);
    den += weights[i] * dx * dx;
  }
  const slope = den > 0 ? num / den : 0;
  const intercept = meanY - slope * meanX;

  const preds = values.map((_, i) => intercept + slope * i);
  const ssRes = values.reduce((s, v, i) => s + Math.pow(v - preds[i], 2), 0);
  const meanSimple = values.reduce((a, b) => a + b, 0) / n;
  const ssTot = values.reduce((s, v) => s + Math.pow(v - meanSimple, 2), 0);
  const rmse = Math.sqrt(ssRes / n);
  const r2 = ssTot > 0 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;

  return { slope, intercept, rmse, r2 };
}

function getAccountMovementsHistory(accountId) {
  const monthKeys = new Set();
  for (const m of Object.values(movementsMap)) {
    if (!m || m.accountId !== accountId || !m.date) continue;
    const d = new Date(m.date);
    if (Number.isNaN(d.getTime())) continue;
    monthKeys.add(getMonthKey(d));
  }

  const sortedKeys = [...monthKeys].sort();
  const accountName = accountsMap[accountId]?.personalizacion?.nombreCuenta || "Cuenta";

  return {
    accountName,
    distinctMonths: sortedKeys.length,
    sortedKeys,
    firstMonthKey: sortedKeys[0] || null,
  };
}

function renderLockState(history) {
  insightsPanel.hidden = true;
  emptyBox.hidden = true;
  lockBox.hidden = false;
  hideTip();

  const remaining = Math.max(0, MIN_DISTINCT_MONTHS - history.distinctMonths);
  const pct = Math.min(100, Math.round((history.distinctMonths / MIN_DISTINCT_MONTHS) * 100));

  lockScopeLabel.textContent = `Cuenta: ${history.accountName}`;
  lockProgressText.textContent = `${history.distinctMonths} / ${MIN_DISTINCT_MONTHS} meses`;
  lockProgressFill.style.width = `${pct}%`;

  lockDescription.textContent =
    remaining === 1
      ? "Te falta registrar movimientos en 1 mes distinto más para desbloquear las previsiones, avisos y simulador con un rendimiento fiable."
      : `Te faltan registrar movimientos en ${remaining} meses distintos más para desbloquear las previsiones, avisos y simulador con un rendimiento fiable.`;

  lockMonthsChips.innerHTML = history.sortedKeys.length
    ? history.sortedKeys
        .map((key) => {
          const { year, monthIndex } = parseMonthKey(key);
          const label = getMonthLabel(new Date(year, monthIndex, 1));
          return `<span class="lock-month-chip">${esc(label)}</span>`;
        })
        .join("")
    : `<span class="meta-note">Aún no hay meses con movimientos en esta cuenta.</span>`;
}

function buildModelSnapshot(accountId) {
  const acc = accountsMap[accountId];
  const movs = Object.values(movementsMap).filter((m) => m && m.accountId === accountId && m.date);

  const now = new Date();
  const currentKey = getMonthKey(now);
  const maxHistoryMonths = 12;
  const minWindowStart = new Date(now.getFullYear(), now.getMonth() - (maxHistoryMonths - 1), 1);
  const minWindowKey = getMonthKey(minWindowStart);

  const history = getAccountMovementsHistory(accountId);
  const effectiveStartKey =
    history.firstMonthKey && history.firstMonthKey > minWindowKey
      ? history.firstMonthKey
      : minWindowKey;

  const spanMonths = Math.max(1, Math.min(maxHistoryMonths, monthDiff(effectiveStartKey, currentKey) + 1));
  const startParsed = parseMonthKey(effectiveStartKey);

  const buckets = [];
  for (let i = 0; i < spanMonths; i++) {
    const d = new Date(startParsed.year, startParsed.monthIndex + i, 1);
    buckets.push({
      key: getMonthKey(d),
      monthIdx: d.getMonth(),
      label: getMonthLabel(d).slice(0, 3),
      fullLabel: getMonthLabel(d),
      income: 0,
      expense: 0,
      net: 0,
      endBalance: 0,
    });
  }
  const bMap = new Map(buckets.map((b) => [b.key, b]));

  const byMonthCatExpense = new Map();
  const monthIdxExpenseTotals = Array.from({ length: 12 }, () => []);

  for (const m of movs) {
    const d = new Date(m.date);
    if (Number.isNaN(d.getTime())) continue;
    const key = getMonthKey(d);
    const amt = Number(m.amount) || 0;
    const isIn = m.type === "income" || m.type === "transfer_in";
    const isOut = m.type === "expense" || m.type === "transfer_out";
    const b = bMap.get(key);
    if (b) {
      if (isIn) b.income += amt;
      if (isOut) b.expense += amt;
    }
    if (isOut && key >= effectiveStartKey) {
      const cat = (m.category || "Sin categoría").trim();
      if (!byMonthCatExpense.has(key)) byMonthCatExpense.set(key, new Map());
      const cm = byMonthCatExpense.get(key);
      cm.set(cat, (cm.get(cat) || 0) + amt);
    }
  }

  const tl = computeAccountTimeline({ id: accountId, ...acc }, movementsMap, 1);
  const currentBalance = tl.currentBalance;

  let running = currentBalance;
  for (let i = buckets.length - 1; i >= 0; i--) {
    const b = buckets[i];
    b.net = b.income - b.expense;
    b.endBalance = running;
    running -= b.net;
    monthIdxExpenseTotals[b.monthIdx].push(b.expense);
  }

  const avgDivisor = buckets.length || 1;

  const series = buckets.map((b) => b.endBalance);
  const trend = fitWeightedLinearTrend(series);
  const avgIncome = buckets.reduce((s, b) => s + b.income, 0) / avgDivisor;
  const avgExpense = buckets.reduce((s, b) => s + b.expense, 0) / avgDivisor;
  const avgNet = avgIncome - avgExpense;

  const damping = 0.88;
  const forecasts = [];
  let proj = currentBalance;
  let cumSlope = trend.slope;
  const baseSigma = Math.max(trend.rmse, Math.abs(avgNet) * 0.22, 50);

  for (let h = 1; h <= horizonMonths; h++) {
    cumSlope *= damping;
    const stepDrift = cumSlope * 0.55 + avgNet * 0.45;
    proj += stepDrift;
    const d = new Date(now.getFullYear(), now.getMonth() + h, 1);
    const band = baseSigma * Math.sqrt(h) * 1.28;
    forecasts.push({
      step: h,
      label: getMonthLabel(d).slice(0, 3),
      fullLabel: getMonthLabel(d),
      projected: proj,
      low: proj - band,
      high: proj + band,
    });
  }

  const overallAvgExp = avgExpense || 1;
  const seasonality = MONTH_SHORT.map((name, idx) => {
    const arr = monthIdxExpenseTotals[idx];
    const avg = arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : overallAvgExp;
    const indexPct = Math.round((avg / overallAvgExp) * 100);
    return { monthIdx: idx, name, avgExpense: avg, indexPct, samples: arr.length };
  });

  const latestKey = buckets[buckets.length - 1]?.key;
  const latestCats = byMonthCatExpense.get(latestKey) || new Map();
  const allCats = new Set();
  for (const cm of byMonthCatExpense.values()) {
    for (const c of cm.keys()) allCats.add(c);
  }

  const anomalies = [...allCats]
    .map((cat) => {
      const hist = buckets.map((b) => byMonthCatExpense.get(b.key)?.get(cat) || 0);
      const latest = latestCats.get(cat) || 0;
      const prior = hist.slice(0, -1);
      const med = median(prior);
      const mad = median(prior.map((v) => Math.abs(v - med))) || Math.max(med * 0.25, 25);
      const robustZ = (latest - med) / (1.4826 * mad);
      const severity = robustZ >= 2 ? "high" : robustZ >= 1.1 ? "med" : "low";
      const diffPct = med > 0 ? Math.round(((latest - med) / med) * 100) : latest > 0 ? 100 : 0;
      return { category: cat, latest, median: med, robustZ, severity, diffPct };
    })
    .sort((a, b) => b.robustZ - a.robustZ);

  const recentCats = new Map();
  for (const b of buckets.slice(-3)) {
    const cm = byMonthCatExpense.get(b.key);
    if (!cm) continue;
    for (const [k, v] of cm.entries()) recentCats.set(k, (recentCats.get(k) || 0) + v);
  }
  const catTotal = [...recentCats.values()].reduce((a, b) => a + b, 0) || 1;
  const hhi = [...recentCats.values()].reduce((s, v) => s + Math.pow(v / catTotal, 2), 0);

  const burnRate = avgExpense > avgIncome ? avgExpense - avgIncome : 0;
  const runwayMonths = burnRate > 0 ? currentBalance / burnRate : Infinity;
  const savingsRate = avgIncome > 0 ? (avgIncome - avgExpense) / avgIncome : 0;

  let score = 50;
  score += Math.max(-25, Math.min(25, Math.round(savingsRate * 80)));
  score += currentBalance > 0 ? 15 : -25;
  score -= Math.round(hhi * 15);
  score -= anomalies.filter((a) => a.severity === "high").length * 5;
  score = Math.max(0, Math.min(100, score));

  const accountName = acc?.personalizacion?.nombreCuenta || "Cuenta";
  const startParsedLabel = getMonthLabel(new Date(startParsed.year, startParsed.monthIndex, 1));

  return {
    accountName,
    startMonthLabel: startParsedLabel,
    analyzedMonthsCount: buckets.length,
    currentBalance,
    avgIncome,
    avgExpense,
    avgNet,
    trend,
    buckets,
    forecasts,
    seasonality,
    anomalies,
    hhi,
    runwayMonths,
    score,
  };
}

function renderForecastChart(snap) {
  const w = 640, h = 240, px = 48, py = 26, baseY = h - py;
  const histPts = snap.buckets.map((b, i) => ({
    label: b.label,
    full: b.fullLabel,
    val: b.endBalance,
    kind: "hist",
    idx: i,
  }));
  const projPts = snap.forecasts.map((f, i) => ({
    label: f.label,
    full: f.fullLabel,
    val: f.projected,
    low: f.low,
    high: f.high,
    kind: "proj",
    idx: histPts.length + i,
  }));
  const all = [...histPts, ...projPts];
  const vals = all.flatMap((p) => [p.val, p.low ?? p.val, p.high ?? p.val]);
  const minV = Math.min(...vals, 0);
  const maxV = Math.max(...vals, 1);
  const span = maxV - minV || 1;
  const xOf = (i) => px + (i / Math.max(all.length - 1, 1)) * (w - px * 2);
  const yOf = (v) => baseY - ((v - minV) / span) * (baseY - py);

  const bandPoly = [
    ...projPts.map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.high).toFixed(1)}`),
    ...[...projPts].reverse().map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.low).toFixed(1)}`),
  ].join(" ");

  const histLine = histPts.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.val).toFixed(1)}`).join(" ");
  const projLine = [
    `${xOf(histPts.length - 1).toFixed(1)},${yOf(snap.currentBalance).toFixed(1)}`,
    ...projPts.map((p) => `${xOf(p.idx).toFixed(1)},${yOf(p.projected).toFixed(1)}`),
  ].join(" ");

  const splitX = xOf(histPts.length - 1);

  const hits = all.map((p) => {
    const rows = p.kind === "proj"
      ? [
          { label: "Estimación", value: fmtEur(p.val) },
          { label: "Horquilla", value: `${fmtEur(p.low)} a ${fmtEur(p.high)}` },
        ]
      : [{ label: "Saldo del mes", value: fmtEur(p.val) }];
    return `
      <g data-tip-title="${esc(p.full)}" data-tip-rows="${esc(JSON.stringify(rows))}" style="cursor:pointer;">
        <circle cx="${xOf(p.idx).toFixed(1)}" cy="${yOf(p.val).toFixed(1)}" r="4.5" fill="${p.kind === "proj" ? "#4c9aff" : "var(--accent)"}" />
        <rect x="${(xOf(p.idx) - 14).toFixed(1)}" y="0" width="28" height="${h}" fill="transparent" />
      </g>
    `;
  }).join("");

  const labels = all.filter((_, i) => i % 2 === 0 || i === all.length - 1).map((p) =>
    `<text x="${xOf(p.idx).toFixed(1)}" y="${h - 5}" text-anchor="middle" fill="currentColor" font-size="10.5" opacity="0.72">${p.label}</text>`
  ).join("");

  forecastChart.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Previsión de saldo">
      <line x1="${px}" y1="${baseY}" x2="${w - px}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      <line x1="${splitX.toFixed(1)}" y1="${py - 8}" x2="${splitX.toFixed(1)}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.25" stroke-dasharray="4 4" />
      <polygon points="${bandPoly}" fill="#4c9aff" fill-opacity="0.16" />
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.6" points="${histLine}" />
      <polyline fill="none" stroke="#4c9aff" stroke-width="2.6" stroke-dasharray="6 4" points="${projLine}" />
      ${hits}
      ${labels}
    </svg>
  `;
  bindTips(forecastChart);
}

function renderSeasonalityChart(snap) {
  const w = 640, h = 220, px = 24, py = 24, baseY = h - py;
  const maxPct = Math.max(...snap.seasonality.map((s) => s.indexPct), 130);
  const slotW = (w - px * 2) / 12;
  const barW = slotW * 0.58;
  const baseLineY = baseY - (100 / maxPct) * (baseY - py);

  const bars = snap.seasonality.map((s, i) => {
    const cx = px + i * slotW + slotW / 2;
    const bh = (s.indexPct / maxPct) * (baseY - py);
    const color = s.indexPct > 115 ? "#d14d5c" : s.indexPct < 85 ? "#2f9e6f" : "var(--accent)";
    const rows = JSON.stringify([
      { label: "Peso vs media", value: `${s.indexPct}%` },
      { label: "Gasto medio", value: fmtEur(s.avgExpense) },
    ]);
    return `
      <g data-tip-title="${esc(s.name)}" data-tip-rows="${esc(rows)}" style="cursor:pointer;">
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${(baseY - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="5" fill="${color}" />
        <text x="${cx.toFixed(1)}" y="${h - 5}" text-anchor="middle" fill="currentColor" font-size="10.5" opacity="0.75">${s.name}</text>
      </g>
    `;
  }).join("");

  seasonalityChart.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Estacionalidad mensual">
      <line x1="${px}" y1="${baseY}" x2="${w - px}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      <line x1="${px}" y1="${baseLineY.toFixed(1)}" x2="${w - px}" y2="${baseLineY.toFixed(1)}" stroke="currentColor" stroke-opacity="0.35" stroke-dasharray="4 4" />
      ${bars}
    </svg>
  `;
  bindTips(seasonalityChart);

  const peaks = [...snap.seasonality].sort((a, b) => b.indexPct - a.indexPct).slice(0, 2);
  seasonalityConclusions.innerHTML = `
    <div class="insight-item"><strong>Meses que suelen pesar más:</strong> ${peaks.map((p) => `${p.name} (${p.indexPct}% de la media)`).join(" y ")}.</div>
    <div class="insight-item"><strong>Balance mensual medio:</strong> ${snap.avgNet >= 0 ? "+" : ""}${fmtEur(snap.avgNet)} al mes (entradas medias de ${fmtEur(snap.avgIncome)} frente a salidas de ${fmtEur(snap.avgExpense)}).</div>
  `;
}

function renderAnomalies(snap) {
  const top = snap.anomalies.slice(0, 6);
  anomaliesList.innerHTML = top.length
    ? top.map((a) => {
        const diffText = a.diffPct >= 0 ? `+${a.diffPct}%` : `${a.diffPct}%`;
        return `
          <div class="anomaly-item">
            <div class="anomaly-top">
              <strong>${esc(a.category)}</strong>
              <span class="severity-pill is-${a.severity}">${esc(describeSeverity(a.severity))} (${diffText})</span>
            </div>
            <span class="meta-note">Último mes: ${fmtEur(a.latest)} · Lo habitual: ${fmtEur(a.median)}</span>
          </div>
        `;
      }).join("")
    : `<div class="insight-item">Aún no hay suficientes meses de gasto para comparar cambios.</div>`;

  const highs = snap.anomalies.filter((a) => a.severity === "high");
  anomaliesConclusions.innerHTML = `
    <div class="insight-item"><strong>Subidas que conviene revisar:</strong> ${highs.length ? highs.map((a) => a.category).join(", ") : "Ninguna categoría se ha disparado este mes"}.</div>
    <div class="insight-item"><strong>Cómo se reparte el gasto:</strong> ${snap.hhi > 0.35 ? "Muy concentrado en pocas categorías; si una sube, se nota mucho en el mes." : "Bien repartido entre varias partidas."}</div>
  `;
}

function renderSimulator(snap) {
  const cut = Number(simExpenseCut.value) / 100;
  const boost = Number(simIncomeBoost.value) / 100;
  const oneOff = Number(simOneOff.value);

  simExpenseCutVal.textContent = cut === 0 ? "0%" : cut > 0 ? `-${Math.round(cut * 100)}% gasto` : `+${Math.abs(Math.round(cut * 100))}% gasto`;
  simIncomeBoostVal.textContent = `${boost >= 0 ? "+" : ""}${Math.round(boost * 100)}%`;
  simOneOffVal.textContent = `${oneOff >= 0 ? "+" : ""}${fmtEur(oneOff)}`;

  const simIncome = snap.avgIncome * (1 + boost);
  const simExpense = snap.avgExpense * (1 - cut);
  const simNet = simIncome - simExpense;

  const baseCurve = [snap.currentBalance, ...snap.forecasts.map((f) => f.projected)];
  const simCurve = [snap.currentBalance];
  let cur = snap.currentBalance + oneOff;
  for (let i = 1; i <= horizonMonths; i++) {
    cur += simNet;
    simCurve.push(cur);
  }

  const w = 560, h = 190, px = 40, py = 20, baseY = h - py;
  const all = [...baseCurve, ...simCurve];
  const minV = Math.min(...all, 0);
  const maxV = Math.max(...all, 1);
  const span = maxV - minV || 1;
  const xOf = (i) => px + (i / Math.max(all.length / 2 - 1, 1)) * (w - px * 2);
  const yOf = (v) => baseY - ((v - minV) / span) * (baseY - py);

  const pBase = baseCurve.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");
  const pSim = simCurve.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(" ");

  simChart.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Simulación de escenarios">
      <line x1="${px}" y1="${baseY}" x2="${w - px}" y2="${baseY}" stroke="currentColor" stroke-opacity="0.18" />
      <polyline fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-dasharray="5 4" stroke-width="2" points="${pBase}" />
      <polyline fill="none" stroke="var(--accent)" stroke-width="2.8" points="${pSim}" />
    </svg>
  `;

  const deltaEnd = simCurve[simCurve.length - 1] - baseCurve[baseCurve.length - 1];
  const plazo = formatHorizonPhrase(horizonMonths);
  simSummary.innerHTML = `
    <div class="insight-item"><strong>Saldo estimado en ${plazo}:</strong> ${fmtEur(simCurve[simCurve.length - 1])} (${deltaEnd >= 0 ? "+" : ""}${fmtEur(deltaEnd)} respecto a mantener el ritmo actual).</div>
    <div class="insight-item"><strong>Diferencia cada mes:</strong> ${simNet >= 0 ? "+" : ""}${fmtEur(simNet)} al mes.</div>
  `;
}

function answerIntent(intent) {
  const s = modelSnapshot;
  if (!s) return "Todavía no hay datos cargados.";
  const plazo = formatHorizonPhrase(horizonMonths);

  switch (intent) {
    case "runway":
      return Number.isFinite(s.runwayMonths)
        ? `Si mantienes el déficit actual (${fmtEur(s.avgExpense - s.avgIncome)} más de salida que de entrada cada mes), tu saldo de ${fmtEur(s.currentBalance)} duraría unos ${s.runwayMonths.toFixed(1)} meses.`
        : `Con tu ritmo actual (${s.avgNet >= 0 ? "+" : ""}${fmtEur(s.avgNet)} al mes), no se prevé que agotes el saldo.`;
    case "anomalies": {
      const top = s.anomalies[0];
      return top
        ? `El cambio más llamativo está en ${top.category}: ${fmtEur(top.latest)} el último mes frente a ${fmtEur(top.median)} de costumbre (${describeSeverity(top.severity).toLowerCase()}).`
        : "No hay suficientes categorías registradas para comparar.";
    }
    case "savings": {
      const ahorro = s.avgExpense * 0.15 * horizonMonths;
      return `Si reduces un 15% tus gastos habituales, sumarías unos ${fmtEur(ahorro)} en ${plazo} (cerca de ${fmtEur(s.avgExpense * 0.15)} al mes).`;
    }
    case "seasonality": {
      const peaks = [...s.seasonality].sort((a, b) => b.indexPct - a.indexPct).slice(0, 2);
      return `Los meses que suelen pesar más en ${s.accountName} son ${peaks.map((p) => `${p.name} (${p.indexPct}% de la media)`).join(" y ")}.`;
    }
    case "concentration":
      return s.hhi > 0.35
        ? "Tu gasto está bastante concentrado en pocas categorías: si una sube, se nota mucho en el mes."
        : "Tu gasto está bien repartido entre varias partidas, por lo que una subida puntual pesa menos.";
    case "balance-trend":
      return `Tu ritmo mensual estimado es de ${s.trend.slope >= 0 ? "+" : ""}${fmtEur(s.trend.slope)} al mes, con un balance medio de ${s.avgNet >= 0 ? "+" : ""}${fmtEur(s.avgNet)} (${fmtEur(s.avgIncome)} de entrada vs ${fmtEur(s.avgExpense)} de salida).`;
    case "health":
      return `Estado general de ${s.accountName}: ${describeHealth(s.score)} (${s.score}/100) con un saldo actual de ${fmtEur(s.currentBalance)}.`;
    case "forecast":
    default: {
      const end = s.forecasts[s.forecasts.length - 1];
      return `En ${s.accountName}, la estimación a ${plazo} es ${fmtEur(end?.projected)} (entre ${fmtEur(end?.low)} y ${fmtEur(end?.high)}).`;
    }
  }
}

function pushChat(role, text) {
  const div = document.createElement("div");
  div.className = `msg is-${role}`;
  div.textContent = text;
  chatLog.appendChild(div);
  chatLog.scrollTop = chatLog.scrollHeight;
}

function renderAll() {
  const entries = Object.entries(accountsMap);
  if (!entries.length) {
    selectedAccountId = null;
    lockBox.hidden = true;
    insightsPanel.hidden = true;
    emptyBox.hidden = false;
    recomputeBtn.disabled = true;
    return;
  }

  if (!selectedAccountId || !accountsMap[selectedAccountId]) {
    selectedAccountId = entries[0][0];
  }

  accountSwitcher.innerHTML = entries
    .map(([id, acc]) => {
      const p = acc.personalizacion || {};
      const color = getCardColor(p.colorId);
      const tl = computeAccountTimeline({ id, ...acc }, movementsMap, 1);
      return `
        <button type="button" class="mini-account-pill ${selectedAccountId === id ? "is-active" : ""}" data-account-id="${id}">
          <span class="mini-swatch" style="background:${color.bg};"></span>
          <span class="mini-meta">
            <span class="mini-name">${esc(p.nombreCuenta || "Cuenta")}</span>
            <span class="mini-balance">${fmtEur(tl.currentBalance)}</span>
          </span>
        </button>
      `;
    })
    .join("");

  accountSwitcher.querySelectorAll("[data-account-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedAccountId = btn.dataset.accountId;
      renderAll();
    });
  });

  const history = getAccountMovementsHistory(selectedAccountId);
  const hasEnoughData = history.distinctMonths >= MIN_DISTINCT_MONTHS;

  recomputeBtn.disabled = !hasEnoughData;

  if (!hasEnoughData) {
    modelSnapshot = null;
    renderLockState(history);
    return;
  }

  lockBox.hidden = true;
  emptyBox.hidden = true;
  insightsPanel.hidden = false;

  if (!welcomeShown) {
    welcomeShown = true;
    pushChat("ai", "Listo. Pulsa cualquiera de las preguntas predefinidas para ver la respuesta calculada con tus datos.");
  }

  const plazo = formatHorizonPhrase(horizonMonths);
  document.querySelectorAll("[data-horizon-label]").forEach((el) => {
    el.textContent = plazo;
  });

  const snap = buildModelSnapshot(selectedAccountId);
  modelSnapshot = snap;

  const endF = snap.forecasts[snap.forecasts.length - 1];
  kpiProjectedBalance.textContent = fmtEur(endF?.projected);
  kpiProjectedBand.textContent = `Entre ${fmtEur(endF?.low)} y ${fmtEur(endF?.high)}`;
  kpiSlope.textContent = `${snap.trend.slope >= 0 ? "+" : ""}${fmtEur(snap.trend.slope)}/mes`;
  kpiConfidence.textContent = `Fiabilidad: ${describeConfidence(snap.trend.r2)}`;
  kpiHhi.textContent = snap.hhi > 0.35 ? "Concentrado" : "Equilibrado";
  kpiHhiLabel.textContent = snap.hhi > 0.35 ? "Depende de pocas partidas" : "Repartido entre partidas";
  kpiHealthScore.textContent = `${describeHealth(snap.score)} (${snap.score}/100)`;
  kpiRunway.textContent = Number.isFinite(snap.runwayMonths)
    ? `Te duraría unos ${snap.runwayMonths.toFixed(1)} meses`
    : "Sin riesgo de agotamiento";

  renderForecastChart(snap);
  renderSeasonalityChart(snap);
  renderAnomalies(snap);
  renderSimulator(snap);

  forecastConclusions.innerHTML = `
    <div class="insight-item"><strong>Revisando:</strong> ${esc(snap.accountName)} · <strong>Desde:</strong> ${esc(snap.startMonthLabel)} (${snap.analyzedMonthsCount} meses) · <strong>Saldo hoy:</strong> ${fmtEur(snap.currentBalance)}.</div>
    <div class="insight-item"><strong>Margen de error:</strong> cuanto más lejos mires en el tiempo, más amplia es la horquilla porque pueden surgir imprevistos.</div>
  `;
}

document.querySelectorAll("[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeTab = btn.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.hidden = p.id !== `tab-${activeTab}`;
    });
  });
});

document.querySelectorAll("[data-horizon]").forEach((btn) => {
  btn.addEventListener("click", () => {
    horizonMonths = Number(btn.dataset.horizon);
    document.querySelectorAll("[data-horizon]").forEach((b) => b.classList.toggle("is-active", b === btn));
    renderAll();
  });
});

[simExpenseCut, simIncomeBoost, simOneOff].forEach((input) => {
  input.addEventListener("input", () => {
    if (modelSnapshot) renderSimulator(modelSnapshot);
  });
});

resetSimBtn.addEventListener("click", () => {
  simExpenseCut.value = 0;
  simIncomeBoost.value = 0;
  simOneOff.value = 0;
  if (modelSnapshot) renderSimulator(modelSnapshot);
});

document.querySelectorAll(".prompt-card[data-intent]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".prompt-card").forEach((card) => {
      card.classList.toggle("is-selected", card === btn);
    });
    const prompt = btn.dataset.prompt || btn.querySelector("strong")?.textContent || "";
    const intent = btn.dataset.intent;
    pushChat("user", prompt);
    pushChat("ai", answerIntent(intent));
  });
});

clearChatBtn?.addEventListener("click", () => {
  document.querySelectorAll(".prompt-card").forEach((card) => card.classList.remove("is-selected"));
  chatLog.innerHTML = "";
  pushChat("ai", "Conversación reiniciada. Pulsa cualquiera de las tarjetas de arriba para obtener una respuesta.");
});

recomputeBtn.addEventListener("click", renderAll);

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  const [accSnap, movSnap] = await Promise.all([
    get(ref(db, `users/${currentUser.uid}/accounts`)),
    get(ref(db, `users/${currentUser.uid}/movements`)),
  ]);
  accountsMap = accSnap.exists() ? accSnap.val() : {};
  movementsMap = movSnap.exists() ? movSnap.val() : {};
  renderAll();
});