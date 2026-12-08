"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import type { AccountInfo } from "@/lib/account-types";
import { MAX_EMAILS, previewOf, sortItems, splitEmails, summarize, type TriageItem } from "@/lib/email-triage-shared";
import AccountBar from "../account";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import styles from "./email-triage.module.css";

// Znacznik [DO UZUPEŁNIENIA: …] w szkicu pokazujemy wyraźnie, żeby nikt nie wysłał szkicu z niewypełnionym miejscem.
function DraftText({ text }: { text: string }) {
  return (
    <p className={styles.draft}>
      {text.split(/(\[DO UZUPEŁNIENIA:[^\]]*\])/u).map((part, i) =>
        part.startsWith("[DO UZUPEŁNIENIA:") ? (
          <mark key={i} className={styles.placeholder}>
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </p>
  );
}

export default function EmailTriage({ account }: { account: AccountInfo }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<TriageItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  // Numery maili, które właśnie są ponawiane (przycisk „Spróbuj ponownie” przy karcie z błędem).
  const [retrying, setRetrying] = useState<Set<number>>(new Set());
  // Maile z ostatniego wysłania. Ponowienie używa ich, a nie bieżącej zawartości pola (którą można już zmienić).
  const sentMails = useRef<string[]>([]);
  // Podsumowanie liczymy z kart, więc po ponowieniu jednego maila od razu się aktualizuje (te same reguły co na serwerze).
  const summary = useMemo(() => (items ? summarize(items) : null), [items]);

  const count = splitEmails(text).length;
  const tooMany = count > MAX_EMAILS;
  const canSend = count > 0 && !tooMany && !busy && retrying.size === 0;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSend) return;
    setBusy(true);
    setError(null);
    setItems(null);
    sentMails.current = splitEmails(text);
    try {
      const res = await fetch("/api/email-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tekst: text }),
      });
      if (res.status === 401) {
        window.location.assign("/login?next=%2Femail-triage"); // sesja wygasła
        return;
      }
      if (!res.ok) {
        setError((await res.text()) || "Nie udało się posortować maili. Spróbuj ponownie za chwilę.");
        return;
      }
      const data = (await res.json()) as { ok?: boolean; items?: TriageItem[] };
      if (!data.ok || !Array.isArray(data.items)) {
        setError("Serwer zwrócił nieoczekiwaną odpowiedź. Spróbuj ponownie.");
        return;
      }
      setItems(data.items);
    } catch {
      setError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  // Ponowienie jednego maila z karty z błędem: wysyłamy tylko ten mail (osobne zapytanie), a wynik wstawiamy w miejsce karty
  // z błędem. Pozostałe karty zostają bez zmian, a kolejność i podsumowanie liczymy od nowa.
  async function retryMail(index: number) {
    const mail = sentMails.current[index - 1];
    if (!mail || retrying.has(index)) return;
    setRetrying((current) => new Set(current).add(index));
    const failure = (message: string): TriageItem => ({
      index,
      preview: previewOf(mail),
      ok: false,
      error: { code: "provider_error", message },
    });
    let replacement: TriageItem | null = null;
    try {
      const res = await fetch("/api/email-triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tekst: mail }),
      });
      if (res.status === 401) {
        window.location.assign("/login?next=%2Femail-triage"); // sesja wygasła
        return;
      }
      if (!res.ok) {
        replacement = failure((await res.text()) || "Nie udało się ponowić. Spróbuj ponownie za chwilę.");
      } else {
        const data = (await res.json()) as { ok?: boolean; items?: TriageItem[] };
        const first = data.ok ? data.items?.[0] : undefined;
        // Serwer numeruje od 1 (to jedyny mail w zapytaniu), a my przywracamy numer z wklejonego tekstu.
        replacement = first ? { ...first, index } : failure("Serwer zwrócił nieoczekiwaną odpowiedź. Spróbuj ponownie.");
      }
    } catch {
      replacement = failure("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
    } finally {
      const result = replacement;
      if (result) setItems((current) => (current ? sortItems(current.map((item) => (item.index === index ? result : item))) : current));
      setRetrying((current) => {
        const next = new Set(current);
        next.delete(index);
        return next;
      });
    }
  }

  // Kopiowanie szkicu do schowka. Bez dostępu do schowka (np. strona bez https) zaznaczamy tekst w ukrytym polu.
  async function copyDraft(index: number, draft: string) {
    try {
      await navigator.clipboard.writeText(draft);
    } catch {
      const area = document.createElement("textarea");
      area.value = draft;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
      } finally {
        document.body.removeChild(area);
      }
    }
    setCopied(index);
    window.setTimeout(() => setCopied((current) => (current === index ? null : current)), 2000);
  }

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Triage maili</h1>
            <p className={pageStyles.subtitle}>
              Wklej kilka maili, a agent je posortuje i przygotuje szkice odpowiedzi. Niczego nie wysyła.
            </p>
          </div>
        </div>
        <div className={pageStyles.headerActions}>
          <Link href="/" className={pageStyles.headerLink}>
            ← Wróć do czatu
          </Link>
          <ThemeToggle />
          <AccountBar account={account} />
        </div>
      </header>

      <form className={styles.form} onSubmit={handleSubmit}>
        <label htmlFor="triage-text">Maile do posortowania</label>
        <span className={styles.hint}>
          Oddziel maile linią, w której są tylko trzy myślniki (---). Najwyżej {MAX_EMAILS} maili naraz.
        </span>
        <textarea
          id="triage-text"
          className={`${pageStyles.textarea} ${styles.bigText}`}
          rows={14}
          placeholder={"Od: Jan Kowalski <jan@example.com>\nTemat: Pytanie o cenę\nDzień dobry, ...\n---\nOd: ..."}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
        />
        <div className={styles.formRow}>
          <button className={pageStyles.button} type="submit" disabled={!canSend}>
            Posortuj
          </button>
          <span className={styles.counter} role="status">
            {busy
              ? "Agent sortuje…"
              : count === 0
                ? "Nie wykryto jeszcze żadnego maila."
                : tooMany
                  ? `Wykryto ${count} maili, a można najwyżej ${MAX_EMAILS}.`
                  : `Wykryto maili: ${count}.`}
          </span>
        </div>
      </form>

      {busy && (
        <p className={pageStyles.waiting} role="status">
          Agent sortuje…
        </p>
      )}

      {error && (
        <p className={pageStyles.error} role="alert">
          {error}
        </p>
      )}

      {items && summary && (
        <p className={styles.summary} role="status">
          Podsumowanie: wysoki priorytet: <strong>{summary.wysoki}</strong>, średni: <strong>{summary.sredni}</strong>, niski:{" "}
          <strong>{summary.niski}</strong>
          {summary.bledy > 0 && (
            <>
              . Nie udało się przetworzyć: <strong>{summary.bledy}</strong>
            </>
          )}
          .
        </p>
      )}

      {items && (
        <section className={styles.cards} aria-label="Wyniki sortowania">
          {items.map((item) =>
            item.ok ? (
              <article key={item.index} className={styles.card} aria-label={`Mail ${item.index}`}>
                <div className={styles.cardHead}>
                  <span className={styles.number}>Mail {item.index}</span>
                  <h2 className={styles.subject}>{item.result.temat}</h2>
                  <p className={styles.sender}>{item.result.nadawca}</p>
                </div>
                <div className={styles.badges}>
                  <span className={styles.badge}>Kategoria: {item.result.kategoria}</span>
                  <span className={styles.badge} data-priority={item.result.priorytet}>
                    Priorytet: {item.result.priorytet}
                  </span>
                </div>
                <p className={styles.reason}>{item.result.uzasadnienie}</p>
                <div className={styles.draftBox}>
                  <p className={styles.draftLabel}>Szkic odpowiedzi</p>
                  <DraftText text={item.result.szkic} />
                  {item.result.zrodla.map((title) => (
                    <p key={title} className={styles.source}>
                      📎 Źródło: {title}
                    </p>
                  ))}
                  {item.note && <p className={styles.sourceNote}>{item.note}</p>}
                  <button
                    className={pageStyles.secondary}
                    type="button"
                    onClick={() => void copyDraft(item.index, item.result.szkic)}
                  >
                    {copied === item.index ? "Skopiowano" : "Kopiuj szkic"}
                  </button>
                </div>
              </article>
            ) : (
              <article key={item.index} className={`${styles.card} ${styles.cardError}`} aria-label={`Mail ${item.index}`}>
                <div className={styles.cardHead}>
                  <span className={styles.number}>Mail {item.index}</span>
                  {item.preview && <p className={styles.sender}>{item.preview}</p>}
                </div>
                <p className={pageStyles.error} role="alert">
                  {item.error.message}
                </p>
                <div>
                  <button
                    className={pageStyles.secondary}
                    type="button"
                    disabled={retrying.has(item.index)}
                    onClick={() => void retryMail(item.index)}
                  >
                    {retrying.has(item.index) ? "Agent sortuje…" : "Spróbuj ponownie"}
                  </button>
                </div>
              </article>
            ),
          )}
          <p className={styles.note}>To tylko szkice. Aplikacja niczego nie wysyła.</p>
        </section>
      )}
    </>
  );
}
