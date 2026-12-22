import { initTheme, toggleTheme } from "../../shared/theme.js";
import { auth } from "../../config/firebase.js";
import {
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

initTheme();

const themeToggle = document.getElementById("themeToggle");
const loginForm = document.getElementById("loginForm");
const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const togglePasswordBtn = document.getElementById("togglePasswordBtn");
const forgotPasswordBtn = document.getElementById("forgotPasswordBtn");
const loginSubmitBtn = document.getElementById("loginSubmitBtn");
const emailError = document.getElementById("emailError");
const passwordError = document.getElementById("passwordError");
const statusBanner = document.getElementById("statusBanner");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function syncThemeButton() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  const nextLabel = isDark ? "Activar modo claro" : "Activar modo oscuro";
  themeToggle.setAttribute("aria-label", nextLabel);
  themeToggle.setAttribute("title", nextLabel);
  themeToggle.setAttribute("aria-pressed", String(isDark));
}

function clearStatus() {
  statusBanner.hidden = true;
  statusBanner.textContent = "";
  statusBanner.className = "status-banner";
}

function showStatus(type, message) {
  statusBanner.hidden = false;
  statusBanner.textContent = message;
  statusBanner.className = `status-banner ${type === "error" ? "is-error" : "is-ok"}`;
}

function mapAuthError(code) {
  switch (code) {
    case "auth/invalid-email":
      return "El formato del correo electrónico no es válido.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Correo o contraseña incorrectos.";
    case "auth/too-many-requests":
      return "Demasiados intentos fallidos. Espera un momento e inténtalo de nuevo.";
    case "auth/network-request-failed":
      return "Error de red. Comprueba tu conexión a internet.";
    default:
      return "No se pudo iniciar sesión. Inténtalo de nuevo.";
  }
}

function mapResetError(code) {
  switch (code) {
    case "auth/invalid-email":
      return "El formato del correo electrónico no es válido.";
    case "auth/too-many-requests":
      return "Has solicitado demasiados correos. Espera unos minutos e inténtalo de nuevo.";
    case "auth/network-request-failed":
      return "Error de red. Comprueba tu conexión a internet.";
    default:
      return "No se pudo enviar el correo de recuperación. Inténtalo de nuevo.";
  }
}

themeToggle.addEventListener("click", () => {
  toggleTheme();
  syncThemeButton();
});

document.addEventListener("themechange", syncThemeButton);
syncThemeButton();

togglePasswordBtn.addEventListener("click", () => {
  passwordInput.type = passwordInput.type === "password" ? "text" : "password";
});

forgotPasswordBtn?.addEventListener("click", async () => {
  clearStatus();
  emailError.textContent = "";
  passwordError.textContent = "";

  const email = emailInput.value.trim();

  if (!email) {
    emailError.textContent = "Escribe el correo con el que te registraste para enviarte el enlace.";
    emailInput.focus();
    return;
  }

  if (!EMAIL_REGEX.test(email)) {
    emailError.textContent = "Introduce un correo electrónico válido.";
    emailInput.focus();
    return;
  }

  const prevLabel = forgotPasswordBtn.textContent;
  forgotPasswordBtn.disabled = true;
  loginSubmitBtn.disabled = true;
  forgotPasswordBtn.textContent = "Enviando...";
  auth.languageCode = "es";

  try {
    await sendPasswordResetEmail(auth, email);
    showStatus(
      "ok",
      "Si existe una cuenta asociada a ese correo, te hemos enviado un enlace para restablecer la contraseña. Revisa también la carpeta de spam."
    );
  } catch (error) {
    showStatus("error", mapResetError(error?.code));
  } finally {
    forgotPasswordBtn.textContent = prevLabel;
    forgotPasswordBtn.disabled = false;
    loginSubmitBtn.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearStatus();
  emailError.textContent = "";
  passwordError.textContent = "";

  const email = emailInput.value.trim();
  const password = passwordInput.value;
  let valid = true;

  if (!EMAIL_REGEX.test(email)) {
    emailError.textContent = "Introduce un correo electrónico válido.";
    valid = false;
  }

  if (!password) {
    passwordError.textContent = "Escribe tu contraseña.";
    valid = false;
  }

  if (!valid) return;

  loginSubmitBtn.disabled = true;
  if (forgotPasswordBtn) forgotPasswordBtn.disabled = true;

  try {
    await signInWithEmailAndPassword(auth, email, password);
    window.location.href = "../dashboard/index.html";
  } catch (error) {
    showStatus("error", mapAuthError(error?.code));
  } finally {
    loginSubmitBtn.disabled = false;
    if (forgotPasswordBtn) forgotPasswordBtn.disabled = false;
  }
});