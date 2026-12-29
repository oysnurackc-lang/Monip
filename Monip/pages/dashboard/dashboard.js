import { mountAppShell } from "../../shared/app-shell.js";
import { CARD_COLORS, getCardColor } from "../../shared/card-catalog.js";
import { computeAccountTimeline } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  ref,
  get,
  push,
  set,
  update,
  remove,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("dashboard");

const BANK_LOGO_BASE_URL =
  "https://raw.githubusercontent.com/oysnurackc-lang/bancos/refs/heads/main/";
const TRANSITION_STORAGE_KEY = "finanzas_card_transition";

const accountsContainer = document.getElementById("accountsContainer");
const addAccountBtn = document.getElementById("addAccountBtn");
const addAccountLabel = document.getElementById("addAccountLabel");

const accountModal = document.getElementById("accountModal");
const modalTitle = document.getElementById("modalTitle");
const closeModalBtn = document.getElementById("closeModalBtn");
const stepIndicator1 = document.getElementById("stepIndicator1");
const stepIndicator2 = document.getElementById("stepIndicator2");
const modalStep1 = document.getElementById("modalStep1");
const modalStep2 = document.getElementById("modalStep2");
const modalBackBtn = document.getElementById("modalBackBtn");
const modalNextBtn = document.getElementById("modalNextBtn");
const modalCreateBtn = document.getElementById("modalCreateBtn");
const modalSaveBtn = document.getElementById("modalSaveBtn");
const modalDeleteBtn = document.getElementById("modalDeleteBtn");

const bankInput = document.getElementById("bankInput");
const bankResults = document.getElementById("bankResults");
const bankError = document.getElementById("bankError");
const accountNameInput = document.getElementById("accountNameInput");
const accountNameError = document.getElementById("accountNameError");
const modalColorGrid = document.getElementById("modalColorGrid");
const initialBalanceInput = document.getElementById("initialBalanceInput");
const balanceError = document.getElementById("balanceError");
const balanceDateHint = document.getElementById("balanceDateHint");

const previewCard = document.getElementById("previewCard");
const previewBankLogoBox = document.getElementById("previewBankLogoBox");
const previewAccountName = document.getElementById("previewAccountName");

const deleteConfirmModal = document.getElementById("deleteConfirmModal");
const deleteAccountName = document.getElementById("deleteAccountName");
const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");

let currentUser = null;
let banksMap = {};
let userAccounts = {};
let userMovementsMap = {};

let modalMode = "create"; // "create" | "edit"
let editingAccountId = null;
let originalBalanceDate = null;
let pendingDeleteAccountId = null;

let draft = {
  banco: "",
  bancoLogo: "",
  nombreCuenta: "",
  colorId: CARD_COLORS[0].id,
};

function formatCurrency(value) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(Number(value) || 0);
}

function formatDateEs(isoString) {
  if (!isoString) return "-";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

async function loadBanksJson() {
  try {
    const res = await fetch("../../shared/banks.json");
    if (res.ok) banksMap = await res.json();
  } catch {
    banksMap = {};
  }
}

function getLogoFileForBank(bankName) {
  const key = bankName.trim().toLowerCase();
  if (!key) return "";
  if (banksMap[key]) return banksMap[key];
  const matchedKey = Object.keys(banksMap).find((k) => k.toLowerCase() === key);
  return matchedKey ? banksMap[matchedKey] : "";
}

function renderBankLogoBox(container, bankName, logoFile) {
  if (logoFile) {
    container.innerHTML = `<img src="${BANK_LOGO_BASE_URL}${logoFile}" alt="${bankName}" />`;
    const img = container.querySelector("img");
    img.addEventListener("error", () => {
      container.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
    });
  } else {
    container.innerHTML = `<span class="bank-logo-fallback">${bankName || "BANCO"}</span>`;
  }
}

function renderModalColors() {
  modalColorGrid.innerHTML = CARD_COLORS.map(
    (c) => `
      <button
        type="button"
        class="color-option ${draft.colorId === c.id ? "is-selected" : ""}"
        data-color-id="${c.id}"
        title="${c.label}"
        aria-label="${c.label}"
        style="background:${c.bg};"
      ></button>
    `
  ).join("");

  modalColorGrid.querySelectorAll("[data-color-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      draft.colorId = btn.dataset.colorId;
      renderModalColors();
      renderPreviewCard();
    });
  });
}

