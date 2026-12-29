"use client";

import { Fragment, useMemo, useState } from "react";
import {
  MAX_TRIAGE_EMAILS,
  MAX_TRIAGE_INPUT_LENGTH,
  PRACOWNIA_SAMPLE_EMAILS,
  sortTriageCards,
  splitEmails,
  WORKSHOP_SAMPLE_EMAILS,
  type TriageCard,
  type TriageMode,
  type TriageResponse,
  type TriageSummary,
} from "@/lib/email-triage";
import type { UserDisplayInfo } from "@/lib/user-display";
import AppShell from "../app-shell";
import styles from "../page.module.css";

interface TriageClientProps {
  userDisplay?: UserDisplayInfo | null;
}

function renderDraftWithPlaceholders(draft: string) {
  const parts = draft.split(/(\[DO UZUPEŁNIENIA:[^\]]*\])/g);
  return parts.map((part, idx) =>
    part.startsWith("[DO UZUPEŁNIENIA:") && part.endsWith("]") ? (
      <mark key={idx} className={styles.triagePlaceholder}>
        {part}
      </mark>
    ) : (
      <Fragment key={idx}>{part}</Fragment>
    ),
  );
}

function priorityBadgeClass(priority: "wysoki" | "średni" | "niski"): string {
  if (priority === "wysoki") return styles.priorityHigh;
  if (priority === "średni") return styles.priorityMedium;
  return styles.priorityLow;
}

