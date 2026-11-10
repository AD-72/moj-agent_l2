import { convertToModelMessages, isStepCount, streamText, type UIMessage } from "ai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { hasValidSession } from "@/lib/session";
import { findForbiddenChatContent } from "@/lib/request-guard";
import { CHAT_INSTRUCTIONS } from "@/lib/system-prompt";
import { getCurrentTimeTool } from "@/lib/time-tool";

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

  let messages: UIMessage[];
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

  const result = streamText({
    model: openrouter(model),
    // Cała historia bieżącej rozmowy — model zna poprzednie wiadomości.
    messages: await convertToModelMessages(messages),
    // Instrukcja firmy (Pracownia z Oknem na Świat) trzymana po stronie serwera, poza wiadomościami użytkownika.
    instructions: CHAT_INSTRUCTIONS,
    tools: { getCurrentTime: getCurrentTimeTool },
    // Po wywołaniu narzędzia model dostaje wynik i formułuje odpowiedź.
    stopWhen: isStepCount(3),
  });

  return result.toUIMessageStreamResponse({
    onError: (error) => {
      console.error("Błąd czatu:", error);
      return "Model nie odpowiedział. Sprawdź klucz, nazwę modelu i środki na koncie OpenRouter.";
    },
  });
}
