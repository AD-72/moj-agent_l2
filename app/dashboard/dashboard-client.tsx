"use client";

import { useEffect, useState } from "react";
import type { CityDashboardData, DashboardCard } from "@/lib/travel-dashboard";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

type DashboardResponse = {
  ok?: boolean;
  date?: string;
  primary?: CityDashboardData;
  comparison?: CityDashboardData | null;
  summary?: string | null;
  summaryError?: string | null;
  error?: { message?: string };
};

const LOADING_CARD_TITLES: Array<{ id: DashboardCard["id"]; title: string }> = [
  { id: "weather", title: "Pogoda" },
  { id: "currency", title: "Waluta" },
  { id: "holidays", title: "Święta" },
  { id: "wikipedia", title: "Wikipedia" },
  { id: "time", title: "Czas na miejscu" },
];

function defaultTravelDate(): string {
  const d = new Date(Date.now() + 7 * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export default function DashboardClient({
  userEmail = null,
  userDisplay = null,
}: {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
}) {
  const [compareMode, setCompareMode] = useState(false);
  const [city, setCity] = useState("Lizbona");
  const [compareCity, setCompareCity] = useState("Rzym");
  const [date, setDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryLimitError, setSummaryLimitError] = useState<string | null>(null);
  const [data, setData] = useState<DashboardResponse | null>(null);

  useEffect(() => {
    setDate(defaultTravelDate());
  }, []);

  async function runCheck(targetCity: string, targetDate: string, targetCompare?: string) {
    const cleanCity = targetCity.trim();
    const cleanCompare = compareMode ? targetCompare?.trim() : undefined;

    if (!cleanCity || !targetDate) {
      setError("Podaj miasto i datę podróży.");
      return;
    }
    if (compareMode && !cleanCompare) {
      setError("W trybie porównania podaj oba miasta.");
      return;
    }

    setLoading(true);
    setError(null);
    setSummaryLimitError(null);
    try {
      const res = await fetch("/api/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          city: cleanCity,
          date: targetDate,
          ...(cleanCompare ? { compareCity: cleanCompare } : {}),
        }),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fdashboard");
        return;
      }

      let body: DashboardResponse | null = null;
      try {
        body = (await res.json()) as DashboardResponse;
      } catch {
        // nie-JSON
      }

      if (res.status === 429 || res.status === 503) {
        setSummaryLimitError(
          body?.error?.message ?? "Wykorzystano limit wywołań. Spróbuj ponownie później.",
        );
        return;
      }

      if (!res.ok || !body?.ok || !body.primary) {
        setError(
          body?.error?.message ?? "Nie udało się pobrać danych dla tego miasta. Spróbuj ponownie.",
        );
        return;
      }

      setData(body);
    } catch {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (loading) return;
    void runCheck(city, date, compareCity);
  }

  function handleRefresh() {
    if (loading) return;
    void runCheck(city, date, compareCity);
  }

  function renderCityColumn(columnTitle: string, cityData?: CityDashboardData) {
    return (
      <div className={styles.dashboardCol}>
        <h2 className={styles.dashboardCityHeading}>{columnTitle}</h2>
        <div className={styles.cardsGrid}>
          {loading
            ? LOADING_CARD_TITLES.map((item) => (
                <article key={item.id} className={styles.dashCard}>
                  <div className={styles.dashCardTop}>
                    <h3>{item.title}</h3>
                    <span className={styles.statusLoading}>Ładuję…</span>
                  </div>
                  <p className={styles.dashCardDetails}>Pobieram świeże dane ze źródła…</p>
                </article>
              ))
            : cityData?.cards.map((card) => (
                <article key={card.id} className={styles.dashCard}>
                  <div className={styles.dashCardTop}>
                    <h3>{card.title}</h3>
                    <span className={card.status === "ok" ? styles.statusOk : styles.statusError}>
                      {card.status === "ok" ? "OK" : "Brak danych"}
                    </span>
                  </div>
                  {card.status === "ok" ? (
                    <>
                      <p className={styles.dashCardValue}>{card.value}</p>
                      {card.details && <p className={styles.dashCardDetails}>{card.details}</p>}
                      {card.link && (
                        <a
                          href={card.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={styles.dashCardLink}
                        >
                          Zobacz artykuł w Wikipedii →
                        </a>
                      )}
                      <small className={styles.dashCardMeta}>
                        {card.source} · pobrano: {card.retrievedAt}
                      </small>
                    </>
                  ) : (
                    <>
                      <p className={styles.dashCardErrorText}>
                        {card.error ?? "Brak danych — spróbuj odświeżyć"}
                      </p>
                      {card.retrievedAt && (
                        <small className={styles.dashCardMeta}>
                          sprawdzono: {card.retrievedAt}
                        </small>
                      )}
                    </>
                  )}
                </article>
              ))}
        </div>
      </div>
    );
  }

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.dashWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Asystent podróży</h1>
            <p className={styles.subtitle}>
              Pięć źródeł na jednym ekranie · Pracownia z Oknem na Świat
            </p>
          </div>
        </header>

      <div className={styles.tabs} role="tablist" aria-label="Tryb dashboardu">
        <button
          role="tab"
          type="button"
          aria-selected={!compareMode}
          className={!compareMode ? styles.tabActive : styles.tab}
          onClick={() => setCompareMode(false)}
          disabled={loading}
        >
          Jedno miasto
        </button>
        <button
          role="tab"
          type="button"
          aria-selected={compareMode}
          className={compareMode ? styles.tabActive : styles.tab}
          onClick={() => setCompareMode(true)}
          disabled={loading}
        >
          Porównaj dwa miasta
        </button>
      </div>

      <form className={styles.dashForm} onSubmit={handleSubmit}>
        <div className={styles.dashFields}>
          <label className={styles.dashField}>
            <span>Dokąd jedziesz?</span>
            <input
              className={styles.input}
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="np. Lizbona"
              maxLength={80}
            />
          </label>
          {compareMode && (
            <label className={styles.dashField}>
              <span>Drugie miasto</span>
              <input
                className={styles.input}
                type="text"
                value={compareCity}
                onChange={(e) => setCompareCity(e.target.value)}
                placeholder="np. Rzym"
                maxLength={80}
              />
            </label>
          )}
          <label className={styles.dashField}>
            <span>Kiedy?</span>
            <input
              className={styles.input}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        </div>
        <div className={styles.dashActions}>
          <button className={styles.button} type="submit" disabled={loading || !date}>
            {loading ? "Sprawdzam…" : "Sprawdź"}
          </button>
          <button
            className={styles.secondary}
            type="button"
            onClick={handleRefresh}
            disabled={loading || !date}
          >
            Odśwież
          </button>
        </div>
      </form>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {!loading && !data?.primary && !summaryLimitError && !error && (
        <div className={styles.historyEmpty}>
          <p>
            Wpisz miasto i datę podróży, a następnie kliknij „Sprawdź”, aby zobaczyć pogodę,
            walutę, święta, skrót z Wikipedii i czas na miejscu.
          </p>
        </div>
      )}

      {(loading || data?.primary) && (
        <section
          className={data?.comparison || (loading && compareMode) ? styles.compareGrid : undefined}
          aria-label="Karty źródeł podróży"
        >
          {renderCityColumn(
            loading ? city.trim() || "Miasto 1" : data!.primary!.resolvedPlace,
            data?.primary,
          )}
          {(data?.comparison || (loading && compareMode)) &&
            renderCityColumn(
              loading ? compareCity.trim() || "Miasto 2" : data!.comparison!.resolvedPlace,
              data?.comparison ?? undefined,
            )}
        </section>
      )}

      {!loading && (summaryLimitError || data?.primary) && (
        <section className={styles.dashSummary} aria-label="Podsumowanie agenta">
          <h2>Podsumowanie agenta</h2>
          {summaryLimitError ? (
            <p className={styles.error} role="alert">
              {summaryLimitError}
            </p>
          ) : data?.summary ? (
            <p>{data.summary}</p>
          ) : (
            <p className={styles.waiting}>
              {data?.summaryError ?? "Podsumowanie niedostępne."}
            </p>
          )}
        </section>
      )}
      </div>
    </AppShell>
  );
}
