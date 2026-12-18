"use client";

import { useEffect, useRef, useState } from "react";
import { IconSettings } from "./icons";
import styles from "./page.module.css";

export type FontOptionId = "sans" | "serif" | "rounded" | "mono";
export type PaletteOptionId = "navy" | "forest" | "terracotta" | "plum";

const FONT_STORAGE_KEY = "pracownia-font";
const PALETTE_STORAGE_KEY = "pracownia-palette";

export const FONT_OPTIONS: ReadonlyArray<{
  id: FontOptionId;
  label: string;
  previewFamily: string;
}> = [
  { id: "sans", label: "Geist (Nowoczesny)", previewFamily: "var(--font-geist-sans), sans-serif" },
  { id: "serif", label: "Lora (Redakcyjny)", previewFamily: "var(--font-lora), Georgia, serif" },
  { id: "rounded", label: "Nunito (Przyjazny)", previewFamily: "var(--font-nunito), sans-serif" },
  {
    id: "mono",
    label: "Geist Mono (Techniczny)",
    previewFamily: "var(--font-geist-mono), monospace",
  },
];

export const PALETTE_OPTIONS: ReadonlyArray<{
  id: PaletteOptionId;
  label: string;
  swatches: readonly [string, string, string];
}> = [
  { id: "navy", label: "Granat i bursztyn", swatches: ["#1e3a8a", "#b45309", "#f8f6f2"] },
  { id: "forest", label: "Leśny gabinet", swatches: ["#166534", "#b45309", "#f3f7f4"] },
  { id: "terracotta", label: "Ciepła terakota", swatches: ["#9a3412", "#a16207", "#faf5f0"] },
  { id: "plum", label: "Śliwkowy spokój", swatches: ["#5b21b6", "#be185d", "#f7f5fb"] },
];

function isFontId(v: string | null): v is FontOptionId {
  return v === "sans" || v === "serif" || v === "rounded" || v === "mono";
}

function isPaletteId(v: string | null): v is PaletteOptionId {
  return v === "navy" || v === "forest" || v === "terracotta" || v === "plum";
}

export default function AppearanceSettings() {
  const anchorRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [font, setFont] = useState<FontOptionId>("sans");
  const [palette, setPalette] = useState<PaletteOptionId>("navy");

  useEffect(() => {
    try {
      const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
      if (isFontId(savedFont)) {
        document.documentElement.dataset.font = savedFont;
        setFont(savedFont);
      }
      const savedPalette = localStorage.getItem(PALETTE_STORAGE_KEY);
      if (isPaletteId(savedPalette)) {
        document.documentElement.dataset.palette = savedPalette;
        setPalette(savedPalette);
      }
    } catch {
      // brak dostępu do localStorage
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(e: MouseEvent) {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function applyFont(next: FontOptionId) {
    document.documentElement.dataset.font = next;
    try {
      localStorage.setItem(FONT_STORAGE_KEY, next);
    } catch {
      // ignoruj błąd zapisu
    }
    setFont(next);
  }

  function applyPalette(next: PaletteOptionId) {
    document.documentElement.dataset.palette = next;
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, next);
    } catch {
      // ignoruj błąd zapisu
    }
    setPalette(next);
  }

  function handleReset() {
    applyFont("sans");
    applyPalette("navy");
  }

  return (
    <div className={styles.settingsAnchor} ref={anchorRef}>
      <button
        type="button"
        className={styles.iconButton}
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Ustawienia wyglądu"
        title="Ustawienia wyglądu"
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <IconSettings size={19} />
      </button>

      {open && (
        <div
          className={styles.settingsPopover}
          role="dialog"
          aria-label="Ustawienia wyglądu aplikacji"
        >
          <div className={styles.settingsHeader}>
            <span className={styles.settingsTitle}>Ustawienia wyglądu</span>
            <button type="button" className={styles.settingsResetBtn} onClick={handleReset}>
              Domyślne
            </button>
          </div>

          <div className={styles.settingsGroup}>
            <span className={styles.settingsGroupTitle}>Krój czcionki</span>
            <div className={styles.fontGrid}>
              {FONT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={font === opt.id ? styles.fontOptionActive : styles.fontOption}
                  style={{ fontFamily: opt.previewFamily }}
                  onClick={() => applyFont(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.settingsGroup}>
            <span className={styles.settingsGroupTitle}>Schemat kolorystyczny</span>
            <div className={styles.paletteGrid}>
              {PALETTE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={palette === opt.id ? styles.paletteOptionActive : styles.paletteOption}
                  onClick={() => applyPalette(opt.id)}
                >
                  <span className={styles.swatchPair} aria-hidden="true">
                    {opt.swatches.map((hex) => (
                      <span
                        key={hex}
                        className={styles.swatchDot}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
