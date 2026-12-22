import { initTheme, toggleTheme } from "./theme.js";

const NAV_ITEMS = [
  {
    id: "dashboard",
    label: "Datos generales",
    href: "../dashboard/index.html",
    icon: `<rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />`,
  },
  {
    id: "calendar",
    label: "Calendario",
    href: "../calendar/index.html",
    icon: `<rect x="3" y="5" width="18" height="16" rx="2.5" /><path d="M8 3v4M16 3v4M3 10h18" />`,
  },
  {
    id: "analytics",
    label: "Análisis y resumen",
    href: "../analytics/index.html",
    icon: `<path d="M4 19V5" /><path d="M4 19h16" /><path d="m8 14 3.5-3.5 2.5 2.5L19 8" />`,
  },
  {
    id: "insights",
    label: "IA & Predicción",
    href: "../insights/index.html",
    icon: `<path d="M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7L12 3Z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" />`,
  },
  {
    id: "profile",
    label: "Perfil",
    href: "../profile/index.html",
    icon: `<circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5a7 7 0 0 1 14 0" />`,
  },
];

export function mountAppShell(activeId) {
  initTheme();

  const sidebar = document.getElementById("appSidebar");
  if (!sidebar) return;

  sidebar.innerHTML = `
    <div class="sidebar-top">
      <a class="sidebar-brand" href="../dashboard/index.html" title="Casa & Cuentas" aria-label="Casa & Cuentas">
        <svg class="icon-line" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="6" width="18" height="12" rx="2.5" />
          <path d="M3 10.5h18" />
          <circle cx="16.5" cy="14.5" r="1" />
        </svg>
      </a>

      <nav class="sidebar-nav" aria-label="Navegación principal">
        ${NAV_ITEMS.map(
          (item) => `
          <a
            href="${item.href}"
            class="nav-icon-btn ${item.id === activeId ? "is-active" : ""}"
            title="${item.label}"
            aria-label="${item.label}"
            ${item.id === activeId ? 'aria-current="page"' : ""}
          >
            <svg class="icon-line" viewBox="0 0 24 24" aria-hidden="true">${item.icon}</svg>
          </a>
        `
        ).join("")}
      </nav>
    </div>

    <div class="sidebar-bottom">
      <button
        id="appThemeToggle"
        class="nav-icon-btn nav-theme-btn"
        type="button"
        title="Cambiar tema"
        aria-label="Cambiar tema"
      >
        <svg class="icon-line icon-moon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20.35 15.35A8.5 8.5 0 0 1 8.65 3.65a8.5 8.5 0 1 0 11.7 11.7Z" />
        </svg>
        <svg class="icon-line icon-sun" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2.5M12 19.5V22M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2 12h2.5M19.5 12H22M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77" />
        </svg>
      </button>
    </div>
  `;

  const themeBtn = document.getElementById("appThemeToggle");

  function syncThemeTitle() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const label = isDark ? "Activar modo claro" : "Activar modo oscuro";
    themeBtn.setAttribute("title", label);
    themeBtn.setAttribute("aria-label", label);
  }

  themeBtn.addEventListener("click", () => {
    toggleTheme();
    syncThemeTitle();
  });

  document.addEventListener("themechange", syncThemeTitle);
  syncThemeTitle();
}