function renderPreviewCard() {
  const color = getCardColor(draft.colorId);
  previewCard.style.setProperty("--card-bg", color.bg);
  previewCard.style.setProperty("--card-accent", color.accent);
  previewCard.classList.toggle("is-dark-ink", color.contrast === "dark");

  renderBankLogoBox(previewBankLogoBox, draft.banco, draft.bancoLogo);
  previewAccountName.textContent = draft.nombreCuenta.trim() || "Nombre de la cuenta";
}

function renderBankSuggestions(query) {
  const q = query.trim().toLowerCase();
  const entries = Object.entries(banksMap).filter(([name]) =>
    q ? name.toLowerCase().includes(q) : true
  );

  if (!q || entries.length === 0) {
    bankResults.hidden = true;
    bankResults.innerHTML = "";
    return;
  }

  bankResults.hidden = false;
  bankResults.innerHTML = entries
    .map(
      ([name, file]) => `
        <button type="button" class="bank-option" data-bank-name="${name}" data-bank-file="${file}">
          <img src="${BANK_LOGO_BASE_URL}${file}" alt="${name}" />
          <span>${name.toUpperCase()}</span>
        </button>
      `
    )
    .join("");

  bankResults.querySelectorAll(".bank-option").forEach((btn) => {
    btn.addEventListener("click", () => {
      draft.banco = btn.dataset.bankName;
      draft.bancoLogo = btn.dataset.bankFile;
      bankInput.value = btn.dataset.bankName;
      bankResults.hidden = true;
      renderPreviewCard();
    });
  });
}

function setModalStep(step) {
  const isStep1 = step === 1;
  const isEdit = modalMode === "edit";

  modalStep1.hidden = !isStep1;
  modalStep2.hidden = isStep1;
  stepIndicator1?.classList.toggle("is-active", isStep1);
  stepIndicator2?.classList.toggle("is-active", !isStep1);
  modalBackBtn.hidden = isStep1;
  modalNextBtn.hidden = !isStep1;
  modalCreateBtn.hidden = isStep1 || isEdit;
  modalSaveBtn.hidden = isStep1 || !isEdit;
  modalDeleteBtn.hidden = !isEdit;
}

function openCreateModal() {
  modalMode = "create";
  editingAccountId = null;
  originalBalanceDate = null;
  modalTitle.textContent = "Nueva cuenta";

  draft = {
    banco: "",
    bancoLogo: "",
    nombreCuenta: "",
    colorId: CARD_COLORS[0].id,
  };
  bankInput.value = "";
  accountNameInput.value = "";
  initialBalanceInput.value = "";
  balanceDateHint.hidden = true;
  bankError.textContent = "";
  accountNameError.textContent = "";
  balanceError.textContent = "";
  bankResults.hidden = true;

  renderModalColors();
  renderPreviewCard();
  setModalStep(1);
  accountModal.hidden = false;
}

function openEditModal(accountId) {
  const acc = userAccounts[accountId];
  if (!acc) return;

  modalMode = "edit";
  editingAccountId = accountId;
  const p = acc.personalizacion || {};
  const saldo = acc.saldoInicial || {};
  originalBalanceDate = saldo.fecha || new Date().toISOString();

  modalTitle.textContent = "Editar cuenta";
  draft = {
    banco: p.banco || "",
    bancoLogo: p.bancoLogo || getLogoFileForBank(p.banco || ""),
    nombreCuenta: p.nombreCuenta || "",
    colorId: p.colorId || CARD_COLORS[0].id,
  };

  bankInput.value = draft.banco;
  accountNameInput.value = draft.nombreCuenta;
  initialBalanceInput.value = saldo.cantidad ?? 0;

  balanceDateHint.textContent = `Fecha original del saldo: ${formatDateEs(originalBalanceDate)} (se conservará).`;
  balanceDateHint.hidden = false;

  bankError.textContent = "";
  accountNameError.textContent = "";
  balanceError.textContent = "";
  bankResults.hidden = true;

  renderModalColors();
  renderPreviewCard();
  setModalStep(1);
  accountModal.hidden = false;
}

