import "server-only";
import { EmbeddingError, embedTexts, embeddingConfigProblem, toVectorLiteral } from "@/lib/embeddings";
import {
  MAX_CHUNKS,
  MAX_CONTENT_LENGTH,
  normalizeTitle,
  splitDocument,
  validateDocument,
  type SplitMode,
} from "@/lib/knowledge-content";
import { getSupabase } from "@/lib/supabase";

// Baza wiedzy w Supabase (tylko serwer): tabele documents (id, created_at, title, content) i
// chunks (id, created_at, document_id, chunk_index, content, embedding).
//
// Tytuł dokumentu jest nazwą źródła, a data dodania jego wersją. Dodanie dokumentu o tym samym tytule ZASTĘPUJE
// poprzednią wersję (po potwierdzeniu): stare fragmenty znikają, zostają tylko nowe.
//
// Import dokumentu:
// 1. dzieli treść na fragmenty (lib/knowledge-content.ts),
// 2. sprawdza, czy dokument o tym tytule już jest (bez potwierdzenia nic nie zmienia),
// 3. liczy embeddingi wszystkich nowych fragmentów JEDNYM wywołaniem embedMany oraz embeddingi starszych fragmentów,
//    które mają pustą kolumnę embedding (uzupełnienie),
// 4. zapisuje nowy dokument i fragmenty (z embeddingami), uzupełnia starsze fragmenty,
// 5. dopiero na końcu usuwa poprzednią wersję. Poprzednia wersja znika więc dopiero, gdy nowa jest w pełni zapisana.
// Jeśli cokolwiek się nie uda, niedokończony dokument jest usuwany, poprzednia wersja zostaje, a użytkownik dostaje
// komunikat z etapem, na którym import się zatrzymał, i podpowiedzią, co zrobić (bez komunikatu „Zapisano”).

const BATCH_SIZE = 200;
// Starsze fragmenty bez embeddingu liczymy porcjami po tyle tekstów (jedno wywołanie embedMany na porcję).
const BACKFILL_BATCH = 100;
// Tyle starszych fragmentów bez embeddingu uzupełniamy przy jednym imporcie; więcej to sygnał, że coś jest nie tak.
const MAX_BACKFILL = 2000;
const UPDATE_PARALLEL = 10;
const MAX_LISTED_DOCUMENTS = 200;

// Etapy importu pokazywane użytkownikowi na żywo.
export type ImportStage = "split" | "embed" | "save" | "replace";
export type StageInfo = { stage: ImportStage; chunks?: number };

export type ExistingVersion = { createdAt: string; chunkCount: number };

// Błąd importu: etap, na którym się zatrzymał, co się stało i co można zrobić.
export type ImportFailure = {
  ok: false;
  exists?: false;
  status: 400 | 502 | 503;
  stage: string;
  error: string;
  hint: string;
};

export type AddDocumentResult =
  | { ok: true; title: string; chunks: number; backfilled: number; replaced: number }
  // Dokument o tym tytule już jest: bez potwierdzenia nic nie zapisano.
  | { ok: false; exists: true; title: string; existing: ExistingVersion[] }
  | ImportFailure;

export type DocumentSummary = { id: string | number; title: string; createdAt: string; chunkCount: number };

type Db = NonNullable<ReturnType<typeof getSupabase>>;
type Id = string | number;
type Pending = { id: Id; content: string; document_id: Id };
type SameTitle = { id: Id; createdAt: string; chunkCount: number };

const STAGE = {
  prepare: "Przygotowanie",
  split: "Dzielenie tekstu",
  embed: "Tworzenie embeddingów",
  document: "Zapisywanie dokumentu",
  chunks: "Zapisywanie fragmentów",
  backfill: "Uzupełnianie starszych fragmentów",
  replace: "Zastępowanie poprzedniej wersji",
} as const;

const RETRY_HINT = "Spróbuj ponownie za chwilę. Jeśli się powtarza, sprawdź połączenie z Supabase i logi serwera.";

