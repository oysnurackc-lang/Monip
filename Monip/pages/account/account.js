import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline, getMonthKey } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  ref,
  get,
  push,
  set,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("dashboard");

const BANK_LOGO_BASE_URL =
  "https://raw.githubusercontent.com/oysnurackc-lang/bancos/refs/heads/main/";
const TRANSITION_STORAGE_KEY = "finanzas_card_transition";

const params = new URLSearchParams(window.location.search);
let currentAccountId = params.get("id") || "";

const accountSwitcher = document.getElementById("accountSwitcher");
const heroCard = document.getElementById("heroCard");
const heroBankLogoBox = document.getElementById("heroBankLogoBox");
const heroAccountName = document.getElementById("heroAccountName");
const heroBalance = document.getElementById("heroBalance");
const heroAnchorNote = document.getElementById("heroAnchorNote");
const heroIncomeBar = document.getElementById("heroIncomeBar");
const heroExpenseBar = document.getElementById("heroExpenseBar");
const heroIncomeVal = document.getElementById("heroIncomeVal");
const heroExpenseVal = document.getElementById("heroExpenseVal");
const monthsList = document.getElementById("monthsList");
const categoriesTitle = document.getElementById("categoriesTitle");
const categoriesList = document.getElementById("categoriesList");

const movementModal = document.getElementById("movementModal");
const openMovementBtn = document.getElementById("openMovementBtn");
const closeMovModalBtn = document.getElementById("closeMovModalBtn");
const cancelMovBtn = document.getElementById("cancelMovBtn");
const saveMovBtn = document.getElementById("saveMovBtn");
const movAmountInput = document.getElementById("movAmountInput");
const movDateInput = document.getElementById("movDateInput");
const movCategoryInput = document.getElementById("movCategoryInput");
const catSuggestions = document.getElementById("catSuggestions");
const movNoteInput = document.getElementById("movNoteInput");
const movError = document.getElementById("movError");

const transferModal = document.getElementById("transferModal");
const openTransferBtn = document.getElementById("openTransferBtn");
const closeTrModalBtn = document.getElementById("closeTrModalBtn");
const cancelTrBtn = document.getElementById("cancelTrBtn");
const saveTrBtn = document.getElementById("saveTrBtn");
const targetAccountSelect = document.getElementById("targetAccountSelect");
const trAmountInput = document.getElementById("trAmountInput");
const trDateInput = document.getElementById("trDateInput");
const trNoteInput = document.getElementById("trNoteInput");
const trError = document.getElementById("trError");

const CATEGORY_PERIOD_LABELS = {
  "1m": "último mes",
  "3m": "últimos 3 meses",
  "6m": "últimos 6 meses",
  "12m": "último año",
  all: "todo el historial",
};

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let categoriesCatalog = [];
let movType = "expense";
let categoryPeriod = "1m";

function formatCurrency(val) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(Number(val) || 0);
}

