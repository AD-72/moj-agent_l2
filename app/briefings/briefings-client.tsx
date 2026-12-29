"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { BriefingListItem } from "@/lib/briefing";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

interface BriefingsClientProps {
  userDisplay?: UserDisplayInfo | null;
  initialBriefings: BriefingListItem[];
  initialError?: string | null;
}

type TriggerFilter = "all" | "cron" | "ręcznie" | "webhook" | "podsumowanie";

interface PendingCleanup {
  summaryId: string;
  sourceIds: string[];
  sourceCount: number;
}

function buildPreview(content: string): string {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== "---");
  const candidate =
    lines.find(
      (l) =>
        !/^PORANNY BRIEFING|^PODSUMOWANIE TYGODNIA|^Liczba podsumowanych|^NOWA OPINIA|^NOWE ZAPYTANIE|^ZDARZENIE WEBHOOK|^event_id:/i.test(
          l,
        ),
    ) ??
    lines[0] ??
    "Brak treści.";
  if (candidate.length <= 150) return candidate;
  return `${candidate.slice(0, 149).trimEnd()}…`;
}

function renderTextWithLinks(text: string): ReactNode[] {
  const parts = text.split(/(https?:\/\/[^\s<>"')\]]+)/gi);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.briefingLink}
        >
          {part}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function triggerBadgeClass(trigger: string): string {
  const lower = trigger.toLowerCase();
  if (lower === "cron") return styles.briefingBadgeCron;
  if (lower === "webhook") return styles.briefingBadgeWebhook;
  if (lower === "podsumowanie") return styles.briefingBadgeSummary;
  return styles.briefingBadgeManual;
}

function statusBadgeClass(status: string): string {
  const lower = status.toLowerCase();
  if (lower === "ok") return styles.briefingStatusOk;
  if (lower === "częściowy" || lower === "przetwarzanie") return styles.briefingStatusPartial;
  return styles.briefingStatusError;
}

export default function BriefingsClient({
  userDisplay = null,
  initialBriefings,
  initialError = null,
}: BriefingsClientProps) {
  const [briefings, setBriefings] = useState<BriefingListItem[]>(initialBriefings);
  const [filter, setFilter] = useState<TriggerFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(initialBriefings[0]?.id ?? null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [cleaningUp, setCleaningUp] = useState(false);
  const [pendingCleanup, setPendingCleanup] = useState<PendingCleanup | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);

  const anyBusy = deletingId !== null || summarizing || cleaningUp;

  const visibleBriefings = useMemo(() => {
    if (filter === "all") return briefings;
    return briefings.filter((item) => item.triggerType.toLowerCase() === filter);
  }, [filter, briefings]);

  async function handleGenerateWeeklySummary() {
    if (anyBusy) return;
    setSummarizing(true);
    setError(null);
    setNotice(null);
    setPendingCleanup(null);

    try {
      const res = await fetch("/api/briefings/weekly-summary", { method: "POST" });
      if (res.status === 401) {
        window.location.replace("/login?next=%2Fbriefings");
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            summary: BriefingListItem;
            sourceBriefingIds: string[];
            sourceCount: number;
          }
        | { ok?: false; error?: { message?: string } }
        | null;

      if (!res.ok || !data || !("ok" in data) || !data.ok) {
        const message =
          data && "error" in data && data.error?.message
            ? data.error.message
            : `Nie udało się utworzyć podsumowania tygodnia (HTTP ${res.status}).`;
        setError(message);
        return;
      }

      setBriefings((prev) => [data.summary, ...prev.filter((b) => b.id !== data.summary.id)]);
      setFilter("all");
      setExpandedId(data.summary.id);
      const safeSourceIds = data.sourceBriefingIds.filter((id) => id !== data.summary.id);
      setPendingCleanup({
        summaryId: data.summary.id,
        sourceIds: safeSourceIds,
        sourceCount: safeSourceIds.length,
      });
    } catch {
      setError("Brak połączenia z serwerem podczas tworzenia podsumowania tygodnia.");
    } finally {
      setSummarizing(false);
    }
  }

  async function handleCleanupSourceBriefings() {
    if (!pendingCleanup || anyBusy) return;
    const confirmed = window.confirm(
      `Czy na pewno chcesz usunąć ${pendingCleanup.sourceCount} źródłowych wpisów z ostatnich 7 dni? Samo podsumowanie tygodnia zostanie zachowane.`,
    );
    if (!confirmed) return;

    setCleaningUp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/briefings", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: pendingCleanup.sourceIds }),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fbriefings");
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        deletedCount?: number;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.ok) {
        setError(data?.error?.message ?? `Nie udało się usunąć wpisów źródłowych (HTTP ${res.status}).`);
        return;
      }

      const removedSet = new Set(pendingCleanup.sourceIds);
      setBriefings((prev) => prev.filter((item) => !removedSet.has(item.id)));
      const deletedCount = data.deletedCount ?? pendingCleanup.sourceCount;
      setPendingCleanup(null);
      setNotice(`Usunięto ${deletedCount} źródłowych briefingów. Podsumowanie tygodnia zostało zachowane.`);
    } catch {
      setError("Brak połączenia z serwerem podczas usuwania wpisów źródłowych.");
    } finally {
      setCleaningUp(false);
    }
  }

  async function handleDelete(item: BriefingListItem) {
    if (anyBusy) return;
    const confirmed = window.confirm(
      `Czy na pewno chcesz usunąć wpis z ${item.createdAtWarsaw} (${item.triggerType})?`,
    );
    if (!confirmed) return;

    setDeletingId(item.id);
    setError(null);
    try {
      const res = await fetch("/api/briefings", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Fbriefings");
        return;
      }

      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !data?.ok) {
        setError(data?.error?.message ?? `Nie udało się usunąć wpisu (HTTP ${res.status}).`);
        return;
      }

      setBriefings((prev) => prev.filter((b) => b.id !== item.id));
      setPendingCleanup((prev) => {
        if (!prev) return null;
        if (prev.summaryId === item.id) return null;
        const remaining = prev.sourceIds.filter((id) => id !== item.id);
        return remaining.length > 0
          ? { ...prev, sourceIds: remaining, sourceCount: remaining.length }
          : null;
      });
      if (expandedId === item.id) {
        setExpandedId(null);
      }
    } catch {
      setError("Brak połączenia z serwerem podczas usuwania wpisu.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppShell userDisplay={userDisplay}>
      <div className={styles.missionsWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Briefingi i zdarzenia</h1>
            <p className={styles.subtitle}>
              Ostatnie 20 wpisów utworzonych automatycznie przez harmonogram (cron), ręcznie, po
              zdarzeniu (webhook) lub jako podsumowanie tygodnia. Wpisy są wspólne dla zalogowanych
              pracowników.
            </p>
          </div>
          <button
            type="button"
            className={styles.button}
            disabled={anyBusy}
            onClick={() => void handleGenerateWeeklySummary()}
          >
            {summarizing ? "Tworzę podsumowanie…" : "Podsumuj ostatni tydzień"}
          </button>
        </header>

        {pendingCleanup && (
          <div className={styles.briefingCleanupBanner} role="status">
            <p>
              Podsumowanie tygodnia gotowe (na podstawie{" "}
              <strong>{pendingCleanup.sourceCount}</strong> wpisów z ostatnich 7 dni). Możesz teraz
              usunąć te {pendingCleanup.sourceCount} źródłowych briefingów — samo podsumowanie
              zostanie zachowane.
            </p>
            <div className={styles.briefingCleanupActions}>
              <button
                type="button"
                className={styles.button}
                disabled={anyBusy}
                onClick={() => void handleCleanupSourceBriefings()}
              >
                {cleaningUp
                  ? "Usuwanie źródeł…"
                  : `Usuń ${pendingCleanup.sourceCount} podsumowanych briefingów`}
              </button>
              <button
                type="button"
                className={styles.secondary}
                disabled={anyBusy}
                onClick={() => setPendingCleanup(null)}
              >
                Zostaw je
              </button>
            </div>
          </div>
        )}

        {notice && <p className={styles.successBanner}>{notice}</p>}

        <div className={styles.briefingFilterRow} role="tablist" aria-label="Filtr wyzwalacza">
          {(
            [
              ["all", `Wszystkie (${briefings.length})`],
              [
                "cron",
                `Cron (${briefings.filter((b) => b.triggerType.toLowerCase() === "cron").length})`,
              ],
              [
                "ręcznie",
                `Ręcznie (${briefings.filter((b) => b.triggerType.toLowerCase() === "ręcznie").length})`,
              ],
              [
                "webhook",
                `Webhook (${briefings.filter((b) => b.triggerType.toLowerCase() === "webhook").length})`,
              ],
              [
                "podsumowanie",
                `Podsumowania (${briefings.filter((b) => b.triggerType.toLowerCase() === "podsumowanie").length})`,
              ],
            ] as ReadonlyArray<[TriggerFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={filter === key ? styles.briefingFilterActive : styles.briefingFilterBtn}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {!error && visibleBriefings.length === 0 ? (
          <p className={styles.emptyCard}>
            {filter === "all"
              ? "Nie ma jeszcze żadnych briefingów ani zdarzeń. Uruchom npm run briefing:test albo npm run webhook:test."
              : "Brak wpisów dla wybranego wyzwalacza."}
          </p>
        ) : (
          <ul className={styles.briefingList}>
            {visibleBriefings.map((item) => {
              const isOpen = expandedId === item.id;
              const isDeleting = deletingId === item.id;
              return (
                <li key={item.id} className={styles.briefingCard}>
                  <div className={styles.briefingCardBar}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className={styles.briefingCardToggle}
                      onClick={() => setExpandedId(isOpen ? null : item.id)}
                    >
                      <div className={styles.briefingCardTop}>
                        <span className={styles.briefingDate}>{item.createdAtWarsaw}</span>
                        <div className={styles.briefingBadges}>
                          <span className={triggerBadgeClass(item.triggerType)}>
                            {item.triggerType}
                          </span>
                          <span className={statusBadgeClass(item.status)}>{item.status}</span>
                          {item.eventId && (
                            <span className={styles.briefingEventId}>{item.eventId}</span>
                          )}
                        </div>
                      </div>
                      <div className={styles.briefingPreviewRow}>
                        <span className={styles.briefingPreview}>{buildPreview(item.content)}</span>
                        <span className={styles.briefingExpandLabel}>
                          {isOpen ? "Zwiń ▴" : "Rozwiń ▾"}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className={styles.briefingDeleteBtn}
                      aria-label={`Usuń wpis z ${item.createdAtWarsaw}`}
                      disabled={anyBusy}
                      onClick={() => void handleDelete(item)}
                    >
                      {isDeleting ? "Usuwanie…" : "Usuń"}
                    </button>
                  </div>

                  {isOpen && (
                    <div className={styles.briefingContent}>
                      {renderTextWithLinks(item.content)}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </AppShell>
  );
}
