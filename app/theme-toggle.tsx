"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  nextTheme,
  parseTheme,
  THEME_LABELS,
  THEME_STORAGE_KEY,
  type ThemeChoice,
} from "@/lib/theme";
import styles from "./page.module.css";

// Wybór motywu żyje w localStorage (źródło prawdy) i jest zapamiętany w przeglądarce.
// Gdy localStorage jest niedostępny (np. tryb prywatny), wybór działa do zamknięcia karty.
const listeners = new Set<() => void>();
let memoryChoice: ThemeChoice | null = null;

function readStored(): ThemeChoice {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return memoryChoice ?? "auto";
  }
}

// "auto" = brak atrybutu: obowiązuje ustawienie systemu (prefers-color-scheme).
function applyToDocument(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === "auto") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
}

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Zmiana motywu w innej karcie tej samej przeglądarki.
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyToDocument(readStored());
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function choose(choice: ThemeChoice) {
  memoryChoice = choice;
  try {
    if (choice === "auto") localStorage.removeItem(THEME_STORAGE_KEY);
    else localStorage.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // brak dostępu do localStorage: wybór zostaje tylko w pamięci tej karty
  }
  applyToDocument(choice);
  notify();
}

function Icon({ choice }: { choice: ThemeChoice }) {
  const common = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (choice === "light") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }
  if (choice === "dark") {
    return (
      <svg {...common}>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </svg>
  );
}

export default function ThemeToggle() {
  // Na serwerze zawsze "auto"; w przeglądarce wartość z localStorage (bez błędu hydracji).
  const choice = useSyncExternalStore(subscribe, readStored, () => "auto" as ThemeChoice);

  // W trybie deweloperskim React (Strict Mode) po ponownym zamontowaniu kasuje atrybut ustawiony
  // przez skrypt w <head>. Ustawiamy go tu jeszcze raz, przed narysowaniem. W produkcji to nic nie zmienia.
  useLayoutEffect(() => {
    applyToDocument(readStored());
  }, []);

  const next = nextTheme(choice);
  const description = `Motyw: ${THEME_LABELS[choice]}. Kliknij, aby zmienić na: ${THEME_LABELS[next]}.`;

  return (
    <button
      type="button"
      className={styles.themeToggle}
      onClick={() => choose(next)}
      aria-label={description}
      title={description}
    >
      <Icon choice={choice} />
      <span>{THEME_LABELS[choice]}</span>
    </button>
  );
}
