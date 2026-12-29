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

type TriggerFilter = "all" | "cron" | "ręcznie" | "webhook";

function buildPreview(content: string): string {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l !== "---");
  const candidate =
    lines.find((l) => !/^PORANNY BRIEFING|^NOWA OPINIA|^NOWE ZAPYTANIE|^ZDARZENIE WEBHOOK|^event_id:/i.test(l)) ??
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
  const [filter, setFilter] = useState<TriggerFilter>("all");
  const [expandedId, setExpandedId] = useState<string | null>(initialBriefings[0]?.id ?? null);

  const visibleBriefings = useMemo(() => {
    if (filter === "all") return initialBriefings;
    return initialBriefings.filter((item) => item.triggerType.toLowerCase() === filter);
  }, [filter, initialBriefings]);

  return (
    <AppShell userDisplay={userDisplay}>
      <div className={styles.missionsWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Briefingi i zdarzenia</h1>
            <p className={styles.subtitle}>
              Ostatnie 20 wpisów utworzonych automatycznie przez harmonogram (cron), ręcznie albo po
              zdarzeniu (webhook). Wpisy są wspólne dla zalogowanych pracowników.
            </p>
          </div>
        </header>

        <div className={styles.briefingFilterRow} role="tablist" aria-label="Filtr wyzwalacza">
          {(
            [
              ["all", `Wszystkie (${initialBriefings.length})`],
              [
                "cron",
                `Cron (${initialBriefings.filter((b) => b.triggerType.toLowerCase() === "cron").length})`,
              ],
              [
                "ręcznie",
                `Ręcznie (${initialBriefings.filter((b) => b.triggerType.toLowerCase() === "ręcznie").length})`,
              ],
              [
                "webhook",
                `Webhook (${initialBriefings.filter((b) => b.triggerType.toLowerCase() === "webhook").length})`,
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

        {initialError && (
          <p className={styles.error} role="alert">
            {initialError}
          </p>
        )}

        {!initialError && visibleBriefings.length === 0 ? (
          <p className={styles.emptyCard}>
            {filter === "all"
              ? "Nie ma jeszcze żadnych briefingów ani zdarzeń. Uruchom npm run briefing:test albo npm run webhook:test."
              : "Brak wpisów dla wybranego wyzwalacza."}
          </p>
        ) : (
          <ul className={styles.briefingList}>
            {visibleBriefings.map((item) => {
              const isOpen = expandedId === item.id;
              return (
                <li key={item.id} className={styles.briefingCard}>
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
