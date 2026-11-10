import { convertToModelMessages, isStepCount, streamText } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { ChatMessage } from "@/lib/chat-types";
import { hasValidSession } from "@/lib/session";
import { findForbiddenChatContent } from "@/lib/request-guard";
import { CHAT_INSTRUCTIONS } from "@/lib/system-prompt";
import { aktualnyCzasTool, getCurrentTimeTool } from "@/lib/time-tool";
import { asystentPogodowyTool } from "@/lib/weather-tool";

// Ten plik działa tylko na serwerze — klucz nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED jakimkolwiek wywołaniem OpenRouter.
  if (!(await hasValidSession())) {
    return new Response("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", {
      status: 401,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;

  if (!apiKey || !model) {
    return new Response(
      "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
      { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
  }

  let messages: ChatMessage[];
  try {
    ({ messages } = await req.json());
    if (!Array.isArray(messages) || messages.length === 0) throw new Error();
  } catch {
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

  const openrouter = createOpenRouter({ apiKey });
  const hasImage = messages.some((m) => m.parts.some((p) => p.type === "file"));

  // Model, który FAKTYCZNIE odpowiedział, pochodzi z odpowiedzi API (response.model), a nie z konfiguracji.
  let modelUsed: string | undefined;

  const result = streamText({
    model: openrouter(model),
    // Cała historia bieżącej rozmowy — model zna poprzednie wiadomości.
    messages: await convertToModelMessages(messages),
    // Instrukcja firmy (Pracownia z Oknem na Świat) trzymana po stronie serwera, poza wiadomościami użytkownika.
    instructions: CHAT_INSTRUCTIONS,
    tools: {
      aktualnyCzas: aktualnyCzasTool,
      getCurrentTime: getCurrentTimeTool,
      asystentPogodowy: asystentPogodowyTool,
      // Wyszukiwanie w internecie wykonuje OpenRouter (narzędzie serwerowe), nie nasz kod.
      // engine "native" = wyszukiwarka dostawcy modelu (np. Google dla modeli Gemini).
      webSearch: openrouter.tools.webSearch({ maxResults: 3, engine: "native" }),
    },
    // Kilka kroków: wyszukanie / narzędzie czasu, a potem odpowiedź na podstawie wyników.
    stopWhen: isStepCount(5),
    onStepEnd: (step) => {
      if (step.response?.modelId) modelUsed = step.response.modelId;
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
