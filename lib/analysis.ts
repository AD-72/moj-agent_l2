import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { z } from "zod";

// Schemat z materiałów: dokładnie 4 pola, brak pól dodatkowych.
// Uwaga: celowo bez .min()/.max() na tekście. Takie słowniki trafiałyby do schematu
// wysyłanego do modelu (minLength), a część dostawców odrzuca je w trybie strict.
// Dodatkowe reguły są sprawdzane po stronie serwera przez .refine() (nie trafiają do schematu).
export const CATEGORIES = ["sales", "support", "billing", "unknown"] as const;
export const PRIORITIES = ["normal", "high"] as const;
export const MAX_DRAFT_LENGTH = 2000;

export const analysisSchema = z.strictObject({
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  draft: z
    .string()
    .refine((s) => s.trim().length > 0, "draft nie może być pusty")
    .refine((s) => s.length <= MAX_DRAFT_LENGTH, `draft jest dłuższy niż ${MAX_DRAFT_LENGTH} znaków`),
  needs_review: z.boolean(),
});

export type Analysis = z.infer<typeof analysisSchema>;

export type AnalysisErrorCode =
  | "invalid_output" // brak pola, zły typ, niedozwolona kategoria, dodatkowe pole, zły JSON
  | "refused" // odmowa modelu / filtr treści
  | "truncated" // odpowiedź przerwana
  | "unsupported" // model lub konfiguracja nie obsługuje structured output
  | "provider_error" // błąd dostawcy (klucz, środki, limity, awaria)
  | "timeout"
  | "bad_request"
  | "blocked" // odpowiedź zablokowana przez filtr wyjścia (lib/output-filter.ts)
  | "rate_limited" // limit wywołań na godzinę (lib/usage-limit.ts)
  | "config";

export type AnalysisFailure = { code: AnalysisErrorCode; message: string; status: number };

// Weryfikacja surowych danych. Zwraca wynik albo opis błędu; nigdy "naprawionego" obiektu.
export function validateAnalysis(
  raw: unknown,
): { ok: true; data: Analysis } | { ok: false; failure: AnalysisFailure } {
  const parsed = analysisSchema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };
  return { ok: false, failure: invalidOutput(describeIssues(parsed.error, raw)) };
}

// Opis błędów walidacji. Rozróżnia "brak pola" od "zły typ" po surowych danych,
// bo Zod nie przekazuje wartości wejściowej w błędzie.
function describeIssues(error: z.ZodError, raw: unknown): string {
  const isObject = typeof raw === "object" && raw !== null && !Array.isArray(raw);
  if (!isObject) return "wynik nie jest obiektem JSON";
  const record = raw as Record<string, unknown>;
  const parts = error.issues.slice(0, 5).map((issue) => {
    if (issue.code === "unrecognized_keys") return `dodatkowe pole: ${issue.keys.join(", ")}`;
    const key = issue.path.length > 0 ? String(issue.path[0]) : "(cały wynik)";
    if (issue.path.length > 0 && !(key in record)) return `brak pola: ${key}`;
    if (issue.code === "invalid_type") return `zły typ pola: ${key}`;
    if (issue.code === "invalid_value") return `niedozwolona wartość pola: ${key}`;
    return `${key}: ${issue.message}`;
  });
  return parts.join("; ");
}

function invalidOutput(details: string): AnalysisFailure {
  return {
    code: "invalid_output",
    status: 502,
    message: `Model zwrócił wynik niezgodny ze schematem (${details}). Wynik nie został pokazany. Spróbuj ponownie.`,
  };
}

// Powód zakończenia odpowiedzi inny niż normalny koniec = brak wiarygodnego wyniku.
export function failureForFinishReason(finish: string | undefined): AnalysisFailure | null {
  if (finish === "content-filter") {
    return {
      code: "refused",
      status: 422,
      message: "Model odmówił analizy tej wiadomości (filtr treści). Wynik nie został utworzony.",
    };
  }
  if (finish === "length") {
    return {
      code: "truncated",
      status: 502,
      message: "Odpowiedź modelu została ucięta (limit długości), więc wynik jest niekompletny i nie został pokazany.",
    };
  }
  if (finish === "interrupted" || finish === "error") {
    return {
      code: "truncated",
      status: 502,
      message: "Odpowiedź modelu została przerwana przed końcem. Wynik nie został pokazany. Spróbuj ponownie.",
    };
  }
  return null;
}

// Wspólna ścieżka dla endpointu i testów: najpierw powód zakończenia, potem walidacja.
// Dostęp do result.output (getter) może rzucić błąd. Wtedy też zwracamy błąd, nie wynik.
export function extractAnalysis(result: {
  finishReason: string | undefined;
  readonly output: unknown;
}): { ok: true; data: Analysis } | { ok: false; failure: AnalysisFailure } {
  const byFinish = failureForFinishReason(result.finishReason);
  if (byFinish) return { ok: false, failure: byFinish };
  try {
    return validateAnalysis(result.output);
  } catch (error) {
    return { ok: false, failure: classifyAnalysisError(error) };
  }
}

