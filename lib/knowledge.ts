import type { SupabaseClient } from "@supabase/supabase-js";
import { cosineSimilarity, embed, embedMany } from "ai";
import {
  type ChunkingMode,
  type DocumentSummary,
  type KnowledgeSourceChunk,
  splitKnowledgeText,
} from "@/lib/knowledge-chunking";
import { EMBEDDING_DIMENSIONS, getEmbeddingModel } from "@/lib/model";
import { createServerSupabaseClient, isPublicSupabaseConfigured } from "@/lib/supabase/server";

async function resolveClient(client?: SupabaseClient): Promise<SupabaseClient> {
  return client ?? createServerSupabaseClient();
}

export type ImportStage = "dzielenie" | "embeddingi" | "zapis";

export class KnowledgeImportError extends Error {
  readonly stage: ImportStage;
  readonly hint: string;

  constructor(stage: ImportStage, message: string, hint: string) {
    super(message);
    this.stage = stage;
    this.hint = hint;
  }
}

export class DuplicateDocumentError extends Error {
  readonly title: string;

  constructor(title: string) {
    super(`Dokument „${title}” już istnieje w bazie wiedzy.`);
    this.title = title;
  }
}

interface DocumentRow {
  id: number;
  title: string;
  created_at: string;
}

interface MissingChunkRow {
  id: number;
  content: string;
}

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("lib/knowledge.ts może być używany wyłącznie po stronie serwera.");
  }
}

export function formatVectorForPg(embedding: ReadonlyArray<number>): string {
  if (embedding.length !== EMBEDDING_DIMENSIONS) {
    throw new KnowledgeImportError(
      "embeddingi",
      `Model zwrócił ${embedding.length} liczb zamiast oczekiwanych ${EMBEDDING_DIMENSIONS}.`,
      "Sprawdź OPENROUTER_EMBEDDING_MODEL w .env.local lub zaktualizuj wymiar kolumny vector w Supabase.",
    );
  }
  return `[${embedding.join(",")}]`;
}

export async function listDocuments(client?: SupabaseClient): Promise<DocumentSummary[]> {
  assertServerOnly();
  if (!client && !isPublicSupabaseConfigured()) return [];

  const supabase = await resolveClient(client);
  const { data: docRows, error: docError } = await supabase
    .from("documents")
    .select("id, title, created_at")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);

  if (docError) {
    throw new Error(`Nie udało się pobrać listy dokumentów: ${docError.message}`);
  }

  const docs = (docRows ?? []) as DocumentRow[];
  if (docs.length === 0) return [];

  const docIds = docs.map((d) => d.id);
  const { data: chunkRows, error: chunkError } = await supabase
    .from("chunks")
    .select("document_id")
    .in("document_id", docIds);

  if (chunkError) {
    throw new Error(`Nie udało się policzyć fragmentów: ${chunkError.message}`);
  }

  const { data: missingRows, error: missingError } = await supabase
    .from("chunks")
    .select("document_id")
    .in("document_id", docIds)
    .is("embedding", null);

  if (missingError) {
    throw new Error(`Nie udało się sprawdzić pustych embeddingów: ${missingError.message}`);
  }

  const totalCounts = new Map<number, number>();
  for (const row of (chunkRows ?? []) as Array<{ document_id: number }>) {
    totalCounts.set(row.document_id, (totalCounts.get(row.document_id) ?? 0) + 1);
  }

  const missingCounts = new Map<number, number>();
  for (const row of (missingRows ?? []) as Array<{ document_id: number }>) {
    missingCounts.set(row.document_id, (missingCounts.get(row.document_id) ?? 0) + 1);
  }

  return docs.map((d) => ({
    id: d.id,
    title: d.title,
    createdAt: d.created_at,
    chunkCount: totalCounts.get(d.id) ?? 0,
    missingEmbeddingsCount: missingCounts.get(d.id) ?? 0,
  }));
}

export async function findDocumentIdsByTitle(
  title: string,
  client?: SupabaseClient,
): Promise<number[]> {
  assertServerOnly();
  const normalizedTarget = title.trim().toLowerCase();
  if (!normalizedTarget || (!client && !isPublicSupabaseConfigured())) return [];

  const supabase = await resolveClient(client);
  const { data, error } = await supabase.from("documents").select("id, title");
  if (error) {
    throw new Error(`Nie udało się sprawdzić duplikatów tytułów: ${error.message}`);
  }

  return ((data ?? []) as Array<{ id: number; title: string }>)
    .filter((row) => row.title.trim().toLowerCase() === normalizedTarget)
    .map((row) => row.id);
}

export async function deleteDocument(
  documentId: number,
  client?: SupabaseClient,
): Promise<boolean> {
  assertServerOnly();
  const supabase = await resolveClient(client);
  const { data, error } = await supabase
    .from("documents")
    .delete()
    .eq("id", documentId)
    .select("id");

  if (error) {
    throw new Error(`Nie udało się usunąć dokumentu: ${error.message}`);
  }
  return (data?.length ?? 0) > 0;
}

