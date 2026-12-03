import { AsyncLocalStorage } from "node:async_hooks";

// Liczenie tokenów jednego wywołania użytkownika (jeden wiersz w tabeli api_usage). Bez nowych bibliotek: wbudowany w Node
// AsyncLocalStorage pozwala miejscom wywołującym model zgłosić użycie jedną linijką (addUsage), bez przekazywania licznika
// przez kilkanaście funkcji. Liczby pochodzą WYŁĄCZNIE z informacji o użyciu zwracanej przez AI SDK (nic nie szacujemy):
// generateText i streamText: usage (suma wszystkich kroków), embedMany: usage.tokens, generateImage: usage.

type Tracker = { inputTokens: number; outputTokens: number; model: string | null };

const storage = new AsyncLocalStorage<Tracker>();

// Uchwyt wiersza api_usage: po zakończeniu wywołania uzupełnia w nim nazwę modelu i tokeny (zwraca checkAndRecordUsage).
export type UsageHandle = {
  complete: (model: string | null, inputTokens: number, outputTokens: number) => Promise<void>;
};

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

// Dodaje użycie do bieżącego wywołania (poza nim nic nie robi). Przyjmuje obiekt `usage` z AI SDK
// ({ inputTokens, outputTokens }) albo z embeddingów ({ tokens }, to tokeny wejściowe).
export function addUsage(usage: unknown): void {
  const tracker = storage.getStore();
  if (!tracker || typeof usage !== "object" || usage === null) return;
  const u = usage as { inputTokens?: unknown; outputTokens?: unknown; tokens?: unknown };
  tracker.inputTokens += count(u.inputTokens) + count(u.tokens);
  tracker.outputTokens += count(u.outputTokens);
}

// Model, który faktycznie odpowiedział (np. z odpowiedzi API); inaczej zostaje model skonfigurowany.
export function setUsageModel(model: string | undefined): void {
  const tracker = storage.getStore();
  if (tracker && model) tracker.model = model;
}

// Wykonuje `fn`, zbierając użycie tokenów, a po jej zakończeniu (także przy błędzie) uzupełnia wiersz api_usage.
export async function withUsage<T>(handle: UsageHandle, defaultModel: string | null | undefined, fn: () => Promise<T>): Promise<T> {
  const tracker: Tracker = { inputTokens: 0, outputTokens: 0, model: null };
  try {
    return await storage.run(tracker, fn);
  } finally {
    await handle.complete(tracker.model ?? defaultModel ?? null, tracker.inputTokens, tracker.outputTokens);
  }
}
