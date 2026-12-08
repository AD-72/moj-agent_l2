"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { FINAL_NAME, FINAL_SLOGAN, PROBLEM_SENTENCE, THINGS } from "./content";
import styles from "./rolka.module.css";

// Odtwarzacz rolki. Całą animację prowadzi CSS (opóźnienia w sekundach), więc trwa dokładnie 15 sekund i zostaje na ostatniej planszy.
// Odtwarzanie od początku: zmiana klucza zamontowuje scenę na nowo, a animacje startują od zera.
const t = (start: number, dur?: number) => ({ "--start": `${start}s`, ...(dur ? { "--dur": `${dur}s` } : {}) }) as CSSProperties;

export default function Reel({ address }: { address: string | null }) {
  const [run, setRun] = useState(0);
  const replay = () => setRun((n) => n + 1);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return; // Ctrl+R i podobne zostają dla przeglądarki
      if (event.key === "r" || event.key === "R") replay();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const per = 7 / THINGS.length;

  return (
    <div className={styles.page}>
      <div
        className={styles.stage}
        key={run}
        role="button"
        tabIndex={0}
        aria-label="Rolka 15 sekund. Kliknij albo naciśnij R, żeby odtworzyć od początku."
        onClick={replay}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            replay();
          }
        }}
      >
        <span className={styles.glow} aria-hidden="true" />
        <span className={styles.ring} aria-hidden="true" />

        <div className={`${styles.scene} ${styles.sceneOne}`} style={t(0, 3)}>
          <p className={styles.problem}>{PROBLEM_SENTENCE}</p>
        </div>

        {THINGS.map((item, i) => (
          <div key={item.number} className={`${styles.scene} ${styles.sceneThing}`} style={t(3 + i * per, per)}>
            <span className={styles.num}>{item.number}</span>
            <h2 className={styles.thing}>{item.title}</h2>
            <p className={styles.line}>{item.line}</p>
          </div>
        ))}

        <div className={`${styles.scene} ${styles.final}`}>
          <span className={`${styles.mark} ${styles.rise}`} style={t(10)} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <p className={`${styles.name} ${styles.rise}`} style={t(10.3)}>
            {FINAL_NAME}
          </p>
          <p className={`${styles.slogan} ${styles.rise}`} style={t(11)}>
            <span>{FINAL_SLOGAN[0]}</span>
            <span className={styles.accent}>{FINAL_SLOGAN[1]}</span>
          </p>
          {address && (
            <p className={`${styles.address} ${styles.rise}`} style={t(12.2)}>
              {address}
            </p>
          )}
        </div>

        <span className={styles.bar} aria-hidden="true" />
      </div>
    </div>
  );
}
