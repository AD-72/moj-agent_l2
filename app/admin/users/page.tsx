import type { Metadata } from "next";
import { loadAccounts } from "@/lib/admin-data";
import { filterAccounts, parseQuery, parseSort, SORT_KEYS, SORT_LABELS, sortAccounts } from "@/lib/admin-rules";
import { formatWarsawDateTime } from "@/lib/warsaw-time";
import AdminFrame from "../admin-frame";
import AdminShell from "../admin-shell";
import styles from "../admin.module.css";
import BlockButton from "./block-button";

export const metadata: Metadata = {
  title: "Panel: użytkownicy",
  description: "Panel administratora: konta, zużycie i blokowanie.",
};

const nf = new Intl.NumberFormat("pl-PL");
const when = (iso: string | null) => (iso ? formatWarsawDateTime(new Date(iso)) : "nigdy");
const orMissing = (value: number | null) => (value === null ? "brak danych" : nf.format(value));

export default function AdminUsersPage(props: PageProps<"/admin/users">) {
  return (
    <AdminShell>
      <AdminFrame
        path="/admin/users"
        title="Użytkownicy"
        subtitle="Konta, zużycie tokenów i blokowanie. Bez treści rozmów."
        render={async (session) => {
          // Parametry adresu (wyszukiwanie i sortowanie) czytamy dopiero po sprawdzeniu administratora.
          const params = await props.searchParams;
          const query = parseQuery(params.q);
          const sort = parseSort(params.sort);

          const result = await loadAccounts(session);
          if (!result.ok) {
            return (
              <p className={styles.error} role="alert">
                {result.error}
              </p>
            );
          }
          const rows = sortAccounts(filterAccounts(result.rows, query), sort);

          return (
            <>
              <form method="get" className={styles.toolbar} role="search">
                <label className={styles.field}>
                  Szukaj po adresie e-mail
                  <input type="search" name="q" defaultValue={query} maxLength={100} className={styles.input} placeholder="np. ania@" />
                </label>
                <label className={styles.field}>
                  Sortuj
                  <select name="sort" defaultValue={sort} className={styles.select}>
                    {SORT_KEYS.map((key) => (
                      <option key={key} value={key}>
                        {SORT_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className={styles.button}>
                  Pokaż
                </button>
              </form>

              {result.notes.map((note) => (
                <p key={note} className={styles.warn} role="status">
                  {note}
                </p>
              ))}

              <p className={styles.note}>
                Kont: {nf.format(rows.length)}
                {query ? ` (z ${nf.format(result.rows.length)})` : ""}. Tokeny z 7 dni i z dziś pochodzą z tabeli api_usage (dzień od północy czasu polskiego), liczba
                rozmów z tabeli conversations, zablokowane próby z tabeli security_events.
              </p>

              {rows.length === 0 ? (
                <p className={styles.note}>Nie ma kont pasujących do wyszukiwania.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>E-mail</th>
                        <th>Założone</th>
                        <th>Ostatnie logowanie</th>
                        <th className={styles.num}>Rozmowy</th>
                        <th className={styles.num}>Tokeny 7 dni</th>
                        <th className={styles.num}>Tokeny dziś</th>
                        <th className={styles.num}>Zablokowane próby</th>
                        <th>Stan</th>
                        <th>Akcja</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.id}>
                          <td>
                            {row.email}
                            {row.isSelf ? <span className={styles.muted}> (Ty)</span> : null}
                          </td>
                          <td className={styles.nowrap}>{when(row.createdAt)}</td>
                          <td className={styles.nowrap}>{when(row.lastSignInAt)}</td>
                          <td className={styles.num}>{orMissing(row.conversations)}</td>
                          <td className={styles.num}>{nf.format(row.tokens7d)}</td>
                          <td className={styles.num}>{nf.format(row.tokensToday)}</td>
                          <td className={styles.num}>{orMissing(row.blockedAttempts)}</td>
                          <td>
                            <span className={`${styles.badge} ${row.blocked ? styles.badgeBlocked : ""}`}>{row.blocked ? "zablokowane" : "aktywne"}</span>
                          </td>
                          <td>
                            {row.isSelf || row.isAdminAccount ? (
                              <span className={styles.muted}>{row.isSelf ? "to Twoje konto" : "administrator"}</span>
                            ) : (
                              <BlockButton userId={row.id} email={row.email} blocked={row.blocked} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className={styles.note}>
                Blokada działa od razu w agencie (stan konta sprawdzamy przy każdym wywołaniu). Zablokowana osoba nie zaloguje się ponownie, a już otwarta sesja
                przestaje działać najpóźniej po godzinie (czas ważności tokenu logowania Supabase).
              </p>
            </>
          );
        }}
      />
    </AdminShell>
  );
}
