import { generateText, Output } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { addUsage } from "@/lib/usage-context";
import { z } from "zod";
import { classifyAnalysisError, failureForFinishReason } from "@/lib/analysis";
import { TRAVEL_COMPARE_INSTRUCTIONS } from "@/lib/system-prompt";
import { formatCardsForModel, travelSummaryRequestSchema } from "@/lib/travel-summary";
import { isValidIsoDate } from "@/lib/travel";
import type { TravelCompareResponse } from "@/lib/travel-types";

// Tryb „Porównaj”: agent poleca jedno z dwóch miast i uzasadnia to danymi z kart.
// Model dostaje tylko dane z kart, bez narzędzi, a wybór jest polem schematu (A albo B), więc nie da się
// „polecić” miasta spoza porównania. Tylko serwer.

const TIMEOUT_MS = 45_000;
const MAX_REASON_LENGTH = 1200;

const text = (max: number) => z.string().trim().max(max);

// Przeglądarka odsyła karty obu miast. Schemat jest ścisły i ma limity długości; treść kart trafia
// do modelu wyłącznie jako dane (nie jako polecenia).
export const travelCompareRequestSchema = z
  .strictObject({
    data: z.string().refine(isValidIsoDate, "Data musi mieć format RRRR-MM-DD."),
    miasta: z
      .array(z.strictObject({ nazwa: text(100).min(1), karty: travelSummaryRequestSchema.shape.karty }))
      .length(2),
  })
  .refine(
    // Sprawdzenie ostrożne: zod może uruchomić je także wtedy, gdy lista miast ma złą długość.
    (r) => r.miasta.length !== 2 || r.miasta[0].nazwa.toLowerCase() !== r.miasta[1].nazwa.toLowerCase(),
    "Miasta muszą się różnić.",
  );

export type TravelCompareRequest = z.infer<typeof travelCompareRequestSchema>;

// Schemat odpowiedzi modelu. Celowo bez .min()/.max() na tekście (część dostawców odrzuca je w trybie strict);
// długość sprawdzamy sami po odebraniu odpowiedzi.
export const comparisonSchema = z.strictObject({
  wybor: z.enum(["A", "B"]),
  uzasadnienie: z.string(),
});

export function formatComparisonForModel(request: TravelCompareRequest): string {
  const [a, b] = request.miasta;
  const block = (label: string, city: (typeof request.miasta)[number]) =>
    `${label}\n${formatCardsForModel({ miasto: city.nazwa, data: request.data, karty: city.karty })}`;
  return `${block("MIASTO A", a)}\n\n${block("MIASTO B", b)}`;
}

function hasAnyData(city: TravelCompareRequest["miasta"][number]): boolean {
  return city.karty.some((card) => card.status === "ok");
}

export async function runTravelComparison(options: {
  request: TravelCompareRequest;
  apiKey: string;
  model: string;
  signal?: AbortSignal;
}): Promise<TravelCompareResponse> {
  const [a, b] = options.request.miasta;
  // Bez żadnych danych z obu miast nie ma na czym oprzeć rekomendacji: nie pytamy modelu (żeby niczego nie zmyślił).
  if (!hasAnyData(a) && !hasAnyData(b)) {
    return {
      ok: false,
      error: "Nie udało się pobrać żadnych danych dla obu miast, więc nie mam podstaw, żeby któreś polecić. Spróbuj odświeżyć.",
    };
  }

  const openrouter = createOpenRouter({ apiKey: options.apiKey });
  try {
    const result = await generateText({
      model: openrouter(options.model),
      instructions: TRAVEL_COMPARE_INSTRUCTIONS,
      messages: [{ role: "user", content: formatComparisonForModel(options.request) }],
      output: Output.object({
        schema: comparisonSchema,
        name: "city_recommendation",
        description: "Rekomendacja jednego z dwóch miast (A albo B) z uzasadnieniem opartym na danych z kart.",
      }),
      // Tylko dostawcy, którzy faktycznie obsługują response_format/json_schema.
      providerOptions: { openrouter: { provider: { require_parameters: true } } },
      abortSignal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(TIMEOUT_MS)])
        : AbortSignal.timeout(TIMEOUT_MS),
    });

    // Użycie tokenów z AI SDK (usage) trafia do wiersza api_usage tego wywołania (lib/usage-context.ts).
    addUsage(result.usage);
    const byFinish = failureForFinishReason(result.finishReason);
    if (byFinish) return { ok: false, error: byFinish.message };

    const parsed = comparisonSchema.safeParse(result.output);
    const reason = parsed.success ? parsed.data.uzasadnienie.trim() : "";
    if (!parsed.success || reason.length === 0 || reason.length > MAX_REASON_LENGTH) {
      return { ok: false, error: "Agent zwrócił niepełną rekomendację, więc jej nie pokazuję. Spróbuj ponownie." };
    }
    return { ok: true, choice: parsed.data.wybor, reason };
  } catch (error) {
    console.error("Błąd porównania miast:", error);
    return { ok: false, error: classifyAnalysisError(error).message };
  }
}
