import { generateText, Output } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { addUsage } from "@/lib/usage-context";
import { analysisSchema, classifyAnalysisError, extractAnalysis, type AnalysisFailure } from "@/lib/analysis";
import { OUTPUT_BLOCKED_TEXT, describeBlockReason, findBlockedOutput, textsOf } from "@/lib/output-filter";
import { logSecurityEvent, type SecurityUser } from "@/lib/security-log";
import { MAX_MESSAGE_LENGTH } from "@/lib/request-guard";
import { ANALYSIS_INSTRUCTIONS } from "@/lib/system-prompt";

const TIMEOUT_MS = 60_000;

export function analysisFail(failure: AnalysisFailure) {
  return Response.json({ ok: false, error: { code: failure.code, message: failure.message } }, { status: failure.status });
}

// Tryb "analyze": wynik strukturalny (structured output) walidowany po stronie serwera.
// Wywoływane dopiero po sprawdzeniu sesji. Zawsze zwraca JSON { ok, result | error }.
export async function runAnalysis(options: { message: string; apiKey: string; model: string; user?: SecurityUser }): Promise<Response> {
  const message = options.message.trim();
  if (message.length === 0) {
    return analysisFail({ code: "bad_request", status: 400, message: "Wiadomość do analizy jest pusta." });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return analysisFail({
      code: "bad_request",
      status: 400,
      message: `Wiadomość jest za długa (maksymalnie ${MAX_MESSAGE_LENGTH} znaków).`,
    });
  }

  const openrouter = createOpenRouter({ apiKey: options.apiKey });

  try {
    const result = await generateText({
      model: openrouter(options.model),
      // Instrukcja po stronie serwera; wiadomość klienta to tylko materiał do analizy.
      instructions: ANALYSIS_INSTRUCTIONS,
      messages: [{ role: "user", content: message }],
      output: Output.object({
        schema: analysisSchema,
        name: "message_analysis",
        description:
          "Analiza wiadomości klienta Pracowni z Oknem na Świat: kategoria, priorytet, szkic odpowiedzi i status sprawdzenia.",
      }),
      // Tylko dostawcy, którzy faktycznie obsługują response_format/json_schema.
      // Bez tego OpenRouter mógłby po cichu pominąć schemat.
      providerOptions: { openrouter: { provider: { require_parameters: true } } },
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // Druga, jawna walidacja po stronie serwera. Błędny wynik nigdy nie trafia do klienta.
    // Użycie tokenów z AI SDK (usage) trafia do wiersza api_usage tego wywołania (lib/usage-context.ts).
    addUsage(result.usage);
    const checked = extractAnalysis(result);
    if (!checked.ok) {
      console.error("Analiza: wynik odrzucony przy walidacji serwera:", checked.failure.message);
      return analysisFail(checked.failure);
    }
    // Filtr wyjścia: wynik ze znacznikiem albo fragmentem instrukcji agenta nie trafia do przeglądarki (lib/output-filter.ts).
    const leak = findBlockedOutput(textsOf(checked.data));
    if (leak) {
      console.error(`Filtr wyjścia (analiza): wynik zablokowany (powód: ${leak}).`);
      await logSecurityEvent(options.user ?? null, "zatrzymana odpowiedź", `analiza: ${describeBlockReason(leak)}`);
      return analysisFail({ code: "blocked", status: 422, message: OUTPUT_BLOCKED_TEXT });
    }
    return Response.json({ ok: true, result: checked.data });
  } catch (error) {
    console.error("Błąd analizy:", error);
    return analysisFail(classifyAnalysisError(error));
  }
}
