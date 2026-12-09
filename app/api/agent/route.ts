import { convertToModelMessages, generateText, isStepCount, Output, streamText } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  analysisSchema,
  classifyAnalysisError,
  extractAnalysis,
  type AnalysisFailure,
} from "@/lib/analysis";
import { katalogKsiazekTool } from "@/lib/books-tool";
import { kalkulatorTool } from "@/lib/calculator-tool";
import type { AgentStopReason, ChatMessage } from "@/lib/chat-types";
import { walutyTool } from "@/lib/currency-tool";
import { createDiagnosticsTool } from "@/lib/diagnostics-tool";
import { swietaTool } from "@/lib/holidays-tool";
import { createImageTool, generateBrandedImage } from "@/lib/image-tool";
import { notatkiTool } from "@/lib/notes-tool";
import { wycenaZajecTool } from "@/lib/pricing-tool";
import {
  agentAnalyzeRequestSchema,
  agentImageRequestSchema,
  findForbiddenChatContent,
  MAX_MESSAGE_LENGTH,
} from "@/lib/request-guard";
import { kalendarzFeriiIWakacjiTool } from "@/lib/school-holidays-tool";
import { hasValidSession } from "@/lib/session";
import { ANALYSIS_INSTRUCTIONS, CHAT_INSTRUCTIONS } from "@/lib/system-prompt";
import { czasTool } from "@/lib/time-tool";
import { pogodaTool } from "@/lib/weather-tool";
import { wikipediaTool } from "@/lib/wikipedia-tool";

const ANALYZE_TIMEOUT_MS = 60_000;
const CHAT_TIMEOUT_MS = 60_000;
const MAX_CHAT_STEPS = 6;
const MAX_TOOL_CALLS = 16;

function failJson(failure: AnalysisFailure) {
  return Response.json(
    { ok: false, error: { code: failure.code, message: failure.message } },
    { status: failure.status },
  );
}

