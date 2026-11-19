// Nazwy modeli używanych przez aplikację. Wartości pochodzą ze zmiennych środowiskowych (.env.local i Vercel),
// a nie z kodu, więc model można zmienić bez zmiany aplikacji.

// Model rozmowy (czat, narzędzia, analiza, panel podróży): OPENROUTER_MODEL.
export function getChatModelName(): string | undefined {
  return process.env.OPENROUTER_MODEL || undefined;
}

// Model embeddingów (baza wiedzy, RAG): OPENROUTER_EMBEDDING_MODEL.
// TEN SAM model służy do zapisu dokumentów (fragmentów) i do zapytań, bo wektory z różnych modeli nie są porównywalne.
// Zmiana modelu = ponowne policzenie embeddingów wszystkich fragmentów (i zgodna długość wektora w bazie).
//
// Sprawdzone jednorazowym wywołaniem dla zdania „test” (2026-11-19):
//   model:  openai/text-embedding-3-small
//   długość wektora: 1536  (zgadza się z kolumną chunks.embedding vector(1536) i funkcją match_chunks)
export function getEmbeddingModelName(): string | undefined {
  return process.env.OPENROUTER_EMBEDDING_MODEL || undefined;
}

// Długość wektora, na którą przygotowana jest baza (vector(1536)). Embedding o innej długości nie pasuje do kolumny.
export const EMBEDDING_DIMENSIONS = 1536;
