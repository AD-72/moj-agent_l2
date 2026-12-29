"use client";

import { useCallback, useEffect, useState } from "react";
import ThemeToggle from "../theme-toggle";
import styles from "./rolka.module.css";

interface RolkaClientProps {
  siteLabel: string | null;
}

export default function RolkaClient({ siteLabel }: RolkaClientProps) {
  const [runId, setRunId] = useState(0);

  const replay = useCallback(() => {
    setRunId((n) => n + 1);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "r" || event.key === "R") {
        replay();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [replay]);

  return (
    <main className={styles.stage} aria-label="Rolka promocyjna 15 sekund">
      <div className={styles.rolkaTopRight}>
        <ThemeToggle />
      </div>
      <div
        key={runId}
        className={styles.frame}
        role="button"
        tabIndex={0}
        aria-label="Odtwórz rolkę od początku"
        onClick={replay}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            replay();
          }
        }}
      >
        <div className={styles.frameTopAccent} aria-hidden="true" />

        {/* 0–3 s: problem odbiorcy */}
        <section className={`${styles.slide} ${styles.slideProblem}`}>
          <span className={styles.kicker}>Codzienność w pracowni</span>
          <h1 className={styles.headline}>
            Dziesiątki wiadomości od rodziców, cennik, ferie i rozrzucony plan tygodnia.
          </h1>
        </section>

        {/* 3–5.33 s: funkcja 1 */}
        <section className={`${styles.slide} ${styles.slideCap1}`}>
          <span className={styles.featureBadge}>01 / 03</span>
          <h2 className={styles.headline}>
            Szkice odpowiedzi ze źródłem z Twojej bazy wiedzy
          </h2>
          <p className={styles.subline}>
            Wyceny zajęć i sortowanie skrzynki Triage bez zgadywania.
          </p>
        </section>

        {/* 5.33–7.66 s: funkcja 2 */}
        <section className={`${styles.slide} ${styles.slideCap2}`}>
          <span className={styles.featureBadge}>02 / 03</span>
          <h2 className={styles.headline}>
            Plan tygodnia z Kalendarza Google ułożony priorytetami
          </h2>
          <p className={styles.subline}>
            Odczytuje Twoje wydarzenia i zapamiętuje poprawki.
          </p>
        </section>

        {/* 7.66–10 s: funkcja 3 */}
        <section className={`${styles.slide} ${styles.slideCap3}`}>
          <span className={styles.featureBadge}>03 / 03</span>
          <h2 className={styles.headline}>
            Poranny briefing ze zmianami w edukacji i feriami
          </h2>
          <p className={styles.subline}>
            Do tego odliczanie dni do egzaminu ósmoklasisty i matury.
          </p>
        </section>

        {/* 10–15 s: plansza końcowa */}
        <section className={`${styles.slide} ${styles.slideOutro}`}>
          <img
            src="/logo-pracownia.png"
            alt="Logo Pracowni z Oknem na Świat"
            width={72}
            height={72}
            className={styles.outroLogo}
          />
          <h2 className={styles.outroName}>Asystent Pracowni z Oknem na Świat</h2>
          <p className={styles.outroTagline}>
            Spokojne biuro edukacyjne w jednym miejscu.
          </p>
          {siteLabel && <span className={styles.outroUrl}>{siteLabel}</span>}
        </section>

        <div className={styles.progressTrack} aria-hidden="true">
          <div className={styles.progressBar} />
        </div>
      </div>

      <p className={styles.hint}>
        Kliknij kadr, aby odtworzyć od początku (15 s
        <span className={styles.hintDesktopOnly}> · klawisz R</span>)
      </p>
    </main>
  );
}
