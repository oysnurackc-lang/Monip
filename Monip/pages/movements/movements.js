import { mountAppShell } from "../../shared/app-shell.js";
import { getMonthKey, toDayKey } from "../../shared/finance-calc.js";
import { auth, db } from "../../config/firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  ref,
  get,
  update,
  remove,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("dashboard");

const params = new URLSearchParams(window.location.search);
const accountId = params.get("accountId") || "";
const rawMode = params.get("mode");
const mode = rawMode === "category" ? "category" : rawMode === "day" ? "day" : "month";
const filterPeriod = params.get("period") || "";
const filterFrom = params.get("from") || "";
const hasExplicitMonth = params.has("month");
const filterMonth = params.get("month") || getMonthKey(new Date());
const filterCategory = decodeURIComponent(params.get("category") || "");
const filterDate = params.get("date") || "";

const pageTitle = document.getElementById("pageTitle");
const pageSubtitle = document.getElementById("pageSubtitle");
const summaryKicker = document.getElementById("summaryKicker");
const summaryTitle = document.getElementById("summaryTitle");
const sumCount = document.getElementById("sumCount");
const sumIncome = document.getElementById("sumIncome");
const sumExpense = document.getElementById("sumExpense");
const sumNet = document.getElementById("sumNet");
const backToAccountBtn = document.getElementById("backToAccountBtn");
const movementsList = document.getElementById("movementsList");

// Modal editar
const editModal = document.getElementById("editModal");
const closeEditModalBtn = document.getElementById("closeEditModalBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const saveEditBtn = document.getElementById("saveEditBtn");
const transferNotice = document.getElementById("transferNotice");
const editAmountInput = document.getElementById("editAmountInput");
const editDateInput = document.getElementById("editDateInput");
const editCategoryInput = document.getElementById("editCategoryInput");
const editNoteInput = document.getElementById("editNoteInput");
const editError = document.getElementById("editError");

// Modal eliminar
const deleteModal = document.getElementById("deleteModal");
const closeDeleteModalBtn = document.getElementById("closeDeleteModalBtn");
const cancelDeleteBtn = document.getElementById("cancelDeleteBtn");
const confirmDeleteBtn = document.getElementById("confirmDeleteBtn");
const deleteModalText = document.getElementById("deleteModalText");

const PERIOD_LABELS = {
  "1m": "último mes",
  "3m": "últimos 3 meses",
  "6m": "últimos 6 meses",
  "12m": "último año",
  all: "todo el historial",
};

let currentUser = null;
let accountsMap = {};
let movementsMap = {};
let editingMovId = null;
let deletingMovId = null;

function formatCurrency(val) {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
  }).format(Number(val) || 0);
}

function formatDateEs(input) {
  if (!input) return "-";
  const datePart = /^\d{4}-\d{2}-\d{2}$/.test(String(input).trim())
    ? `${String(input).trim()}T12:00:00`
    : input;
  const d = new Date(datePart);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function parseFromDate(fromStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromStr)) return null;
  const [y, m, d] = fromStr.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

function isTransfer(m) {
  return m.type === "transfer_out" || m.type === "transfer_in";
}

function findLinkedTransferIds(targetId, targetMov) {
  const ids = [targetId];
  if (!isTransfer(targetMov)) return ids;

  for (const [id, m] of Object.entries(movementsMap)) {
    if (id === targetId) continue;
    if (targetMov.transferGroupId && m.transferGroupId === targetMov.transferGroupId) {
      ids.push(id);
      continue;
    }
    const sameAmount = Number(m.amount) === Number(targetMov.amount);
    const sameDate = toDayKey(m.date) === toDayKey(targetMov.date);
    const oppositePair =
      (targetMov.type === "transfer_out" &&
        m.type === "transfer_in" &&
        m.accountId === targetMov.targetAccountId &&
        m.targetAccountId === targetMov.accountId) ||
      (targetMov.type === "transfer_in" &&
        m.type === "transfer_out" &&
        m.accountId === targetMov.sourceAccountId &&
        m.sourceAccountId === targetMov.accountId);

    if (sameAmount && sameDate && oppositePair) {
      ids.push(id);
    }
  }
  return ids;
}

