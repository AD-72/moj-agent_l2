import { generateText, Output } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { hasValidSession } from "@/lib/session";
import { analyzeRequestSchema, MAX_MESSAGE_LENGTH } from "@/lib/request-guard";
import { ANALYSIS_INSTRUCTIONS } from "@/lib/system-prompt";
import {
  analysisSchema,
  classifyAnalysisError,
  extractAnalysis,
  type AnalysisFailure,
} from "@/lib/analysis";

const TIMEOUT_MS = 60_000;

function fail(failure: AnalysisFailure) {
  return Response.json(
    { ok: false, error: { code: failure.code, message: failure.message } },
    { status: failure.status },
  );
}

// Tryb analizy wiadomości: structured output zamiast zwykłego tekstu.
// Ten plik działa tylko na serwerze — klucz nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED jakimkolwiek wywołaniem OpenRouter.
  if (!(await hasValidSession())) {
    return Response.json(
      { ok: false, error: { code: "unauthorized", message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie." } },
      { status: 401 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    return fail({
      code: "config",
      status: 500,
      message:
        "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
    });
  }

  let message: string;
  try {
    // Dozwolone jest tylko pole `message`; dodatkowe pola (np. send_now, role) kończą się odmową.
    message = analyzeRequestSchema.parse(await req.json()).message.trim();
  } catch {
    return fail({
      code: "bad_request",
      status: 400,
      message: "Nieprawidłowe żądanie: dozwolone jest wyłącznie pole message z tekstem wiadomości.",
    });
  }
  if (message.length === 0) {
    return fail({ code: "bad_request", status: 400, message: "Wiadomość do analizy jest pusta." });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return fail({
      code: "bad_request",
      status: 400,
      message: `Wiadomość jest za długa (maksymalnie ${MAX_MESSAGE_LENGTH} znaków).`,
    });
  }

  const openrouter = createOpenRouter({ apiKey });

  try {
    const result = await generateText({
      model: openrouter(model),
      // Instrukcja po stronie serwera; wiadomość klienta to tylko materiał do analizy.
      instructions: ANALYSIS_INSTRUCTIONS,
      messages: [{ role: "user", content: message }],
      output: Output.object({
        schema: analysisSchema,
        name: "message_analysis",
        description: "Analiza wiadomości klienta Pracowni z Oknem na Świat: kategoria, priorytet, szkic odpowiedzi i status sprawdzenia.",
      }),
      // Tylko dostawcy, którzy faktycznie obsługują response_format/json_schema.
      // Bez tego OpenRouter mógłby po cichu pominąć schemat.
      providerOptions: { openrouter: { provider: { require_parameters: true } } },
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // Druga, jawna walidacja po stronie serwera. Błędny wynik nigdy nie trafia do klienta.
    const checked = extractAnalysis(result);
    if (!checked.ok) {
      console.error("Analiza: wynik odrzucony przy walidacji serwera:", checked.failure.message);
      return fail(checked.failure);
    }
    return Response.json({ ok: true, result: checked.data });
  } catch (error) {
    console.error("Błąd analizy:", error);
    return fail(classifyAnalysisError(error));
  }
}
