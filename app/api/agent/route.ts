import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateText,
  isStepCount,
  Output,
} from "ai";

export const maxDuration = 60;
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  analysisSchema,
  classifyAnalysisError,
  extractAnalysis,
  type AnalysisFailure,
} from "@/lib/analysis";
import { katalogKsiazekTool } from "@/lib/books-tool";
import { kalkulatorTool } from "@/lib/calculator-tool";
import {
  normalizeConversationId,
  type AgentStopReason,
  type ChatMessage,
} from "@/lib/chat-types";
import {
  conversationExists,
  createConversation,
  extractPersistableContent,
  fallbackTitleFromText,
  saveTurnMessages,
  updateConversationTitle,
} from "@/lib/conversations";
import { walutyTool } from "@/lib/currency-tool";
import { createDiagnosticsTool } from "@/lib/diagnostics-tool";
import { swietaTool } from "@/lib/holidays-tool";
import { createImageTool, generateBrandedImage } from "@/lib/image-tool";
import { createNotatkiTool } from "@/lib/notes-tool";
import { createSearchKnowledgeTool } from "@/lib/knowledge-tool";
import { wycenaZajecTool } from "@/lib/pricing-tool";
import { formatProfileForInstructions, getProfile } from "@/lib/profile";
import { createZapiszProfilTool } from "@/lib/profile-tool";
import {
  agentAnalyzeRequestSchema,
  agentImageRequestSchema,
  findForbiddenChatContent,
  MAX_MESSAGE_LENGTH,
} from "@/lib/request-guard";
import { kalendarzFeriiIWakacjiTool } from "@/lib/school-holidays-tool";
import {
  BLOCKED_OUTPUT_MESSAGE,
  checkOutputSafety,
  validateChatInput,
} from "@/lib/security-rules";
import {
  checkAndRecordApiUsage,
  extractTokenUsage,
  finalizeApiUsage,
  logSecurityEvent,
} from "@/lib/security-store";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";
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

