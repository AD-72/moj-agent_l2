"use client";

import { useEffect, useState } from "react";
import { IconMoon, IconSun } from "./icons";
import styles from "./page.module.css";

type Theme = "light" | "dark";

const STORAGE_KEY = "pracownia-theme";

function readSystemTheme(): Theme {
  if (typeof window === "undefined") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      // brak dostępu do localStorage
    }

    if (saved === "light" || saved === "dark") {
      document.documentElement.dataset.theme = saved;
      setTheme(saved);
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystem = () => setTheme(media.matches ? "dark" : "light");
    syncSystem();
    media.addEventListener("change", syncSystem);
    return () => media.removeEventListener("change", syncSystem);
  }, []);

  function handleToggle() {
    const current = theme ?? readSystemTheme();
    const next: Theme = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignoruj błąd zapisu
    }
    setTheme(next);
  }

  const label = theme === null ? "Motyw" : theme === "dark" ? "Ciemny" : "Jasny";
  const nextLabel = theme === "dark" ? "jasny" : "ciemny";

  return (
    <button
      type="button"
      className={styles.themeToggle}
      onClick={handleToggle}
      aria-label={`Przełącz na motyw ${nextLabel}`}
      title={`Przełącz na motyw ${nextLabel}`}
    >
      {theme === "dark" ? (
        <IconMoon size={16} className={styles.navIcon} />
      ) : (
        <IconSun size={16} className={styles.navIcon} />
      )}
      <span>{label}</span>
    </button>
  );
}
