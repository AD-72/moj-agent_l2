"use client";

import Link from "next/link";
import { useState } from "react";
import type { ConversationSummary } from "@/lib/conversations";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

interface HistoryClientProps {
  userEmail?: string | null;
  userDisplay?: UserDisplayInfo | null;
  initialConversations: ConversationSummary[];
  initialError: string | null;
}

function formatConversationDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatMessageCount(count: number): string {
  if (count === 1) return "1 wiadomość";
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} wiadomości`;
  }
  return `${count} wiadomości`;
}

export default function HistoryClient({
  userEmail = null,
  userDisplay = null,
  initialConversations,
  initialError,
}: HistoryClientProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>(initialConversations);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  async function handleDelete(item: ConversationSummary) {
    if (deletingId !== null) return;
    const confirmed = window.confirm(
      `Czy na pewno chcesz usunąć rozmowę „${item.title}” razem ze wszystkimi jej wiadomościami?`,
    );
    if (!confirmed) return;

    setDeletingId(item.id);
    setError(null);
    try {
      const res = await fetch("/api/conversations", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fhistory");
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.ok) {
        setError(data?.error?.message ?? "Nie udało się usunąć rozmowy. Spróbuj ponownie za chwilę.");
        return;
      }

      setConversations((prev) => prev.filter((c) => c.id !== item.id));
    } catch {
      setError("Brak połączenia z serwerem podczas usuwania rozmowy.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppShell userEmail={userEmail} userDisplay={userDisplay}>
      <div className={styles.historyWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Historia rozmów</h1>
            <p className={styles.subtitle}>Pracownia z Oknem na Świat · zapisane rozmowy</p>
          </div>
          <Link href="/?c=new" className={styles.button}>
            + Nowa rozmowa
          </Link>
        </header>

      {error && <p className={styles.error}>{error}</p>}

      {conversations.length === 0 ? (
        <div className={styles.historyEmpty}>
          <p>
            Zeszyt Pracowni z Oknem na Świat czeka na pierwsze zapiski! Zapytaj o wycenę
            korepetycji, przygotowanie do matury lub olimpiady albo termin ferii i otwórz
            pierwszą rozmowę.
          </p>
          <Link href="/?c=new" className={styles.button}>
            Rozpocznij pierwszą rozmowę
          </Link>
        </div>
      ) : (
        <ul className={styles.historyList} aria-label="Lista zapisanych rozmów">
          {conversations.map((item) => {
            const isDeleting = deletingId === item.id;
            return (
              <li key={item.id} className={styles.historyCard}>
                <Link href={`/?c=${item.id}`} className={styles.historyLink}>
                  <span className={styles.historyTitle}>{item.title}</span>
                  <span className={styles.historyMeta}>
                    {formatConversationDate(item.createdAt)} ·{" "}
                    {formatMessageCount(item.messageCount)}
                  </span>
                </Link>
                <div className={styles.historyActions}>
                  <Link href={`/?c=${item.id}`} className={styles.secondary}>
                    Otwórz
                  </Link>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    onClick={() => handleDelete(item)}
                    disabled={isDeleting || deletingId !== null}
                  >
                    {isDeleting ? "Usuwanie…" : "Usuń"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </AppShell>
  );
}
