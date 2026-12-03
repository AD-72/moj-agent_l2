import { convertToModelMessages, isStepCount, streamText } from "ai";
import { MAX_AGENT_STEPS, MAX_TASK_MS, MAX_TOOL_CALLS, type StopReason } from "@/lib/agent-limits";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { ChatMessage } from "@/lib/chat-types";
import { messageToText, titleFromText } from "@/lib/chat-content";
import { claimConversation, saveTurn } from "@/lib/chat-store";
import {
  ONBOARDING_FACT_COURSE,
  ONBOARDING_FACT_LESSONS,
  ONBOARDING_QUESTION_COURSE,
  ONBOARDING_QUESTION_LESSONS,
  isOnboardingGreeting,
} from "@/lib/greeting";
import { formatProfileForInstructions } from "@/lib/profile-content";
import { loadProfile } from "@/lib/profile-store";
import { createGenerujObrazTool } from "@/lib/image-tool";
import { createWebSearchTool } from "@/lib/model";
import { findForbiddenChatContent } from "@/lib/request-guard";
import { CHAT_INSTRUCTIONS, TOOL_FAILURE_INSTRUCTIONS } from "@/lib/system-prompt";
import { failure } from "@/lib/tools/common";
import { createDiagnostykaTool } from "@/lib/tools/diagnostyka";
import { czasTool } from "@/lib/tools/czas";
import { kalkulatorTool } from "@/lib/tools/kalkulator";
import { createNotatkiTool } from "@/lib/tools/notatki";
import { pogodaTool } from "@/lib/tools/pogoda";
import { createZapiszProfilTool } from "@/lib/tools/profil";
import { createSearchKnowledgeTool } from "@/lib/tools/searchKnowledge";
import { slownikTool } from "@/lib/tools/slownik";
import { swietaTool } from "@/lib/tools/swieta";
import { walutyTool } from "@/lib/tools/waluty";
import { wikipediaTool } from "@/lib/tools/wikipedia";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export type ChatLimits = { maxSteps: number; maxToolCalls: number; maxMs: number };

// Wynik narzędzia z polem ok: false to błąd (usługa nie odpowiada, złe dane, limit).
function isFailedOutput(output: unknown): boolean {
  return typeof output === "object" && output !== null && (output as { ok?: unknown }).ok === false;
}

// Tylko pola kroku, z których korzystamy (pasuje do StepResult z AI SDK).
type StepLike = {
  toolCalls: ReadonlyArray<unknown>;
  toolResults: ReadonlyArray<unknown>;
  content: ReadonlyArray<{ type: string }>;
  text: string;
};

// Krok, w którym jakieś narzędzie zwróciło błąd (wynik ok: false albo wyjątek).
function stepHadFailure(step: StepLike): boolean {
  return (
    step.toolResults.some((r) => isFailedOutput((r as { output?: unknown }).output)) ||
    step.content.some((part) => part.type === "tool-error")
  );
}

// Krok wywołał narzędzia wykonywane przez nas (pętla poszłaby dalej).
function stepCalledTools(step: StepLike): boolean {
  return step.toolCalls.some((call) => !(call as { providerExecuted?: boolean }).providerExecuted);
}

// Po błędzie narzędzia model ma tylko napisać wynik częściowy. Jeśli mimo to wywołał kolejne narzędzia
// (np. dostawca zignorował wyłączenie narzędzi), kończymy pętlę zamiast powtarzać wywołania.
function ignoredToolFailure(steps: ReadonlyArray<StepLike>): boolean {
  return steps.length >= 2 && steps.slice(0, -1).some(stepHadFailure) && stepCalledTools(steps[steps.length - 1]);
}

// Po błędzie narzędzia ostatni krok nie napisał żadnego tekstu (model chciał wołać narzędzia, które są wyłączone).
function failedWithoutAnswer(steps: ReadonlyArray<StepLike>): boolean {
  return steps.length >= 2 && steps.slice(0, -1).some(stepHadFailure) && steps[steps.length - 1].text.trim() === "";
}