// Wspólny endpoint agenta: mode "chat" (streaming + multi-tool) oraz mode "analyze" (JSON).
// Ten plik działa wyłącznie po stronie serwera — klucz OpenRouter nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED jakimkolwiek wywołaniem OpenRouter.
  if (!(await hasValidSession())) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "unauthorized",
          message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie.",
        },
      },
      { status: 401 },
    );
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    return failJson({
      code: "config",
      status: 500,
      message:
        "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      { status: 400 },
    );
  }

  if (typeof rawBody !== "object" || rawBody === null) {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Żądanie musi być obiektem JSON." } },
      { status: 400 },
    );
  }

  const mode = (rawBody as { mode?: unknown }).mode;
  const openrouter = createOpenRouter({ apiKey });

  if (mode === "analyze") {
    const parsed = agentAnalyzeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      console.error("Analiza (/api/agent): nieprawidłowe żądanie:", parsed.error.issues);
      return failJson({
        code: "bad_request",
        status: 400,
        message: "Nieprawidłowe żądanie: dozwolone są wyłącznie pola mode (\"analyze\") i message.",
      });
    }
    const message = parsed.data.message.trim();

    if (message.length === 0) {
      return failJson({ code: "bad_request", status: 400, message: "Wiadomość do analizy jest pusta." });
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return failJson({
        code: "bad_request",
        status: 400,
        message: `Wiadomość jest za długa (maksymalnie ${MAX_MESSAGE_LENGTH} znaków).`,
      });
    }

    try {
      const result = await generateText({
        model: openrouter(model),
        // Instrukcja po stronie serwera; wiadomość klienta to tylko materiał do analizy.
        instructions: ANALYSIS_INSTRUCTIONS,
        messages: [{ role: "user", content: message }],
        output: Output.object({
          schema: analysisSchema,
          name: "message_analysis",
          description:
            "Analiza wiadomości klienta Pracowni z Oknem na Świat: kategoria, priorytet, szkic odpowiedzi i status sprawdzenia.",
        }),
        providerOptions: { openrouter: { provider: { require_parameters: true } } },
        abortSignal: AbortSignal.timeout(ANALYZE_TIMEOUT_MS),
      });

      const checked = extractAnalysis(result);
      if (!checked.ok) {
        console.error("Analiza (/api/agent): wynik odrzucony:", checked.failure.message);
        return failJson(checked.failure);
      }
      return Response.json({ ok: true, result: checked.data });
    } catch (error) {
      console.error("Błąd analizy (/api/agent):", error);
      return failJson(classifyAnalysisError(error));
    }
  }

  if (mode === "chat") {
    const messages = (rawBody as { messages?: unknown }).messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return new Response("Nieprawidłowe żądanie: brak wiadomości.", {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    // Przeglądarka nie może podać roli "system" ani fałszywych części w wiadomościach użytkownika.
    const forbidden = findForbiddenChatContent(messages);
    if (forbidden) {
      return new Response(`Nieprawidłowe żądanie: ${forbidden}.`, {
        status: 400,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    const baseTools = {
      pogoda: pogodaTool,
      waluty: walutyTool,
      swieta: swietaTool,
      wikipedia: wikipediaTool,
      kalkulator: kalkulatorTool,
      czas: czasTool,
      notatki: notatkiTool,
      katalogKsiazek: katalogKsiazekTool,
      wycenaZajec: wycenaZajecTool,
      kalendarzFeriiIWakacji: kalendarzFeriiIWakacjiTool,
      wygenerujObraz: createImageTool(apiKey),
      webSearch: openrouter.tools.webSearch({ maxResults: 3, engine: "native" }),
    };

    const tools = {
      ...baseTools,
      diagnostyka: createDiagnosticsTool({
        model,
        toolNames: [...Object.keys(baseTools), "diagnostyka"],
        maxSteps: MAX_CHAT_STEPS,
      }),
    };

    const startedAt = Date.now();
    const modelMessages = await convertToModelMessages(messages as ChatMessage[], { tools });

    const result = streamText({
      model: openrouter(model),
      messages: modelMessages,
      instructions: CHAT_INSTRUCTIONS,
      tools,
      stopWhen: [
        isStepCount(MAX_CHAT_STEPS),
        ({ steps }) =>
          steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= MAX_TOOL_CALLS,
      ],
      abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]),
    });

    let stepCount = 0;
    let toolCallCount = 0;
    let lastFinishReason: string | undefined;
    let hasText = false;

    return result.toUIMessageStreamResponse<ChatMessage>({
      sendSources: true,
      messageMetadata: ({ part }) => {
        if (part.type === "text-delta" && part.text.length > 0) {
          hasText = true;
          return undefined;
        }
        if (part.type === "tool-call") {
          toolCallCount += 1;
          return undefined;
        }
        if (part.type === "finish-step") {
          stepCount += 1;
          lastFinishReason = part.finishReason;
          return part.response.modelId ? { modelId: part.response.modelId } : undefined;
        }
        if (part.type === "finish") {
          const durationMs = Date.now() - startedAt;
          let stopReason: AgentStopReason | undefined;
          if (toolCallCount >= MAX_TOOL_CALLS && (lastFinishReason === "tool-calls" || !hasText)) {
            stopReason = "tool_limit";
          } else if (stepCount >= MAX_CHAT_STEPS && (lastFinishReason === "tool-calls" || !hasText)) {
            stopReason = "step_limit";
          }
          return {
            retrievedAt: new Date().toISOString(),
            stepCount,
            toolCallCount,
            durationMs,
            maxSteps: MAX_CHAT_STEPS,
            ...(stopReason ? { stopReason } : {}),
          };
        }
        return undefined;
      },
      onError: (error) => {
        console.error("Błąd agenta (/api/agent):", error);
        if (error instanceof Error && error.name === "TimeoutError") {
          return "Przekroczono limit czasu 60 sekund na zadanie. Spróbuj zawęzić pytanie.";
        }
        return "Model nie odpowiedział. Sprawdź klucz, nazwę modelu i środki na koncie OpenRouter.";
      },
    });
  }

  if (mode === "image") {
    const parsed = agentImageRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return Response.json(
        {
          ok: false,
          error: {
            message: 'Nieprawidłowe żądanie: dozwolone są wyłącznie pola mode ("image") i prompt.',
          },
        },
        { status: 400 },
      );
    }

    const generated = await generateBrandedImage({ apiKey, prompt: parsed.data.prompt });
    if (!generated.ok) {
      return Response.json({ ok: false, error: { message: generated.blad } }, { status: generated.status });
    }

    return Response.json({
      ok: true,
      image: { dataUrl: generated.dataUrl, mediaType: generated.mediaType },
      modelId: generated.modelId,
      brandStyle: generated.brandStyle,
    });
  }

  return Response.json(
    {
      ok: false,
      error: {
        code: "bad_request",
        message: 'Nieobsługiwany tryb żądania: podaj mode "chat", "analyze" albo "image".',
      },
    },
    { status: 400 },
  );
}
