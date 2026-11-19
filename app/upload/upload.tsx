"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import pageStyles from "../page.module.css";
import ThemeToggle from "../theme-toggle";
import {
  FIXED_CHUNK_OVERLAP,
  FIXED_CHUNK_SIZE,
  MAX_CONTENT_LENGTH,
  fragmentsLabel,
  normalizeTitle,
  validateDocument,
} from "@/lib/knowledge-content";
import type { ImportEvent, ImportStageName, KnowledgeDocument } from "@/lib/knowledge-types";
import { formatRetrieved } from "@/lib/sources";
import styles from "./upload.module.css";

type ImportError = { etap: string; blad: string; wskazowka: string };
type ReplaceAsk = { title: string; versions: { added: string; chunks: number }[] };
type DocsState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; enabled: boolean };

// Kolejność i teksty etapów importu: aktywny etap pokazujemy w czasie teraźniejszym, ukończone z „✓”.
const STAGE_ORDER: ImportStageName[] = ["split", "embed", "save", "replace"];
const ACTIVE_TEXT: Record<ImportStageName, string> = {
  split: "Dzielę tekst…",
  embed: "Tworzę embeddingi…",
  save: "Zapisuję…",
  replace: "Zastępuję poprzednią wersję…",
};
const STAGE_LABEL: Record<ImportStageName, string> = {
  split: "Dzielenie tekstu",
  embed: "Tworzenie embeddingów",
  save: "Zapisywanie",
  replace: "Zastępowanie poprzedniej wersji",
};

function doneText(stage: ImportStageName, chunks: number | null): string {
  if (stage === "split") return chunks === null ? "Podzielono tekst" : `Podzielono tekst: ${fragmentsLabel(chunks)}`;
  if (stage === "embed") return "Utworzono embeddingi";
  if (stage === "save") return "Zapisano dokument i fragmenty";
  return "Zastąpiono poprzednią wersję";
}

