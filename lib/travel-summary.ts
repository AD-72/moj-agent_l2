import { generateText } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { addUsage } from "@/lib/usage-context";
import { z } from "zod";
import { TRAVEL_SUMMARY_INSTRUCTIONS } from "@/lib/system-prompt";
import { isValidIsoDate } from "@/lib/travel";
import type { TravelSummaryResponse } from "@/lib/travel-types";

// Podsumowanie panelu podróży przez agenta (2-3 zdania: co spakować i na co uważać).
// Model dostaje tylko dane z kart, bez narzędzi. Tylko serwer.

const TIMEOUT_MS = 30_000;

const text = (max: number) => z.string().trim().max(max);

// Przeglądarka odsyła treść kart do podsumowania. Schemat jest ścisły i ma limity długości,
// a treść kart trafia do modelu wyłącznie jako dane (nie jako polecenia).
export const travelRequestSchema = z.strictObject({
  miasto: text(80).min(1),
  data: z.string().refine(isValidIsoDate, "Data musi mieć format RRRR-MM-DD."),
});

export const travelSummaryRequestSchema = z.strictObject({
  miasto: text(80).min(1),
  data: z.string().refine(isValidIsoDate, "Data musi mieć format RRRR-MM-DD."),
  karty: z
    .array(
      z.strictObject({
        tytul: text(80),
        zrodlo: text(80),
        status: z.enum(["ok", "error", "info"]),
        wartosc: text(500),
        szczegoly: z.array(text(300)).max(6),
        komunikat: text(300).optional(),
      }),
    )
    .min(1)
    .max(5),
});

export type TravelSummaryRequest = z.infer<typeof travelSummaryRequestSchema>;

// Nazwy źródeł, których zabrakło, bo nie odpowiedziały (status „error”). Karty „info” (np. waluta Polski)
// to nie awaria, tylko brak sensu pytania.
export function missingSources(request: TravelSummaryRequest): string[] {
  return request.karty
    .filter((card) => card.status === "error")
    .map((card) => `${card.tytul} (${card.zrodlo})`); // karty bez danych mają podstawowy tytuł, np. „Waluty”
}

export function formatCardsForModel(request: TravelSummaryRequest): string {
  const lines = request.karty.map((card) => {
    if (card.status === "error") {
      return `- ${card.tytul}: BRAK DANYCH, źródło ${card.zrodlo} nie odpowiedziało (${card.komunikat ?? "nie udało się pobrać"})`;
    }
    if (card.status === "info") {
      return `- ${card.tytul}: NIE DOTYCZY (${card.komunikat ?? "brak danych z oczywistego powodu"})`;
    }
    const details = card.szczegoly.length > 0 ? `; ${card.szczegoly.join("; ")}` : "";
    return `- ${card.tytul}: ${card.wartosc}${details}`;
  });
  const missing = missingSources(request);
  const missingLine = missing.length > 0 ? `\nBrakujące źródła: ${missing.join(", ")}` : "";
  return `Cel podróży: ${request.miasto}\nData wyjazdu: ${request.data}\nDane z kart:\n${lines.join("\n")}${missingLine}`;
}

export async function runTravelSummary(options: {
  request: TravelSummaryRequest;
  apiKey: string;
  model: string;
  signal?: AbortSignal;
}): Promise<TravelSummaryResponse> {
  // Bez żadnych danych nie ma czego podsumowywać: nie pytamy modelu (żeby niczego nie zmyślił).
  if (!options.request.karty.some((card) => card.status === "ok")) {
    return {
      ok: true,
      summary: "Nie udało się pobrać żadnych danych, więc nie mam czego podsumować. Spróbuj odświeżyć za chwilę.",
    };
  }

  const openrouter = createOpenRouter({ apiKey: options.apiKey });
  try {
    const result = await generateText({
      model: openrouter(options.model),
      instructions: TRAVEL_SUMMARY_INSTRUCTIONS,
      messages: [{ role: "user", content: formatCardsForModel(options.request) }],
      abortSignal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(TIMEOUT_MS)])
        : AbortSignal.timeout(TIMEOUT_MS),
    });
    // Użycie tokenów z AI SDK (usage) trafia do wiersza api_usage tego wywołania (lib/usage-context.ts).
    addUsage(result.usage);
    const summary = result.text.trim();
    if (!summary) return { ok: false, error: "Agent nie napisał podsumowania. Spróbuj ponownie." };
    return { ok: true, summary };
  } catch (error) {
    console.error("Błąd podsumowania podróży:", error);
    return {
      ok: false,
      error: "Nie udało się przygotować podsumowania. Dane w kartach są poprawne; spróbuj odświeżyć za chwilę.",
    };
  }
}