// Uzupełnia embeddingi dla ewentualnych starych fragmentów w tabeli chunks z pustym polem embedding.
export async function backfillEmptyChunkEmbeddings(client?: SupabaseClient): Promise<number> {
  assertServerOnly();
  const supabase = await resolveClient(client);

  const { data: missingRows, error: fetchError } = await supabase
    .from("chunks")
    .select("id, content")
    .is("embedding", null)
    .order("id", { ascending: true })
    .limit(200);

  if (fetchError) {
    throw new Error(`Nie udało się odczytać fragmentów bez embeddingu: ${fetchError.message}`);
  }

  const rows = (missingRows ?? []) as MissingChunkRow[];
  if (rows.length === 0) return 0;

  const { embeddings } = await embedMany({
    model: getEmbeddingModel(),
    values: rows.map((r) => r.content),
    abortSignal: AbortSignal.timeout(45_000),
  });

  let updatedCount = 0;
  for (let i = 0; i < rows.length; i += 1) {
    const vector = embeddings[i];
    if (!vector) continue;
    const { error: updateError } = await supabase
      .from("chunks")
      .update({ embedding: formatVectorForPg(vector) })
      .eq("id", rows[i].id);

    if (updateError) {
      throw new Error(`Nie udało się uzupełnić embeddingu fragmentu #${rows[i].id}: ${updateError.message}`);
    }
    updatedCount += 1;
  }

  return updatedCount;
}

export async function importKnowledgeDocument(
  params: {
    title: string;
    content: string;
    chunkingMode: ChunkingMode;
    replaceExisting: boolean;
    onStage?: (stage: ImportStage) => void;
  },
  client?: SupabaseClient,
): Promise<{
  documentId: number;
  title: string;
  chunkCount: number;
  replacedCount: number;
  backfilledCount: number;
  embeddingTokens: number;
}> {
  assertServerOnly();
  const supabase = await resolveClient(client);
  const cleanTitle = params.title.trim();

  // Etap 1: Dzielenie tekstu na fragmenty
  params.onStage?.("dzielenie");
  const chunks = splitKnowledgeText(params.content, params.chunkingMode);
  if (chunks.length === 0) {
    throw new KnowledgeImportError(
      "dzielenie",
      "Treść dokumentu nie zawiera żadnych niepustych fragmentów do zapisania.",
      "Wklej treść z co najmniej jednym akapitem tekstu.",
    );
  }

  const existingIds = await findDocumentIdsByTitle(cleanTitle, supabase);
  if (existingIds.length > 0 && !params.replaceExisting) {
    throw new DuplicateDocumentError(cleanTitle);
  }

  // Etap 2: Generowanie embeddingów przed dotknięciem bazy (w razie błędu nie zostawiamy pustych dokumentów)
  params.onStage?.("embeddingi");
  let vectorStrings: string[];
  let embeddingTokens = 0;
  try {
    const { embeddings, usage } = await embedMany({
      model: getEmbeddingModel(),
      values: chunks,
      abortSignal: AbortSignal.timeout(60_000),
    });
    embeddingTokens = Math.max(0, Math.round(usage?.tokens ?? 0));
    if (embeddings.length !== chunks.length) {
      throw new KnowledgeImportError(
        "embeddingi",
        `Otrzymano ${embeddings.length} embeddingów dla ${chunks.length} fragmentów.`,
        "Spróbuj ponownie za chwilę lub sprawdź konfigurację OPENROUTER_EMBEDDING_MODEL.",
      );
    }
    vectorStrings = embeddings.map((vec) => formatVectorForPg(vec));
  } catch (error) {
    if (error instanceof KnowledgeImportError) throw error;
    const msg = error instanceof Error ? error.message : "Nieznany błąd modelu embeddingów.";
    throw new KnowledgeImportError(
      "embeddingi",
      `Nie udało się utworzyć embeddingów: ${msg}`,
      "Sprawdź OPENROUTER_API_KEY, OPENROUTER_EMBEDDING_MODEL w .env.local oraz stan konta OpenRouter.",
    );
  }

  // Etap 3: Zapis dokumentu i fragmentów do Supabase (RLS wpisuje user_id automatycznie)
  params.onStage?.("zapis");

  const { data: insertedDoc, error: docError } = await supabase
    .from("documents")
    .insert({ title: cleanTitle })
    .select("id")
    .single<{ id: number }>();

  if (docError || !insertedDoc) {
    throw new KnowledgeImportError(
      "zapis",
      `Nie udało się zapisać dokumentu w bazie: ${docError?.message ?? "brak danych"}`,
      "Sprawdź w Supabase tabele documents i chunks oraz polityki RLS dla roli authenticated.",
    );
  }

  const chunkPayload = chunks.map((chunkContent, idx) => ({
    document_id: insertedDoc.id,
    chunk_index: idx,
    content: chunkContent,
    embedding: vectorStrings[idx],
  }));

  const { error: chunksError } = await supabase.from("chunks").insert(chunkPayload);
  if (chunksError) {
    // Sprzątamy niedokończony dokument, żeby nie został osierocony wiersz w documents.
    await supabase.from("documents").delete().eq("id", insertedDoc.id);
    throw new KnowledgeImportError(
      "zapis",
      `Nie udało się zapisać fragmentów w tabeli chunks: ${chunksError.message}`,
      "Sprawdź kolumnę embedding (vector(1536)) oraz polityki RLS dla roli authenticated w Supabase.",
    );
  }

  if (existingIds.length > 0 && params.replaceExisting) {
    const { error: deleteOldError } = await supabase
      .from("documents")
      .delete()
      .in("id", existingIds);
    if (deleteOldError) {
      console.error("Nie udało się usunąć poprzedniej wersji dokumentu:", deleteOldError.message);
    }
  }

  let backfilledCount = 0;
  try {
    backfilledCount = await backfillEmptyChunkEmbeddings(supabase);
  } catch (backfillErr) {
    console.error("Nie udało się uzupełnić starszych pustych embeddingów:", backfillErr);
  }

  return {
    documentId: insertedDoc.id,
    title: cleanTitle,
    chunkCount: chunks.length,
    replacedCount: existingIds.length,
    backfilledCount,
    embeddingTokens,
  };
}