export default function TriageClient({ userDisplay = null }: TriageClientProps) {
  const [mode, setMode] = useState<TriageMode>("general");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<TriageCard[] | null>(null);
  const [summary, setSummary] = useState<TriageSummary | null>(null);
  const [sortBy, setSortBy] = useState<"priority" | "input">("priority");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const detectedCount = useMemo(() => splitEmails(rawText).length, [rawText]);
  const displayedItems = useMemo(
    () => (items ? sortTriageCards(items, sortBy) : null),
    [items, sortBy],
  );

  async function handleCopyDraft(cardIndex: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(cardIndex);
      setTimeout(() => {
        setCopiedIndex((prev) => (prev === cardIndex ? null : prev));
      }, 2000);
    } catch {
      setError("Nie udało się skopiować tekstu do schowka. Zaznacz szkic ręcznie.");
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;

    setError(null);
    if (detectedCount === 0) {
      setError("Wklej przynajmniej jedną wiadomość e-mail przed sortowaniem.");
      return;
    }
    if (detectedCount > MAX_TRIAGE_EMAILS) {
      setError(
        `Wykryto ${detectedCount} wiadomości. Możesz posortować najwyżej ${MAX_TRIAGE_EMAILS} maili naraz.`,
      );
      return;
    }

    setBusy(true);
    setCopiedIndex(null);

    try {
      const res = await fetch("/api/email-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: rawText, mode }),
      });

      if (res.status === 401) {
        window.location.replace("/login?next=%2Femail-triage");
        return;
      }

      const body = (await res.json().catch(() => null)) as
        | TriageResponse
        | { ok?: false; error?: { message?: string } }
        | null;

      if (!res.ok || !body || !("ok" in body) || !body.ok) {
        const message =
          body && "error" in body && body.error?.message
            ? body.error.message
            : "Nie udało się posortować wiadomości. Spróbuj ponownie za chwilę.";
        setError(message);
        return;
      }

      setItems(body.items);
      setSummary(body.summary);
    } catch {
      setError("Brak połączenia z serwerem. Sprawdź, czy serwer działa, i spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell userDisplay={userDisplay}>
      <div className={styles.triageWrap}>
        <header className={styles.pageHeader}>
          <div className={styles.brand}>
            <h1 className={styles.title}>Triage wiadomości</h1>
            <p className={styles.subtitle}>
              Kategorie, priorytety i szkice odpowiedzi do sprawdzenia przez człowieka. Aplikacja
              niczego nie wysyła.
            </p>
          </div>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Tryb klasyfikacji maili">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "general"}
            className={mode === "general" ? styles.tabActive : styles.tab}
            disabled={busy}
            onClick={() => setMode("general")}
          >
            Ogólny (5 kategorii)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "pracownia"}
            className={mode === "pracownia" ? styles.tabActive : styles.tab}
            disabled={busy}
            onClick={() => setMode("pracownia")}
          >
            Pracownia z Oknem na Świat
          </button>
        </div>

        <form className={styles.analysisForm} onSubmit={handleSubmit}>
          <div className={styles.triageLabelRow}>
            <label htmlFor="triage-input">
              Wklej maile oddzielone linią z samymi trzema myślnikami (<code>---</code>)
            </label>
            <span
              className={
                detectedCount > MAX_TRIAGE_EMAILS ? styles.triageCountError : styles.triageCount
              }
            >
              Wykryto: {detectedCount} / {MAX_TRIAGE_EMAILS}
            </span>
          </div>

          <div className={styles.formActions}>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => {
                setRawText(mode === "pracownia" ? PRACOWNIA_SAMPLE_EMAILS : WORKSHOP_SAMPLE_EMAILS);
                setError(null);
              }}
            >
              {mode === "pracownia" ? "Wklej 5 maili Pracowni" : "Wklej 5 maili z warsztatu"}
            </button>
            <button
              type="button"
              className={styles.secondary}
              disabled={busy || rawText.length === 0}
              onClick={() => {
                setRawText("");
                setItems(null);
                setSummary(null);
                setError(null);
                setCopiedIndex(null);
              }}
            >
              Wyczyść
            </button>
          </div>

          <textarea
            id="triage-input"
            className={styles.textarea}
            rows={12}
            maxLength={MAX_TRIAGE_INPUT_LENGTH}
            placeholder={"Od: ...\nTemat: ...\nTreść maila...\n---\nOd: ...\nTemat: ..."}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            disabled={busy}
          />

          <p className={styles.fieldHint}>
            Nie wklejaj prawdziwych danych osobowych klientów. Przykłady są wymyślone; szkice
            wymagają weryfikacji człowieka.
          </p>

          <button
            className={styles.button}
            type="submit"
            disabled={busy || detectedCount === 0 || detectedCount > MAX_TRIAGE_EMAILS}
          >
            {busy ? "Agent sortuje…" : "Posortuj"}
          </button>
        </form>

        {busy && <p className={styles.waiting}>Agent sortuje wiadomości i przeszukuje bazę wiedzy…</p>}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {!summary && !busy && !error && (
          <div className={styles.historyEmpty}>
            <p>
              Wklej kilka wiadomości oddzielonych linią z trzema myślnikami (<code>---</code>)
              albo użyj przykładowych maili, a potem kliknij „Posortuj”.
            </p>
          </div>
        )}

        {summary && displayedItems && (
          <section className={styles.triageResults} aria-label="Wyniki triage">
            <div className={styles.triageSummaryBar}>
              <div className={styles.triageSummaryCounts}>
                <span className={styles.priorityHigh}>Wysoki: {summary.wysoki}</span>
                <span className={styles.priorityMedium}>Średni: {summary.sredni}</span>
                <span className={styles.priorityLow}>Niski: {summary.niski}</span>
                {summary.bledy > 0 && (
                  <span className={styles.triageErrorBadge}>Błędy: {summary.bledy}</span>
                )}
              </div>
              <div className={styles.tabs} role="group" aria-label="Sortowanie kart">
                <button
                  type="button"
                  className={sortBy === "priority" ? styles.tabActive : styles.tab}
                  onClick={() => setSortBy("priority")}
                >
                  Od najpilniejszego
                </button>
                <button
                  type="button"
                  className={sortBy === "input" ? styles.tabActive : styles.tab}
                  onClick={() => setSortBy("input")}
                >
                  Kolejność maili
                </button>
              </div>
            </div>

            <div className={styles.triageCards}>
              {displayedItems.map((card) => {
                if (!card.ok) {
                  return (
                    <article
                      key={`err-${card.originalIndex}`}
                      className={`${styles.triageCard} ${styles.triageCardError}`}
                    >
                      <div className={styles.triageCardHeader}>
                        <div>
                          <p className={styles.triageCardMeta}>Mail #{card.originalIndex + 1}</p>
                          <h2 className={styles.triageCardTitle}>{card.preview}</h2>
                        </div>
                        <span className={styles.triageErrorBadge}>Błąd analizy</span>
                      </div>
                      <p className={styles.error}>{card.error}</p>
                    </article>
                  );
                }

                const { data } = card;
                const isCopied = copiedIndex === card.originalIndex;

                return (
                  <article key={`ok-${card.originalIndex}`} className={styles.triageCard}>
                    <div className={styles.triageCardHeader}>
                      <div className={styles.triageCardHeading}>
                        <p className={styles.triageCardMeta}>
                          Mail #{card.originalIndex + 1} · {data.nadawca}
                        </p>
                        <h2 className={styles.triageCardTitle}>{data.temat}</h2>
                      </div>
                      <div className={styles.triageBadges}>
                        <span className={styles.triageCategoryBadge}>{data.kategoria}</span>
                        <span className={priorityBadgeClass(data.priorytet)}>
                          priorytet: {data.priorytet}
                        </span>
                      </div>
                    </div>

                    <p className={styles.triageReason}>
                      <strong>Uzasadnienie priorytetu:</strong> {data.uzasadnieniePriorytetu}
                    </p>

                    <div className={styles.triageDraftBox}>
                      <span className={styles.triageDraftLabel}>Szkic odpowiedzi (do sprawdzenia)</span>
                      <p className={styles.triageDraft}>
                        {renderDraftWithPlaceholders(data.szkicOdpowiedzi)}
                      </p>
                    </div>

                    {data.uzyteZrodla.length > 0 && (
                      <div className={styles.triageSources}>
                        {data.uzyteZrodla.map((src) => (
                          <p key={src} className={styles.triageSourceLine}>
                            📎 Źródło: {src}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className={styles.triageCardFooter}>
                      <button
                        type="button"
                        className={styles.secondary}
                        onClick={() => void handleCopyDraft(card.originalIndex, data.szkicOdpowiedzi)}
                      >
                        {isCopied ? "Skopiowano ✓" : "Kopiuj szkic"}
                      </button>
                      <span className={styles.fieldHint}>Tylko szkic — niczego nie wysyła</span>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
