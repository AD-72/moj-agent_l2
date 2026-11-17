"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import { CARD_ORDER, type TravelCard, type TravelCompareResponse, type TravelPlace, type TravelSummaryResponse } from "@/lib/travel-types";
import { allLoading, missingSourcesOf, streamCity, type Slots, type StreamOutcome } from "@/lib/travel-client";
import { CardView } from "./city-cards";
import styles from "./dashboard.module.css";

type Mode = "single" | "compare";
type Panel = { place: TravelPlace | null; slots: Slots | null; error: string | null; loading: boolean };
type Async<T> = { status: "idle" | "loading" | "ok" | "error"; data?: T; text: string };

const EMPTY_PANEL: Panel = { place: null, slots: null, error: null, loading: false };
const FORECAST_DAYS = 16; // tyle dni od dziś obejmuje prognoza (Open-Meteo)

function isoDate(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toLocaleDateString("en-CA"); // RRRR-MM-DD w czasie lokalnym użytkownika
}

function placeLabel(place: TravelPlace | null, fallback: string): string {
  if (!place) return fallback;
  return place.country ? `${place.name}, ${place.country}` : place.name;
}

function toSummaryCards(cards: TravelCard[]) {
  return cards.map((c) => ({
    tytul: c.title,
    zrodlo: c.source,
    status: c.status,
    wartosc: c.value,
    szczegoly: c.details.slice(0, 6),
    ...(c.message ? { komunikat: c.message } : {}),
  }));
}

async function postJson<T>(url: string, body: unknown, signal: AbortSignal): Promise<{ status: "ok"; data: T } | { status: "unauthorized" } | { status: "error"; text: string }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 401) return { status: "unauthorized" };
  if (!res.ok) return { status: "error", text: await res.text() };
  return { status: "ok", data: (await res.json()) as T };
}

