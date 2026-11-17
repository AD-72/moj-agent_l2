"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import { messageCountLabel } from "@/lib/chat-content";
import { formatRetrieved } from "@/lib/sources";
import styles from "./history.module.css";

type Item = { id: string; title: string; createdAt: string; messageCount: number };
type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; enabled: boolean; items: Item[] };

export default function History() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [leaving, setLeaving] = useState(false);

  // Lista rozmów z bazy (serwer sprawdza sesję): najnowsze na górze.
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/conversations", { signal: controller.signal })
      .then(async (res) => {
        if (res.status === 401) {
          router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
          return;
        }
        if (!res.ok) {
          setState({ status: "error", message: await res.text() });
          return;
        }
        const data = (await res.json()) as { enabled: boolean; conversations: Item[] };
        setState({ status: "ready", enabled: data.enabled, items: data.conversations });
      })
      .catch((e) => {
        if ((e as { name?: string }).name === "AbortError") return;
        setState({ status: "error", message: "Brak połączenia z serwerem. Spróbuj ponownie." });
      });
    return () => controller.abort();
  }, [router]);

  // „Nowa rozmowa”: czat otwiera się pusty z nowym identyfikatorem; rozmowa powstaje przy pierwszej wiadomości.
  function handleNewConversation() {
    router.push(`/?c=${crypto.randomUUID()}`);
  }

  async function handleLogout() {
    setLeaving(true);
    try {
      await fetch("/api/logout", { method: "POST" });
    } finally {
      router.refresh();
    }
  }

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Historia rozmów</h1>
            <p className={pageStyles.subtitle}>Zapisane rozmowy z asystentem, najnowsze na górze.</p>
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

      <div className={styles.toolbar}>
        <button className={pageStyles.button} type="button" onClick={handleNewConversation}>
          Nowa rozmowa
        </button>
      </div>

      {state.status === "loading" && (
        <p className={pageStyles.waiting} role="status">
          Wczytuję historię…
        </p>
      )}
      {state.status === "error" && (
        <p className={pageStyles.error} role="alert">
          {state.message}
        </p>
      )}
      {state.status === "ready" && !state.enabled && (
        <p className={pageStyles.waiting}>Zapis rozmów jest wyłączony (brak konfiguracji bazy), więc nie ma historii.</p>
      )}
      {state.status === "ready" && state.enabled && state.items.length === 0 && (
        <p className={pageStyles.waiting}>Nie masz jeszcze zapisanych rozmów. Zacznij od wiadomości w czacie.</p>
      )}
      {state.status === "ready" && state.items.length > 0 && (
        <ul className={styles.list} aria-label="Zapisane rozmowy">
          {state.items.map((item) => (
            <li key={item.id}>
              {/* prefetch wyłączony: nie ładujemy z góry czatu dla każdej rozmowy z listy */}
              <Link href={`/?c=${item.id}`} prefetch={false} className={styles.item}>
                <span className={styles.itemTitle}>{item.title}</span>
                <span className={styles.itemMeta}>
                  {formatRetrieved(item.createdAt) ?? "brak daty"} · {messageCountLabel(item.messageCount)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
