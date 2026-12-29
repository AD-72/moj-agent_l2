"use client";

import { useMemo, useState } from "react";
import type { AdminUserRow } from "@/lib/admin-analytics";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import AdminTabs from "../admin-tabs";

type SortKey = "tokens7d" | "tokensToday" | "conversations" | "blocked" | "created";

interface AdminUsersClientProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  initialUsers: AdminUserRow[];
  initialError: string | null;
}

export default function AdminUsersClient({
  userEmail = null,
  userDisplay = null,
  initialUsers,
  initialError,
}: AdminUsersClientProps) {
  const [users, setUsers] = useState<AdminUserRow[]>(initialUsers);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("tokens7d");
  const [refreshing, setRefreshing] = useState(false);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  async function refreshUsers() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fadmin%2Fusers");
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        users?: AdminUserRow[];
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !Array.isArray(body.users)) {
        setError(
          body?.error?.message ?? "Nie udało się pobrać listy kont. Spróbuj ponownie za chwilę.",
        );
        return;
      }
      setUsers(body.users);
    } catch {
      setError("Brak połączenia z serwerem podczas odświeżania listy użytkowników.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleToggleBan(target: AdminUserRow) {
    if (busyUserId || target.isAdmin) return;
    const action = target.isBanned ? "unban" : "ban";
    const confirmed = window.confirm(
      action === "ban"
        ? `Czy na pewno chcesz zablokować konto ${target.email}? Użytkownik od razu straci dostęp do wywołań modelu.`
        : `Czy na pewno chcesz odblokować konto ${target.email}?`,
    );
    if (!confirmed) return;

    setBusyUserId(target.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/users/ban", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: target.id, action }),
      });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fadmin%2Fusers");
        return;
      }
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        user?: { id: string; isBanned: boolean; bannedUntil: string | null };
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok || !body.user) {
        setError(
          body?.error?.message ?? "Nie udało się zmienić stanu konta. Spróbuj ponownie za chwilę.",
        );
        return;
      }

      setUsers((prev) =>
        prev.map((row) =>
          row.id === body.user!.id
            ? { ...row, isBanned: body.user!.isBanned, bannedUntil: body.user!.bannedUntil }
            : row,
        ),
      );
      setNotice(
        action === "ban"
          ? `Zablokowano konto ${target.email}. Zdarzenie zapisano w logach bezpieczeństwa.`
          : `Odblokowano konto ${target.email}. Zdarzenie zapisano w logach bezpieczeństwa.`,
      );
    } catch {
      setError("Brak połączenia z serwerem podczas zmiany stanu konta.");
    } finally {
      setBusyUserId(null);
    }
  }

  const filteredAndSorted = useMemo(() => {
    const query = search.trim().toLowerCase();
    const list = query
      ? users.filter((u) => u.email.toLowerCase().includes(query))
      : [...users];

    list.sort((a, b) => {
      if (sortBy === "tokensToday") return b.tokensToday - a.tokensToday;
      if (sortBy === "conversations") return b.conversationCount - a.conversationCount;
      if (sortBy === "blocked") return b.blockedAttempts - a.blockedAttempts;
      if (sortBy === "created") return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return b.tokens7d - a.tokens7d;
    });
    return list;
  }, [users, search, sortBy]);

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.securityWrap}>
        <AdminTabs />

        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Użytkownicy</h1>
            <p className={styles.subtitle}>
              Lista kont, zużycie tokenów i blokada dostępu (bez podglądu cudzych rozmów i bez usuwania kont)
            </p>
          </div>
          <button
            type="button"
            className={styles.secondary}
            disabled={refreshing}
            onClick={() => void refreshUsers()}
          >
            {refreshing ? "Odświeżam…" : "Odśwież"}
          </button>
        </header>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {notice && <p className={styles.successBanner}>{notice}</p>}

        <section className={styles.securityCard} aria-label="Lista użytkowników">
          <div className={styles.adminFilterRow}>
            <input
              type="search"
              className={styles.input}
              placeholder="Szukaj po adresie e-mail…"
              aria-label="Szukaj po adresie e-mail"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className={styles.adminSelect}
              aria-label="Sortuj użytkowników"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
            >
              <option value="tokens7d">Sortuj: tokeny (7 dni)</option>
              <option value="tokensToday">Sortuj: tokeny (dziś)</option>
              <option value="conversations">Sortuj: liczba rozmów</option>
              <option value="blocked">Sortuj: zablokowane próby</option>
              <option value="created">Sortuj: data założenia</option>
            </select>
          </div>

          <p className={styles.securityNote}>
            Widoczne konta: {filteredAndSorted.length} z {users.length}. Blokada działa od razu w
            miejscu weryfikacji limitów i blokuje kolejne logowania przez Supabase Auth.
          </p>

          {filteredAndSorted.length === 0 ? (
            <p className={styles.waiting}>Brak kont pasujących do wyszukiwania.</p>
          ) : (
            <div className={styles.securityTableWrap}>
              <table className={styles.securityTable}>
                <thead>
                  <tr>
                    <th>E-mail</th>
                    <th>Założone</th>
                    <th>Ostatnie logowanie</th>
                    <th>Rozmowy</th>
                    <th>Tokeny 7 dni</th>
                    <th>Tokeny dziś</th>
                    <th>Blokady</th>
                    <th>Stan</th>
                    <th>Akcja</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAndSorted.map((row) => (
                    <tr key={row.id}>
                      <td className={styles.securityNoWrap}>
                        <strong>{row.email}</strong>
                      </td>
                      <td className={styles.securityNoWrap}>{row.createdAtWarsaw}</td>
                      <td className={styles.securityNoWrap}>{row.lastSignInAtWarsaw}</td>
                      <td>{row.conversationCount}</td>
                      <td>{row.tokens7d.toLocaleString("pl-PL")}</td>
                      <td>{row.tokensToday.toLocaleString("pl-PL")}</td>
                      <td>{row.blockedAttempts}</td>
                      <td>
                        <span
                          className={
                            row.isBanned ? styles.adminBadgeBanned : styles.adminBadgeActive
                          }
                        >
                          {row.isBanned ? "Zablokowane" : "Aktywne"}
                        </span>
                      </td>
                      <td>
                        {row.isAdmin ? (
                          <span className={styles.securityKindBadge}>Administrator</span>
                        ) : (
                          <button
                            type="button"
                            className={row.isBanned ? styles.secondary : styles.adminBanBtn}
                            disabled={busyUserId === row.id}
                            onClick={() => void handleToggleBan(row)}
                          >
                            {busyUserId === row.id
                              ? "Zapisuję…"
                              : row.isBanned
                                ? "Odblokuj"
                                : "Zablokuj"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
