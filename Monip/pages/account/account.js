import { mountAppShell } from "../../shared/app-shell.js";
import { getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  ref,
  get,
  push,
  set,
  update,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("dashboard");

const BANK_LOGO_BASE_URL =
  "https://raw.githubusercontent.com/oysnurackc-lang/bancos/refs/heads/main/";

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
const categoriesList = document.getElementById("categoriesList");

// Modal movimiento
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

// Modal transferencia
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

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let categoriesCatalog = [];
let movType = "expense";

function formatCurrency(val) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(Number(val) || 0);
}

function todayInputValue() {
  return new Date().toISOString().slice(0, 10);
}

function renderBankLogo(box, bankName, logoFile) {
  if (logoFile) {
    box.innerHTML = `<img src="${BANK_LOGO_BASE_URL}${logoFile}" alt="${bankName}" />`;
    box.querySelector("img")?.addEventListener("error", () => {
      box.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
    });
  } else {
    box.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
  }
}

function renderSwitcher() {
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

function renderAccountDetail() {
  const acc = accountsMap[currentAccountId];
  if (!acc) return;

  const p = acc.personalizacion || {};
  const color = getCardColor(p.colorId);
  const tl = computeAccountTimeline({ id: currentAccountId, ...acc }, movementsMap, 6);
  const currentMonth = tl.months[0];

  heroCard.style.setProperty("--card-bg", color.bg);
  heroCard.style.setProperty("--card-accent", color.accent);
  heroCard.classList.toggle("is-dark-ink", color.contrast === "dark");
  renderBankLogo(heroBankLogoBox, p.banco || "", p.bancoLogo || "");
  heroAccountName.textContent = p.nombreCuenta || "Cuenta";

  heroBalance.textContent = formatCurrency(tl.currentBalance);
  heroAnchorNote.textContent = `Saldo inicial fijo: ${formatCurrency(acc.saldoInicial?.cantidad || 0)} (${tl.anchorDay})`;

  const maxBar = Math.max(currentMonth.income, currentMonth.expense, 1);
  heroIncomeBar.style.width = `${Math.round((currentMonth.income / maxBar) * 100)}%`;
  heroExpenseBar.style.width = `${Math.round((currentMonth.expense / maxBar) * 100)}%`;
  heroIncomeVal.textContent = formatCurrency(currentMonth.income);
  heroExpenseVal.textContent = formatCurrency(currentMonth.expense);

  monthsList.innerHTML = tl.months
    .map(
      (m) => `
        <article class="month-card" data-month-key="${m.key}">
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

  categoriesList.innerHTML = tl.categories.length
    ? tl.categories
        .map(
          (c) => `
            <div class="category-row" data-category="${encodeURIComponent(c.category)}">
              <strong>${c.category}</strong>
              <div class="category-amounts">
                <div>Ingresos: ${formatCurrency(c.income)}</div>
                <div>Gastos: ${formatCurrency(c.expense)}</div>
              </div>
            </div>
          `
        )
        .join("")
    : `<span class="anchor-note">Sin movimientos en el último mes.</span>`;

  monthsList.querySelectorAll("[data-month-key]").forEach((el) => {
    el.style.cursor = "pointer";
    el.addEventListener("click", () => {
      const monthKey = el.dataset.monthKey;
      window.location.href = `../movements/index.html?accountId=${encodeURIComponent(currentAccountId)}&mode=month&month=${encodeURIComponent(monthKey)}`;
    });
  });

  categoriesList.querySelectorAll("[data-category]").forEach((el) => {
    el.style.cursor = "pointer";
    el.addEventListener("click", () => {
      const category = el.dataset.category;
      const currentMonthKey = tl.months[0]?.key || "";
      window.location.href = `../movements/index.html?accountId=${encodeURIComponent(currentAccountId)}&mode=category&category=${category}&month=${encodeURIComponent(currentMonthKey)}`;
    });
  });
}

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

// Movimiento modal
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

openMovementBtn.addEventListener("click", () => {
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

movCategoryInput.addEventListener("input", () => {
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

saveMovBtn.addEventListener("click", async () => {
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

  if (movType === "expense" && !categoriesCatalog.includes(category)) {
    await set(ref(db, `users/${currentUser.uid}/categories/${category.toLowerCase().replace(/\s+/g, "_")}`), category);
  }

  movementModal.hidden = true;
  await refreshAll();
});

// Transferencia modal
openTransferBtn.addEventListener("click", () => {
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

saveTrBtn.addEventListener("click", async () => {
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

[closeMovModalBtn, cancelMovBtn].forEach((b) => b.addEventListener("click", () => (movementModal.hidden = true)));
[closeTrModalBtn, cancelTrBtn].forEach((b) => b.addEventListener("click", () => (transferModal.hidden = true)));

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await refreshAll();
});