function fail(status: ImportFailure["status"], stage: string, error: string, hint: string): ImportFailure {
  return { ok: false, status, stage, error, hint };
}

// Wycofanie dokumentu: najpierw jego fragmenty, potem sam dokument.
async function removeDocument(db: Db, documentId: Id): Promise<boolean> {
  const chunks = await db.from("chunks").delete().eq("document_id", documentId);
  const document = await db.from("documents").delete().eq("id", documentId);
  return !chunks.error && !document.error;
}

type DocumentRow = { id: Id; title: string | null; created_at: string; chunks?: { count: number }[] };

async function loadDocumentRows(db: Db): Promise<DocumentRow[]> {
  // chunks(count) = liczba fragmentów dokumentu (osadzenie przez klucz obcy chunks.document_id).
  const rows = await db
    .from("documents")
    .select("id, title, created_at, chunks(count)")
    .order("created_at", { ascending: false })
    .limit(MAX_LISTED_DOCUMENTS);
  if (rows.error) throw rows.error;
  return (rows.data ?? []) as DocumentRow[];
}

// Dokumenty o tym samym tytule (nazwie źródła), najnowszy pierwszy.
async function findSameTitle(db: Db, title: string): Promise<SameTitle[]> {
  const wanted = normalizeTitle(title);
  return (await loadDocumentRows(db))
    .filter((row) => normalizeTitle(row.title ?? "") === wanted)
    .map((row) => ({ id: row.id, createdAt: String(row.created_at), chunkCount: row.chunks?.[0]?.count ?? 0 }));
}

// Lista dokumentów w bazie wiedzy (najnowsze na górze): tytuł = nazwa źródła, data dodania = wersja.
export async function listDocuments(): Promise<DocumentSummary[]> {
  const db = getSupabase();
  if (!db) return [];
  return (await loadDocumentRows(db)).map((row) => ({
    id: row.id,
    title: row.title?.trim() || "Dokument bez tytułu",
    createdAt: String(row.created_at),
    chunkCount: row.chunks?.[0]?.count ?? 0,
  }));
}

export type DeleteResult = { ok: true } | { ok: false; status: 404 | 502 | 503; error: string };

// Usuwa dokument razem z fragmentami. Rzuca tylko przy błędzie odczytu; wynik niesie komunikat po polsku.
export async function deleteDocument(id: Id): Promise<DeleteResult> {
  const db = getSupabase();
  if (!db) return { ok: false, status: 503, error: "Baza wiedzy jest wyłączona (brak konfiguracji bazy danych)." };
  try {
    const found = await db.from("documents").select("id").eq("id", id).limit(1);
    if (found.error) throw found.error;
    if (!found.data || found.data.length === 0) return { ok: false, status: 404, error: "Nie ma takiego dokumentu (mógł już zostać usunięty)." };
    if (!(await removeDocument(db, id))) throw new Error("usuwanie dokumentu nie powiodło się");
    return { ok: true };
  } catch (error) {
    console.error("Błąd usuwania dokumentu z bazy wiedzy:", error);
    return { ok: false, status: 502, error: "Nie udało się usunąć dokumentu. Spróbuj ponownie za chwilę." };
  }
}

// Starsze fragmenty z pustą kolumną embedding (najpierw najstarsze). Pobieramy o jeden więcej niż limit, żeby
// poznać, że jest ich za dużo.
async function loadPendingChunks(db: Db): Promise<Pending[]> {
  const found = await db
    .from("chunks")
    .select("id, content, document_id")
    .is("embedding", null)
    .order("id", { ascending: true })
    .limit(MAX_BACKFILL + 1);
  if (found.error) throw found.error;
  return (found.data ?? []) as Pending[];
}

async function embedInBatches(texts: string[]): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += BACKFILL_BATCH) {
    vectors.push(...(await embedTexts(texts.slice(start, start + BACKFILL_BATCH))));
  }
  return vectors;
}

