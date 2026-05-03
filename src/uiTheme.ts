export type UiThemeId = "violet" | "teal" | "sky" | "emerald" | "amber" | "rose";

export const UI_THEME_STORAGE_KEY = "jp-ui-theme";

export const UI_THEME_OPTIONS: { id: UiThemeId; label: string }[] = [
  { id: "violet", label: "Violet" },
  { id: "teal", label: "Teal" },
  { id: "sky", label: "Sky" },
  { id: "emerald", label: "Emerald" },
  { id: "amber", label: "Amber" },
  { id: "rose", label: "Rose" },
];

export function getStoredUiTheme(): UiThemeId {
  try {
    const raw = localStorage.getItem(UI_THEME_STORAGE_KEY);
    if (raw && UI_THEME_OPTIONS.some((o) => o.id === raw)) return raw as UiThemeId;
  } catch {
    /* ignore */
  }
  return "violet";
}

export function persistUiTheme(id: UiThemeId) {
  try {
    localStorage.setItem(UI_THEME_STORAGE_KEY, id);
  } catch {
    /* ignore */
  }
}

export function applyUiThemeToDocument(id: UiThemeId) {
  document.documentElement.dataset.uiTheme = id;
}