const UNSUPPORTED_HINT =
  "Ustawiony model lub jego dostawca nie obsługuje trybu structured output (response_format z json_schema). " +
  "Zmień OPENROUTER_MODEL w .env.local (i na Vercel) na model z obsługą „structured outputs” " +
  "(na stronie modelu w OpenRouter szukaj tego parametru) i uruchom serwer ponownie. " +
  "Model zmieniasz Ty, aplikacja niczego nie podmienia.";

// Limit wydatków klucza OpenRouter (np. dzienny): dostawca odpowiada kodem 403 z treścią „Key limit exceeded”, więc to NIE jest
// zły klucz. Zwraca komunikat po polsku z kwotami i datą odnowienia albo null, gdy odpowiedź nie dotyczy limitu klucza.
// Adresu zarządzania kluczem z odpowiedzi nie powtarzamy.
export function describeKeyLimit(responseBody: unknown): string | null {
  if (typeof responseBody !== "string") return null;
  let error: { message?: unknown; metadata?: { limit_source?: unknown; limit_usd?: unknown; spend_usd?: unknown; resets_at?: unknown } } | undefined;
  try {
    error = (JSON.parse(responseBody) as { error?: typeof error }).error;
  } catch {
    return /key limit exceeded/i.test(responseBody) ? KEY_LIMIT_FALLBACK : null;
  }
  const message = typeof error?.message === "string" ? error.message : "";
  const meta = error?.metadata;
  if (!/key limit exceeded/i.test(message) && meta?.limit_source !== "openrouter_key_limit") return null;

  const money = (value: unknown) => (typeof value === "number" ? value.toFixed(2).replace(".", ",") : null);
  const spent = money(meta?.spend_usd);
  const limit = money(meta?.limit_usd);
  const usage = spent && limit ? ` (zużyto ${spent} z ${limit} USD)` : "";
  const resets = typeof meta?.resets_at === "string" ? new Date(meta.resets_at) : null;
  const when =
    resets && !Number.isNaN(resets.getTime())
      ? ` Limit odnowi się ${resets.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" })}.`
      : "";
  return `Limit wydatków klucza OpenRouter został wyczerpany${usage}.${when} Podnieś limit tego klucza w ustawieniach OpenRouter (openrouter.ai/settings/keys) albo spróbuj później.`;
}

const KEY_LIMIT_FALLBACK =
  "Limit wydatków klucza OpenRouter został wyczerpany. Podnieś limit tego klucza w ustawieniach OpenRouter (openrouter.ai/settings/keys) albo spróbuj później.";

// Zamienia błąd SDK / dostawcy na czytelny komunikat. Szczegóły idą tylko do logu serwera.
export function classifyAnalysisError(error: unknown): AnalysisFailure {
  if (NoObjectGeneratedError.isInstance(error)) {
    const byFinish = failureForFinishReason(error.finishReason);
    if (byFinish) return byFinish;
    if (!error.text || error.text.trim() === "") {
      return {
        code: "refused",
        status: 422,
        message:
          "Model zwrócił pustą odpowiedź (możliwa odmowa lub brak obsługi structured output). Wynik nie został utworzony.",
      };
    }
    return invalidOutput(
      error.cause instanceof Error && error.cause.name.includes("JSON")
        ? "odpowiedź nie jest poprawnym JSON"
        : "odpowiedź nie przechodzi walidacji schematu",
    );
  }

  if (NoOutputGeneratedError.isInstance(error)) {
    return { code: "truncated", status: 502, message: "Model nie zakończył odpowiedzi. Wynik nie został pokazany." };
  }

  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    const text = `${error.message} ${typeof error.responseBody === "string" ? error.responseBody : ""}`.toLowerCase();
    const mentionsFormat = /response_format|structured|json_schema|json schema|support.*parameter|parameter.*support/.test(text);
    if (mentionsFormat || status === 404) {
      return { code: "unsupported", status: 422, message: UNSUPPORTED_HINT };
    }
    if (status === 402) {
      return {
        code: "provider_error",
        status: 502,
        message: "Dostawca odrzucił żądanie: brak środków na koncie OpenRouter. Doładuj konto lub wybierz tańszy model.",
      };
    }
    // Limit wydatków klucza to kod 403 albo 402 z treścią o limicie: pokazujemy właściwą przyczynę zamiast „zły klucz”.
    const keyLimit = (status === 403 || status === 402) ? describeKeyLimit(error.responseBody) : null;
    if (keyLimit) return { code: "provider_error", status: 503, message: keyLimit };
    if (status === 401 || status === 403) {
      return {
        code: "provider_error",
        status: 502,
        message: "Dostawca odrzucił klucz API. Sprawdź OPENROUTER_API_KEY na serwerze.",
      };
    }
    if (status === 429) {
      return {
        code: "provider_error",
        status: 503,
        message: "Dostawca ogranicza liczbę zapytań (429). Odczekaj chwilę i spróbuj ponownie.",
      };
    }
    return {
      code: "provider_error",
      status: 502,
      message: `Błąd dostawcy modelu${status ? ` (HTTP ${status})` : ""}. Spróbuj ponownie za chwilę.`,
    };
  }

  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { code: "timeout", status: 504, message: "Model nie odpowiedział w wyznaczonym czasie. Spróbuj ponownie." };
  }

  return {
    code: "provider_error",
    status: 502,
    message: "Nie udało się połączyć z modelem. Spróbuj ponownie za chwilę.",
  };
}