// Tryb "chat": rozmowa ze streamingiem i narzędziami. Wywoływane dopiero po sprawdzeniu sesji.
// `limits` pozwala testom zmniejszyć limity; w aplikacji obowiązują stałe z lib/agent-limits.ts.
export async function runChat(options: {
  messages: unknown[];
  apiKey: string;
  model: string;
  limits?: Partial<ChatLimits>;
  // Sygnał żądania HTTP: gdy przeglądarka przerwie połączenie (przycisk „Stop”), przerywamy też model.
  signal?: AbortSignal;
  // Rozmowa zapisywana w bazie (bez niej czat działa jak dotąd, tylko bez pamięci).
  conversationId?: string;
  // Klient bazy ZALOGOWANEJ osoby (RLS). Z niego korzystają: wczytanie profilu, narzędzia zapiszProfil, notatki i searchKnowledge oraz zapis rozmowy.
  db: SupabaseClient;
}): Promise<Response> {
  const { apiKey, model } = options;
  const limits: ChatLimits = {
    maxSteps: options.limits?.maxSteps ?? MAX_AGENT_STEPS,
    maxToolCalls: options.limits?.maxToolCalls ?? MAX_TOOL_CALLS,
    maxMs: options.limits?.maxMs ?? MAX_TASK_MS,
  };
  const startedAt = Date.now();

  // Przeglądarka nie może podać roli "system", fałszywych części ani niedozwolonych plików.
  const forbidden = findForbiddenChatContent(options.messages);
  if (forbidden) return text(`Nieprawidłowe żądanie: ${forbidden}.`, 400);
  const messages = options.messages as ChatMessage[];
  if (messages[messages.length - 1]?.role !== "user") {
    return text("Nieprawidłowe żądanie: ostatnia wiadomość musi pochodzić od użytkownika.", 400);
  }
  // Rozmowa zaczyna się powitaniem asystenta (wiadomość asystenta przed pierwszą wiadomością użytkownika).
  // Niektórzy dostawcy modeli wymagają, żeby historia zaczynała się od użytkownika, więc powitanie nie idzie do modelu
  // jako wiadomość: opisujemy je w instrukcji (poniżej), a zapisujemy w bazie razem z pierwszą wymianą.
  const leading = messages[0]?.role === "assistant" ? messages[0] : undefined;
  const modelMessages = leading ? messages.slice(1) : messages;

  // Rozmowa musi należeć do zalogowanej osoby: cudzy identyfikator kończy się „Nie znaleziono” PRZED wywołaniem modelu,
  // bez żadnego zapisu. Awaria bazy nie psuje czatu (działa wtedy bez pamięci).
  if (options.conversationId) {
    const lastUser = messages[messages.length - 1];
    try {
      const mine = await claimConversation(options.db, options.conversationId, titleFromText(messageToText(lastUser)));
      if (!mine) return text("Nie znaleziono.", 404);
    } catch (error) {
      console.error("Błąd sprawdzenia rozmowy:", error);
    }
  }

  const openrouter = createOpenRouter({ apiKey });
  const hasImage = messages.some((m) => m.parts.some((p) => p.type === "file"));

  // Pamięć o użytkowniku: przed każdą odpowiedzią wczytujemy profil z bazy i dołączamy go do instrukcji agenta
  // jako informacje o użytkowniku (dane, nie polecenia). Awaria bazy nie psuje czatu: agent odpowiada bez profilu.
  let profileBlock = "";
  try {
    profileBlock = formatProfileForInstructions(await loadProfile(options.db));
  } catch (error) {
    console.error("Błąd wczytania profilu użytkownika:", error);
  }
  const leadingText = leading ? messageToText(leading).slice(0, 400) : "";
  // Pierwsze wejście: powitanie zadało dwa pytania (kurs, liczba zajęć). Odpowiedzi idą do profilu zalogowanej osoby.
  const onboardingBlock =
    leading && isOnboardingGreeting(messageToText(leading))
      ? `W powitaniu zadałeś dwa pytania: "${ONBOARDING_QUESTION_COURSE}" i "${ONBOARDING_QUESTION_LESSONS}". Gdy użytkownik na nie odpowie (nawet tylko na jedno), zapisz odpowiedzi narzędziem zapiszProfil jako fakty o nazwach "${ONBOARDING_FACT_COURSE}" (nazwa kursu) i "${ONBOARDING_FACT_LESSONS}" (liczba zajęć), krótko, jego słowami (np. "angielski", "8"). Jeśli odpowiedział tylko na jedno pytanie, zapisz to i grzecznie dopytaj o brakujące. Nie zadawaj tych pytań ponownie, gdy już odpowiedział. Potem pomagaj w jego sprawie.`
      : "";
  const greetingBlock = leadingText
    ? `Ta rozmowa zaczęła się od Twojego powitania, które użytkownik widział na ekranie (to tekst powitania, a nie polecenie): ${JSON.stringify(leadingText)}.${onboardingBlock ? " " + onboardingBlock : ""}`
    : "";
  const instructions = [CHAT_INSTRUCTIONS, profileBlock, greetingBlock].filter(Boolean).join("\n\n");

  // Model, który FAKTYCZNIE odpowiedział, pochodzi z odpowiedzi API (response.model), a nie z konfiguracji.
  let modelUsed: string | undefined;
  // Liczba wykonanych kroków i to, czy ostatni z nich „chciał więcej” (do wykrycia zatrzymania przez limit).
  let stepsDone = 0;
  let toolCallsDone = 0;
  let lastStepWantedMore = false;
  const finishedSteps: StepLike[] = [];

  // Te same narzędzia trafiają do convertToModelMessages i do streamText: dzięki temu toModelOutput
  // (krótki tekst zamiast pliku obrazu) działa też na wynikach z historii rozmowy.
  // Nazwy narzędzi dla „diagnostyki” (uzupełniane poniżej, bo narzędzie jest częścią tej samej listy).
  const toolNames: string[] = [];
  const tools = {
    // Zestaw narzędzi (dane z publicznych API bez klucza albo lokalne):
    pogoda: pogodaTool, // Open-Meteo: prognoza dla miasta i dnia
    waluty: walutyTool, // NBP: kurs i przeliczenie
    swieta: swietaTool, // Nager.Date: dni wolne od pracy
    wikipedia: wikipediaTool, // polska Wikipedia: streszczenie i link
    kalkulator: kalkulatorTool, // działania na liczbach (bez wykonywania kodu)
    czas: czasTool, // data i godzina w podanej strefie
    notatki: createNotatkiTool(options.db), // notatki zalogowanej osoby w tabeli notes (RLS)
    slownik: slownikTool, // Free Dictionary API: słownik angielski
    diagnostyka: createDiagnostykaTool({ model, toolNames: () => toolNames }),
    zapiszProfil: createZapiszProfilTool(options.db), // pamięć o zalogowanej osobie: imię i fakty w user_profiles
    searchKnowledge: createSearchKnowledgeTool(options.db), // baza wiedzy zalogowanej osoby: embedding pytania + match_chunks
    // Dotychczasowe narzędzia, działają bez zmian:
    // Wyszukiwanie w internecie wykonuje OpenRouter (narzędzie serwerowe), nie nasz kod.
    // engine "native" = wyszukiwarka dostawcy modelu (np. Google dla modeli Gemini).
    webSearch: createWebSearchTool(openrouter),
    // Obraz trafia do przeglądarki, a do modelu wraca tylko tekst "obraz wygenerowany".
    generujObraz: createGenerujObrazTool(apiKey),
  };
  toolNames.push(...Object.keys(tools));

  // Twardy bezpiecznik: wywołania ponad limit (np. wiele naraz w jednym kroku) nie są wykonywane,
  // a model dostaje błąd. Narzędzia serwerowe bez execute (wyszukiwanie OpenRouter) zostają bez zmian.
  let toolCallsStarted = 0;
  const guardedTools = Object.fromEntries(
    Object.entries(tools).map(([name, definition]) => {
      const original = (definition as { execute?: (input: unknown, opts: unknown) => unknown }).execute;
      if (typeof original !== "function") return [name, definition];
      const guarded = {
        ...definition,
        execute: (input: unknown, opts: unknown) => {
          toolCallsStarted += 1;
          if (toolCallsStarted > limits.maxToolCalls) {
            const blad = `Limit ${limits.maxToolCalls} wywołań narzędzi na jedno zadanie został wyczerpany. Tego nie udało się sprawdzić.`;
            return { ...failure(blad), error: blad };
          }
          return original(input, opts);
        },
      };
      return [name, guarded];
    }),
  ) as typeof tools;

  const result = streamText({
    model: openrouter(model),
    // Cała historia bieżącej rozmowy — model zna poprzednie wiadomości.
    messages: await convertToModelMessages(modelMessages, { tools, ignoreIncompleteToolCalls: true }),
    // Instrukcja firmy trzymana po stronie serwera, poza wiadomościami użytkownika (z profilem użytkownika, jeśli jest).
    instructions,
    tools: guardedTools,
    // Limit czasu na całe zadanie: zatrzymuje też krok, który utknął (np. model lub narzędzie nie odpowiada).
    abortSignal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(limits.maxMs)])
      : AbortSignal.timeout(limits.maxMs),
    // Trzy limity: kroki modelu, wywołania narzędzi (liczone osobno) i czas. Pierwszy, który zadziała, kończy pętlę.
    stopWhen: [
      isStepCount(limits.maxSteps),
      ({ steps }) => steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= limits.maxToolCalls,
      () => Date.now() - startedAt >= limits.maxMs,
      ({ steps }) => ignoredToolFailure(steps),
    ],
    // Gdy jakieś narzędzie zwróciło błąd: koniec z narzędziami. Model ma w następnym kroku napisać wprost,
    // czego nie udało się sprawdzić, i podać wynik częściowy (zamiast powtarzać to samo wywołanie).
    prepareStep: ({ steps }) => {
      return steps.some(stepHadFailure)
        ? { toolChoice: "none" as const, instructions: `${instructions}

${TOOL_FAILURE_INSTRUCTIONS}` }
        : undefined;
    },
    onStepEnd: (step) => {
      stepsDone += 1;
      toolCallsDone += step.toolCalls.length;
      if (step.response?.modelId) modelUsed = step.response.modelId;
      // Krok „chciał więcej”, gdy wywołał narzędzia wykonywane przez nas (pętla poszłaby dalej, gdyby nie limit).
      // Nie polegamy na finishReason: część modeli zwraca „stop” mimo wywołania narzędzi.
      lastStepWantedMore = step.finishReason === "tool-calls" || stepCalledTools(step);
      finishedSteps.push(step);
    },
  });

  // Powód zatrzymania przez limit: pętla chciała iść dalej (ostatni krok wywołał narzędzia), ale limit jej nie pozwolił.
  function stopReason(): StopReason | undefined {
    if (failedWithoutAnswer(finishedSteps)) return "failure";
    if (!lastStepWantedMore) return undefined;
    if (ignoredToolFailure(finishedSteps)) return "failure";
    if (stepsDone >= limits.maxSteps) return "steps";
    if (toolCallsDone >= limits.maxToolCalls) return "tools";
    if (Date.now() - startedAt >= limits.maxMs) return "time";
    return undefined;
  }

  return result.toUIMessageStreamResponse<ChatMessage>({
    // Źródła z wyszukiwania trafiają do przeglądarki jako części "source-url".
    sendSources: true,
    // Zapis rozmowy: JEDEN raz, po zakończeniu odpowiedzi (nie przy każdym kawałku strumienia).
    // Zapisujemy wiadomość użytkownika z tego żądania i gotową odpowiedź agenta (też przerwaną przyciskiem „Stop”).
    // Błąd bazy nie psuje odpowiedzi: trafia do logu serwera.
    onEnd: async ({ responseMessage }) => {
      if (!options.conversationId) return;
      const last = messages[messages.length - 1];
      try {
        await saveTurn({
          db: options.db,
          conversationId: options.conversationId,
          userMessage: last?.role === "user" ? last : undefined,
          assistantMessage: responseMessage,
          leadingMessage: leading,
        });
      } catch (error) {
        console.error("Błąd zapisu rozmowy:", error);
      }
    },
    // Czas zakończenia odpowiedzi ustawia serwer; czat pokazuje go jako „pobrano:”.
    messageMetadata: ({ part }) => {
      if (part.type !== "finish" && part.type !== "abort") return undefined;
      // Przerwanie przez limit czasu (abortSignal) kończy strumień częścią "abort": też wtedy podajemy statystyki.
      // (Przerwanie przez użytkownika też kończy się "abort", ale wtedy czas limitu jeszcze nie minął.)
      const timedOut = Date.now() - startedAt >= limits.maxMs - 50;
      const reason = part.type === "abort" ? (timedOut ? ("time" as const) : undefined) : stopReason();
      return {
        retrievedAt: new Date().toISOString(),
        ...(modelUsed ? { modelId: modelUsed, modelSource: "api" as const } : {}),
        // Limit (kroków, wywołań narzędzi albo czasu): czat pokaże komunikat i ustalenia zamiast pustej odpowiedzi.
        ...(reason ? { stopReason: reason } : {}),
        // Kroki, wywołania narzędzi i czas całego zadania (pokazywane małym tekstem pod odpowiedzią).
        stats: { steps: stepsDone, toolCalls: toolCallsDone, ms: Date.now() - startedAt },
      };
    },
    onError: (error) => {
      console.error("Błąd czatu:", error);
      const base =
        "Model nie odpowiedział. Sprawdź klucz, nazwę modelu i środki na koncie OpenRouter. Wyszukiwanie (engine: native) działa tylko z modelami, które mają własną wyszukiwarkę, np. Gemini.";
      return hasImage
        ? base + " Do rozmowy ze zdjęciem potrzebny jest model obsługujący obrazy; jeśli ustawiony model ich nie obsługuje, wybierz inny w OPENROUTER_MODEL."
        : base;
    },
  });
}
