import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin";
import { accountOf, getAuthUser } from "@/lib/auth";
import { loadSecurityPanel, LOG_LIMIT } from "@/lib/security-panel";
import { formatDuration } from "@/lib/usage-rules";
import { LIMIT_KINDS } from "@/lib/security-panel-rules";
import { logSecurityEvent } from "@/lib/security-log";
import { formatWarsawDateTime } from "@/lib/warsaw-time";
import AccountBar from "../../account";
import pageStyles from "../../page.module.css";
import ThemeToggle from "../../theme-toggle";
import styles from "./security.module.css";

export const metadata: Metadata = {
  title: "Bezpieczeństwo",
  description: "Panel bezpieczeństwa: logi, alerty i zużycie tokenów.",
};

export default function SecurityPage() {
  return (
    <main className={pageStyles.main}>
      <Suspense fallback={<p className={pageStyles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

const time = (iso: string) => formatWarsawDateTime(new Date(iso));

// Tak jak pozostałe strony: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Dostęp ma tylko administrator (ADMIN_EMAILS): sprawdzamy to na serwerze PRZED odczytem jakichkolwiek danych.
// Pozostali widzą „Brak dostępu” (i zostaje po tym ślad w zdarzeniach bezpieczeństwa).
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", "strona /admin/security bez uprawnień administratora");
    return (
      <section>
        <h1 className={pageStyles.title}>Brak dostępu</h1>
        <p className={pageStyles.subtitle}>Panel bezpieczeństwa jest dostępny tylko dla administratora.</p>
        <p>
          <Link href="/" className={pageStyles.headerLink}>
            ← Wróć do czatu
          </Link>
        </p>
      </section>
    );
  }

  const result = await loadSecurityPanel();

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Bezpieczeństwo</h1>
            <p className={pageStyles.subtitle}>Logi, alerty i zużycie tokenów dziś. Bez treści rozmów.</p>
          </div>
        </div>
        <div className={pageStyles.headerActions}>
          <Link href="/" className={pageStyles.headerLink}>
            ← Wróć do czatu
          </Link>
          <ThemeToggle />
          <AccountBar account={accountOf(user)} />
        </div>
      </header>

      {!result.ok && (
        <p className={styles.error} role="alert">
          {result.error}
        </p>
      )}

      {result.ok && (
        <>
          <section className={styles.section} aria-labelledby="day-title">
            <h2 id="day-title" className={styles.sectionTitle}>
              Bieżący dzień (limit dzienny)
            </h2>
            <p className={styles.hint}>
              Dzienny limit na osobę: {result.panel.dailyLimit.toLocaleString("pl-PL")} tokenów. Dzień jest liczony od północy czasu polskiego.
            </p>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <tbody>
                  <tr>
                    <th>Bieżący dzień liczony od</th>
                    <td>{time(result.panel.dayStart)}</td>
                  </tr>
                  <tr>
                    <th>Limity odnowią się</th>
                    <td>
                      {time(result.panel.nextReset)}, za {formatDuration(result.panel.msUntilReset)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className={styles.section} aria-labelledby="alerts-title">
            <h2 id="alerts-title" className={styles.sectionTitle}>
              Alerty: kto dziś przekroczył limit
            </h2>
            <p className={styles.hint}>
              Rodzaje limitów: {LIMIT_KINDS.join(", ")}. Przekroczenia są zapisywane najwyżej raz na 10 minut dla osoby i rodzaju limitu, więc liczba
              to liczba zapisanych zdarzeń, a nie odrzuconych prób.
            </p>
            {result.panel.alerts.length === 0 ? (
              <p className={styles.empty}>Dziś nikt nie przekroczył limitu.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Użytkownik</th>
                      <th>Limit</th>
                      <th className={styles.num}>Zdarzeń</th>
                      <th>Ostatnio</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.panel.alerts.map((alert) => (
                      <tr key={`${alert.userId ?? alert.email}|${alert.kind}`}>
                        <td>{alert.email}</td>
                        <td>
                          <span className={`${styles.kind} ${styles.kindAlert}`}>{alert.kind}</span>
                        </td>
                        <td className={styles.num}>{alert.events}</td>
                        <td className={styles.time}>{time(alert.lastAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={styles.section} aria-labelledby="near-title">
            <h2 id="near-title" className={styles.sectionTitle}>
              Alert: co najmniej 80% dziennego limitu tokenów
            </h2>
            <p className={styles.hint}>Osoby, które dziś zużyły 80% limitu lub więcej (w tym te, które już go wyczerpały).</p>
            {result.panel.nearLimit.length === 0 ? (
              <p className={styles.empty}>Dziś nikt nie zużył 80% dziennego limitu.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Użytkownik</th>
                      <th className={styles.num}>Zużyte tokeny</th>
                      <th className={styles.num}>% limitu</th>
                      <th>Stan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.panel.nearLimit.map((row) => (
                      <tr key={row.userId}>
                        <td>{row.email}</td>
                        <td className={styles.num}>
                          {row.totalTokens.toLocaleString("pl-PL")} / {result.panel.dailyLimit.toLocaleString("pl-PL")}
                        </td>
                        <td className={`${styles.num} ${row.overLimit ? styles.over : ""}`}>{row.percent}%</td>
                        <td>
                          <span className={`${styles.kind} ${styles.kindAlert}`}>{row.overLimit ? "limit wyczerpany" : "blisko limitu"}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={styles.section} aria-labelledby="top-title">
            <h2 id="top-title" className={styles.sectionTitle}>
              Top użytkowników według tokenów zużytych dziś
            </h2>
            <p className={styles.hint}>
              Dzienny limit na osobę: {result.panel.dailyLimit.toLocaleString("pl-PL")} tokenów (tokeny wejściowe plus wyjściowe z informacji o użyciu z AI SDK).
            </p>
            {result.panel.top.length === 0 ? (
              <p className={styles.empty}>Dziś nie było jeszcze żadnych wywołań.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Użytkownik</th>
                      <th className={styles.num}>Wywołań</th>
                      <th className={styles.num}>Wejściowe</th>
                      <th className={styles.num}>Wyjściowe</th>
                      <th className={styles.num}>Razem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.panel.top.map((row) => (
                      <tr key={row.userId}>
                        <td>{row.email}</td>
                        <td className={styles.num}>{row.calls}</td>
                        <td className={styles.num}>{row.inputTokens.toLocaleString("pl-PL")}</td>
                        <td className={styles.num}>{row.outputTokens.toLocaleString("pl-PL")}</td>
                        <td className={`${styles.num} ${row.overLimit ? styles.over : ""}`}>
                          {row.totalTokens.toLocaleString("pl-PL")}
                          {row.overLimit ? " (limit)" : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={styles.section} aria-labelledby="logs-title">
            <h2 id="logs-title" className={styles.sectionTitle}>
              Logi: {LOG_LIMIT} ostatnich zdarzeń
            </h2>
            <p className={styles.hint}>Czas polski. Powód to krótka kategoria, bez treści wiadomości.</p>
            {result.panel.logs.length === 0 ? (
              <p className={styles.empty}>Nie ma jeszcze żadnych zdarzeń.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Czas</th>
                      <th>Użytkownik</th>
                      <th>Rodzaj</th>
                      <th>Powód</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.panel.logs.map((event) => (
                      <tr key={event.id}>
                        <td className={styles.time}>{time(event.created_at)}</td>
                        <td>{event.user_email ?? "(brak)"}</td>
                        <td>
                          <span className={styles.kind}>{event.kind}</span>
                        </td>
                        <td>{event.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
