import { mountAppShell } from "../../shared/app-shell.js";
import { CARD_COLORS, CARD_LOGOS, getCardColor, getCardLogo } from "../../shared/card-catalog.js";
import { auth, db } from "../../config/firebase.js";
import {
  onAuthStateChanged,
  updatePassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  ref,
  get,
  update,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

mountAppShell("profile");

const syncStatus = document.getElementById("syncStatus");
const syncStatusText = document.getElementById("syncStatusText");
const profileBankCard = document.getElementById("profileBankCard");
const cardLogoBadge = document.getElementById("cardLogoBadge");
const cardGender = document.getElementById("cardGender");
const cardHolder = document.getElementById("cardHolder");
const cardBirth = document.getElementById("cardBirth");
const profileEmailText = document.getElementById("profileEmailText");

const firstNameInput = document.getElementById("firstNameInput");
const lastNameInput = document.getElementById("lastNameInput");
const birthDateInput = document.getElementById("birthDateInput");
const genderSelect = document.getElementById("genderSelect");
const profileFeedback = document.getElementById("profileFeedback");

const logoGrid = document.getElementById("logoGrid");
const colorGrid = document.getElementById("colorGrid");

const newPasswordInput = document.getElementById("newPasswordInput");
const confirmPasswordInput = document.getElementById("confirmPasswordInput");
const changePasswordBtn = document.getElementById("changePasswordBtn");
const passwordFeedback = document.getElementById("passwordFeedback");
const logoutProfileBtn = document.getElementById("logoutProfileBtn");

let currentUser = null;
let saveTimer = null;
let cardPulseTimer = null;
let profileState = {
  email: "",
  firstName: "",
  lastName: "",
  birthDate: "",
  gender: "",
  logoId: "person-default",
  colorId: "forest",
};

function setSyncState(mode, text) {
  if (syncStatusText) {
    syncStatusText.textContent = text;
  } else {
    syncStatus.textContent = text;
  }
  syncStatus.className = "sync-pill";
  if (mode === "saving") syncStatus.classList.add("is-saving");
  if (mode === "error") syncStatus.classList.add("is-error");
}

function triggerCardPulse() {
  if (!profileBankCard) return;
  profileBankCard.classList.remove("is-updating");
  void profileBankCard.offsetWidth;
  profileBankCard.classList.add("is-updating");
  clearTimeout(cardPulseTimer);
  cardPulseTimer = setTimeout(() => {
    profileBankCard.classList.remove("is-updating");
  }, 360);
}

function isValidBirthDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || year < 1900 || year > new Date().getFullYear()) return false;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function renderCard({ animate = false } = {}) {
  const color = getCardColor(profileState.colorId);
  const logo = getCardLogo(profileState.logoId);
  const fullName =
    `${profileState.firstName} ${profileState.lastName}`.trim().toUpperCase() ||
    "NOMBRE Y APELLIDOS";

  profileBankCard.style.setProperty("--card-bg", color.bg);
  profileBankCard.style.setProperty("--card-accent", color.accent);
  profileBankCard.classList.toggle("is-dark-ink", color.contrast === "dark");

  cardLogoBadge.innerHTML = `<svg viewBox="0 0 24 24">${logo.svg}</svg>`;
  cardGender.textContent = profileState.gender ? profileState.gender.toUpperCase() : "--";
  cardHolder.textContent = fullName;
  cardBirth.textContent = profileState.birthDate || "dd/mm/aaaa";
  if (profileEmailText) {
    profileEmailText.textContent = profileState.email || "—";
  }

  if (animate) triggerCardPulse();
}

function renderCustomizers() {
  logoGrid.innerHTML = CARD_LOGOS.map(
    (logo) => `
      <button
        type="button"
        class="logo-option ${profileState.logoId === logo.id ? "is-selected" : ""}"
        data-logo-id="${logo.id}"
      >
        <svg viewBox="0 0 24 24">${logo.svg}</svg>
        <span>${logo.label}</span>
      </button>
    `
  ).join("");

  colorGrid.innerHTML = CARD_COLORS.map(
    (color) => `
      <button
        type="button"
        class="color-option ${profileState.colorId === color.id ? "is-selected" : ""}"
        data-color-id="${color.id}"
        title="${color.label}"
        aria-label="${color.label}"
        style="background:${color.bg};"
      ></button>
    `
  ).join("");

  logoGrid.querySelectorAll("[data-logo-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      profileState.logoId = btn.dataset.logoId;
      renderCustomizers();
      renderCard({ animate: true });
      scheduleProfileSave({ "card/logoId": profileState.logoId });
    });
  });

  colorGrid.querySelectorAll("[data-color-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      profileState.colorId = btn.dataset.colorId;
      renderCustomizers();
      renderCard({ animate: true });
      scheduleProfileSave({ "card/colorId": profileState.colorId });
    });
  });
}

