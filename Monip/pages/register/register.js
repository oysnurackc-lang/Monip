import { initTheme, toggleTheme } from "../../shared/theme.js";
import { CARD_COLORS, CARD_LOGOS, getCardColor, getCardLogo } from "../../shared/card-catalog.js";
import { auth, db } from "../../config/firebase.js";
import { createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { ref, set, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

initTheme();

const state = {
  step: 1,
  email: "",
  password: "",
  passwordConfirm: "",
  firstName: "",
  lastName: "",
  birthDate: "",
  gender: "",
  logoId: "person-default",
  colorId: "forest",
};

const totalSteps = 4;

// Referencias DOM
const stepPills = [...document.querySelectorAll(".step-pill")];
const phaseSteps = [...document.querySelectorAll(".phase-step")];
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const submitBtn = document.getElementById("submitBtn");
const statusBanner = document.getElementById("statusBanner");

const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const passwordConfirmInput = document.getElementById("passwordConfirmInput");
const firstNameInput = document.getElementById("firstNameInput");
const lastNameInput = document.getElementById("lastNameInput");
const birthDateInput = document.getElementById("birthDateInput");
const genderSelect = document.getElementById("genderSelect");

const logoGrid = document.getElementById("logoGrid");
const colorGrid = document.getElementById("colorGrid");
const finishSummary = document.getElementById("finishSummary");

// Tema global
document.getElementById("themeToggle").addEventListener("click", () => {
  toggleTheme();
});

// Mostrar / ocultar contraseñas
document.querySelectorAll("[data-toggle-pass]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.togglePass);
    input.type = input.type === "password" ? "text" : "password";
  });
});

// Formateo automático dd/mm/aaaa
birthDateInput.addEventListener("input", () => {
  const digits = birthDateInput.value.replace(/\D/g, "").slice(0, 8);
  let formatted = digits;
  if (digits.length > 4) {
    formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  } else if (digits.length > 2) {
    formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
  }
  birthDateInput.value = formatted;
  state.birthDate = formatted;
  renderCardPreview();
});

function setError(id, msg) {
  document.getElementById(id).textContent = msg;
}

function clearBanner() {
  statusBanner.hidden = true;
  statusBanner.textContent = "";
  statusBanner.className = "status-banner";
}

function showBanner(type, text) {
  statusBanner.hidden = false;
  statusBanner.textContent = text;
  statusBanner.className = `status-banner ${type === "error" ? "is-error" : "is-ok"}`;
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

function validatePhase(phase) {
  clearBanner();
  if (phase === 1) {
    const email = emailInput.value.trim();
    const pass = passwordInput.value;
    const pass2 = passwordConfirmInput.value;
    let ok = true;

    setError("emailError", "");
    setError("passwordError", "");
    setError("passwordConfirmError", "");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("emailError", "Introduce un correo electrónico válido.");
      ok = false;
    }
    if (pass.length < 6) {
      setError("passwordError", "La contraseña debe tener al menos 6 caracteres.");
      ok = false;
    }
    if (pass !== pass2) {
      setError("passwordConfirmError", "Las contraseñas no coinciden.");
      ok = false;
    }
    if (ok) {
      state.email = email;
      state.password = pass;
      state.passwordConfirm = pass2;
    }
    return ok;
  }

  if (phase === 2) {
    const first = firstNameInput.value.trim();
    const last = lastNameInput.value.trim();
    const birth = birthDateInput.value.trim();
    const gender = genderSelect.value;
    let ok = true;

    setError("firstNameError", "");
    setError("lastNameError", "");
    setError("birthDateError", "");
    setError("genderError", "");

    if (!first) {
      setError("firstNameError", "El nombre es obligatorio.");
      ok = false;
    }
    if (!last) {
      setError("lastNameError", "Los apellidos son obligatorios.");
      ok = false;
    }
    if (!isValidBirthDate(birth)) {
      setError("birthDateError", "Usa el formato dd/mm/aaaa con una fecha real.");
      ok = false;
    }
    if (!gender) {
      setError("genderError", "Selecciona hombre o mujer.");
      ok = false;
    }
    if (ok) {
      state.firstName = first;
      state.lastName = last;
      state.birthDate = birth;
      state.gender = gender;
    }
    return ok;
  }

  return true;
}

function renderCustomizers() {
  logoGrid.innerHTML = CARD_LOGOS.map(
    (logo) => `
      <button
        type="button"
        class="logo-option ${state.logoId === logo.id ? "is-selected" : ""}"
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
        class="color-option ${state.colorId === color.id ? "is-selected" : ""}"
        data-color-id="${color.id}"
        title="${color.label}"
        aria-label="${color.label}"
        style="background:${color.bg};"
      ></button>
    `
  ).join("");

  logoGrid.querySelectorAll("[data-logo-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.logoId = btn.dataset.logoId;
      renderCustomizers();
      renderCardPreview();
    });
  });

  colorGrid.querySelectorAll("[data-color-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.colorId = btn.dataset.colorId;
      renderCustomizers();
      renderCardPreview();
    });
  });
}

