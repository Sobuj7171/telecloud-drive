import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "@fontsource-variable/space-grotesk";
import "@fontsource/noto-sans-bengali/400.css";
import "@fontsource/noto-sans-bengali/500.css";
import "@fontsource/noto-sans-bengali/600.css";
import "@fontsource/noto-sans-bengali/700.css";
import "./index.css";
import App from "./App";

registerSW({ immediate: true });

if ((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) {
  document.documentElement.classList.add("is-capacitor-app");
}

createRoot(document.getElementById("root")!).render(
  <StrictMode><App /></StrictMode>,
);

// === TeleCloud Manual Theme Toggle ===
(function initThemeToggle() {
  const KEY = "telecloud-theme";
  const root = document.documentElement;
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  const getEffective = () => {
    const saved = localStorage.getItem(KEY);
    if (saved === "dark" || saved === "light") return saved;
    return media.matches ? "dark" : "light";
  };

  const applyTheme = (mode: string | null) => {
    if (mode === "dark" || mode === "light") {
      root.setAttribute("data-theme", mode);
    } else {
      root.removeAttribute("data-theme");
    }
  };

  applyTheme(localStorage.getItem(KEY));

  const mountButton = () => {
    if (document.getElementById("tc-theme-toggle")) return;
    const btn = document.createElement("button");
    btn.id = "tc-theme-toggle";
    btn.className = "theme-toggle-fab";
    btn.type = "button";

    const syncIcon = () => {
      const isDark = getEffective() === "dark";
      btn.textContent = isDark ? "☀️" : "🌙";
      btn.title = isDark ? "Light Mode চালু করুন" : "Dark Mode চালু করুন";
      btn.setAttribute("aria-label", btn.title);
    };

    syncIcon();
    btn.addEventListener("click", () => {
      const next = getEffective() === "dark" ? "light" : "dark";
      localStorage.setItem(KEY, next);
      applyTheme(next);
      syncIcon();
    });
    media.addEventListener("change", syncIcon);
    document.body.appendChild(btn);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountButton);
  } else {
    mountButton();
  }
})();
