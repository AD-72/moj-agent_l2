"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import type { TravelCard, TravelResponse, TravelSummaryResponse } from "@/lib/travel-types";
import styles from "./dashboard.module.css";

type Summary = { status: "idle" | "loading" | "ok" | "error"; text: string };

const FORECAST_DAYS = 16; // tyle dni od dziś obejmuje prognoza (Open-Meteo)

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA"); // RRRR-MM-DD w czasie lokalnym użytkownika
}

export default function Dashboard() {
  const router = useRouter();
  const [city, setCity] = useState("");
  const [date, setDate] = useState(() => isoDate(0));
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Extract<TravelResponse, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary>({ status: "idle", text: "" });
  const [leaving, setLeaving] = useState(false);
  // Aktualne zapytanie: nowe zapytanie przerywa poprzednie, a spóźnione odpowiedzi są ignorowane.
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  async function load(requestCity: string, requestDate: string) {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError(null);
    setSummary({ status: "idle", text: "" });
    try {
      const res = await fetch("/api/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ miasto: requestCity, data: requestDate }),
        signal: current.signal,
      });
      if (res.status === 401) {
        router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
        return;
      }
      if (!res.ok) {
        setError(await res.text());
        return;
      }
      const body = (await res.json()) as TravelResponse;
      if (!body.ok) {
        setResult(null);
        setError(body.error);
        return;
      }
      setResult(body);
      // Karty są już widoczne; podsumowanie agenta dochodzi chwilę później.
      setLoading(false);
      await loadSummary(requestCity, requestDate, body.cards, current.signal);
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      if (controller.current === current) setLoading(false);
    }
  }

  async function loadSummary(requestCity: string, requestDate: string, cards: TravelCard[], signal: AbortSignal) {
    setSummary({ status: "loading", text: "" });
    try {
      const res = await fetch("/api/dashboard/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          miasto: requestCity,
          data: requestDate,
          karty: cards.map((c) => ({
            tytul: c.title,
            status: c.status,
            wartosc: c.value,
            szczegoly: c.details.slice(0, 6),
            ...(c.message ? { komunikat: c.message } : {}),
          })),
        }),
        signal,
      });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      if (!res.ok) {
        setSummary({ status: "error", text: await res.text() });
        return;
      }
      const body = (await res.json()) as TravelSummaryResponse;
      setSummary(body.ok ? { status: "ok", text: body.summary } : { status: "error", text: body.error });
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
      setSummary({ status: "error", text: "Nie udało się pobrać podsumowania." });
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = city.trim();
    if (!trimmed || !date || loading) return;
    void load(trimmed, date);
  }

  async function handleLogout() {
    setLeaving(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      router.refresh();
    }
  }

  const canSubmit = city.trim().length > 0 && date.length > 0 && !loading;

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Asystent podróży</h1>
            <p className={pageStyles.subtitle}>Pogoda, waluta, święta, Wikipedia i czas dla miasta, do którego jedziesz.</p>
          </div>
        </div>
        <div className={pageStyles.headerActions}>
          <Link href="/" className={pageStyles.headerLink}>
            ← Wróć do czatu
          </Link>
          <ThemeToggle />
          <button className={pageStyles.secondary} type="button" onClick={handleLogout} disabled={leaving}>
            Wyjdź
          </button>
        </div>
      </header>

      <form className={styles.form} onSubmit={handleSubmit}>
        <label className={styles.field}>
          <span>Dokąd jedziesz?</span>
          <input
            className={pageStyles.input}
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="np. Rzym"
            maxLength={80}
            autoComplete="off"
            required
          />
        </label>
        <label className={styles.field}>
          <span>Kiedy?</span>
          <input
            className={pageStyles.input}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            min={isoDate(0)}
            max={isoDate(FORECAST_DAYS - 1)}
            required
          />
        </label>
        <button className={pageStyles.button} type="submit" disabled={!canSubmit}>
          {loading ? "Sprawdzam…" : "Sprawdź"}
        </button>
      </form>

      {error && (
        <p className={pageStyles.error} role="alert">
          {error}
        </p>
      )}

      {loading && !result && (
        <p className={pageStyles.waiting} role="status">
          Pobieram dane z pięciu źródeł…
        </p>
      )}

      {result && (
        <section aria-label="Wyniki" aria-live="polite" className={styles.results}>
          <div className={styles.resultsHeader}>
            <h2 className={styles.resultsTitle}>
              {result.place.name}
              {result.place.country ? `, ${result.place.country}` : ""} · {result.date.split("-").reverse().join(".")}
            </h2>
            <button
              className={pageStyles.secondary}
              type="button"
              onClick={() => void load(result.place.name, result.date)}
              disabled={loading}
            >
              {loading ? "Odświeżam…" : "Odśwież"}
            </button>
          </div>

          <div className={styles.grid}>
            {result.cards.map((card) => (
              <article key={card.id} className={styles.card} data-status={card.status}>
                <h3 className={styles.cardTitle}>{card.title}</h3>
                {card.status === "ok" ? (
                  <>
                    <p className={card.id === "wikipedia" ? styles.valueText : styles.value}>{card.value}</p>
                    {card.details.length > 0 && (
                      <ul className={styles.details}>
                        {card.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    )}
                    {card.link && (
                      <a className={styles.cardLink} href={card.link.url} target="_blank" rel="noopener noreferrer">
                        {card.link.label}
                      </a>
                    )}
                  </>
                ) : (
                  <p
                    className={card.status === "error" ? styles.cardError : styles.cardInfo}
                    role={card.status === "error" ? "alert" : undefined}
                  >
                    {card.message}
                  </p>
                )}
                <p className={styles.cardFoot}>
                  Źródło: {card.source}
                  <br />
                  Pobrano: {card.fetchedAt}
                </p>
              </article>
            ))}
          </div>

          <section className={styles.summary} aria-label="Podsumowanie agenta">
            <h3 className={styles.summaryTitle}>Podsumowanie agenta</h3>
            {summary.status === "loading" && <p className={pageStyles.waiting}>Agent pisze podsumowanie…</p>}
            {summary.status === "ok" && <p className={styles.summaryText}>{summary.text}</p>}
            {summary.status === "error" && <p className={styles.cardError}>{summary.text}</p>}
          </section>
        </section>
      )}
    </>
  );
}
