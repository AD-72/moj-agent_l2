// Szacunkowy cennik modeli OpenRouter w USD za 1 000 000 tokenów.
// Jeśli modelu nie ma w słowniku, zwracamy null („brak danych”), nigdy 0.
export interface ModelPricing {
  inputPer1M: number;
  outputPer1M: number;
  note?: string;
}

export const MODEL_PRICING_USD_PER_1M: Readonly<Record<string, ModelPricing>> = {
  "google/gemini-3.8-flash": { inputPer1M: 0.15, outputPer1M: 0.6 },
  "google/gemini-3.5-flash-lite": { inputPer1M: 0.1, outputPer1M: 0.4 },
  "google/gemini-2.5-flash": { inputPer1M: 0.3, outputPer1M: 2.5 },
  "google/gemini-2.5-flash-lite": { inputPer1M: 0.1, outputPer1M: 0.4 },
  "google/gemini-2.0-flash-001": { inputPer1M: 0.1, outputPer1M: 0.4 },
  "openai/text-embedding-3-small": { inputPer1M: 0.02, outputPer1M: 0 },
  "openai/gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6 },
  "openai/gpt-4.1-mini": { inputPer1M: 0.4, outputPer1M: 1.6 },
  "anthropic/claude-3.5-sonnet": { inputPer1M: 3.0, outputPer1M: 15.0 },
  "anthropic/claude-3.7-sonnet": { inputPer1M: 3.0, outputPer1M: 15.0 },
};

function normalizeModelKey(model: string): string {
  return model
    .trim()
    .toLowerCase()
    .replace(/:(free|nitro|online|beta|extended)$/i, "")
    .replace(/-\d{4}-\d{2}-\d{2}$/, "");
}

export function lookupModelPricing(model: string | null | undefined): ModelPricing | null {
  if (!model) return null;
  const normalized = normalizeModelKey(model);
  if (!normalized) return null;

  const exact = MODEL_PRICING_USD_PER_1M[normalized];
  if (exact) return exact;

  // Dopasowanie bez prefiksu dostawcy np. gdy modelId z odpowiedzi ma postać "gemini-2.5-flash-001".
  for (const [key, pricing] of Object.entries(MODEL_PRICING_USD_PER_1M)) {
    const shortKey = key.split("/")[1] ?? key;
    if (normalized === shortKey || normalized.startsWith(`${shortKey}-`)) {
      return pricing;
    }
  }
  return null;
}

export function estimateCallCostUsd(
  model: string | null | undefined,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const pricing = lookupModelPricing(model);
  if (!pricing) return null;

  const safeIn = Math.max(0, Number(inputTokens) || 0);
  const safeOut = Math.max(0, Number(outputTokens) || 0);
  return (safeIn / 1_000_000) * pricing.inputPer1M + (safeOut / 1_000_000) * pricing.outputPer1M;
}