function scheduleProfileSave(patch) {
  if (!currentUser) return;
  clearTimeout(saveTimer);
  setSyncState("saving", "Guardando en Firebase...");

  saveTimer = setTimeout(async () => {
    try {
      await update(ref(db, `users/${currentUser.uid}/profile`), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
      setSyncState("ok", "Sincronizado");
      profileFeedback.textContent = "Guardado automáticamente.";
      profileFeedback.className = "inline-feedback is-ok";
    } catch {
      setSyncState("error", "Error al guardar");
      profileFeedback.textContent = "No se pudo actualizar el perfil en Firebase.";
      profileFeedback.className = "inline-feedback is-error";
    }
  }, 350);
}

// Mostrar / ocultar contraseñas
document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.togglePass);
    const nextVisible = input.type === "password";
    input.type = nextVisible ? "text" : "password";
    btn.setAttribute("aria-pressed", String(nextVisible));
  });
});

// Auto-guardado de datos personales
firstNameInput.addEventListener("input", () => {
  profileState.firstName = firstNameInput.value;
  renderCard();
  scheduleProfileSave({ firstName: firstNameInput.value.trim() });
});

lastNameInput.addEventListener("input", () => {
  profileState.lastName = lastNameInput.value;
  renderCard();
  scheduleProfileSave({ lastName: lastNameInput.value.trim() });
});

birthDateInput.addEventListener("input", () => {
  const digits = birthDateInput.value.replace(/\D/g, "").slice(0, 8);
  let formatted = digits;
  if (digits.length > 4) {
    formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  } else if (digits.length > 2) {
    formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  birthDateInput.value = formatted;
  profileState.birthDate = formatted;
  renderCard();

  if (isValidBirthDate(formatted)) {
    profileFeedback.textContent = "";
    scheduleProfileSave({ birthDate: formatted });
  } else if (formatted.length === 10) {
    profileFeedback.textContent = "Fecha no válida (usa dd/mm/aaaa).";
    profileFeedback.className = "inline-feedback is-error";
  }
});

genderSelect.addEventListener("change", () => {
  profileState.gender = genderSelect.value;
  renderCard({ animate: true });
  scheduleProfileSave({ gender: profileState.gender });
});

// Cambio de contraseña
changePasswordBtn.addEventListener("click", async () => {
  passwordFeedback.textContent = "";
  passwordFeedback.className = "inline-feedback";

  const pass = newPasswordInput.value;
  const confirm = confirmPasswordInput.value;

  if (pass.length < 6) {
    passwordFeedback.textContent = "La nueva contraseña debe tener al menos 6 caracteres.";
    passwordFeedback.className = "inline-feedback is-error";
    return;
  }
  if (pass !== confirm) {
    passwordFeedback.textContent = "Las contraseñas no coinciden.";
    passwordFeedback.className = "inline-feedback is-error";
    return;
  }
  if (!currentUser) return;

  changePasswordBtn.disabled = true;
  setSyncState("saving", "Actualizando contraseña...");

  try {
    await updatePassword(currentUser, pass);
    await update(ref(db, `users/${currentUser.uid}/profile`), {
      passwordUpdatedAt: serverTimestamp(),
    });
    newPasswordInput.value = "";
    confirmPasswordInput.value = "";
    passwordFeedback.textContent = "Contraseña actualizada en Firebase.";
    passwordFeedback.className = "inline-feedback is-ok";
    setSyncState("ok", "Sincronizado");
  } catch (error) {
    const msg =
      error?.code === "auth/requires-recent-login"
        ? "Por seguridad, cierra sesión y vuelve a entrar para cambiar la contraseña."
        : "No se pudo actualizar la contraseña.";
    passwordFeedback.textContent = msg;
    passwordFeedback.className = "inline-feedback is-error";
    setSyncState("error", "Revisa la contraseña");
  } finally {
    changePasswordBtn.disabled = false;
  }
});

// Cerrar sesión
logoutProfileBtn.addEventListener("click", async () => {
  await signOut(auth);
  window.location.href = "../welcome/index.html";
});

// Cargar perfil del usuario autenticado
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.href = "../welcome/index.html";
    return;
  }

  currentUser = user;
  profileState.email = user.email || "";

  try {
    const snap = await get(ref(db, `users/${user.uid}/profile`));
    if (snap.exists()) {
      const data = snap.val();
      profileState = {
        email: data.email || user.email || "",
        firstName: data.firstName || "",
        lastName: data.lastName || "",
        birthDate: data.birthDate || "",
        gender: data.gender || "",
        logoId: data.card?.logoId || "person-default",
        colorId: data.card?.colorId || "forest",
      };
    }

    firstNameInput.value = profileState.firstName;
    lastNameInput.value = profileState.lastName;
    birthDateInput.value = profileState.birthDate;
    genderSelect.value = profileState.gender;

    renderCustomizers();
    renderCard();
    setSyncState("ok", "Sincronizado");
  } catch {
    setSyncState("error", "Error al cargar perfil");
  }
});