// Próg podobieństwa kosinusowego dobrany na podstawie testów modelu openai/text-embedding-3-small
// (pytanie pasujące ~0.52, zdanie niepowiązane ~0.31). Fragmenty poniżej progu nie liczą się jako źródło.
export const KNOWLEDGE_MIN_SIMILARITY = 0.38;

interface MatchChunkRpcRow {
  id: number;
  document_id: number;
  title: string;
  content: string;
  similarity: number;
}

function parsePgVector(raw: unknown): number[] | null {
  if (Array.isArray(raw)) {
    return raw.every((n) => typeof n === "number") ? (raw as number[]) : null;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed) && parsed.every((n) => typeof n === "number")) {
        return parsed as number[];
      }
    } catch {
      return null;
    }
  }
  return null;
}

// Rezerwowe wyszukiwanie w granicach RLS (używane, gdy funkcja RPC match_chunks zwróci błąd).
async function searchChunksFallback(
  queryEmbedding: number[],
  matchCount: number,
  client: SupabaseClient,
): Promise<MatchChunkRpcRow[]> {
  const { data: docs, error: docsError } = await client.from("documents").select("id, title");
  if (docsError || !docs || docs.length === 0) return [];

  const titleById = new Map<number, string>();
  for (const doc of docs as Array<{ id: number; title: string }>) {
    titleById.set(doc.id, doc.title);
  }

  const { data: chunkRows, error: chunksError } = await client
    .from("chunks")
    .select("id, document_id, content, embedding")
    .not("embedding", "is", null)
    .limit(500);

  if (chunksError || !chunkRows || chunkRows.length === 0) return [];

  const scored: MatchChunkRpcRow[] = [];
  for (const row of chunkRows as Array<{
    id: number;
    document_id: number;
    content: string;
    embedding: unknown;
  }>) {
    const title = titleById.get(row.document_id);
    if (!title) continue;
    const vec = parsePgVector(row.embedding);
    if (!vec || vec.length !== queryEmbedding.length) continue;

    scored.push({
      id: row.id,
      document_id: row.document_id,
      title,
      content: row.content,
      similarity: cosineSimilarity(queryEmbedding, vec),
    });
  }

  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, matchCount);
}

export async function searchKnowledgeBase(
  query: string,
  matchCount = 5,
  client?: SupabaseClient,
): Promise<{
  matches: KnowledgeSourceChunk[];
  filteredOutCount: number;
  threshold: number;
}> {
  assertServerOnly();
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return { matches: [], filteredOutCount: 0, threshold: KNOWLEDGE_MIN_SIMILARITY };
  }

  const { embedding } = await embed({
    model: getEmbeddingModel(),
    value: cleanQuery,
    abortSignal: AbortSignal.timeout(15_000),
  });

  const supabase = await resolveClient(client);
  const { data, error } = await supabase.rpc("match_chunks", {
    query_embedding: formatVectorForPg(embedding),
    match_count: matchCount,
  });

  let rawRows = (data ?? []) as MatchChunkRpcRow[];
  if (error) {
    console.warn("Błąd RPC match_chunks — używam wyszukiwania rezerwowego RLS:", error.message);
    rawRows = await searchChunksFallback(embedding, matchCount, supabase);
  } else if (rawRows.length === 0) {
    rawRows = await searchChunksFallback(embedding, matchCount, supabase);
  }
  const matches: KnowledgeSourceChunk[] = [];
  let filteredOutCount = 0;

  for (const row of rawRows) {
    const similarity = typeof row.similarity === "number" ? row.similarity : 0;
    if (similarity < KNOWLEDGE_MIN_SIMILARITY) {
      filteredOutCount += 1;
      continue;
    }

    matches.push({
      id: row.id,
      documentId: row.document_id,
      title: row.title,
      content: row.content,
      similarity,
      similarityPercent: Math.round(Math.max(0, Math.min(1, similarity)) * 100),
    });
  }

  return {
    matches,
    filteredOutCount,
    threshold: KNOWLEDGE_MIN_SIMILARITY,
  };
}
