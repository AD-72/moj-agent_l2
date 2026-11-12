import { convertToModelMessages, isStepCount, streamText } from "ai";
import { MAX_AGENT_STEPS } from "@/lib/agent-limits";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { ChatMessage } from "@/lib/chat-types";
import { createGenerujObrazTool } from "@/lib/image-tool";
import { findForbiddenChatContent } from "@/lib/request-guard";
import { CHAT_INSTRUCTIONS } from "@/lib/system-prompt";
import { createDiagnostykaTool } from "@/lib/tools/diagnostyka";
import { czasTool } from "@/lib/tools/czas";
import { kalkulatorTool } from "@/lib/tools/kalkulator";
import { notatkiTool } from "@/lib/tools/notatki";
import { pogodaTool } from "@/lib/tools/pogoda";
import { slownikTool } from "@/lib/tools/slownik";
import { swietaTool } from "@/lib/tools/swieta";
import { walutyTool } from "@/lib/tools/waluty";
import { wikipediaTool } from "@/lib/tools/wikipedia";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Tryb "chat": rozmowa ze streamingiem i narzędziami. Wywoływane dopiero po sprawdzeniu sesji.
export async function runChat(options: { messages: unknown[]; apiKey: string; model: string }): Promise<Response> {
  const { apiKey, model } = options;

  // Przeglądarka nie może podać roli "system", fałszywych części ani niedozwolonych plików.
  const forbidden = findForbiddenChatContent(options.messages);
  if (forbidden) return text(`Nieprawidłowe żądanie: ${forbidden}.`, 400);
  const messages = options.messages as ChatMessage[];

  const openrouter = createOpenRouter({ apiKey });
  const hasImage = messages.some((m) => m.parts.some((p) => p.type === "file"));

  // Model, który FAKTYCZNIE odpowiedział, pochodzi z odpowiedzi API (response.model), a nie z konfiguracji.
  let modelUsed: string | undefined;
  // Liczba wykonanych kroków i to, czy ostatni z nich „chciał więcej” (do wykrycia zatrzymania przez limit).
  let stepsDone = 0;
  let lastStepWantedMore = false;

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
    notatki: notatkiTool, // notatki w pamięci serwera
    slownik: slownikTool, // Free Dictionary API: słownik angielski
    diagnostyka: createDiagnostykaTool({ model, toolNames: () => toolNames }),
    // Dotychczasowe narzędzia, działają bez zmian:
    // Wyszukiwanie w internecie wykonuje OpenRouter (narzędzie serwerowe), nie nasz kod.
    // engine "native" = wyszukiwarka dostawcy modelu (np. Google dla modeli Gemini).
    webSearch: openrouter.tools.webSearch({ maxResults: 3, engine: "native" }),
    // Obraz trafia do przeglądarki, a do modelu wraca tylko tekst "obraz wygenerowany".
    generujObraz: createGenerujObrazTool(apiKey),
  };
  toolNames.push(...Object.keys(tools));

  const result = streamText({
    model: openrouter(model),
    // Cała historia bieżącej rozmowy — model zna poprzednie wiadomości.
    messages: await convertToModelMessages(messages, { tools }),
    // Instrukcja firmy trzymana po stronie serwera, poza wiadomościami użytkownika.
    instructions: CHAT_INSTRUCTIONS,
    tools,
    // Limit kroków: wyszukanie / narzędzia, a potem odpowiedź na podstawie wyników.
    stopWhen: isStepCount(MAX_AGENT_STEPS),
    onStepEnd: (step) => {
      stepsDone += 1;
      if (step.response?.modelId) modelUsed = step.response.modelId;
      // Krok „chciał więcej”, gdy wywołał narzędzia wykonywane przez nas (pętla poszłaby dalej, gdyby nie limit).
      // Nie polegamy na finishReason: część modeli zwraca „stop” mimo wywołania narzędzi.
      lastStepWantedMore =
        step.finishReason === "tool-calls" ||
        step.toolCalls.some((call) => !(call as { providerExecuted?: boolean }).providerExecuted);
    },
  });

  return result.toUIMessageStreamResponse<ChatMessage>({
    // Źródła z wyszukiwania trafiają do przeglądarki jako części "source-url".
    sendSources: true,
    // Czas zakończenia odpowiedzi ustawia serwer; czat pokazuje go jako „pobrano:”.
    messageMetadata: ({ part }) =>
      part.type === "finish"
        ? {
            retrievedAt: new Date().toISOString(),
            ...(modelUsed ? { modelId: modelUsed, modelSource: "api" as const } : {}),
            // Limit kroków: wykonano komplet kroków, a ostatni z nich wywołał narzędzia (model chciał
            // kontynuować). Wtedy czat pokaże komunikat i ustalenia zamiast pustej odpowiedzi.
            ...(stepsDone >= MAX_AGENT_STEPS && lastStepWantedMore ? { stoppedAtStepLimit: true } : {}),
          }
        : undefined,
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