function renderFinishSummary() {
  if (!finishSummary) return;
  const color = getCardColor(state.colorId);
  const logo = getCardLogo(state.logoId);
  finishSummary.innerHTML = items.map((item) => `<span class="finish-chip">${item}</span>`).join("");
}

function renderCardPreview() {
  const color = getCardColor(state.colorId);
  const logo = getCardLogo(state.logoId);
  const fullName = `${state.firstName} ${state.lastName}`.trim().toUpperCase() || "NOMBRE Y APELLIDOS";
  const birthText = state.birthDate || "dd/mm/aaaa";
  const genderText = state.gender ? state.gender.toUpperCase() : "--";

  document.querySelectorAll("[data-card-preview]").forEach((card) => {
    card.style.setProperty("--card-bg", color.bg);
    card.style.setProperty("--card-accent", color.accent);
    card.classList.toggle("is-dark-ink", color.contrast === "dark");

    card.querySelector("[data-card-logo]").innerHTML = `<svg viewBox="0 0 24 24">${logo.svg}</svg>`;
    card.querySelector("[data-card-gender]").textContent = genderText;
    card.querySelector("[data-card-holder]").textContent = fullName;
    card.querySelector("[data-card-birth]").textContent = birthText;
  });

  renderFinishSummary();
}

function syncStepUI() {
  phaseSteps.forEach((el) => {
    const p = Number(el.dataset.phase);
    el.hidden = p !== state.step;
  });

  stepPills.forEach((pill) => {
    const p = Number(pill.dataset.step);
    pill.classList.toggle("is-active", p === state.step);
    pill.classList.toggle("is-done", p < state.step);
  });

  prevBtn.disabled = state.step === 1;
  nextBtn.hidden = state.step === totalSteps;
  submitBtn.hidden = state.step !== totalSteps;

  renderCardPreview();
}

// Sincronizar inputs en vivo
[emailInput, firstNameInput, lastNameInput].forEach((input) => {
  input.addEventListener("input", () => {
    state.email = emailInput.value.trim();
    state.firstName = firstNameInput.value.trim();
    state.lastName = lastNameInput.value.trim();
    renderCardPreview();
  });
});

genderSelect.addEventListener("change", () => {
  state.gender = genderSelect.value;
  renderCardPreview();
});

stepPills.forEach((pill) => {
  pill.addEventListener("click", () => {
    const target = Number(pill.dataset.step);
    if (target < state.step) {
      state.step = target;
      syncStepUI();
    } else if (target > state.step) {
      for (let i = state.step; i < target; i++) {
        if (!validatePhase(i)) return;
      }
      state.step = target;
      syncStepUI();
    }
  });
});

prevBtn.addEventListener("click", () => {
  if (state.step > 1) {
    state.step -= 1;
    clearBanner();
    syncStepUI();
  }
});

nextBtn.addEventListener("click", () => {
  if (!validatePhase(state.step)) return;
  if (state.step < totalSteps) {
    state.step += 1;
    syncStepUI();
  }
});

submitBtn.addEventListener("click", async () => {
  if (!validatePhase(1) || !validatePhase(2)) {
    showBanner("error", "Revisa los campos obligatorios de las fases anteriores.");
    return;
  }

  submitBtn.disabled = true;
  clearBanner();

  try {
    const cred = await createUserWithEmailAndPassword(auth, state.email, state.password);
    const uid = cred.user.uid;

    await set(ref(db, `users/${uid}/profile`), {
      email: state.email,
      firstName: state.firstName,
      lastName: state.lastName,
      birthDate: state.birthDate,
      gender: state.gender,
      card: {
        logoId: state.logoId,
        colorId: state.colorId,
      },
      createdAt: serverTimestamp(),
    });
    window.location.href = "../dashboard/index.html";
    showBanner("ok", "Cuenta creada y perfil guardado en Firebase correctamente.");
  } catch (err) {
    const message =
      err.code === "auth/email-already-in-use"
        ? "Ese correo ya está registrado."
        : err.code === "auth/weak-password"
          ? "La contraseña es demasiado débil."
          : "No se pudo completar el registro. Revisa tu conexión o reglas de Firebase.";
    showBanner("error", message);
  } finally {
    submitBtn.disabled = false;
  }
});

renderCustomizers();
syncStepUI();