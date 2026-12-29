import { createOpenRouter } from "@openrouter/ai-sdk-provider";

// Zweryfikowany model embeddingów: openai/text-embedding-3-small, długość wektora: 1536.
export const EMBEDDING_DIMENSIONS = 1536;

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("lib/model.ts może być używany wyłącznie po stronie serwera.");
  }
}

export function getChatModelName(): string {
  assertServerOnly();
  const model = process.env.OPENROUTER_MODEL?.trim();
  if (!model) {
    throw new Error(
      "Brak konfiguracji OPENROUTER_MODEL w pliku .env.local. Uzupełnij ją i uruchom serwer ponownie.",
    );
  }
  return model;
}

export function getEmbeddingModelName(): string {
  assertServerOnly();
  const model = process.env.OPENROUTER_EMBEDDING_MODEL?.trim();
  if (!model) {
    throw new Error(
      "Brak konfiguracji OPENROUTER_EMBEDDING_MODEL w pliku .env.local. Uzupełnij ją i uruchom serwer ponownie.",
    );
  }
  return model;
}

export function getBriefingModelName(): string {
  assertServerOnly();
  const briefingModel = process.env.OPENROUTER_BRIEFING_MODEL?.trim();
  if (briefingModel) return briefingModel;
  return getChatModelName();
}

export function isEmbeddingModelConfigured(): boolean {
  assertServerOnly();
  return Boolean(process.env.OPENROUTER_API_KEY?.trim() && process.env.OPENROUTER_EMBEDDING_MODEL?.trim());
}

export function getOpenRouterProvider() {
  assertServerOnly();
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "Brak konfiguracji OPENROUTER_API_KEY w pliku .env.local. Uzupełnij ją i uruchom serwer ponownie.",
    );
  }
  return createOpenRouter({ apiKey });
}

export function getChatModel() {
  return getOpenRouterProvider()(getChatModelName());
}

export function getBriefingModel() {
  return getOpenRouterProvider()(getBriefingModelName());
}

export function getEmbeddingModel() {
  return getOpenRouterProvider().textEmbeddingModel(getEmbeddingModelName());
}

export function createWebSearchTool(maxResults = 3) {
  return getOpenRouterProvider().tools.webSearch({ maxResults, engine: "native" });
}