// Dodaje dokument: podział na fragmenty, embeddingi i zapis w bazie. Nie rzuca błędów: zwraca wynik z komunikatem po polsku.
// `replace`: użytkownik potwierdził zastąpienie poprzedniej wersji (dokumentu o tym samym tytule).
// `onStage`: wołane przy przejściu do kolejnego etapu (strona /upload pokazuje je na żywo).
export async function addDocument(
  input: { title: string; content: string; replace?: boolean; split?: SplitMode },
  onStage?: (info: StageInfo) => void,
): Promise<AddDocumentResult> {
  const problem = validateDocument(input.title, input.content);
  if (problem) return fail(400, STAGE.split, problem, "Popraw tytuł lub treść dokumentu i spróbuj ponownie.");

  // Tytuł zapisujemy z pojedynczymi spacjami (nazwa źródła bez przypadkowych podwójnych spacji).
  const title = input.title.replace(/\s+/g, " ").trim();
  const chunks = splitDocument(input.content, input.split ?? "paragraphs");
  if (chunks.length === 0) return fail(400, STAGE.split, "Treść nie zawiera tekstu do zapisania.", "Wklej treść dokumentu i spróbuj ponownie.");
  if (chunks.length > MAX_CHUNKS) {
    return fail(
      400,
      STAGE.split,
      `Dokument ma za dużo akapitów (${chunks.length}; maksymalnie ${MAX_CHUNKS}). Połącz krótkie akapity.`,
      "Połącz krótkie akapity albo podziel dokument na kilka mniejszych.",
    );
  }
  onStage?.({ stage: "split", chunks: chunks.length });

  const db = getSupabase();
  if (!db) {
    return fail(
      503,
      STAGE.prepare,
      "Baza wiedzy jest wyłączona (brak konfiguracji bazy danych).",
      "Uzupełnij SUPABASE_URL i SUPABASE_SECRET_KEY w pliku .env.local (i na Vercel) i uruchom serwer ponownie.",
    );
  }
  const configProblem = embeddingConfigProblem();
  if (configProblem) return fail(503, STAGE.embed, `${configProblem.message} Dokument nie został zapisany.`, configProblem.hint);

  // Przygotowanie (jeszcze nic nie zapisano): czy dokument o tym tytule już jest i które starsze fragmenty czekają na embedding.
  let same: SameTitle[];
  let pending: Pending[];
  try {
    same = await findSameTitle(db, title);
    if (same.length > 0 && !input.replace) {
      return {
        ok: false,
        exists: true,
        title,
        existing: same.map((version) => ({ createdAt: version.createdAt, chunkCount: version.chunkCount })),
      };
    }
    const replacedIds = new Set(same.map((version) => String(version.id)));
    // Fragmenty zastępowanej wersji znikną, więc nie liczymy dla nich embeddingów.
    pending = (await loadPendingChunks(db)).filter(
      (row) => typeof row.content === "string" && row.content.trim() !== "" && !replacedIds.has(String(row.document_id)),
    );
  } catch (error) {
    console.error("Błąd odczytu bazy wiedzy przed importem:", error);
    return fail(502, STAGE.prepare, "Nie udało się odczytać bazy wiedzy. Dokument nie został zapisany.", RETRY_HINT);
  }
  if (pending.length > MAX_BACKFILL) {
    return fail(
      502,
      STAGE.prepare,
      `W bazie jest za dużo fragmentów bez embeddingu (ponad ${MAX_BACKFILL}). Dokument nie został zapisany.`,
      "Usuń część dokumentów z listy albo poproś o pomoc w uzupełnieniu embeddingów.",
    );
  }

  // Embeddingi (jeszcze nic nie zapisano): wszystkie nowe fragmenty jednym wywołaniem embedMany, potem zaległe.
  onStage?.({ stage: "embed" });
  let newVectors: number[][];
  let pendingVectors: number[][];
  try {
    newVectors = await embedTexts(chunks.map((chunk) => chunk.content));
    pendingVectors = await embedInBatches(pending.map((row) => row.content));
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return fail(error.status, STAGE.embed, `${error.message} Dokument nie został zapisany.`, error.hint);
    }
    console.error("Nieoczekiwany błąd embeddingów:", error);
    return fail(502, STAGE.embed, "Nie udało się policzyć embeddingów. Dokument nie został zapisany.", RETRY_HINT);
  }

  // Zapis: nowy dokument i fragmenty z embeddingami, uzupełnienie starszych fragmentów, na końcu usunięcie poprzedniej wersji.
  onStage?.({ stage: "save" });
  let documentId: Id | undefined;
  let step: string = STAGE.document;
  try {
    // Pełna treść zostaje w dokumencie (przyda się przy ponownym podziale), a fragmenty trafiają do chunks.
    const created = await db
      .from("documents")
      .insert({ title, content: input.content.slice(0, MAX_CONTENT_LENGTH) })
      .select("id")
      .single();
    if (created.error || !created.data) throw created.error ?? new Error("brak id dokumentu");
    documentId = created.data.id as Id;

    step = STAGE.chunks;
    for (let start = 0; start < chunks.length; start += BATCH_SIZE) {
      const batch = chunks.slice(start, start + BATCH_SIZE).map((chunk) => ({
        document_id: documentId,
        chunk_index: chunk.index,
        content: chunk.content,
        embedding: toVectorLiteral(newVectors[chunk.index]),
      }));
      const saved = await db.from("chunks").insert(batch);
      if (saved.error) throw saved.error;
    }

    // Uzupełnienie: starsze fragmenty bez embeddingu dostają policzone wektory (po kilka naraz).
    step = STAGE.backfill;
    for (let start = 0; start < pending.length; start += UPDATE_PARALLEL) {
      const group = pending.slice(start, start + UPDATE_PARALLEL);
      const results = await Promise.all(
        group.map((row, i) =>
          db.from("chunks").update({ embedding: toVectorLiteral(pendingVectors[start + i]) }).eq("id", row.id),
        ),
      );
      const failed = results.find((result) => result.error);
      if (failed?.error) throw failed.error;
    }

    // Poprzednia wersja znika dopiero teraz, gdy nowa jest w pełni zapisana.
    if (same.length > 0) {
      step = STAGE.replace;
      onStage?.({ stage: "replace" });
      for (const version of same) {
        if (!(await removeDocument(db, version.id))) throw new Error("nie udało się usunąć poprzedniej wersji");
      }
    }
    return { ok: true, title, chunks: chunks.length, backfilled: pending.length, replaced: same.length };
  } catch (error) {
    console.error(`Błąd importu dokumentu w bazie wiedzy (etap: ${step}):`, error);
    if (documentId === undefined) {
      return fail(
        502,
        STAGE.document,
        "Nie udało się zapisać dokumentu w bazie. Nic nie zostało zapisane.",
        same.length > 0 ? `Poprzednia wersja zostaje bez zmian. ${RETRY_HINT}` : RETRY_HINT,
      );
    }
    // Niedokończony nowy dokument znika; poprzednia wersja (jeśli była) zostaje nietknięta.
    let cleaned = false;
    try {
      cleaned = await removeDocument(db, documentId);
    } catch (cleanupError) {
      console.error("Błąd wycofania niedokończonego dokumentu:", cleanupError);
    }
    const kept = same.length > 0 ? " Poprzednia wersja dokumentu została zachowana." : "";
    return fail(
      502,
      step,
      cleaned
        ? `Nie udało się zapisać wszystkich fragmentów razem z embeddingami, więc niedokończony dokument został usunięty.${kept}`
        : `Nie udało się zapisać wszystkich fragmentów razem z embeddingami, a niedokończony dokument „${title}” nie dał się usunąć automatycznie. Usuń go ręcznie w Supabase (tabela documents).${kept}`,
      cleaned ? RETRY_HINT : "Usuń niedokończony dokument przyciskiem „Usuń” na liście dokumentów poniżej (albo w Supabase, tabela documents) i spróbuj ponownie.",
    );
  }
}