export default function Dashboard() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("single");
  const [cityA, setCityA] = useState("");
  const [cityB, setCityB] = useState("");
  const [date, setDate] = useState(() => isoDate(0));
  const [formError, setFormError] = useState<string | null>(null);
  const [panels, setPanels] = useState<[Panel, Panel]>([EMPTY_PANEL, EMPTY_PANEL]);
  const [checked, setChecked] = useState<{ mode: Mode; cities: string[]; date: string } | null>(null);
  const [summary, setSummary] = useState<Async<string>>({ status: "idle", text: "" });
  const [comparison, setComparison] = useState<Async<{ choice: "A" | "B"; reason: string }>>({ status: "idle", text: "" });
  const [leaving, setLeaving] = useState(false);
  // Aktualne zapytanie: nowe zapytanie przerywa poprzednie, a spóźnione odpowiedzi są ignorowane.
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  function patchPanel(index: number, patch: (prev: Panel) => Panel) {
    setPanels((prev) => (index === 0 ? [patch(prev[0]), prev[1]] : [prev[0], patch(prev[1])]));
  }

  function reset(nextMode: Mode) {
    controller.current?.abort();
    setMode(nextMode);
    setPanels([EMPTY_PANEL, EMPTY_PANEL]);
    setChecked(null);
    setSummary({ status: "idle", text: "" });
    setComparison({ status: "idle", text: "" });
    setFormError(null);
  }

  async function run(requestMode: Mode, cities: string[], requestDate: string) {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setChecked({ mode: requestMode, cities, date: requestDate });
    setSummary({ status: "idle", text: "" });
    setComparison({ status: "idle", text: "" });
    // Stare karty znikają: każda zaczyna od „Ładuję…”, żeby nie udawać świeżych danych.
    setPanels([
      { place: null, slots: allLoading(), error: null, loading: true },
      requestMode === "compare" ? { place: null, slots: allLoading(), error: null, loading: true } : EMPTY_PANEL,
    ]);

    // Miasta pobierane są równolegle i niezależnie: każda karta każdego miasta wchodzi, gdy jest gotowa.
    const outcomes = await Promise.all(
      cities.map((city, i) =>
        streamCity(city, requestDate, current.signal, {
          place: (place) => patchPanel(i, (p) => ({ ...p, place })),
          card: (card) => patchPanel(i, (p) => (p.slots ? { ...p, slots: { ...p.slots, [card.id]: card } } : p)),
        }).then((outcome) => {
          finishPanel(i, outcome, current);
          return outcome;
        }),
      ),
    );
    if (current.signal.aborted || outcomes.some((o) => o.status === "aborted")) return;
    if (outcomes.some((o) => o.status === "unauthorized")) {
      router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
      return;
    }

    if (requestMode === "single") {
      const o = outcomes[0];
      if (o.status === "ok") await loadSummary(cities[0], requestDate, o.place, o.cards, current.signal);
      return;
    }
    const [a, b] = outcomes;
    if (a.status !== "ok" || b.status !== "ok") {
      setComparison({ status: "error", text: "Nie mogę porównać miast, bo nie udało się pobrać danych dla jednego z nich." });
      return;
    }
    await loadComparison(cities, requestDate, [a, b], current.signal);
  }

  function finishPanel(index: number, outcome: StreamOutcome, current: AbortController) {
    if (controller.current !== current) return;
    if (outcome.status === "error") {
      patchPanel(index, (p) => ({ ...p, slots: null, error: outcome.error, loading: false }));
    } else if (outcome.status === "ok") {
      patchPanel(index, (p) => ({
        place: outcome.place ?? p.place,
        slots: p.slots
          ? (Object.fromEntries(
              CARD_ORDER.map((id, n) => [id, p.slots && p.slots[id] !== "loading" ? p.slots[id] : outcome.cards[n]]),
            ) as Slots)
          : p.slots,
        error: outcome.finished ? null : "Połączenie z serwerem zostało przerwane. Brakujące karty oznaczono jako „Brak danych”.",
        loading: false,
      }));
    } else {
      patchPanel(index, (p) => ({ ...p, loading: false }));
    }
  }

  async function loadSummary(city: string, requestDate: string, place: TravelPlace | null, cards: TravelCard[], signal: AbortSignal) {
    setSummary({ status: "loading", text: "" });
    try {
      const res = await postJson<TravelSummaryResponse>(
        "/api/dashboard/summary",
        { miasto: place?.name ?? city, data: requestDate, karty: toSummaryCards(cards) },
        signal,
      );
      if (res.status === "unauthorized") return router.refresh();
      if (res.status === "error") return setSummary({ status: "error", text: res.text });
      setSummary(res.data.ok ? { status: "ok", text: res.data.summary } : { status: "error", text: res.data.error });
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
      setSummary({ status: "error", text: "Nie udało się pobrać podsumowania." });
    }
  }

  async function loadComparison(
    cities: string[],
    requestDate: string,
    outcomes: [Extract<StreamOutcome, { status: "ok" }>, Extract<StreamOutcome, { status: "ok" }>],
    signal: AbortSignal,
  ) {
    setComparison({ status: "loading", text: "" });
    try {
      const res = await postJson<TravelCompareResponse>(
        "/api/dashboard/compare",
        {
          data: requestDate,
          miasta: outcomes.map((o, i) => ({ nazwa: placeLabel(o.place, cities[i]), karty: toSummaryCards(o.cards) })),
        },
        signal,
      );
      if (res.status === "unauthorized") return router.refresh();
      if (res.status === "error") return setComparison({ status: "error", text: res.text });
      const body = res.data;
      setComparison(
        body.ok
          ? { status: "ok", data: { choice: body.choice, reason: body.reason }, text: "" }
          : { status: "error", text: body.error },
      );
    } catch (e) {
      if ((e as { name?: string }).name === "AbortError") return;
      setComparison({ status: "error", text: "Nie udało się pobrać rekomendacji." });
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const a = cityA.trim();
    const b = cityB.trim();
    if (!a || !date || (mode === "compare" && !b)) return;
    if (mode === "compare" && a.toLowerCase() === b.toLowerCase()) {
      setFormError("Wpisz dwa różne miasta.");
      return;
    }
    setFormError(null);
    void run(mode, mode === "compare" ? [a, b] : [a], date);
  }

  async function handleLogout() {
    setLeaving(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      router.refresh();
    }
  }

  const busy = panels[0].loading || panels[1].loading;
  const canSubmit =
    cityA.trim().length > 0 && date.length > 0 && (mode === "single" || cityB.trim().length > 0) && !busy;
  const chosen = comparison.status === "ok" ? comparison.data?.choice : undefined;
  const views = checked ? (checked.mode === "compare" ? [0, 1] : [0]) : [];
  const bothReady = checked?.mode === "compare" && panels[0].slots !== null && panels[1].slots !== null;
  const errors = views.flatMap((i) => (panels[i].error ? [panels[i].error as string] : []));

  const heading = (i: number) => (
    <div className={styles.cityHead} data-side={i === 0 ? "A" : "B"} data-chosen={chosen === (i === 0 ? "A" : "B")}>
      <h2 className={styles.resultsTitle}>{placeLabel(panels[i].place, checked?.cities[i] ?? "")}</h2>
      {chosen === (i === 0 ? "A" : "B") && <span className={styles.recommended}>Polecane przez agenta</span>}
    </div>
  );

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

      <div className={pageStyles.tabs} role="tablist" aria-label="Tryb panelu">
        <button
          role="tab"
          type="button"
          aria-selected={mode === "single"}
          className={mode === "single" ? pageStyles.tabActive : pageStyles.tab}
          onClick={() => mode !== "single" && reset("single")}
        >
          Jedno miasto
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={mode === "compare"}
          className={mode === "compare" ? pageStyles.tabActive : pageStyles.tab}
          onClick={() => mode !== "compare" && reset("compare")}
        >
          Porównaj
        </button>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <label className={styles.field}>
          <span>{mode === "compare" ? "Pierwsze miasto" : "Dokąd jedziesz?"}</span>
          <input
            className={pageStyles.input}
            type="text"
            value={cityA}
            onChange={(e) => setCityA(e.target.value)}
            placeholder="np. Rzym"
            maxLength={80}
            autoComplete="off"
            required
          />
        </label>
        {mode === "compare" && (
          <label className={styles.field}>
            <span>Drugie miasto</span>
            <input
              className={pageStyles.input}
              type="text"
              value={cityB}
              onChange={(e) => setCityB(e.target.value)}
              placeholder="np. Lizbona"
              maxLength={80}
              autoComplete="off"
              required
            />
          </label>
        )}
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
          {busy ? (mode === "compare" ? "Porównuję…" : "Sprawdzam…") : mode === "compare" ? "Porównaj" : "Sprawdź"}
        </button>
      </form>

      {formError && (
        <p className={pageStyles.error} role="alert">
          {formError}
        </p>
      )}
      {errors.map((message, i) => (
        <p key={i} className={pageStyles.error} role="alert">
          {message}
        </p>
      ))}

      {checked && views.some((i) => panels[i].slots) && (
        <section aria-label="Wyniki" aria-live="polite" className={styles.results}>
          <div className={styles.resultsHeader}>
            <span className={styles.resultsDate}>Termin: {checked.date.split("-").reverse().join(".")}</span>
            <button
              className={pageStyles.secondary}
              type="button"
              onClick={() => void run(checked.mode, checked.cities, checked.date)}
              disabled={busy}
            >
              {busy ? "Odświeżam…" : "Odśwież"}
            </button>
          </div>

          {bothReady ? (
            // Tryb „Porównaj”: wiersz = jedno źródło, po lewej miasto A, po prawej miasto B.
            <div className={styles.compare}>
              {heading(0)}
              {heading(1)}
              {CARD_ORDER.map((id) => (
                <CardPair key={id} id={id} a={panels[0].slots!} b={panels[1].slots!} />
              ))}
            </div>
          ) : (
            views.map((i) =>
              panels[i].slots ? (
                <div key={i} className={styles.single}>
                  {checked.mode === "compare" && heading(i)}
                  {checked.mode === "single" && (
                    <h2 className={styles.resultsTitle}>{placeLabel(panels[i].place, checked.cities[i])}</h2>
                  )}
                  <div className={styles.grid}>
                    {CARD_ORDER.map((id) => (
                      <CardView key={id} id={id} slot={panels[i].slots![id]} />
                    ))}
                  </div>
                </div>
              ) : null,
            )
          )}

          {checked.mode === "single" ? (
            <section className={styles.summary} aria-label="Podsumowanie agenta">
              <h3 className={styles.summaryTitle}>Podsumowanie agenta</h3>
              {summary.status === "idle" && (
                <p className={pageStyles.waiting}>Podsumowanie pojawi się, gdy wszystkie karty się załadują.</p>
              )}
              {summary.status === "loading" && <p className={pageStyles.waiting}>Agent pisze podsumowanie…</p>}
              {summary.status === "ok" && <p className={styles.summaryText}>{summary.text}</p>}
              {summary.status === "error" && <p className={styles.cardError}>{summary.text}</p>}
              {summary.status !== "idle" && summary.status !== "loading" && missingSourcesOf(panels[0].slots).length > 0 && (
                <p className={styles.missingLine}>Brak danych ze źródeł: {missingSourcesOf(panels[0].slots).join(", ")}.</p>
              )}
            </section>
          ) : (
            <section className={styles.summary} aria-label="Rekomendacja agenta">
              <h3 className={styles.summaryTitle}>Rekomendacja agenta</h3>
              {comparison.status === "idle" && (
                <p className={pageStyles.waiting}>Rekomendacja pojawi się, gdy karty obu miast się załadują.</p>
              )}
              {comparison.status === "loading" && <p className={pageStyles.waiting}>Agent porównuje miasta…</p>}
              {comparison.status === "ok" && comparison.data && (
                <>
                  <p className={styles.summaryText}>
                    <strong>
                      Polecam: {placeLabel(panels[comparison.data.choice === "A" ? 0 : 1].place, checked.cities[comparison.data.choice === "A" ? 0 : 1])}.
                    </strong>
                  </p>
                  <p className={styles.summaryText}>{comparison.data.reason}</p>
                </>
              )}
              {comparison.status === "error" && <p className={styles.cardError}>{comparison.text}</p>}
              {comparison.status !== "idle" && comparison.status !== "loading" &&
                views.map((i) => {
                  const missing = missingSourcesOf(panels[i].slots);
                  return missing.length > 0 ? (
                    <p key={i} className={styles.missingLine}>
                      Brak danych — {placeLabel(panels[i].place, checked.cities[i])}: {missing.join(", ")}.
                    </p>
                  ) : null;
                })}
            </section>
          )}
        </section>
      )}
    </>
  );
}

// Jeden wiersz porównania: to samo źródło dla obu miast, obok siebie.
function CardPair({ id, a, b }: { id: (typeof CARD_ORDER)[number]; a: Slots; b: Slots }) {
  return (
    <>
      <CardView id={id} slot={a[id]} side="A" />
      <CardView id={id} slot={b[id]} side="B" />
    </>
  );
}
