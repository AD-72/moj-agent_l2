"use client";

import { useState } from "react";
import type { SecurityDashboardData } from "@/lib/security-store";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import AdminTabs from "../admin-tabs";

interface SecurityClientProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  initialData: SecurityDashboardData | null;
  initialError: string | null;
}

function formatDurationUntilReset(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs <= 0) return `${mins} min`;
  if (mins === 0) return `${hrs} godz.`;
  return `${hrs} godz. ${mins} min`;
}

export default function SecurityClient({
  userEmail = null,
  userDisplay = null,
  initialData,
  initialError,
}: SecurityClientProps) {
  const [data, setData] = useState<SecurityDashboardData | null>(initialData);
  const [error, setError] = useState<string | null>(initialError);
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/security", { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fadmin%2Fsecurity");
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: SecurityDashboardData;
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !body.data) {
        setError(
          body?.error?.message ?? "Nie udało się odświeżyć logów bezpieczeństwa. Spróbuj ponownie.",
        );
        return;
      }
      setData(body.data);
    } catch {
      setError("Brak połączenia z serwerem podczas odświeżania panelu.");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.securityWrap}>
        <AdminTabs />
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Panel bezpieczeństwa</h1>
            <p className={styles.subtitle}>
              Logi blokad, alerty progów i dzienne zużycie tokenów (czas polski)
            </p>
          </div>
          <button
            type="button"
            className={styles.secondary}
            onClick={handleRefresh}
            disabled={refreshing}
          >
            {refreshing ? "Odświeżam…" : "Odśwież"}
          </button>
        </header>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {data && (
          <>
            <section className={styles.securityMetaGrid} aria-label="Okno rozliczeniowe i limity">
              <article className={styles.securityStatCard}>
                <span className={styles.securityStatLabel}>Początek dnia (Warszawa)</span>
                <strong className={styles.securityStatValue}>
                  {data.dayWindow.dayStartWarsawLabel}
                </strong>
              </article>
              <article className={styles.securityStatCard}>
                <span className={styles.securityStatLabel}>Odnowienie limitu dziennego</span>
                <strong className={styles.securityStatValue}>
                  za {formatDurationUntilReset(data.dayWindow.minutesUntilReset)}
                </strong>
              </article>
              <article className={styles.securityStatCard}>
                <span className={styles.securityStatLabel}>Limit godzinowy</span>
                <strong className={styles.securityStatValue}>
                  {data.hourlyLimit.toLocaleString("pl-PL")} wywołań / godz.
                </strong>
              </article>
              <article className={styles.securityStatCard}>
                <span className={styles.securityStatLabel}>Limit dzienny tokenów</span>
                <strong className={styles.securityStatValue}>
                  {data.dailyTokenLimit.toLocaleString("pl-PL")} / dzień
                </strong>
              </article>
            </section>

            <section className={styles.securityCard} aria-label="Alerty bezpieczeństwa">
              <h2 className={styles.securitySectionTitle}>
                Alerty ({data.alerts.length})
              </h2>
              {data.alerts.length === 0 ? (
                <p className={styles.waiting}>
                  Brak aktywnych alertów dzisiaj — nikt nie przekroczył limitu ani nie osiągnął 80% dziennego limitu tokenów.
                </p>
              ) : (
                <ul className={styles.securityAlertList}>
                  {data.alerts.map((alert) => (
                    <li
                      key={alert.id}
                      className={
                        alert.severity === "danger"
                          ? styles.securityAlertDanger
                          : styles.securityAlertWarning
                      }
                    >
                      <div className={styles.securityAlertTop}>
                        <strong>{alert.title}</strong>
                        <span className={styles.securityAlertEmail}>{alert.userEmail}</span>
                      </div>
                      <p className={styles.securityAlertDetails}>{alert.details}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className={styles.securityCard} aria-label="Top użytkowników dziś">
              <h2 className={styles.securitySectionTitle}>
                Top użytkowników dziś (tokeny)
              </h2>
              {data.topUsers.length === 0 ? (
                <p className={styles.waiting}>Dzisiaj nie zarejestrowano jeszcze wywołań modelu.</p>
              ) : (
                <div className={styles.securityTableWrap}>
                  <table className={styles.securityTable}>
                    <thead>
                      <tr>
                        <th>Użytkownik</th>
                        <th>Wywołania</th>
                        <th>Wejście</th>
                        <th>Wyjście</th>
                        <th>Razem</th>
                        <th>% limitu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.topUsers.map((u) => (
                        <tr key={u.userId}>
                          <td>{u.userEmail}</td>
                          <td>{u.callsToday}</td>
                          <td>{u.inputTokens.toLocaleString("pl-PL")}</td>
                          <td>{u.outputTokens.toLocaleString("pl-PL")}</td>
                          <td>
                            <strong>{u.totalTokens.toLocaleString("pl-PL")}</strong>
                          </td>
                          <td>
                            <div className={styles.securityBarWrap}>
                              <div className={styles.securityBarTrack}>
                                <div
                                  className={
                                    u.percentOfDailyLimit >= 100
                                      ? styles.securityBarDanger
                                      : u.percentOfDailyLimit >= 80
                                        ? styles.securityBarWarning
                                        : styles.securityBarOk
                                  }
                                  style={{ width: `${Math.min(100, u.percentOfDailyLimit)}%` }}
                                />
                              </div>
                              <span>{u.percentOfDailyLimit}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className={styles.securityCard} aria-label="Logi zdarzeń bezpieczeństwa">
              <h2 className={styles.securitySectionTitle}>
                Logi zdarzeń bezpieczeństwa ({data.logs.length} / 50 ostatnich)
              </h2>
              <p className={styles.securityNote}>
                Zdarzenia nie zawierają treści rozmów ani odrzuconych wiadomości użytkowników.
              </p>
              {data.logs.length === 0 ? (
                <p className={styles.waiting}>Brak zapisanych zdarzeń bezpieczeństwa.</p>
              ) : (
                <div className={styles.securityTableWrap}>
                  <table className={styles.securityTable}>
                    <thead>
                      <tr>
                        <th>Data i godzina (PL)</th>
                        <th>Użytkownik</th>
                        <th>Rodzaj</th>
                        <th>Powód</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.logs.map((ev) => (
                        <tr key={ev.id}>
                          <td className={styles.securityNoWrap}>{ev.createdAtWarsaw}</td>
                          <td>{ev.userEmail}</td>
                          <td>
                            <span className={styles.securityKindBadge}>{ev.kind}</span>
                          </td>
                          <td>{ev.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
