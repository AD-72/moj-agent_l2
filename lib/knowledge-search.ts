import "server-only";
import { EmbeddingError, embedTexts, toVectorLiteral } from "@/lib/embeddings";
import type { SupabaseClient } from "@supabase/supabase-js";

// Wyszukiwanie w bazie wiedzy (tylko serwer): embedding pytania tym samym modelem, który służy do zapisu fragmentów
// (OPENROUTER_EMBEDDING_MODEL), a potem funkcja match_chunks w Supabase (podobieństwo kosinusowe po pgvector).
// match_chunks(query_embedding, match_count) zwraca: id, document_id, title, content, similarity, ale tylko fragmenty
// zalogowanej osoby: wołamy ją klientem tej osoby (klucz publishable + sesja), więc RLS i funkcja pilnują właściciela.

export const SEARCH_RESULT_COUNT = 3;
export const MAX_QUESTION_LENGTH = 500;

export type KnowledgeHit = { tytul: string; tresc: string; podobienstwo: number };

export type SearchResult = { ok: true; wyniki: KnowledgeHit[] } | { ok: false; blad: string };

type MatchRow = { title?: unknown; content?: unknown; similarity?: unknown };

// 3 najlepiej pasujące fragmenty dla pytania (najpodobniejszy pierwszy). Nie rzuca błędów: zwraca komunikat po polsku.
export async function searchKnowledge(db: SupabaseClient, question: string): Promise<SearchResult> {
  const text = question.replace(/\s+/g, " ").trim();
  if (text === "") return { ok: false, blad: "Pytanie jest puste. Podaj, czego szukać w bazie wiedzy." };
  if (text.length > MAX_QUESTION_LENGTH) {
    return { ok: false, blad: `Pytanie jest za długie (maksymalnie ${MAX_QUESTION_LENGTH} znaków). Skróć je.` };
  }

  try {
    const [vector] = await embedTexts([text]);
    const found = await db.rpc("match_chunks", {
      query_embedding: toVectorLiteral(vector),
      match_count: SEARCH_RESULT_COUNT,
    });
    if (found.error) throw found.error;

    const rows = ((found.data ?? []) as MatchRow[])
      .filter((row) => typeof row.content === "string" && row.content.trim() !== "")
      .map((row) => ({
        tytul: typeof row.title === "string" && row.title.trim() ? row.title.trim() : "Dokument bez tytułu",
        tresc: String(row.content).trim(),
        podobienstwo: typeof row.similarity === "number" && Number.isFinite(row.similarity) ? Math.round(row.similarity * 1000) / 1000 : 0,
      }));
    // Najpodobniejsze pierwsze (funkcja w bazie zwykle już tak sortuje, ale nie polegamy na tym).
    rows.sort((a, b) => b.podobienstwo - a.podobienstwo);
    return { ok: true, wyniki: rows.slice(0, SEARCH_RESULT_COUNT) };
  } catch (error) {
    if (error instanceof EmbeddingError) {
      return { ok: false, blad: `Nie udało się przeszukać bazy wiedzy: ${error.message} ${error.hint}` };
    }
    console.error("Błąd wyszukiwania w bazie wiedzy:", error);
    return { ok: false, blad: "Nie udało się przeszukać bazy wiedzy (błąd bazy danych). Spróbuj ponownie za chwilę." };
  }
}
