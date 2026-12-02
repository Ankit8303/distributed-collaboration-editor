const THEME_KEY = "codraft-theme";

export function getInitialDarkMode() {
  const saved = localStorage.getItem(THEME_KEY);
  const isDark = saved === "dark";
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  }
  return isDark;
}

export function setThemeMode(isDark) {
  localStorage.setItem(THEME_KEY, isDark ? "dark" : "light");
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  }
}