// Po pierwszej odpowiedzi nadaje rozmowie krótki tytuł (3–5 słów) w stylu Pracowni z Oknem na Świat.
async function generateConversationTitle(params: {
  openrouter: ReturnType<typeof createOpenRouter>;
  model: string;
  userText: string;
  assistantText: string;
}): Promise<string | null> {
  const userSnippet = params.userText.slice(0, 300);
  const assistantSnippet = params.assistantText.slice(0, 300);
  if (!userSnippet && !assistantSnippet) return null;

  try {
    const titleResult = await generateText({
      model: params.openrouter(params.model),
      instructions:
        "Nadajesz krótkie tytuły rozmowom w biurze Pracowni z Oknem na Świat (korepetycje, egzaminy, konkursy i olimpiady). Napisz wyłącznie 3 do 5 słów po polsku, ciepło i rzeczowo, bez cudzysłowów, myślników na początku ani kropki na końcu.",
      messages: [
        {
          role: "user",
          content: `Wiadomość: ${userSnippet || "[obraz]"}\nOdpowiedź: ${assistantSnippet || "[obraz]"}`,
        },
      ],
      abortSignal: AbortSignal.timeout(8_000),
    });
    const cleaned = titleResult.text
      .replace(/[\r\n"„”]+/g, " ")
      .replace(/[.!?]+$/, "")
      .trim();
    return cleaned.length > 0 ? cleaned.slice(0, 120) : null;
  } catch (error) {
    console.error("Nie udało się wygenerować tytułu rozmowy (/api/agent):", error);
    return null;
  }
}

// Wspólny endpoint agenta: mode "chat" (streaming + multi-tool) oraz mode "analyze" (JSON).
// Ten plik działa wyłącznie po stronie serwera — klucz OpenRouter nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja i klient RLS są tworzone raz na początku żądania (zanim dotkniemy bazy lub OpenRouter).
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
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
  const { supabase } = auth;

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
  const userCtx = { userId: auth.user.id, userEmail: auth.user.email ?? null };

  // Limit wywołań (godzinowy i dzienny tokenów) sprawdzamy PRZED walidacją treści i wywołaniem modelu,
  // aby wielokrotne odrzucone próby nadal zliczały się do limitu godzinowego.
  let usageId: number | null = null;
  if (mode === "analyze" || mode === "chat" || mode === "image") {
    const limitCheck = await checkAndRecordApiUsage({
      userId: auth.user.id,
      userEmail: auth.user.email ?? null,
      endpoint: `/api/agent:${mode}`,
      model: mode === "image" ? "image" : model,
    });
    if (!limitCheck.allowed) {
      if (mode === "chat") {
        return new Response(limitCheck.message, {
          status: limitCheck.status,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      return Response.json(
        { ok: false, error: { code: limitCheck.code, message: limitCheck.message } },
        { status: limitCheck.status },
      );
    }
    usageId = limitCheck.usageId;
  }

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

    const inputCheck = validateChatInput(message);
    if (!inputCheck.ok) {
      await logSecurityEvent({
        userId: auth.user.id,
        userEmail: auth.user.email ?? null,
        kind: "odrzucone wejście",
        reason: inputCheck.reason,
      });
      return failJson({
        code: "bad_request",
        status: 400,
        message: inputCheck.userMessage,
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

      if (usageId !== null) {
        await finalizeApiUsage(usageId, {
          model: result.finalStep?.response?.modelId ?? model,
          ...extractTokenUsage(result.totalUsage),
        });
      }

      const checked = extractAnalysis(result);
      if (!checked.ok) {
        console.error("Analiza (/api/agent): wynik odrzucony:", checked.failure.message);
        return failJson(checked.failure);
      }

      if (usageId !== null && checked.data.category === "sales") {
        await finalizeApiUsage(usageId, {
          endpoint: "/api/agent:analyze|zapytanie_o_zajecia",
          model: result.finalStep?.response?.modelId ?? model,
          ...extractTokenUsage(result.totalUsage),
        });
      }

      const outputSafety = checkOutputSafety(checked.data.draft);
      if (!outputSafety.safe) {
        await logSecurityEvent({
          userId: auth.user.id,
          userEmail: auth.user.email ?? null,
          kind: "zatrzymana odpowiedź",
          reason: outputSafety.reason,
        });
        return Response.json({
          ok: true,
          result: { ...checked.data, draft: BLOCKED_OUTPUT_MESSAGE },
        });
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

    const rawConversationId = (rawBody as { conversationId?: unknown }).conversationId;
    let requestedConversationId: string | null = null;
    if (rawConversationId !== undefined && rawConversationId !== null) {
      const normalized = normalizeConversationId(rawConversationId);
      if (!normalized) {
        return new Response("Nieprawidłowy identyfikator rozmowy.", {
          status: 400,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      requestedConversationId = normalized;
    }

    const typedMessages = messages as ChatMessage[];
    let lastUserIdx = -1;
    for (let i = typedMessages.length - 1; i >= 0; i -= 1) {
      if (typedMessages[i]?.role === "user") {
        lastUserIdx = i;
        break;
      }
    }
    const lastUserMessage = lastUserIdx >= 0 ? typedMessages[lastUserIdx] : undefined;

    const extractRawUserText = (msg: ChatMessage | undefined): string => {
      if (!msg || !Array.isArray(msg.parts)) return "";
      return msg.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text" && typeof p.text === "string")
        .map((p) => p.text)
        .join("\n")
        .trim();
    };
    const hasFilePart = (msg: ChatMessage | undefined): boolean => {
      if (!msg || !Array.isArray(msg.parts)) return false;
      return msg.parts.some((p) => p.type === "file");
    };

    const lastUserRawText = extractRawUserText(lastUserMessage);
    if (lastUserRawText.length > 0 || !hasFilePart(lastUserMessage)) {
      const inputCheck = validateChatInput(lastUserRawText);
      if (!inputCheck.ok) {
        await logSecurityEvent({
          userId: auth.user.id,
          userEmail: auth.user.email ?? null,
          kind: "odrzucone wejście",
          reason: inputCheck.reason,
        });
        return new Response(inputCheck.userMessage, {
          status: 400,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    }

    // Pomijamy wcześniejsze wiadomości użytkownika odrzucone przez filtr, aby nie blokowały kolejnych pytań.
    const sanitizedMessages = typedMessages.filter((msg, idx) => {
      if (msg.role !== "user" || idx === lastUserIdx) return true;
      const text = extractRawUserText(msg);
      if (!text) return hasFilePart(msg);
      return validateChatInput(text).ok;
    });

    const lastUserContent = lastUserMessage
      ? extractPersistableContent(
          lastUserMessage as unknown as { parts?: ReadonlyArray<Record<string, unknown>> },
        )
      : "";

    let activeConversationId: string | undefined;
    let isNewConversation = false;
    if (isPublicSupabaseConfigured()) {
      try {
        if (requestedConversationId !== null) {
          const exists = await conversationExists(requestedConversationId, supabase);
          if (!exists) {
            return new Response("Nie znaleziono wybranej rozmowy.", {
              status: 404,
              headers: { "Content-Type": "text/plain; charset=utf-8" },
            });
          }
          activeConversationId = requestedConversationId;
        } else {
          activeConversationId = await createConversation(
            fallbackTitleFromText(lastUserContent || "Nowa rozmowa"),
            supabase,
          );
          isNewConversation = true;
        }
      } catch (dbError) {
        console.error("Błąd inicjalizacji rozmowy w Supabase:", dbError);
        return new Response("Nie udało się zapisać rozmowy w bazie danych.", {
          status: 500,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
    }

    const baseTools = {
      pogoda: pogodaTool,
      waluty: walutyTool,
      swieta: swietaTool,
      wikipedia: wikipediaTool,
      kalkulator: kalkulatorTool,
      czas: czasTool,
      notatki: createNotatkiTool(supabase, userCtx),
      katalogKsiazek: katalogKsiazekTool,
      wycenaZajec: wycenaZajecTool,
      kalendarzFeriiIWakacji: kalendarzFeriiIWakacjiTool,
      wygenerujObraz: createImageTool(apiKey),
      zapiszProfil: createZapiszProfilTool(supabase, userCtx),
      searchKnowledge: createSearchKnowledgeTool(supabase),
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

    let userProfileBlock = "";
    try {
      const profile = await getProfile(supabase);
      userProfileBlock = formatProfileForInstructions(profile);
    } catch (profileError) {
      console.error("Błąd odczytu profilu w /api/agent:", profileError);
    }

    const instructionsWithProfile = userProfileBlock
      ? `${CHAT_INSTRUCTIONS}\n\n${userProfileBlock}`
      : CHAT_INSTRUCTIONS;

    const startedAt = Date.now();
    const modelMessages = await convertToModelMessages(sanitizedMessages, { tools });

    // Zbieramy pełną odpowiedź przez generateText, aby filtr wyjścia sprawdził całość
    // ZANIM jakikolwiek znak trafi do przeglądarki lub do bazy danych.
    let result;
    try {
      result = await generateText({
        model: openrouter(model),
        messages: modelMessages,
        instructions: instructionsWithProfile,
        tools,
        stopWhen: [
          isStepCount(MAX_CHAT_STEPS),
          ({ steps }) =>
            steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= MAX_TOOL_CALLS,
        ],
        abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(CHAT_TIMEOUT_MS)]),
      });
    } catch (error) {
      console.error("Błąd agenta (/api/agent):", error);
      if (error instanceof Error && error.name === "TimeoutError") {
        return new Response(
          "Przekroczono limit czasu 60 sekund na zadanie. Spróbuj zawęzić pytanie.",
          { status: 504, headers: { "Content-Type": "text/plain; charset=utf-8" } },
        );
      }
      return new Response(
        "Model nie odpowiedział. Sprawdź klucz, nazwę modelu i środki na koncie OpenRouter.",
        { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }

    const resolvedModelId = result.finalStep?.response?.modelId ?? model;
    let chatUsageEndpoint: string | undefined;
    const pricingCall = result.steps
      .flatMap((step) => step.toolCalls)
      .find((tc) => tc.toolName === "wycenaZajec");
    if (pricingCall) {
      const rawKind =
        typeof pricingCall.input === "object" && pricingCall.input !== null
          ? (pricingCall.input as { rodzaj?: unknown }).rodzaj
          : undefined;
      const safeKind =
        rawKind === "korepetycyjne" ||
        rawKind === "egzaminacyjne" ||
        rawKind === "konkursowe"
          ? rawKind
          : "inne";
      chatUsageEndpoint = `/api/agent:chat|zapytanie_o_zajecia:${safeKind}`;
    }

    if (usageId !== null) {
      await finalizeApiUsage(usageId, {
        endpoint: chatUsageEndpoint,
        model: resolvedModelId,
        ...extractTokenUsage(result.totalUsage),
      });
    }

    const stepCount = result.steps.length;
    const toolCallCount = result.steps.reduce((sum, step) => sum + step.toolCalls.length, 0);
    const durationMs = Date.now() - startedAt;
    const lastFinishReason = result.finishReason;
    const rawText = result.text ?? "";
    const hasText = rawText.length > 0;

    let stopReason: AgentStopReason | undefined;
    if (toolCallCount >= MAX_TOOL_CALLS && (lastFinishReason === "tool-calls" || !hasText)) {
      stopReason = "tool_limit";
    } else if (stepCount >= MAX_CHAT_STEPS && (lastFinishReason === "tool-calls" || !hasText)) {
      stopReason = "step_limit";
    }

    const finishMetadata = {
      ...(activeConversationId !== undefined ? { conversationId: activeConversationId } : {}),
      modelId: resolvedModelId,
      retrievedAt: new Date().toISOString(),
      stepCount,
      toolCallCount,
      durationMs,
      maxSteps: MAX_CHAT_STEPS,
      ...(stopReason ? { stopReason } : {}),
    };

    const outputSafety = checkOutputSafety(rawText);
    if (!outputSafety.safe) {
      await logSecurityEvent({
        userId: auth.user.id,
        userEmail: auth.user.email ?? null,
        kind: "zatrzymana odpowiedź",
        reason: outputSafety.reason,
      });

      if (activeConversationId !== undefined && isPublicSupabaseConfigured()) {
        try {
          await saveTurnMessages(
            {
              conversationId: activeConversationId,
              userContent: lastUserContent,
              assistantContent: BLOCKED_OUTPUT_MESSAGE,
            },
            supabase,
          );
        } catch (dbError) {
          console.error("Błąd zapisu zablokowanej wiadomości w Supabase:", dbError);
        }
      }

      return createUIMessageStreamResponse({
        stream: createUIMessageStream<ChatMessage>({
          execute: ({ writer }) => {
            writer.write({
              type: "start",
              messageMetadata:
                activeConversationId !== undefined ? { conversationId: activeConversationId } : undefined,
            });
            writer.write({ type: "text-start", id: "blocked-output-0" });
            writer.write({ type: "text-delta", id: "blocked-output-0", delta: BLOCKED_OUTPUT_MESSAGE });
            writer.write({ type: "text-end", id: "blocked-output-0" });
            writer.write({
              type: "finish",
              finishReason: "stop",
              messageMetadata: finishMetadata,
            });
          },
        }),
      });
    }

    if (activeConversationId !== undefined && isPublicSupabaseConfigured()) {
      try {
        await saveTurnMessages(
          {
            conversationId: activeConversationId,
            userContent: lastUserContent,
            assistantContent: rawText,
          },
          supabase,
        );
        if (isNewConversation && rawText) {
          const aiTitle = await generateConversationTitle({
            openrouter,
            model,
            userText: lastUserContent,
            assistantText: rawText,
          });
          if (aiTitle) {
            await updateConversationTitle(activeConversationId, aiTitle, supabase);
          }
        }
      } catch (dbError) {
        console.error("Błąd zapisu wiadomości w Supabase:", dbError);
      }
    }

    const completedResult = result;
    return createUIMessageStreamResponse({
      stream: createUIMessageStream<ChatMessage>({
        execute: ({ writer }) => {
          writer.write({
            type: "start",
            messageMetadata:
              activeConversationId !== undefined ? { conversationId: activeConversationId } : undefined,
          });

          for (const step of completedResult.steps) {
            writer.write({ type: "start-step" });
            for (const tc of step.toolCalls) {
              writer.write({
                type: "tool-input-available",
                toolCallId: tc.toolCallId,
                toolName: tc.toolName,
                input: tc.input,
              });
            }
            for (const tr of step.toolResults) {
              writer.write({
                type: "tool-output-available",
                toolCallId: tr.toolCallId,
                output: tr.output,
              });
            }
            for (const src of step.sources) {
              if (src.sourceType === "url") {
                writer.write({
                  type: "source-url",
                  sourceId: src.id,
                  url: src.url,
                  title: src.title,
                });
              }
            }
            writer.write({ type: "finish-step" });
          }

          if (rawText.length > 0) {
            writer.write({ type: "text-start", id: "assistant-text-0" });
            writer.write({ type: "text-delta", id: "assistant-text-0", delta: rawText });
            writer.write({ type: "text-end", id: "assistant-text-0" });
          }

          writer.write({
            type: "finish",
            finishReason: completedResult.finishReason,
            messageMetadata: finishMetadata,
          });
        },
      }),
    });
  }

  if (mode === "image") {
    const parsed = agentImageRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return Response.json(
        {
          ok: false,
          error: {
            message:
              'Nieprawidłowe żądanie: dozwolone są wyłącznie pola mode ("image"), prompt i opcjonalnie conversationId.',
          },
        },
        { status: 400 },
      );
    }

    let requestedConversationId: string | null = null;
    if (parsed.data.conversationId !== undefined && parsed.data.conversationId !== null) {
      const normalized = normalizeConversationId(parsed.data.conversationId);
      if (!normalized) {
        return Response.json(
          { ok: false, error: { message: "Nieprawidłowy identyfikator rozmowy." } },
          { status: 400 },
        );
      }
      requestedConversationId = normalized;
    }
    if (requestedConversationId !== null && isPublicSupabaseConfigured()) {
      const exists = await conversationExists(requestedConversationId, supabase);
      if (!exists) {
        return Response.json(
          {
            ok: false,
            error: { message: "Nie znaleziono wybranej rozmowy." },
          },
          { status: 404 },
        );
      }
    }

    const imageInputCheck = validateChatInput(parsed.data.prompt);
    if (!imageInputCheck.ok) {
      await logSecurityEvent({
        userId: auth.user.id,
        userEmail: auth.user.email ?? null,
        kind: "odrzucone wejście",
        reason: imageInputCheck.reason,
      });
      return Response.json(
        { ok: false, error: { code: "bad_request", message: imageInputCheck.userMessage } },
        { status: 400 },
      );
    }

    const generated = await generateBrandedImage({ apiKey, prompt: parsed.data.prompt });
    if (usageId !== null) {
      await finalizeApiUsage(usageId, {
        model: generated.ok ? generated.modelId : "image",
        inputTokens: 0,
        outputTokens: 0,
      });
    }
    if (!generated.ok) {
      return Response.json({ ok: false, error: { message: generated.blad } }, { status: generated.status });
    }

    let activeConversationId: string | null = requestedConversationId;
    if (isPublicSupabaseConfigured()) {
      try {
        if (activeConversationId === null) {
          activeConversationId = await createConversation(
            fallbackTitleFromText(`Grafika: ${parsed.data.prompt}`),
            supabase,
          );
        }
        await saveTurnMessages(
          {
            conversationId: activeConversationId,
            userContent: parsed.data.prompt.trim(),
            assistantContent: "[obraz]",
          },
          supabase,
        );
      } catch (dbError) {
        console.error("Błąd zapisu wygenerowanego obrazu w Supabase:", dbError);
      }
    }

    return Response.json({
      ok: true,
      image: { dataUrl: generated.dataUrl, mediaType: generated.mediaType },
      modelId: generated.modelId,
      brandStyle: generated.brandStyle,
      conversationId: activeConversationId,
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
