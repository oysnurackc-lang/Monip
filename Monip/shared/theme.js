const STORAGE_KEY = "finanzas_familia_theme";

export function getPreferredTheme() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "light" || saved === "dark") {
    return saved;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme, { persist = true } = {}) {
  const normalized = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", normalized);
  if (persist) {
    localStorage.setItem(STORAGE_KEY, normalized);
  }
  document.dispatchEvent(new CustomEvent("themechange", { detail: { theme: normalized } }));
  return normalized;
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || getPreferredTheme();
  return applyTheme(current === "dark" ? "light" : "dark");
}

export function initTheme() {
  const saved = localStorage.getItem(STORAGE_KEY);
  const initial = getPreferredTheme();
  applyTheme(initial, { persist: saved === "light" || saved === "dark" });

  // Si el usuario cambia el tema en otra pantalla/pestaña, se actualiza aquí también
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY && (event.newValue === "light" || event.newValue === "dark")) {
      applyTheme(event.newValue, { persist: false });
    }
  });
}

// Aplicación inmediata al importar el módulo
initTheme();