function closeModal() {
  accountModal.hidden = true;
}

function openDeleteModal(accountId) {
  const acc = userAccounts[accountId];
  if (!acc) return;

  pendingDeleteAccountId = accountId;
  deleteAccountName.textContent = acc.personalizacion?.nombreCuenta || "esta cuenta";
  deleteConfirmModal.hidden = false;
  cancelDeleteBtn.focus();
}

function closeDeleteModal() {
  pendingDeleteAccountId = null;
  deleteConfirmModal.hidden = true;
  confirmDeleteBtn.disabled = false;
}

async function confirmDeleteAccount() {
  if (!currentUser || !pendingDeleteAccountId) return;
  const accountId = pendingDeleteAccountId;

  confirmDeleteBtn.disabled = true;
  try {
    await remove(ref(db, `users/${currentUser.uid}/accounts/${accountId}`));
    if (editingAccountId === accountId) closeModal();
    closeDeleteModal();
    await refreshData();
  } finally {
    confirmDeleteBtn.disabled = false;
  }
}

function renderAccounts(accountsObj) {
  userAccounts = accountsObj || {};
  const entries = Object.entries(userAccounts);

  if (entries.length === 0) {
    accountsContainer.innerHTML = "";
    addAccountBtn.hidden = false;
    addAccountBtn.classList.add("is-empty");
    addAccountLabel.textContent = "Crear nueva cuenta";
    return;
  }

  addAccountBtn.hidden = false;
  addAccountBtn.classList.remove("is-empty");
  addAccountLabel.textContent = "Añadir nueva cuenta";

  accountsContainer.innerHTML = entries
    .map(([id, acc], index) => {
      const p = acc.personalizacion || {};
      const color = getCardColor(p.colorId);
      const saldoFecha = acc.saldoInicial?.fecha;
      const tl = computeAccountTimeline({ id, ...acc }, userMovementsMap, 1);
      const currentMonth = tl.months[0] || { income: 0, expense: 0 };
      const income = currentMonth.income;
      const expense = currentMonth.expense;
      const net = income - expense;
      const currentBalance = tl.currentBalance;
      const maxVal = Math.max(income, expense, 1);
      const incomePct = Math.round((income / maxVal) * 100);
      const expensePct = Math.round((expense / maxVal) * 100);

      const netTone = net > 0 ? "is-gain" : net < 0 ? "is-loss" : "is-neutral";
      const netLabel = net > 0 ? "Balance neto del mes" : net < 0 ? "Desviación del mes" : "Sin cambios";
      const netFormatted = `${net > 0 ? "+" : ""}${formatCurrency(net)}`;
      const barDelay = `${Math.min(index * 70 + 140, 420)}ms`;

      return `
        <article class="account-row" data-account-id="${id}" style="--stagger:${index};">
          <div
            class="account-card ${color.contrast === "dark" ? "is-dark-ink" : ""}"
            style="--card-bg:${color.bg}; --card-accent:${color.accent};"
          >
            <div class="account-card-top">
              <div class="bank-logo-box" data-logo-box></div>
              <span class="card-chip" aria-hidden="true"></span>
            </div>
            <div class="account-card-bottom">
              <span class="account-card-label">Cuenta</span>
              <div class="account-card-name">${p.nombreCuenta || "Sin nombre"}</div>
            </div>
          </div>

          <div class="account-metrics">
            <div class="account-row-header">
              <div class="balance-block">
                <span class="balance-label">Saldo actual</span>
                <span class="balance-value">${formatCurrency(currentBalance)}</span>
                ${saldoFecha ? `<span class="balance-meta-date">Desde ${formatDateEs(saldoFecha)}</span>` : ""}
              </div>

              <div class="account-actions">
                <button type="button" class="icon-action-btn" data-edit-account="${id}">Editar</button>
                <button type="button" class="icon-action-btn is-danger" data-delete-account="${id}">Eliminar</button>
              </div>
            </div>

            <div class="month-chart">
              <div class="month-chart-title">
                <span>Flujo mensual</span>
                <span>${p.banco ? p.banco.toUpperCase() : "RESUMEN"}</span>
              </div>
              <div class="bar-row">
                <span>Ingresos</span>
                <div class="bar-track">
                  <div class="bar-fill is-income" style="width:${incomePct}%; animation-delay:${barDelay};"></div>
                </div>
                <span class="bar-amount">${formatCurrency(income)}</span>
              </div>
              <div class="bar-row">
                <span>Gastos</span>
                <div class="bar-track">
                  <div class="bar-fill is-expense" style="width:${expensePct}%; animation-delay:${barDelay};"></div>
                </div>
                <span class="bar-amount">${formatCurrency(expense)}</span>
              </div>
              <div class="month-result-row ${netTone}">
                <span>${netLabel}</span>
                <strong>${netFormatted}</strong>
              </div>
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  entries.forEach(([id, acc]) => {
    const p = acc.personalizacion || {};
    const box = accountsContainer.querySelector(`[data-account-id="${id}"] [data-logo-box]`);
    if (box) {
      renderBankLogoBox(box, p.banco || "", p.bancoLogo || getLogoFileForBank(p.banco || ""));
    }
  });

  accountsContainer.querySelectorAll("[data-edit-account]").forEach((btn) => {
    btn.addEventListener("click", () => openEditModal(btn.dataset.editAccount));
  });

  accountsContainer.querySelectorAll("[data-delete-account]").forEach((btn) => {
    btn.addEventListener("click", () => openDeleteModal(btn.dataset.deleteAccount));
  });

  accountsContainer.querySelectorAll("[data-account-id] .account-card").forEach((card) => {
    card.addEventListener("click", () => {
      const row = card.closest("[data-account-id]");
      const id = row?.dataset.accountId;
      const acc = id ? userAccounts[id] : null;
      if (!id || !acc) return;

      const p = acc.personalizacion || {};
      const color = getCardColor(p.colorId);
      const targetUrl = `../account/index.html?id=${encodeURIComponent(id)}`;

      try {
        sessionStorage.setItem(
          TRANSITION_STORAGE_KEY,
          JSON.stringify({
            id,
            banco: p.banco || "",
            bancoLogo: p.bancoLogo || getLogoFileForBank(p.banco || ""),
            nombreCuenta: p.nombreCuenta || "Cuenta",
            colorId: p.colorId || color.id,
            bg: color.bg,
            accent: color.accent,
            contrast: color.contrast,
            ts: Date.now(),
          })
        );
      } catch {
        // Ignorar si sessionStorage no está disponible
      }

      card.style.viewTransitionName = "hero-account-card";
      document.documentElement.classList.add("is-leaving-to-account");

      const navigate = () => {
        window.location.href = targetUrl;
      };

      if (typeof document.startViewTransition === "function") {
        const transition = document.startViewTransition(navigate);
        transition.finished.finally(() => {
          card.style.viewTransitionName = "";
          document.documentElement.classList.remove("is-leaving-to-account");
        });
      } else {
        window.setTimeout(navigate, 140);
      }
    });
  });
}

function validateStep1() {
  bankError.textContent = "";
  accountNameError.textContent = "";
  let ok = true;

  if (!draft.banco.trim()) {
    bankError.textContent = "Introduce o selecciona un banco.";
    ok = false;
  }
  if (!draft.nombreCuenta.trim()) {
    accountNameError.textContent = "Ponle un nombre a la cuenta.";
    ok = false;
  }
  return ok;
}

async function refreshData() {
  if (!currentUser) return;
  const [accSnap, movSnap] = await Promise.all([
    get(ref(db, `users/${currentUser.uid}/accounts`)),
    get(ref(db, `users/${currentUser.uid}/movements`)),
  ]);

  userMovementsMap = movSnap.exists() ? movSnap.val() : {};
  renderAccounts(accSnap.exists() ? accSnap.val() : {});
}

// Eventos del modal de cuenta
addAccountBtn.addEventListener("click", openCreateModal);
closeModalBtn.addEventListener("click", closeModal);

accountModal.addEventListener("click", (event) => {
  if (event.target === accountModal) closeModal();
});

bankInput.addEventListener("input", () => {
  draft.banco = bankInput.value.trim();
  draft.bancoLogo = getLogoFileForBank(draft.banco);
  renderBankSuggestions(bankInput.value);
  renderPreviewCard();
});

accountNameInput.addEventListener("input", () => {
  draft.nombreCuenta = accountNameInput.value;
  renderPreviewCard();
});

modalNextBtn.addEventListener("click", () => {
  if (!validateStep1()) return;
  setModalStep(2);
});

modalBackBtn.addEventListener("click", () => setModalStep(1));

modalCreateBtn.addEventListener("click", async () => {
  balanceError.textContent = "";
  const amount = Number(initialBalanceInput.value);
  if (Number.isNaN(amount)) {
    balanceError.textContent = "Introduce una cantidad válida.";
    return;
  }
  if (!currentUser) return;

  modalCreateBtn.disabled = true;
  try {
    const newAccountRef = push(ref(db, `users/${currentUser.uid}/accounts`));
    await set(newAccountRef, {
      personalizacion: {
        banco: draft.banco.trim(),
        bancoLogo: draft.bancoLogo || getLogoFileForBank(draft.banco),
        nombreCuenta: draft.nombreCuenta.trim(),
        colorId: draft.colorId,
      },
      saldoInicial: {
        cantidad: amount,
        fecha: new Date().toISOString(),
      },
    });
    closeModal();
    await refreshData();
  } finally {
    modalCreateBtn.disabled = false;
  }
});

modalSaveBtn.addEventListener("click", async () => {
  if (!validateStep1()) {
    setModalStep(1);
    return;
  }
  balanceError.textContent = "";
  const amount = Number(initialBalanceInput.value);
  if (Number.isNaN(amount)) {
    balanceError.textContent = "Introduce una cantidad válida.";
    return;
  }
  if (!currentUser || !editingAccountId) return;

  modalSaveBtn.disabled = true;
  try {
    const baseRef = `users/${currentUser.uid}/accounts/${editingAccountId}`;
    await update(ref(db, `${baseRef}/personalizacion`), {
      banco: draft.banco.trim(),
      bancoLogo: draft.bancoLogo || getLogoFileForBank(draft.banco),
      nombreCuenta: draft.nombreCuenta.trim(),
      colorId: draft.colorId,
    });

    await update(ref(db, `${baseRef}/saldoInicial`), {
      cantidad: amount,
    });

    closeModal();
    await refreshData();
  } finally {
    modalSaveBtn.disabled = false;
  }
});

// Eventos del modal de confirmación de borrado
modalDeleteBtn.addEventListener("click", () => {
  if (!editingAccountId) return;
  openDeleteModal(editingAccountId);
});

cancelDeleteBtn.addEventListener("click", closeDeleteModal);
confirmDeleteBtn.addEventListener("click", confirmDeleteAccount);

deleteConfirmModal.addEventListener("click", (event) => {
  if (event.target === deleteConfirmModal) closeDeleteModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!deleteConfirmModal.hidden) {
    closeDeleteModal();
  } else if (!accountModal.hidden) {
    closeModal();
  }
});

await loadBanksJson();

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await refreshData();
});