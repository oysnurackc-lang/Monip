import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline, toDayKey } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("calendar");

const EMPTY_DASH = "—";

const accountSwitcher = document.getElementById("accountSwitcher");
const calendarPanel = document.getElementById("calendarPanel");
const emptyAccountsBox = document.getElementById("emptyAccountsBox");
const prevYearBtn = document.getElementById("prevYearBtn");
const nextYearBtn = document.getElementById("nextYearBtn");
const yearTitle = document.getElementById("yearTitle");
const backToMonthsBtn = document.getElementById("backToMonthsBtn");
const selectedAccountLabel = document.getElementById("selectedAccountLabel");
const monthsGrid = document.getElementById("monthsGrid");

const monthDetailSection = document.getElementById("monthDetailSection");
const monthDetailTitle = document.getElementById("monthDetailTitle");
const monthSummaryPills = document.getElementById("monthSummaryPills");
const daysGrid = document.getElementById("daysGrid");

const now = new Date();
let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let selectedAccountId = "";
let selectedYear = now.getFullYear();
let selectedMonth = now.getMonth(); // 0..11
let calendarView = "year"; // "year" | "month"

function formatCurrency(val) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(Number(val) || 0);
}

function getMonthNameEs(year, month) {
  const raw = new Date(year, month, 1).toLocaleDateString("es-ES", { month: "long" });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function getAccountMonthStats(accountId, year, month) {
  let income = 0;
  let expense = 0;
  let count = 0;

  for (const m of Object.values(movementsMap)) {
    if (!m || m.accountId !== accountId || !m.date) continue;
    const d = new Date(m.date);
    if (Number.isNaN(d.getTime())) continue;
    if (d.getFullYear() !== year || d.getMonth() !== month) continue;

    const amt = Number(m.amount) || 0;
    count += 1;
    if (m.type === "income" || m.type === "transfer_in") income += amt;
    if (m.type === "expense" || m.type === "transfer_out") expense += amt;
  }

  return { income, expense, net: income - expense, count };
}

function getAccountDayStats(accountId, dayKey) {
  let income = 0;
  let expense = 0;
  let count = 0;

  for (const m of Object.values(movementsMap)) {
    if (!m || m.accountId !== accountId || !m.date) continue;
    if (toDayKey(m.date) !== dayKey) continue;

    const amt = Number(m.amount) || 0;
    count += 1;
    if (m.type === "income" || m.type === "transfer_in") income += amt;
    if (m.type === "expense" || m.type === "transfer_out") expense += amt;
  }

  return { income, expense, net: income - expense, count };
}

function renderAccountSwitcher() {
  const entries = Object.entries(accountsMap);
  if (!entries.length) {
    accountSwitcher.innerHTML = "";
    calendarPanel.hidden = true;
    emptyAccountsBox.hidden = false;
    return;
  }

  emptyAccountsBox.hidden = true;
  calendarPanel.hidden = false;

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
            <span class="mini-name">${p.nombreCuenta || "Cuenta"}</span>
            <span class="mini-balance">${formatCurrency(tl.currentBalance)}</span>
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
}

function syncToolbarLabels() {
  const isMonthView = calendarView === "month";
  const prevLabel = isMonthView ? "Mes anterior" : "Año anterior";
  const nextLabel = isMonthView ? "Mes siguiente" : "Año siguiente";

  prevYearBtn.setAttribute("aria-label", prevLabel);
  prevYearBtn.setAttribute("title", prevLabel);
  nextYearBtn.setAttribute("aria-label", nextLabel);
  nextYearBtn.setAttribute("title", nextLabel);

  yearTitle.textContent = isMonthView
    ? `${getMonthNameEs(selectedYear, selectedMonth)} ${selectedYear}`
    : String(selectedYear);
}

function stepPeriod(delta) {
  if (calendarView === "month") {
    const shifted = new Date(selectedYear, selectedMonth + delta, 1);
    selectedYear = shifted.getFullYear();
    selectedMonth = shifted.getMonth();
  } else {
    selectedYear += delta;
  }
  renderAll();
}

function renderYearMonths() {
  const acc = accountsMap[selectedAccountId];
  if (!acc) return;

  selectedAccountLabel.textContent = `Cuenta: ${acc.personalizacion?.nombreCuenta || "Cuenta"}`;

  const tiles = [];
  for (let month = 0; month < 12; month++) {
    const stats = getAccountMonthStats(selectedAccountId, selectedYear, month);
    const isSelected = month === selectedMonth;
    const hasMovements = stats.count > 0;

    const toneClass = !hasMovements
      ? "is-neutral"
      : stats.net > 0
        ? "is-positive"
        : stats.net < 0
          ? "is-negative"
          : "is-neutral";

    const incomeText = hasMovements ? `+${formatCurrency(stats.income)}` : EMPTY_DASH;
    const expenseText = hasMovements ? `-${formatCurrency(stats.expense)}` : EMPTY_DASH;
    const netText = hasMovements ? formatCurrency(stats.net) : EMPTY_DASH;
    const badgeText = hasMovements ? `${stats.count} mov.` : "Sin mov.";

    tiles.push(`
      <button
        type="button"
        class="month-tile ${toneClass} ${isSelected ? "is-selected" : ""} ${!hasMovements ? "is-empty-month" : ""}"
        style="--stagger:${month};"
        data-month="${month}"
      >
        <div class="month-tile-header">
          <span class="month-name">${getMonthNameEs(selectedYear, month)}</span>
          <span class="month-badge">${badgeText}</span>
        </div>
        <div class="month-lines">
          <div class="line-row">
            <span>Ingresos</span>
            <strong class="${hasMovements ? "is-income" : "is-empty"}">${incomeText}</strong>
          </div>
          <div class="line-row">
            <span>Gastos</span>
            <strong class="${hasMovements ? "is-expense" : "is-empty"}">${expenseText}</strong>
          </div>
          <div class="line-row">
            <span>Neto</span>
            <strong class="${!hasMovements ? "is-empty" : ""}">${netText}</strong>
          </div>
        </div>
      </button>
    `);
  }

  monthsGrid.innerHTML = tiles.join("");

  monthsGrid.querySelectorAll("[data-month]").forEach((btn) => {
    btn.addEventListener("click", () => {
      selectedMonth = Number(btn.dataset.month);
      calendarView = "month";
      renderViewVisibility();
      syncToolbarLabels();
      renderMonthDays();
    });
  });
}

function renderMonthDays() {
  if (!selectedAccountId) {
    monthDetailSection.hidden = true;
    return;
  }

  const acc = accountsMap[selectedAccountId];
  if (acc) {
    selectedAccountLabel.textContent = `Cuenta: ${acc.personalizacion?.nombreCuenta || "Cuenta"}`;
  }

  const monthStats = getAccountMonthStats(selectedAccountId, selectedYear, selectedMonth);
  const hasMovements = monthStats.count > 0;
  monthDetailTitle.textContent = `${getMonthNameEs(selectedYear, selectedMonth)} ${selectedYear}`;

  monthSummaryPills.innerHTML = `
    <span class="summary-pill">Ingresos: <strong>${hasMovements ? `+${formatCurrency(monthStats.income)}` : EMPTY_DASH}</strong></span>
    <span class="summary-pill">Gastos: <strong>${hasMovements ? `-${formatCurrency(monthStats.expense)}` : EMPTY_DASH}</strong></span>
    <span class="summary-pill">Balance: <strong>${hasMovements ? formatCurrency(monthStats.net) : EMPTY_DASH}</strong></span>
  `;

  const firstDay = new Date(selectedYear, selectedMonth, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Lunes = 0
  const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
  const todayKey = toDayKey(new Date());

  const cells = [];
  for (let i = 0; i < startOffset; i++) {
    cells.push(`<div class="day-cell is-empty" aria-hidden="true"></div>`);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const mm = String(selectedMonth + 1).padStart(2, "0");
    const dd = String(day).padStart(2, "0");
    const dayKey = `${selectedYear}-${mm}-${dd}`;
    const stats = getAccountDayStats(selectedAccountId, dayKey);
    const hasActivity = stats.count > 0;
    const isToday = dayKey === todayKey;

    cells.push(`
      <button
        type="button"
        class="day-cell ${hasActivity ? "has-activity" : ""} ${isToday ? "is-today" : ""}"
        style="--stagger:${day};"
        data-day-key="${dayKey}"
      >
        <div class="day-top">
          <span>${day}</span>
          ${stats.count ? `<span class="day-count">${stats.count}</span>` : ""}
        </div>
        <div class="day-metrics">
          ${stats.income ? `<span class="day-inc">+${formatCurrency(stats.income)}</span>` : ""}
          ${stats.expense ? `<span class="day-exp">-${formatCurrency(stats.expense)}</span>` : ""}
        </div>
      </button>
    `);
  }

  daysGrid.innerHTML = cells.join("");

  daysGrid.querySelectorAll("[data-day-key]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dayKey = btn.dataset.dayKey;
      window.location.href = `../movements/index.html?accountId=${encodeURIComponent(selectedAccountId)}&mode=day&date=${encodeURIComponent(dayKey)}`;
    });
  });
}

function renderViewVisibility() {
  const isMonthView = calendarView === "month";
  monthsGrid.hidden = isMonthView;
  monthDetailSection.hidden = !isMonthView;
  backToMonthsBtn.hidden = !isMonthView;
}

function renderAll() {
  renderAccountSwitcher();
  if (!selectedAccountId) return;
  renderViewVisibility();
  syncToolbarLabels();
  if (calendarView === "year") {
    renderYearMonths();
  } else {
    renderMonthDays();
  }
}

backToMonthsBtn.addEventListener("click", () => {
  calendarView = "year";
  renderAll();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && calendarView === "month") {
    calendarView = "year";
    renderAll();
  }
});

prevYearBtn.addEventListener("click", () => stepPeriod(-1));
nextYearBtn.addEventListener("click", () => stepPeriod(1));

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

  renderAll();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await loadData();
});