function getFilteredMovements() {
  const fromDate = parseFromDate(filterFrom);

  return Object.entries(movementsMap)
    .map(([id, m]) => ({ id, ...m }))
    .filter((m) => {
      if (!m || m.accountId !== accountId || !m.date) return false;
      const d = new Date(m.date);
      if (Number.isNaN(d.getTime())) return false;

      if (mode === "day") {
        return toDayKey(m.date) === filterDate;
      }

      if (mode === "month") {
        return getMonthKey(d) === filterMonth;
      }

      const isTr = isTransfer(m);
      const effectiveCategory = isTr ? "Transferencia" : (m.category || "").trim();
      const catMatch = effectiveCategory.toLowerCase() === filterCategory.toLowerCase();
      if (!catMatch) return false;

      if (filterPeriod === "all") return true;
      if (fromDate) return d >= fromDate;
      if (hasExplicitMonth && filterMonth) return getMonthKey(d) === filterMonth;
      return true;
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function renderAll() {
  const accName = accountsMap[accountId]?.personalizacion?.nombreCuenta || "Cuenta";
  const filtered = getFilteredMovements();

  if (mode === "day") {
    if (pageTitle) pageTitle.textContent = `Día · ${formatDateEs(filterDate)}`;
    if (summaryKicker) summaryKicker.textContent = "Resumen diario";
    if (summaryTitle) summaryTitle.textContent = `${accName} — ${formatDateEs(filterDate)}`;
  } else if (mode === "month") {
    if (pageTitle) pageTitle.textContent = `Movimientos · ${filterMonth}`;
    if (summaryKicker) summaryKicker.textContent = "Resumen mensual";
    if (summaryTitle) summaryTitle.textContent = `${accName} — ${filterMonth}`;
  } else {
    const periodSuffix = PERIOD_LABELS[filterPeriod] ? ` (${PERIOD_LABELS[filterPeriod]})` : "";
    if (pageTitle) pageTitle.textContent = `Categoría · ${filterCategory}${periodSuffix}`;
    if (summaryKicker) summaryKicker.textContent = "Resumen de categoría";
    if (summaryTitle) summaryTitle.textContent = `${filterCategory || "Categoría"}${periodSuffix}`;
  }
  if (pageSubtitle) pageSubtitle.textContent = `Cuenta: ${accName}`;

  let income = 0;
  let expense = 0;
  for (const m of filtered) {
    const amt = Number(m.amount) || 0;
    if (m.type === "income" || m.type === "transfer_in") income += amt;
    if (m.type === "expense" || m.type === "transfer_out") expense += amt;
  }

  if (sumCount) sumCount.textContent = String(filtered.length);
  if (sumIncome) sumIncome.textContent = formatCurrency(income);
  if (sumExpense) sumExpense.textContent = formatCurrency(expense);
  if (sumNet) sumNet.textContent = formatCurrency(income - expense);

  if (!movementsList) return;

  if (!filtered.length) {
    movementsList.innerHTML = `<div class="empty-state">No hay movimientos en este filtro.</div>`;
    return;
  }

  movementsList.innerHTML = filtered
    .map((m, idx) => {
      const isPositive = m.type === "income" || m.type === "transfer_in";
      const sign = isPositive ? "+" : "-";
      const typeLabel =
        m.type === "income"
          ? "Ingreso"
          : m.type === "expense"
            ? "Gasto"
            : "Transferencia";

      return `
        <article class="movement-item" data-mov-id="${m.id}" style="--stagger:${idx};">
          <div class="movement-main">
            <div class="movement-top">
              <span class="movement-cat">${m.category || typeLabel}</span>
              <span class="movement-badge">${typeLabel}</span>
            </div>
            ${m.note ? `<div class="movement-note">${m.note}</div>` : ""}
            <div class="movement-date">${formatDateEs(m.date)}</div>
          </div>

          <div class="movement-right">
            <span class="movement-amount ${isPositive ? "is-positive" : "is-negative"}">
              ${sign}${formatCurrency(m.amount)}
            </span>
            <button type="button" class="action-btn" data-edit-mov="${m.id}">Editar</button>
            <button type="button" class="action-btn is-danger" data-del-mov="${m.id}">Eliminar</button>
          </div>
        </article>
      `;
    })
    .join("");

  movementsList.querySelectorAll("[data-edit-mov]").forEach((btn) => {
    btn.addEventListener("click", () => openEditModal(btn.dataset.editMov));
  });

  movementsList.querySelectorAll("[data-del-mov]").forEach((btn) => {
    btn.addEventListener("click", () => openDeleteModal(btn.dataset.delMov));
  });
}

function openEditModal(movId) {
  const m = movementsMap[movId];
  if (!m) return;
  editingMovId = movId;
  if (editError) editError.textContent = "";

  const isTr = isTransfer(m);
  if (transferNotice) transferNotice.hidden = !isTr;
  if (editAmountInput) editAmountInput.value = Number(m.amount) || 0;
  if (editDateInput) editDateInput.value = toDayKey(m.date);
  if (editCategoryInput) {
    editCategoryInput.value = isTr ? "Transferencia" : m.category || "";
    editCategoryInput.disabled = isTr;
  }
  if (editNoteInput) editNoteInput.value = m.note || "";

  if (editModal) editModal.hidden = false;
}

saveEditBtn?.addEventListener("click", async () => {
  if (!currentUser || !editingMovId) return;
  const targetMov = movementsMap[editingMovId];
  if (!targetMov) return;

  const amount = Number(editAmountInput.value);
  const dateStr = editDateInput.value;
  const category = isTransfer(targetMov) ? "Transferencia" : editCategoryInput.value.trim();
  const note = editNoteInput.value.trim();

  if (!(amount > 0)) {
    editError.textContent = "Introduce una cantidad mayor que 0.";
    return;
  }
  if (!dateStr) {
    editError.textContent = "Selecciona una fecha.";
    return;
  }
  if (!category) {
    editError.textContent = "Indica una categoría.";
    return;
  }

  const isoDate = `${dateStr}T12:00:00.000Z`;
  const linkedIds = findLinkedTransferIds(editingMovId, targetMov);

  saveEditBtn.disabled = true;
  try {
    await Promise.all(
      linkedIds.map((id) =>
        update(ref(db, `users/${currentUser.uid}/movements/${id}`), {
          amount,
          date: isoDate,
          category,
          note,
        })
      )
    );
    editModal.hidden = true;
    await refreshData();
  } finally {
    saveEditBtn.disabled = false;
  }
});

function openDeleteModal(movId) {
  const m = movementsMap[movId];
  if (!m) return;
  deletingMovId = movId;
  if (deleteModalText) {
    deleteModalText.textContent = isTransfer(m)
      ? "Esta transferencia se eliminará de ambas cuentas afectadas."
      : "¿Seguro que quieres eliminar este movimiento?";
  }
  if (deleteModal) deleteModal.hidden = false;
}

confirmDeleteBtn?.addEventListener("click", async () => {
  if (!currentUser || !deletingMovId) return;
  const targetMov = movementsMap[deletingMovId];
  if (!targetMov) return;

  const linkedIds = findLinkedTransferIds(deletingMovId, targetMov);
  confirmDeleteBtn.disabled = true;
  try {
    await Promise.all(
      linkedIds.map((id) => remove(ref(db, `users/${currentUser.uid}/movements/${id}`)))
    );
    deleteModal.hidden = true;
    await refreshData();
  } finally {
    confirmDeleteBtn.disabled = false;
  }
});

[closeEditModalBtn, cancelEditBtn].forEach((b) =>
  b?.addEventListener("click", () => {
    if (editModal) editModal.hidden = true;
  })
);
[closeDeleteModalBtn, cancelDeleteBtn].forEach((b) =>
  b?.addEventListener("click", () => {
    if (deleteModal) deleteModal.hidden = true;
  })
);

editModal?.addEventListener("click", (e) => {
  if (e.target === editModal) editModal.hidden = true;
});
deleteModal?.addEventListener("click", (e) => {
  if (e.target === deleteModal) deleteModal.hidden = true;
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!deleteModal?.hidden) deleteModal.hidden = true;
  else if (!editModal?.hidden) editModal.hidden = true;
});

backToAccountBtn?.addEventListener("click", () => {
  window.location.href = `../account/index.html?id=${encodeURIComponent(accountId)}`;
});

async function refreshData() {
  const [accSnap, movSnap] = await Promise.all([
    get(ref(db, `users/${currentUser.uid}/accounts`)),
    get(ref(db, `users/${currentUser.uid}/movements`)),
  ]);
  accountsMap = accSnap.exists() ? accSnap.val() : {};
  movementsMap = movSnap.exists() ? movSnap.val() : {};
  renderAll();
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }
  currentUser = user;
  await refreshData();
});