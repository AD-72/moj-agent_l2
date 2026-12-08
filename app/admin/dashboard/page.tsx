import type { Metadata } from "next";
import Link from "next/link";
import { PRICE_CURRENCY } from "@/lib/model-pricing";
import { loadDashboard } from "@/lib/admin-data";
import { parsePeriod, PERIODS } from "@/lib/admin-rules";
import { formatWarsawDateTime } from "@/lib/warsaw-time";
import AdminFrame from "../admin-frame";
import AdminShell from "../admin-shell";
import styles from "../admin.module.css";
import DashboardCharts from "./charts";

export const metadata: Metadata = {
  title: "Panel: podsumowanie",
  description: "Panel administratora: użytkownicy, rozmowy, tokeny i koszty z ostatnich 7 albo 30 dni.",
};

const nf = new Intl.NumberFormat("pl-PL");

export default function AdminDashboardPage(props: PageProps<"/admin/dashboard">) {
  return (
    <AdminShell>
      <AdminFrame
        path="/admin/dashboard"
        title="Podsumowanie"
        subtitle="Użytkownicy, rozmowy, tokeny i koszty w wybranym okresie. Bez treści rozmów."
        render={async (session) => {
          // Okres z adresu czytamy dopiero po sprawdzeniu administratora; przechodzi przez listę dozwolonych wartości (7 albo 30).
          const period = parsePeriod((await props.searchParams).okres);
          const result = await loadDashboard(session, period);
          if (!result.ok) {
            return (
              <p className={styles.error} role="alert">
                {result.error}
              </p>
            );
          }
          const { data, notes } = result;
          const t = data.totals;
          const since = `od ${formatWarsawDateTime(new Date(data.since))}`;
          const range = `${data.period} dni (dziś i ${data.period - 1} poprzednich, czas polski)`;
          const costKnown = t.cost.value !== null;
          return (
            <>
              <nav className={styles.period} aria-label="Okres">
                <span className={styles.periodLabel}>Okres:</span>
                {PERIODS.map((p) => (
                  <Link key={p} href={`/admin/dashboard?okres=${p}`} className={styles.navLink} aria-current={p === data.period ? "page" : undefined} scroll={false}>
                    {p} dni
                  </Link>
                ))}
              </nav>

              <section className={styles.tiles} aria-label={`Cztery liczby z ostatnich ${data.period} dni`}>
                <article className={styles.tile}>
                  <h2 className={styles.tileLabel}>Użytkownicy</h2>
                  <p className={styles.tileValue}>{nf.format(t.users)}</p>
                  <p className={styles.tileExtra}>aktywni (co najmniej jedno wywołanie agenta)</p>
                  <p className={styles.tileSource}>Tabela api_usage, kolumna user_id, {range}, {since}.</p>
                </article>
                <article className={styles.tile}>
                  <h2 className={styles.tileLabel}>Rozmowy</h2>
                  {t.conversations === null ? (
                    <p className={`${styles.tileValue} ${styles.tileValueMuted}`}>brak danych</p>
                  ) : (
                    <p className={styles.tileValue}>{nf.format(t.conversations)}</p>
                  )}
                  <p className={styles.tileExtra}>nowo założone rozmowy</p>
                  <p className={styles.tileSource}>Tabela conversations (tylko liczba, bez treści), {range}, {since}.</p>
                </article>
                <article className={styles.tile}>
                  <h2 className={styles.tileLabel}>Tokeny</h2>
                  <p className={styles.tileValue}>{nf.format(t.tokens)}</p>
                  <p className={styles.tileExtra}>
                    wejściowe {nf.format(t.inputTokens)}, wyjściowe {nf.format(t.outputTokens)}
                  </p>
                  <p className={styles.tileSource}>
                    Tabela api_usage, kolumny input_tokens i output_tokens ({nf.format(t.calls)} wywołań), {range}, {since}.
                  </p>
                </article>
                <article className={styles.tile}>
                  <h2 className={styles.tileLabel}>Koszty (szacunek)</h2>
                  {costKnown ? (
                    <p className={styles.tileValue}>
                      {t.cost.value!.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} {PRICE_CURRENCY}
                    </p>
                  ) : (
                    <p className={`${styles.tileValue} ${styles.tileValueMuted}`}>brak danych</p>
                  )}
                  <p className={styles.tileExtra}>
                    {t.unpricedCalls === 0
                      ? "koszt znamy dla wszystkich wywołań"
                      : `koszt nieznany dla ${nf.format(t.unpricedCalls)} z ${nf.format(t.calls)} wywołań (model bez ceny w pliku cen)`}
                  </p>
                  <p className={styles.tileSource}>
                    Szacunek: tokeny z api_usage razy cena modelu z lib/model-pricing.ts (aplikacja nie zapisuje rzeczywistego kosztu), {range}, {since}.
                  </p>
                </article>
              </section>

              {notes.map((note) => (
                <p key={note} className={styles.warn} role="status">
                  {note}
                </p>
              ))}

              <DashboardCharts
                data={data.days.map((d) => ({
                  label: d.label,
                  users: d.users,
                  conversations: d.conversations,
                  inputTokens: d.inputTokens,
                  outputTokens: d.outputTokens,
                  cost: d.cost,
                }))}
                costAvailable={costKnown}
              />
              <p className={styles.note}>Dni liczymy od północy czasu polskiego. Dzień bez danych jest na wykresach zerem.</p>
            </>
          );
        }}
      />
    </AdminShell>
  );
}