function todayInputValue() {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeFirebaseKey(label) {
  return label
    .trim()
    .toLowerCase()
    .replace(/[.#$/[\]]/g, "_")
    .replace(/\s+/g, "_");
}

function getPeriodCutoffDate(period) {
  if (period === "all") return null;
  const monthsBack = { "1m": 1, "3m": 3, "6m": 6, "12m": 12 }[period] ?? 1;
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - (monthsBack - 1), 1);
}

function buildMovementsUrl(category) {
  const query = new URLSearchParams({
    accountId: currentAccountId,
    mode: "category",
    category,
    period: categoryPeriod,
  });

  if (categoryPeriod === "1m") {
    query.set("month", getMonthKey(new Date()));
  } else {
    const cutoff = getPeriodCutoffDate(categoryPeriod);
    if (cutoff) {
      const yyyy = cutoff.getFullYear();
      const mm = String(cutoff.getMonth() + 1).padStart(2, "0");
      const dd = String(cutoff.getDate()).padStart(2, "0");
      query.set("from", `${yyyy}-${mm}-${dd}`);
    }
  }

  return `../movements/index.html?${query.toString()}`;
}

function computeCategoriesForPeriod(accountId, period) {
  const cutoff = getPeriodCutoffDate(period);
  const map = new Map();

  for (const m of Object.values(movementsMap || {})) {
    if (!m || m.accountId !== accountId || !m.date) continue;
    const d = new Date(m.date);
    if (Number.isNaN(d.getTime())) continue;
    if (cutoff && d < cutoff) continue;

    const isTransfer = m.type === "transfer_in" || m.type === "transfer_out";
    const category = isTransfer ? "Transferencia" : (m.category || "Sin categoría").trim();
    const amt = Number(m.amount) || 0;
    const entry = map.get(category) || {
      category,
      income: 0,
      expense: 0,
      isTransfer,
      hasIncomeType: false,
    };

    if (isTransfer) {
      entry.isTransfer = true;
      if (m.type === "transfer_in") entry.income += amt;
      if (m.type === "transfer_out") entry.expense += amt;
    } else if (m.type === "income") {
      entry.hasIncomeType = true;
      entry.income += amt;
    } else {
      entry.expense += amt;
    }

    map.set(category, entry);
  }

  return [...map.values()].sort((a, b) => b.expense + b.income - (a.expense + a.income));
}

function renderCategoryAmounts(c) {
  if (c.isTransfer) {
    const lines = [];
    if (c.income > 0) lines.push(`<div>Ingresos: ${formatCurrency(c.income)}</div>`);
    if (c.expense > 0) lines.push(`<div>Gastos: ${formatCurrency(c.expense)}</div>`);
    return lines.join("") || `<div>${formatCurrency(0)}</div>`;
  }
  if (c.hasIncomeType || c.category.toLowerCase() === "ingreso") {
    return `<div>Ingresos: ${formatCurrency(c.income)}</div>`;
  }
  return `<div>Gastos: ${formatCurrency(c.expense)}</div>`;
}

function renderBankLogo(box, bankName, logoFile) {
  if (!box) return;
  if (logoFile) {
    box.innerHTML = `<img src="${BANK_LOGO_BASE_URL}${logoFile}" alt="${bankName}" />`;
    box.querySelector("img")?.addEventListener("error", () => {
      box.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
    });
  } else {
    box.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
  }
}

function hydrateCardFromTransitionSnapshot() {
  try {
    const raw = sessionStorage.getItem(TRANSITION_STORAGE_KEY);
    if (!raw) return;
    const snap = JSON.parse(raw);
    sessionStorage.removeItem(TRANSITION_STORAGE_KEY);

    if (!snap || !snap.bg) return;
    if (currentAccountId && snap.id && snap.id !== currentAccountId) return;

    heroCard?.style.setProperty("--card-bg", snap.bg);
    heroCard?.style.setProperty("--card-accent", snap.accent || "#a8e6cf");
    heroCard?.classList.toggle("is-dark-ink", snap.contrast === "dark");
    renderBankLogo(heroBankLogoBox, snap.banco || "", snap.bancoLogo || "");
    if (heroAccountName && snap.nombreCuenta) {
      heroAccountName.textContent = snap.nombreCuenta;
    }
  } catch {
    // Ignorar errores de parseo o almacenamiento
  }
}

function renderSwitcher() {
  if (!accountSwitcher) return;
  const entries = Object.entries(accountsMap);
  accountSwitcher.innerHTML = entries
    .map(([id, acc]) => {
      const p = acc.personalizacion || {};
      const color = getCardColor(p.colorId);
      const tl = computeAccountTimeline({ id, ...acc }, movementsMap, 1);
      return `
        <a class="mini-account-pill ${id === currentAccountId ? "is-active" : ""}" href="?id=${encodeURIComponent(id)}">
          <span class="mini-swatch" style="background:${color.bg};"></span>
          <span class="mini-meta">
            <span class="mini-name">${p.nombreCuenta || "Cuenta"}</span>
            <span class="mini-balance">${formatCurrency(tl.currentBalance)}</span>
          </span>
        </a>
      `;
    })
    .join("");
}

function renderCategoriesOnly() {
  if (!currentAccountId || !categoriesList) return;
  const label = CATEGORY_PERIOD_LABELS[categoryPeriod] || "último mes";
  if (categoriesTitle) categoriesTitle.textContent = `Categorías (${label})`;

  const categories = computeCategoriesForPeriod(currentAccountId, categoryPeriod);

  categoriesList.innerHTML = categories.length
    ? categories
        .map(
          (c, idx) => `
            <div class="category-row" data-cat-index="${idx}" style="--stagger:${idx};">
              <strong>${c.category}</strong>
              <div class="category-amounts">${renderCategoryAmounts(c)}</div>
            </div>
          `
        )
        .join("")
    : `<span class="anchor-note">Sin movimientos en ${label}.</span>`;

  categoriesList.querySelectorAll("[data-cat-index]").forEach((el) => {
    const item = categories[Number(el.dataset.catIndex)];
    if (!item) return;
    el.addEventListener("click", () => {
      window.location.href = buildMovementsUrl(item.category);
    });
  });
}

function renderAccountDetail() {
  const acc = accountsMap[currentAccountId];
  if (!acc) return;

  const p = acc.personalizacion || {};
  const color = getCardColor(p.colorId);
  const tl = computeAccountTimeline({ id: currentAccountId, ...acc }, movementsMap, 6);
  const currentMonth = tl.months?.[0] || { income: 0, expense: 0 };

  heroCard?.style.setProperty("--card-bg", color.bg);
  heroCard?.style.setProperty("--card-accent", color.accent);
  heroCard?.classList.toggle("is-dark-ink", color.contrast === "dark");
  renderBankLogo(heroBankLogoBox, p.banco || "", p.bancoLogo || "");
  if (heroAccountName) heroAccountName.textContent = p.nombreCuenta || "Cuenta";

  if (heroBalance) heroBalance.textContent = formatCurrency(tl.currentBalance);
  if (heroAnchorNote) {
    heroAnchorNote.textContent = p.banco ? p.banco.toUpperCase() : "";
  }

  const maxBar = Math.max(currentMonth.income, currentMonth.expense, 1);
  if (heroIncomeBar) heroIncomeBar.style.width = `${Math.round((currentMonth.income / maxBar) * 100)}%`;
  if (heroExpenseBar) heroExpenseBar.style.width = `${Math.round((currentMonth.expense / maxBar) * 100)}%`;
  if (heroIncomeVal) heroIncomeVal.textContent = formatCurrency(currentMonth.income);
  if (heroExpenseVal) heroExpenseVal.textContent = formatCurrency(currentMonth.expense);

  if (openTransferBtn) {
    const hasTargets = Object.keys(accountsMap).some((id) => id !== currentAccountId);
    openTransferBtn.disabled = !hasTargets;
  }

  if (monthsList) {
    monthsList.innerHTML = (tl.months || [])
      .map(
        (m, idx) => `
          <article class="month-card" data-month-key="${m.key}" style="--stagger:${idx};">
            <div class="month-card-top">
              <span>${m.label}</span>
              <span>${m.isCurrent ? "Actual" : "Cerrado"}</span>
            </div>
            <div class="month-stats">
              <span>Inicio: <strong>${formatCurrency(m.startBalance)}</strong></span>
              <span>${m.isCurrent ? "Actual" : "Cierre"}: <strong>${formatCurrency(m.endBalance)}</strong></span>
              <span>Ingresos: <strong>${formatCurrency(m.income)}</strong></span>
              <span>Gastos: <strong>${formatCurrency(m.expense)}</strong></span>
            </div>
          </article>
        `
      )
      .join("");

    monthsList.querySelectorAll("[data-month-key]").forEach((el) => {
      el.style.cursor = "pointer";
      el.addEventListener("click", () => {
        const monthKey = el.dataset.monthKey;
        window.location.href = `../movements/index.html?accountId=${encodeURIComponent(currentAccountId)}&mode=month&month=${encodeURIComponent(monthKey)}`;
      });
    });
  }

  renderCategoriesOnly();
}

document.querySelectorAll("[data-cat-period]").forEach((btn) => {
  btn.addEventListener("click", () => {
    categoryPeriod = btn.dataset.catPeriod;
    document.querySelectorAll("[data-cat-period]").forEach((b) => {
      b.classList.toggle("is-active", b === btn);
    });
    renderCategoriesOnly();
  });
});

async function refreshAll() {
  if (!currentUser) return;
  const [accSnap, movSnap, catSnap] = await Promise.all([
    get(ref(db, `users/${currentUser.uid}/accounts`)),
    get(ref(db, `users/${currentUser.uid}/movements`)),
    get(ref(db, `users/${currentUser.uid}/categories`)),
  ]);

  accountsMap = accSnap.exists() ? accSnap.val() : {};
  movementsMap = movSnap.exists() ? movSnap.val() : {};
  categoriesCatalog = catSnap.exists() ? Object.values(catSnap.val()) : [];

  if (!currentAccountId || !accountsMap[currentAccountId]) {
    currentAccountId = Object.keys(accountsMap)[0] || "";
  }

  renderSwitcher();
  renderAccountDetail();
}

function syncMovTypeUI() {
  document.querySelectorAll("[data-mov-type]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.movType === movType);
  });
  if (movType === "income") {
    movCategoryInput.value = "Ingreso";
    movCategoryInput.disabled = true;
    catSuggestions.hidden = true;
  } else {
    movCategoryInput.disabled = false;
    if (movCategoryInput.value === "Ingreso") movCategoryInput.value = "";
  }
}

openMovementBtn?.addEventListener("click", () => {
  movType = "expense";
  movAmountInput.value = "";
  movDateInput.value = todayInputValue();
  movCategoryInput.value = "";
  movNoteInput.value = "";
  movError.textContent = "";
  syncMovTypeUI();
  movementModal.hidden = false;
});

document.querySelectorAll("[data-mov-type]").forEach((btn) => {
  btn.addEventListener("click", () => {
    movType = btn.dataset.movType;
    syncMovTypeUI();
  });
});

movCategoryInput?.addEventListener("input", () => {
  if (movType === "income") return;
  const q = movCategoryInput.value.trim().toLowerCase();
  const matches = categoriesCatalog.filter((c) => c.toLowerCase().includes(q));
  if (!matches.length) {
    catSuggestions.hidden = true;
    return;
  }
  catSuggestions.hidden = false;
  catSuggestions.innerHTML = matches
    .map((c) => `<button type="button" class="cat-option">${c}</button>`)
    .join("");
  catSuggestions.querySelectorAll(".cat-option").forEach((b) => {
    b.addEventListener("click", () => {
      movCategoryInput.value = b.textContent;
      catSuggestions.hidden = true;
    });
  });
});

saveMovBtn?.addEventListener("click", async () => {
  movError.textContent = "";
  const amount = Number(movAmountInput.value);
  const date = movDateInput.value;
  const category = movType === "income" ? "Ingreso" : movCategoryInput.value.trim();

  if (!(amount > 0)) {
    movError.textContent = "Introduce una cantidad mayor que 0.";
    return;
  }
  if (!date) {
    movError.textContent = "Selecciona una fecha.";
    return;
  }
  if (!category) {
    movError.textContent = "Indica o crea una categoría.";
    return;
  }

  const newRef = push(ref(db, `users/${currentUser.uid}/movements`));
  await set(newRef, {
    accountId: currentAccountId,
    type: movType,
    amount,
    category,
    note: movNoteInput.value.trim(),
    date: `${date}T12:00:00.000Z`,
  });

  const safeKey = sanitizeFirebaseKey(category);
  if (movType === "expense" && safeKey && !categoriesCatalog.includes(category)) {
    await set(ref(db, `users/${currentUser.uid}/categories/${safeKey}`), category);
  }

  movementModal.hidden = true;
  await refreshAll();
});

openTransferBtn?.addEventListener("click", () => {
  const targets = Object.entries(accountsMap).filter(([id]) => id !== currentAccountId);
  if (!targets.length) return;
  targetAccountSelect.innerHTML = targets
    .map(([id, acc]) => `<option value="${id}">${acc.personalizacion?.nombreCuenta || id}</option>`)
    .join("");
  trAmountInput.value = "";
  trDateInput.value = todayInputValue();
  trNoteInput.value = "";
  trError.textContent = "";
  transferModal.hidden = false;
});

saveTrBtn?.addEventListener("click", async () => {
  trError.textContent = "";
  const targetId = targetAccountSelect.value;
  const amount = Number(trAmountInput.value);
  const date = trDateInput.value;
  const note = trNoteInput.value.trim();

  if (!targetId || targetId === currentAccountId) {
    trError.textContent = "Elige una cuenta destino distinta.";
    return;
  }
  if (!(amount > 0)) {
    trError.textContent = "Introduce una cantidad mayor que 0.";
    return;
  }

  const isoDate = `${date || todayInputValue()}T12:00:00.000Z`;
  const transferGroupId = push(ref(db, `users/${currentUser.uid}/movements`)).key;

  const outRef = push(ref(db, `users/${currentUser.uid}/movements`));
  const inRef = push(ref(db, `users/${currentUser.uid}/movements`));

  await Promise.all([
    set(outRef, {
      accountId: currentAccountId,
      targetAccountId: targetId,
      transferGroupId,
      type: "transfer_out",
      amount,
      category: "Transferencia",
      note,
      date: isoDate,
    }),
    set(inRef, {
      accountId: targetId,
      sourceAccountId: currentAccountId,
      transferGroupId,
      type: "transfer_in",
      amount,
      category: "Transferencia",
      note,
      date: isoDate,
    }),
  ]);

  transferModal.hidden = true;
  await refreshAll();
});

[closeMovModalBtn, cancelMovBtn].forEach((b) =>
  b?.addEventListener("click", () => (movementModal.hidden = true))
);
[closeTrModalBtn, cancelTrBtn].forEach((b) =>
  b?.addEventListener("click", () => (transferModal.hidden = true))
);

movementModal?.addEventListener("click", (e) => {
  if (e.target === movementModal) movementModal.hidden = true;
});
transferModal?.addEventListener("click", (e) => {
  if (e.target === transferModal) transferModal.hidden = true;
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!transferModal?.hidden) transferModal.hidden = true;
  else if (!movementModal?.hidden) movementModal.hidden = true;
});

hydrateCardFromTransitionSnapshot();

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await refreshAll();
});