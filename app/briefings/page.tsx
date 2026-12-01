import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import { formatWarsawDateTime } from "@/lib/briefing-content";
import { BRIEFINGS_LIMIT, listBriefings } from "@/lib/briefings-list";
import AccountBar from "../account";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import styles from "./briefings.module.css";

export const metadata: Metadata = {
  title: "Briefingi",
  description: "Zapisane briefingi i reakcje na zdarzenia z webhooka.",
};

export default function BriefingsPage() {
  return (
    <main className={pageStyles.main}>
      <Suspense fallback={<p className={pageStyles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak pozostałe strony: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji przenosimy na /login i baza nie jest nawet odpytywana. Dopiero potem serwer czyta tabelę briefings
// kluczem secret (raporty są wspólne dla wszystkich zalogowanych).
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const list = await listBriefings();

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Briefingi</h1>
            <p className={pageStyles.subtitle}>
              Ostatnie {BRIEFINGS_LIMIT} raportów: poranne briefingi i reakcje na zdarzenia z webhooka. Czas polski.
            </p>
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

      {!list.ok && (
        <p className={styles.error} role="alert">
          {list.error}
        </p>
      )}
      {list.ok && list.rows.length === 0 && <p className={styles.empty}>Nie ma jeszcze żadnych briefingów.</p>}
      {list.ok && list.rows.length > 0 && (
        <ol className={styles.list}>
          {list.rows.map((row) => (
            <li key={row.id}>
              {/* Wpis zwinięty pokazuje datę (czas polski), etykietę wyzwalacza, status i tytuł; kliknięcie rozwija pełną treść. */}
              <details className={styles.item}>
                <summary className={styles.itemHead}>
                  <time dateTime={row.createdAt} className={styles.date}>
                    {formatWarsawDateTime(new Date(row.createdAt))}
                  </time>
                  <span className={styles.badges}>
                    {row.trigger && <span className={styles.badge}>{row.trigger}</span>}
                    {row.status && (
                      <span className={row.status === "błąd" ? `${styles.badge} ${styles.badgeError}` : styles.badge}>{row.status}</span>
                    )}
                  </span>
                  <span className={styles.title}>{titleOf(row.content)}</span>
                </summary>
                <p className={styles.content}>{renderContent(row.content)}</p>
              </details>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

// Tytuł wpisu: pierwsza niepusta linia treści (np. „Poranny briefing (…)” albo „Webhook: nowa_opinia (evt-101)”), skrócona.
function titleOf(content: string): string {
  const first = content.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
  return first.length > 110 ? `${first.slice(0, 107)}…` : first;
}

// Treść jako zwykły tekst z zachowaniem linii. Adresy http(s) zamieniamy na linki (React sam zabezpiecza resztę tekstu).
function renderContent(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}
