export const CARD_COLORS = [
  { id: "forest", label: "Bosque", bg: "#184e3d", accent: "#a8e6cf", contrast: "light" },
  { id: "obsidian", label: "Obsidiana", bg: "#141816", accent: "#58b896", contrast: "light" },
  { id: "slate", label: "Pizarra", bg: "#26323d", accent: "#9cc2e6", contrast: "light" },
  { id: "burgundy", label: "Burdeos", bg: "#5d1f2d", accent: "#f3b6c3", contrast: "light" },
  { id: "cobalt", label: "Cobalto", bg: "#1d3f73", accent: "#9ec5ff", contrast: "light" },
  { id: "amber", label: "Ámbar", bg: "#8c5319", accent: "#ffd49e", contrast: "light" },
  { id: "sand", label: "Arena", bg: "#e8dfd1", accent: "#5c4932", contrast: "dark" },
  { id: "mint", label: "Menta suave", bg: "#d7ece3", accent: "#15523f", contrast: "dark" },
  { id: "sky", label: "Cielo claro", bg: "#dceaf7", accent: "#1b4973", contrast: "dark" },
  { id: "ivory", label: "Marfil", bg: "#f4f5f2", accent: "#184e3d", contrast: "dark" },
];

export const CARD_LOGOS = [
  {
    id: "person-default",
    label: "Persona",
    svg: `<circle cx="12" cy="8" r="3.5" /><path d="M5 19.5a7 7 0 0 1 14 0" />`,
  },
  {
    id: "wallet-line",
    label: "Cartera",
    svg: `<rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M3 10.5h18" /><circle cx="16.5" cy="14.5" r="1" />`,
  },
  {
    id: "coins-stack",
    label: "Monedas",
    svg: `<ellipse cx="12" cy="7" rx="6.5" ry="2.5" /><path d="M5.5 7v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5V7" /><path d="M5.5 12v5c0 1.4 2.9 2.5 6.5 2.5s6.5-1.1 6.5-2.5v-5" />`,
  },
  {
    id: "trend-growth",
    label: "Crecimiento",
    svg: `<path d="M4 18V6" /><path d="M4 18h16" /><path d="m7.5 14 3.5-3.5 2.5 2.5L18.5 8" />`,
  },
  {
    id: "family-duo",
    label: "Pareja",
    svg: `<circle cx="9" cy="8.5" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><circle cx="16.5" cy="9.5" r="2.4" /><path d="M14.5 19a4.5 4.5 0 0 1 6 0" />`,
  },
  {
    id: "home-vault",
    label: "Hogar",
    svg: `<path d="M3.5 11 12 4l8.5 7" /><path d="M6.5 9.5V19.5h11V9.5" /><path d="M10 19.5v-5h4v5" />`,
  },
  {
    id: "shield-check",
    label: "Escudo",
    svg: `<path d="M12 3.5 19 6.5v5.5c0 4.5-3 7.3-7 8.5-4-1.2-7-4-7-8.5V6.5l7-3Z" /><path d="m9 12 2 2 4-4" />`,
  },
  {
    id: "compass-route",
    label: "Rumbo",
    svg: `<circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />`,
  },
];

export function getCardColor(colorId) {
  return CARD_COLORS.find((c) => c.id === colorId) || CARD_COLORS[0];
}

export function getCardLogo(logoId) {
  return CARD_LOGOS.find((l) => l.id === logoId) || CARD_LOGOS[0];
}