export default function Upload() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  // Sposób dzielenia tekstu: akapity (domyślnie) albo stałe kawałki.
  const [splitMode, setSplitMode] = useState<"akapity" | "kawalki">("akapity");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [contentError, setContentError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [importError, setImportError] = useState<ImportError | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<ImportStageName | null>(null);
  const [splitCount, setSplitCount] = useState<number | null>(null);
  const [replaceAsk, setReplaceAsk] = useState<ReplaceAsk | null>(null);
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [docsState, setDocsState] = useState<DocsState>({ status: "loading" });
  const [confirmDelete, setConfirmDelete] = useState<string | number | null>(null);
  const [deletingId, setDeletingId] = useState<string | number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  // Blokada natychmiastowa: stan Reacta odświeża się z opóźnieniem, a podwójne kliknięcie mogłoby wysłać dokument dwa razy.
  const submitting = useRef(false);

  // Odpowiedź GET /api/knowledge -> lista dokumentów (albo komunikat o błędzie).
  const applyList = useCallback(
    async (res: Response) => {
      if (res.status === 401) {
        router.refresh(); // sesja wygasła: serwer pokaże ekran hasła
        return;
      }
      if (!res.ok) {
        setDocsState({ status: "error", message: await res.text() });
        return;
      }
      const data = (await res.json()) as { enabled: boolean; documents: KnowledgeDocument[] };
      setDocs(data.documents);
      setDocsState({ status: "ready", enabled: data.enabled });
    },
    [router],
  );

  // Odświeżenie listy po imporcie albo usunięciu.
  const loadDocuments = useCallback(async () => {
    try {
      await applyList(await fetch("/api/knowledge"));
    } catch {
      setDocsState({ status: "error", message: "Brak połączenia z serwerem. Nie udało się wczytać listy dokumentów." });
    }
  }, [applyList]);

  // Pierwsze wczytanie listy po otwarciu strony (serwer sprawdza sesję).
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/knowledge", { signal: controller.signal })
      .then(applyList)
      .catch((e) => {
        if ((e as { name?: string }).name === "AbortError") return;
        setDocsState({ status: "error", message: "Brak połączenia z serwerem. Nie udało się wczytać listy dokumentów." });
      });
    return () => controller.abort();
  }, [applyList]);

  // Import: odpowiedź to strumień linii JSON z kolejnymi etapami, a na końcu wynik, pytanie o zastąpienie albo błąd.
  async function runImport(replace: boolean) {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setSaved(null);
    setRequestError(null);
    setImportError(null);
    setReplaceAsk(null);
    setStage("split");
    setSplitCount(null);

    let current: ImportStageName = "split";
    let finished = false;
    try {
      const res = await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tytul: title, tresc: content, podzial: splitMode, ...(replace ? { zastap: true } : {}) }),
      });
      if (res.status === 401) {
        router.refresh();
        finished = true;
        return;
      }
      if (!res.ok || !res.body) {
        finished = true;
        setRequestError(res.ok ? "Brak odpowiedzi z serwera." : await res.text());
        return;
      }

      const handle = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line) as ImportEvent;
        if (event.type === "stage") {
          current = event.stage;
          setStage(event.stage);
          if (event.stage === "split" && event.fragmenty !== undefined) setSplitCount(event.fragmenty);
        } else if (event.type === "exists") {
          finished = true;
          setReplaceAsk({
            title: event.tytul,
            versions: event.wersje.map((v) => ({ added: v.dodano, chunks: v.fragmenty })),
          });
        } else if (event.type === "done") {
          finished = true;
          setSaved(
            `Zapisano dokument „${event.tytul}”: ${fragmentsLabel(event.fragmenty)}` +
              (event.zastapiono > 0 ? ". Poprzednia wersja została zastąpiona" : "") +
              (event.uzupelnione > 0 ? `. Uzupełniono też embeddingi starszych fragmentów: ${event.uzupelnione}` : "") +
              ".",
          );
          setTitle("");
          setContent("");
        } else if (event.type === "error") {
          finished = true;
          setImportError({ etap: event.etap, blad: event.blad, wskazowka: event.wskazowka });
        }
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffer + decoder.decode());
    } catch {
      // wpadnie niżej: brak zdarzenia końcowego
    } finally {
      if (!finished) {
        // Połączenie urwało się w trakcie: nie wiemy, czy serwer skończył, więc nie pokazujemy „Zapisano”.
        setImportError({
          etap: STAGE_LABEL[current],
          blad: "Połączenie z serwerem zostało przerwane, więc nie wiadomo, czy dokument został zapisany.",
          wskazowka: "Sprawdź listę dokumentów poniżej. Jeśli dokumentu nie ma, spróbuj ponownie. Jeśli jest, import udał się mimo przerwania.",
        });
      }
      setStage(null);
      setBusy(false);
      submitting.current = false;
      void loadDocuments();
    }
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || submitting.current || replaceAsk) return;
    setSaved(null);
    setRequestError(null);
    setImportError(null);

    // Pusty tytuł albo pusta treść: komunikat od razu w formularzu, bez wysyłania (serwer sprawdza to samo).
    // Podstawiamy poprawną drugą wartość, żeby dostać komunikat tylko o tym polu.
    const titleProblem = validateDocument(title, "x");
    const contentProblem = validateDocument("x", content);
    setTitleError(titleProblem);
    setContentError(contentProblem);
    if (titleProblem || contentProblem) return;

    // Dokument o tym samym tytule zastępuje poprzednią wersję, ale dopiero po potwierdzeniu.
    const wanted = normalizeTitle(title);
    const same = docs.filter((doc) => normalizeTitle(doc.title) === wanted);
    if (same.length > 0) {
      setReplaceAsk({
        title: title.trim(),
        versions: same.map((doc) => ({ added: doc.createdAt, chunks: doc.chunkCount })),
      });
      return;
    }
    void runImport(false);
  }

  async function handleDelete(doc: KnowledgeDocument) {
    if (busy || deletingId !== null) return;
    setDeletingId(doc.id);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/knowledge/${encodeURIComponent(String(doc.id))}`, { method: "DELETE" });
      if (res.status === 401) {
        router.refresh();
        return;
      }
      if (!res.ok) {
        setDeleteError(await res.text());
        return;
      }
      setConfirmDelete(null);
    } catch {
      setDeleteError("Brak połączenia z serwerem. Dokument nie został usunięty.");
    } finally {
      setDeletingId(null);
      void loadDocuments();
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

  const over = content.length > MAX_CONTENT_LENGTH;
  const reached = stage ? STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(stage) + 1) : [];

  return (
    <>
      <header className={pageStyles.header}>
        <div className={pageStyles.brand}>
          <span className={pageStyles.logo} aria-hidden />
          <div>
            <h1 className={pageStyles.title}>Baza wiedzy</h1>
            <p className={pageStyles.subtitle}>Wklej dokument (cennik, FAQ, regulamin), a agent będzie z niego korzystał.</p>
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

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        <label className={styles.field}>
          <span>Tytuł</span>
          <span className={styles.hint}>Tytuł to nazwa źródła. Dokument o tym samym tytule zastąpi poprzednią wersję (po potwierdzeniu).</span>
          <input
            className={`${pageStyles.input} ${titleError ? styles.invalid : ""}`}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setTitleError(null);
              setReplaceAsk(null);
            }}
            placeholder="np. Cennik 2026"
            autoComplete="off"
            disabled={busy}
            aria-invalid={titleError !== null}
            aria-describedby={titleError ? "title-error" : undefined}
          />
          {titleError && (
            <span id="title-error" className={styles.fieldError} role="alert">
              {titleError}
            </span>
          )}
        </label>

        <fieldset className={styles.splitMode} disabled={busy}>
          <legend>Sposób dzielenia tekstu</legend>
          <label className={styles.radio}>
            <input type="radio" name="podzial" checked={splitMode === "akapity"} onChange={() => setSplitMode("akapity")} />
            <span>Akapity</span>
          </label>
          <label className={styles.radio}>
            <input type="radio" name="podzial" checked={splitMode === "kawalki"} onChange={() => setSplitMode("kawalki")} />
            <span>
              Stałe kawałki ({FIXED_CHUNK_SIZE} znaków, zakładka {FIXED_CHUNK_OVERLAP})
            </span>
          </label>
        </fieldset>

        <label className={styles.field}>
          <span>Treść</span>
          <span className={styles.hint}>
            {splitMode === "akapity"
              ? "Akapity oddziel pustą linią: każdy akapit zapisze się jako osobny fragment (krótkich nie łączymy), a akapit dłuższy niż 800 znaków zostanie podzielony na granicy zdania."
              : `Tekst zostanie pocięty na kawałki po ${FIXED_CHUNK_SIZE} znaków; każdy kolejny zaczyna się ${FIXED_CHUNK_OVERLAP} znaków przed końcem poprzedniego (akapity i zdania nie mają znaczenia).`}{" "}
            Do {MAX_CONTENT_LENGTH.toLocaleString("pl-PL")} znaków.
          </span>
          <textarea
            className={`${pageStyles.textarea} ${styles.content} ${contentError ? styles.invalid : ""}`}
            value={content}
            onChange={(e) => {
              setContent(e.target.value);
              setContentError(null);
            }}
            disabled={busy}
            aria-invalid={contentError !== null}
            aria-describedby={contentError ? "content-error" : undefined}
          />
          <span className={`${styles.counter} ${over ? styles.counterOver : ""}`}>
            {content.length.toLocaleString("pl-PL")} / {MAX_CONTENT_LENGTH.toLocaleString("pl-PL")} znaków
          </span>
          {contentError && (
            <span id="content-error" className={styles.fieldError} role="alert">
              {contentError}
            </span>
          )}
        </label>

        {replaceAsk && (
          <div className={styles.replaceBox} role="alertdialog" aria-label="Potwierdzenie zastąpienia dokumentu">
            <p>
              <strong>Dokument „{replaceAsk.title}” już jest w bazie wiedzy</strong>
              {replaceAsk.versions.length === 1 ? (
                <>
                  {" "}
                  (dodany {formatRetrieved(replaceAsk.versions[0].added) ?? "wcześniej"}, {fragmentsLabel(replaceAsk.versions[0].chunks)}).
                </>
              ) : (
                <> ({replaceAsk.versions.length} wersje o tym tytule).</>
              )}{" "}
              Zastąpić {replaceAsk.versions.length === 1 ? "go" : "je"} nową wersją? Stare fragmenty znikną, zostaną tylko nowe.
            </p>
            <div className={styles.confirmActions}>
              <button className={pageStyles.button} type="button" onClick={() => void runImport(true)} disabled={busy}>
                Tak, zastąp
              </button>
              <button className={pageStyles.secondary} type="button" onClick={() => setReplaceAsk(null)} disabled={busy}>
                Anuluj
              </button>
            </div>
          </div>
        )}

        <div className={styles.actions}>
          <button className={pageStyles.button} type="submit" disabled={busy || replaceAsk !== null}>
            {busy ? "Importuję…" : "Dodaj do bazy wiedzy"}
          </button>
        </div>

        {busy && (
          <ol className={styles.stages} role="status" aria-label="Postęp importu">
            {reached.map((name, i) => {
              const active = i === reached.length - 1;
              return (
                <li key={name} className={active ? styles.stageActive : styles.stageDone}>
                  {active ? ACTIVE_TEXT[name] : `✓ ${doneText(name, splitCount)}`}
                </li>
              );
            })}
          </ol>
        )}
      </form>

      {saved && (
        <p className={styles.success} role="status">
          {saved}
        </p>
      )}
      {requestError && (
        <p className={pageStyles.error} role="alert">
          {requestError}
        </p>
      )}
      {importError && (
        <div className={styles.importError} role="alert">
          <strong>Import nie powiódł się na etapie: {importError.etap}.</strong>
          <p>{importError.blad}</p>
          <p>
            <b>Co możesz zrobić:</b> {importError.wskazowka}
          </p>
        </div>
      )}

      <section className={styles.docs} aria-label="Dokumenty w bazie wiedzy">
        <h2 className={styles.docsTitle}>Dokumenty w bazie wiedzy</h2>
        <p className={styles.hint}>Tytuł to nazwa źródła, a data dodania to jego wersja.</p>

        {docsState.status === "loading" && <p className={pageStyles.waiting}>Wczytuję listę…</p>}
        {docsState.status === "error" && (
          <p className={pageStyles.error} role="alert">
            {docsState.message}
          </p>
        )}
        {docsState.status === "ready" && !docsState.enabled && (
          <p className={pageStyles.waiting}>Baza wiedzy jest wyłączona (brak konfiguracji bazy), więc nie ma listy dokumentów.</p>
        )}
        {docsState.status === "ready" && docsState.enabled && docs.length === 0 && (
          <p className={pageStyles.waiting}>Baza wiedzy jest pusta. Dodaj pierwszy dokument formularzem powyżej.</p>
        )}
        {deleteError && (
          <p className={pageStyles.error} role="alert">
            {deleteError}
          </p>
        )}

        {docs.length > 0 && (
          <ul className={styles.docList}>
            {docs.map((doc) => (
              <li key={doc.id} className={styles.docItem}>
                <div className={styles.docInfo}>
                  <span className={styles.docTitle}>{doc.title}</span>
                  <span className={styles.docMeta}>
                    Dodano {formatRetrieved(doc.createdAt) ?? "brak daty"} · {fragmentsLabel(doc.chunkCount)}
                  </span>
                </div>
                {confirmDelete === doc.id ? (
                  <div className={styles.confirmActions}>
                    <span className={styles.confirmQuestion}>
                      Usunąć dokument razem z {doc.chunkCount === 1 ? "1 fragmentem" : `${doc.chunkCount} fragmentami`}?
                    </span>
                    <button
                      className={pageStyles.button}
                      type="button"
                      onClick={() => void handleDelete(doc)}
                      disabled={busy || deletingId !== null}
                    >
                      {deletingId === doc.id ? "Usuwam…" : "Tak, usuń"}
                    </button>
                    <button
                      className={pageStyles.secondary}
                      type="button"
                      onClick={() => setConfirmDelete(null)}
                      disabled={deletingId !== null}
                    >
                      Anuluj
                    </button>
                  </div>
                ) : (
                  <button
                    className={pageStyles.secondary}
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDelete(doc.id);
                    }}
                    disabled={busy || deletingId !== null}
                    aria-label={`Usuń dokument ${doc.title}`}
                  >
                    Usuń
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
