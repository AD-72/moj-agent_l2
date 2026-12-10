"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  type ChunkingMode,
  type DocumentSummary,
  MAX_KNOWLEDGE_CONTENT_LENGTH,
  MAX_KNOWLEDGE_TITLE_LENGTH,
} from "@/lib/knowledge-chunking";
import styles from "../page.module.css";
import ThemeToggle from "../theme-toggle";

interface UploadClientProps {
  initialDocuments: DocumentSummary[];
  initialError: string | null;
}

type StageCode = "dzielenie" | "embeddingi" | "zapis";

const STAGE_LABELS: Record<StageCode, string> = {
  dzielenie: "Dzielę tekst…",
  embeddingi: "Tworzę embeddingi…",
  zapis: "Zapisuję…",
};

const STAGE_NAMES: Record<StageCode, string> = {
  dzielenie: "dzielenia tekstu",
  embeddingi: "tworzenia embeddingów",
  zapis: "zapisu w bazie danych",
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("pl-PL", {
    timeZone: "Europe/Warsaw",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function formatFragmentCount(count: number): string {
  if (count === 1) return "1 fragment";
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `${count} fragmenty`;
  }
  return `${count} fragmentów`;
}

export default function UploadClient({ initialDocuments, initialError }: UploadClientProps) {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentSummary[]>(initialDocuments);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [chunkingMode, setChunkingMode] = useState<ChunkingMode>("paragraphs");

  const [importing, setImporting] = useState(false);
  const [stage, setStage] = useState<StageCode | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function sendImportRequest(payload: {
    title: string;
    content: string;
    chunkingMode: ChunkingMode;
    replaceExisting: boolean;
  }) {
    setImporting(true);
    setStage("dzielenie");
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        router.refresh();
        return;
      }

      if (res.status === 409) {
        const confirmed = window.confirm(
          `Dokument „${payload.title}” już istnieje w bazie wiedzy. Czy zastąpić poprzednią wersję nowymi fragmentami?`,
        );
        if (confirmed) {
          await sendImportRequest({ ...payload, replaceExisting: true });
        }
        return;
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/x-ndjson") || !res.body) {
        const body = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setError(body?.error?.message ?? `Nie udało się dodać dokumentu (HTTP ${res.status}).`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          const event = JSON.parse(line) as
            | { type: "stage"; stage: StageCode }
            | {
                type: "done";
                result: {
                  title: string;
                  chunkCount: number;
                  replacedCount: number;
                  backfilledCount: number;
                };
                documents: DocumentSummary[];
              }
            | { type: "error"; failedStage: StageCode; message: string; hint?: string };

          if (event.type === "stage") {
            setStage(event.stage);
          } else if (event.type === "error") {
            const stageLabel = STAGE_NAMES[event.failedStage] ?? event.failedStage;
            const hintPart = event.hint ? ` Co możesz zrobić: ${event.hint}` : "";
            setError(`Niepowodzenie na etapie ${stageLabel}: ${event.message}${hintPart}`);
          } else if (event.type === "done") {
            setDocuments(event.documents);
            setTitle("");
            setContent("");
            const parts: string[] = [
              `Zapisano dokument „${event.result.title}”: ${formatFragmentCount(event.result.chunkCount)}.`,
            ];
            if (event.result.replacedCount > 0) {
              parts.push("Zastąpiono poprzednią wersję.");
            }
            if (event.result.backfilledCount > 0) {
              parts.push(
                `Uzupełniono embeddingi dla ${event.result.backfilledCount} wcześniejszych fragmentów.`,
              );
            }
            setSuccessMessage(parts.join(" "));
          }
        }
      }
    } catch {
      setError(
        "Brak połączenia z serwerem podczas importu dokumentu. Sprawdź, czy serwer działa, i spróbuj ponownie.",
      );
    } finally {
      setImporting(false);
      setStage(null);
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (importing) return;

    const cleanTitle = title.trim();
    const cleanContent = content.trim();

    setError(null);
    setSuccessMessage(null);

    if (!cleanTitle) {
      setError("Wpisz tytuł dokumentu przed wysłaniem.");
      return;
    }
    if (cleanTitle.length > MAX_KNOWLEDGE_TITLE_LENGTH) {
      setError(`Tytuł może mieć maksymalnie ${MAX_KNOWLEDGE_TITLE_LENGTH} znaków.`);
      return;
    }
    if (!cleanContent) {
      setError("Wklej treść dokumentu przed wysłaniem.");
      return;
    }
    if (cleanContent.length > MAX_KNOWLEDGE_CONTENT_LENGTH) {
      setError(
        `Treść jest za długa (${cleanContent.length}/${MAX_KNOWLEDGE_CONTENT_LENGTH} znaków).`,
      );
      return;
    }

    const exists = documents.some(
      (doc) => doc.title.trim().toLowerCase() === cleanTitle.toLowerCase(),
    );
    let replaceExisting = false;
    if (exists) {
      const confirmed = window.confirm(
        `Dokument „${cleanTitle}” jest już w bazie wiedzy. Czy zastąpić poprzednią wersję nową?`,
      );
      if (!confirmed) return;
      replaceExisting = true;
    }

    void sendImportRequest({
      title: cleanTitle,
      content: cleanContent,
      chunkingMode,
      replaceExisting,
    });
  }

  async function handleDelete(doc: DocumentSummary) {
    if (deletingId !== null || importing) return;
    const confirmed = window.confirm(
      `Czy na pewno chcesz usunąć dokument „${doc.title}” i wszystkie jego fragmenty (${doc.chunkCount})?`,
    );
    if (!confirmed) return;

    setDeletingId(doc.id);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await fetch("/api/knowledge", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: doc.id }),
      });

      if (res.status === 401) {
        router.refresh();
        return;
      }

      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: { message?: string };
      } | null;

      if (!res.ok || !body?.ok) {
        setError(body?.error?.message ?? `Nie udało się usunąć dokumentu (HTTP ${res.status}).`);
        return;
      }

      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setSuccessMessage(`Usunięto dokument „${doc.title}”.`);
    } catch {
      setError("Brak połączenia z serwerem podczas usuwania dokumentu.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className={styles.uploadWrap}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <h1 className={styles.title}>Baza wiedzy</h1>
          <p className={styles.subtitle}>
            Pracownia z Oknem na Świat · dokumenty i embeddingi (pgvector)
          </p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/" className={styles.secondary}>
            Wróć do czatu
          </Link>
          <Link href="/history" className={styles.secondary}>
            Historia
          </Link>
          <ThemeToggle />
        </div>
      </header>

      {error && <p className={styles.error}>{error}</p>}
      {successMessage && <p className={styles.successBanner}>{successMessage}</p>}
      {importing && stage && (
        <p className={styles.progressBanner} aria-live="polite">
          {STAGE_LABELS[stage]}
        </p>
      )}

      <form onSubmit={handleSubmit} className={styles.uploadCard}>
        <h2 className={styles.profileSectionTitle}>Dodaj dokument do bazy wiedzy</h2>

        <label className={styles.profileLabel}>
          <span>Tytuł (nazwa źródła)</span>
          <input
            type="text"
            className={styles.input}
            value={title}
            maxLength={MAX_KNOWLEDGE_TITLE_LENGTH}
            placeholder="np. Cennik 2026 albo FAQ"
            onChange={(e) => setTitle(e.target.value)}
            disabled={importing}
          />
        </label>

        <div className={styles.profileLabel}>
          <div className={styles.uploadLabelRow}>
            <span>Treść dokumentu</span>
            <small className={styles.uploadCounter}>
              {content.length} / {MAX_KNOWLEDGE_CONTENT_LENGTH} znaków
            </small>
          </div>
          <textarea
            className={styles.uploadTextarea}
            value={content}
            maxLength={MAX_KNOWLEDGE_CONTENT_LENGTH}
            rows={10}
            placeholder="Wklej akapity oddzielone pustą linią…"
            onChange={(e) => setContent(e.target.value)}
            disabled={importing}
          />
        </div>

        <fieldset className={styles.chunkModeGroup} disabled={importing}>
          <legend className={styles.chunkLegend}>Sposób dzielenia tekstu</legend>
          <label className={styles.chunkOption}>
            <input
              type="radio"
              name="chunkingMode"
              value="paragraphs"
              checked={chunkingMode === "paragraphs"}
              onChange={() => setChunkingMode("paragraphs")}
            />
            <span>
              <strong>Akapity</strong> (domyślnie — każdy akapit to osobny fragment, długie
              powyżej 800 znaków dzielone na granicy zdania)
            </span>
          </label>
          <label className={styles.chunkOption}>
            <input
              type="radio"
              name="chunkingMode"
              value="fixed"
              checked={chunkingMode === "fixed"}
              onChange={() => setChunkingMode("fixed")}
            />
            <span>
              <strong>Stałe kawałki</strong> (po 300 znaków z zakładką 50 znaków — do porównania)
            </span>
          </label>
        </fieldset>

        <div className={styles.uploadActions}>
          <button type="submit" className={styles.button} disabled={importing}>
            {importing ? STAGE_LABELS[stage ?? "dzielenie"] : "Dodaj do bazy wiedzy"}
          </button>
        </div>
      </form>

      <section className={styles.uploadCard} aria-label="Dokumenty w bazie wiedzy">
        <h2 className={styles.profileSectionTitle}>Dokumenty w bazie ({documents.length})</h2>
        {documents.length === 0 ? (
          <p className={styles.profileHint}>
            Baza wiedzy jest na razie pusta. Wklej pierwszy dokument powyżej (np. cennik, FAQ albo
            regulamin Pracowni z Oknem na Świat).
          </p>
        ) : (
          <ul className={styles.docList}>
            {documents.map((doc) => {
              const isDeleting = deletingId === doc.id;
              return (
                <li key={doc.id} className={styles.docCard}>
                  <div className={styles.docInfo}>
                    <span className={styles.docTitle}>{doc.title}</span>
                    <span className={styles.docMeta}>
                      wersja z {formatDate(doc.createdAt)} · {formatFragmentCount(doc.chunkCount)}
                      {doc.missingEmbeddingsCount > 0
                        ? ` · brak embeddingów: ${doc.missingEmbeddingsCount}`
                        : " · wektory gotowe"}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={styles.dangerButton}
                    onClick={() => handleDelete(doc)}
                    disabled={isDeleting || deletingId !== null || importing}
                  >
                    {isDeleting ? "Usuwanie…" : "Usuń"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
