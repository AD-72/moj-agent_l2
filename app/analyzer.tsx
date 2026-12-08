"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "./page.module.css";

type Result = {
  category: "sales" | "support" | "billing" | "unknown";
  priority: "normal" | "high";
  draft: string;
  needs_review: boolean;
};

const CATEGORY_LABELS: Record<Result["category"], string> = {
  sales: "sales (oferta i cena)",
  support: "support (problem techniczny)",
  billing: "billing (płatność lub zwrot)",
  unknown: "unknown (brak rozpoznanej sprawy)",
};

export default function Analyzer() {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canSend = message.trim().length > 0 && !busy;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const text = message.trim();
    if (!text || busy) return;

    setBusy(true);
    setError(null);
    setResult(null);
    try {
      // Tryb "analyze" w jednym endpoincie /api/agent.
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "analyze", message: text }),
      });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        // odpowiedź nie jest JSON-em: obsłużone niżej
      }
      const body = data as { ok?: boolean; result?: Result; error?: { message?: string } } | null;

      if (res.status === 401) {
        router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
        return;
      }
      if (!res.ok || !body?.ok || !body.result) {
        setError(body?.error?.message ?? "Nie udało się przeprowadzić analizy. Spróbuj ponownie za chwilę.");
        return;
      }
      setResult(body.result);
    } catch {
      setError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form className={styles.analysisForm} onSubmit={handleSubmit}>
        <label htmlFor="client-message">Wiadomość klienta</label>
        <textarea
          id="client-message"
          className={styles.textarea}
          rows={5}
          maxLength={4000}
          placeholder="Wklej wiadomość klienta do analizy..."
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <button className={styles.button} type="submit" disabled={!canSend}>
          {busy ? "Analizuję…" : "Analizuj"}
        </button>
      </form>

      {busy && <p className={styles.waiting}>Chatbot analizuje wiadomość…</p>}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {result && (
        <section className={styles.result} aria-label="Wynik analizy">
          <dl>
            <dt>Kategoria</dt>
            <dd>{CATEGORY_LABELS[result.category]}</dd>
            <dt>Priorytet</dt>
            <dd>{result.priority === "high" ? "high (wysoki)" : "normal"}</dd>
            <dt>Status sprawdzenia</dt>
            <dd>
              {result.needs_review
                ? "Wymaga sprawdzenia przez pracownika (needs_review = true)"
                : "Bez uwag (needs_review = false), nadal tylko szkic"}
            </dd>
            <dt>Szkic odpowiedzi</dt>
            <dd className={styles.draft}>{result.draft}</dd>
          </dl>
          <p className={styles.note}>To tylko szkic. Aplikacja niczego nie wysyła.</p>
        </section>
      )}
    </>
  );
}
