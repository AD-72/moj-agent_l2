"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import styles from "./profile.module.css";

type ProfileData = { name: string | null; preferences: Record<string, unknown> };
type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; enabled: boolean; profile: ProfileData };

const NAME_FIELD = "__imie__";

function show(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function label(key: string): string {
  return key.replace(/_/g, " ");
}

export default function Profile() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // Profil z bazy (serwer sprawdza sesję).
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/profile", { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 401) {
          router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
          return;
        }
        if (!res.ok) {
          setState({ status: "error", message: await res.text() });
          return;
        }
        const data = (await res.json()) as { enabled: boolean; profile: ProfileData };
        setState({ status: "ready", enabled: data.enabled, profile: data.profile });
      })
      .catch((e) => {
        if ((e as { name?: string }).name === "AbortError") return;
        setState({ status: "error", message: "Brak połączenia z serwerem. Spróbuj ponownie." });
      });
    return () => controller.abort();
  }, [router]);

  // Wspólna ścieżka zmian: PATCH (poprawa albo usunięcie pozycji) lub DELETE (cały profil).
  async function send(method: "PATCH" | "DELETE", body?: unknown) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/profile", {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      if (!res.ok) {
        setProblem(await res.text());
        return;
      }
      const data = (await res.json()) as { profile: ProfileData };
      setState((prev) => (prev.status === "ready" ? { ...prev, profile: data.profile } : prev));
      setEditing(null);
      setConfirmClear(false);
    } catch {
      setProblem("Brak połączenia z serwerem. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  function startEdit(field: string, current: unknown) {
    setProblem(null);
    setConfirmClear(false);
    setEditing(field);
    setDraft(current === null || current === undefined ? "" : show(current));
  }

  function saveEdit(profile: ProfileData) {
    if (editing === null) return;
    if (editing === NAME_FIELD) {
      void send("PATCH", { imie: draft });
      return;
    }
    // Pozycja, która nie jest tekstem (np. godziny pracy), edytujemy jako JSON; tekst zostaje tekstem.
    const original = profile.preferences[editing];
    if (typeof original === "string" || original === undefined) {
      void send("PATCH", { fakty: { [editing]: draft } });
      return;
    }
    try {
      void send("PATCH", { fakty: { [editing]: JSON.parse(draft) } });
    } catch {
      setProblem("Ta pozycja ma złożoną wartość: wpisz ją jako poprawny JSON (np. {\"od\": \"09:00\"}) albo użyj Usuń.");
    }
  }

  async function handleLogout() {
    setLeaving(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      router.refresh();
    }
  }

  function renderEditor(profile: ProfileData) {
    return (
      <form
        className={styles.editor}
        onSubmit={(e) => {
          e.preventDefault();
          saveEdit(profile);
        }}
      >
        <input
          className={pageStyles.input}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={500}
          aria-label="Nowa wartość"
          autoFocus
        />
        <div className={styles.actions}>
          <button className={pageStyles.button} type="submit" disabled={busy}>
            Zapisz
          </button>
          <button className={pageStyles.secondary} type="button" onClick={() => setEditing(null)} disabled={busy}>
            Anuluj
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Profil</h1>
            <p className={pageStyles.subtitle}>To, co asystent o Tobie pamięta. Możesz to poprawić albo usunąć.</p>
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

      {state.status === "loading" && (
        <p className={pageStyles.waiting} role="status">
          Wczytuję profil…
        </p>
      )}
      {state.status === "error" && (
        <p className={pageStyles.error} role="alert">
          {state.message}
        </p>
      )}
      {state.status === "ready" && !state.enabled && (
        <p className={pageStyles.waiting}>Zapis profilu jest wyłączony (brak konfiguracji bazy), więc nie ma czego pokazać.</p>
      )}

      {state.status === "ready" && state.enabled && (
        <>
          {problem && (
            <p className={pageStyles.error} role="alert">
              {problem}
            </p>
          )}

          <ul className={styles.list} aria-label="Zapamiętane informacje">
            <li className={styles.item}>
              <span className={styles.itemLabel}>Imię</span>
              {editing === NAME_FIELD ? (
                renderEditor(state.profile)
              ) : (
                <>
                  <span className={state.profile.name ? styles.itemValue : styles.itemEmpty}>
                    {state.profile.name ?? "nie podano"}
                  </span>
                  <div className={styles.actions}>
                    <button
                      className={pageStyles.secondary}
                      type="button"
                      onClick={() => startEdit(NAME_FIELD, state.profile.name)}
                      disabled={busy}
                    >
                      Popraw
                    </button>
                    {state.profile.name && (
                      <button
                        className={pageStyles.secondary}
                        type="button"
                        onClick={() => void send("PATCH", { imie: null })}
                        disabled={busy}
                      >
                        Usuń
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>

            {Object.entries(state.profile.preferences).map(([key, value]) => (
              <li key={key} className={styles.item}>
                <span className={styles.itemLabel}>{label(key)}</span>
                {editing === key ? (
                  renderEditor(state.profile)
                ) : (
                  <>
                    <span className={styles.itemValue}>{show(value)}</span>
                    <div className={styles.actions}>
                      <button
                        className={pageStyles.secondary}
                        type="button"
                        onClick={() => startEdit(key, value)}
                        disabled={busy}
                      >
                        Popraw
                      </button>
                      <button
                        className={pageStyles.secondary}
                        type="button"
                        onClick={() => void send("PATCH", { fakty: { [key]: null } })}
                        disabled={busy}
                      >
                        Usuń
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>

          {!state.profile.name && Object.keys(state.profile.preferences).length === 0 && (
            <p className={pageStyles.waiting}>
              Profil jest pusty. Powiedz asystentowi w czacie, jak masz na imię albo co lubisz, a zapamięta to tutaj.
            </p>
          )}

          <div className={styles.clearBar}>
            {confirmClear ? (
              <>
                <span className={styles.clearQuestion}>Na pewno usunąć całe imię i wszystkie preferencje?</span>
                <button className={pageStyles.button} type="button" onClick={() => void send("DELETE")} disabled={busy}>
                  Tak, wyczyść
                </button>
                <button className={pageStyles.secondary} type="button" onClick={() => setConfirmClear(false)} disabled={busy}>
                  Anuluj
                </button>
              </>
            ) : (
              <button
                className={pageStyles.secondary}
                type="button"
                onClick={() => {
                  setProblem(null);
                  setEditing(null);
                  setConfirmClear(true);
                }}
                disabled={busy || (!state.profile.name && Object.keys(state.profile.preferences).length === 0)}
              >
                Wyczyść cały profil
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
