import "server-only";
import { APICallError, embedMany } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { EMBEDDING_DIMENSIONS, getEmbeddingModelName } from "@/lib/model";
import { addUsage } from "@/lib/usage-context";

// Embeddingi tekstów przez OpenRouter (embedMany z AI SDK). Tylko serwer.
// Ten sam model (OPENROUTER_EMBEDDING_MODEL) służy do zapisu fragmentów dokumentów i do pytań.

const TIMEOUT_MS = 60_000;

// Błąd z komunikatem po polsku, który wolno pokazać użytkownikowi, i podpowiedzią, co można zrobić.
// status: 503 = brak konfiguracji, 502 = awaria.
export class EmbeddingError extends Error {
  readonly status: 502 | 503;
  readonly hint: string;

  constructor(message: string, hint: string, status: 502 | 503 = 502) {
    super(message);
    this.name = "EmbeddingError";
    this.status = status;
    this.hint = hint;
  }
}

const CONFIG_HINT = "Uzupełnij zmienną w pliku .env.local (i na Vercel) i uruchom serwer ponownie.";
const DIMENSION_HINT = `Użyj modelu, który zwraca ${EMBEDDING_DIMENSIONS} liczb (np. openai/text-embedding-3-small), albo poproś o zmianę kolumny embedding w bazie.`;

// Brak konfiguracji (komunikat i podpowiedź) albo null, gdy wszystko jest ustawione.
export function embeddingConfigProblem(): { message: string; hint: string } | null {
  if (!process.env.OPENROUTER_API_KEY) {
    return { message: "Brak konfiguracji: nie ustawiono OPENROUTER_API_KEY.", hint: CONFIG_HINT };
  }
  if (!getEmbeddingModelName()) {
    return { message: "Brak konfiguracji: nie ustawiono OPENROUTER_EMBEDDING_MODEL.", hint: CONFIG_HINT };
  }
  return null;
}

// Powód awarii modelu embeddingów i podpowiedź, co zrobić.
function describeFailure(error: unknown): { reason: string; hint: string } {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 402) {
      return {
        reason: "na koncie OpenRouter brakuje środków",
        hint: "Doładuj konto na openrouter.ai/settings/credits i spróbuj ponownie.",
      };
    }
    if (status === 401 || status === 403) {
      return {
        reason: "OpenRouter odrzucił klucz API",
        hint: "Sprawdź OPENROUTER_API_KEY w pliku .env.local (i na Vercel) i uruchom serwer ponownie.",
      };
    }
    if (status === 429) {
      return { reason: "OpenRouter ogranicza liczbę zapytań", hint: "Odczekaj minutę i spróbuj ponownie." };
    }
    if (status === 400 || status === 404) {
      return {
        reason: "OpenRouter nie przyjął zapytania (możliwe, że nazwa modelu jest błędna)",
        hint: "Sprawdź OPENROUTER_EMBEDDING_MODEL w .env.local (np. openai/text-embedding-3-small) i uruchom serwer ponownie.",
      };
    }
    return {
      reason: `OpenRouter zwrócił błąd${status ? ` (HTTP ${status})` : ""}`,
      hint: "Spróbuj ponownie za chwilę. Jeśli się powtarza, sprawdź logi serwera.",
    };
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return {
      reason: "model nie odpowiedział w wyznaczonym czasie",
      hint: "Spróbuj ponownie. Przy bardzo długim dokumencie podziel go na kilka mniejszych.",
    };
  }
  return {
    reason: "model embeddingów nie odpowiada albo zwrócił nieoczekiwaną odpowiedź",
    hint: "Spróbuj ponownie za chwilę. Jeśli się powtarza, sprawdź logi serwera.",
  };
}

// Embeddingi wszystkich tekstów jednym wywołaniem embedMany (kolejność jak w `texts`).
// Rzuca EmbeddingError z komunikatem po polsku. Wektor musi mieć długość kolumny w bazie (EMBEDDING_DIMENSIONS).
export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const problem = embeddingConfigProblem();
  if (problem) throw new EmbeddingError(problem.message, problem.hint, 503);

  const modelName = getEmbeddingModelName() as string;
  try {
    const openrouter = createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY as string });
    const { embeddings, usage } = await embedMany({
      model: openrouter.textEmbeddingModel(modelName),
      values: texts,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Tokeny embeddingów (usage.tokens) to tokeny wejściowe wywołania.
    addUsage(usage);
    if (embeddings.length !== texts.length) {
      throw new EmbeddingError(
        `Model embeddingów zwrócił ${embeddings.length} wektorów zamiast ${texts.length}.`,
        "Spróbuj ponownie. Jeśli się powtarza, wybierz inny model w OPENROUTER_EMBEDDING_MODEL.",
      );
    }
    const wrong = embeddings.find((vector) => vector.length !== EMBEDDING_DIMENSIONS);
    if (wrong) {
      throw new EmbeddingError(
        `Model embeddingów zwrócił wektory o długości ${wrong.length}, a baza oczekuje ${EMBEDDING_DIMENSIONS}.`,
        DIMENSION_HINT,
      );
    }
    return embeddings;
  } catch (error) {
    if (error instanceof EmbeddingError) throw error;
    console.error("Błąd embeddingów:", error);
    const failure = describeFailure(error);
    throw new EmbeddingError(`Nie udało się policzyć embeddingów: ${failure.reason}.`, failure.hint);
  }
}

// Wektor w formie, którą przyjmuje kolumna pgvector (tekst „[0.1,0.2,...]”).
export function toVectorLiteral(vector: number[]): string {
  return JSON.stringify(vector);
}
