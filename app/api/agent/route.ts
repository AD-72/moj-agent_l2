import { analysisFail, runAnalysis } from "@/lib/agent-analyze";
import { runChat } from "@/lib/agent-chat";
import { agentRequestSchema } from "@/lib/request-guard";
import { getAuthContext } from "@/lib/auth";
import { withUsage } from "@/lib/usage-context";
import { checkAndRecordUsage } from "@/lib/usage-limit";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Zadanie agenta może trwać do 60 s (lib/agent-limits.ts); platforma nie może uciąć go wcześniej.
export const maxDuration = 90;

// Jeden endpoint dla czatu (mode "chat", streaming) i analizy JSON (mode "analyze").
// Ten plik działa tylko na serwerze: klucz nigdy nie trafia do przeglądarki.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i wywołaniem modelu.
  // Tożsamość pochodzi wyłącznie z zweryfikowanej sesji na serwerze; nic z treści żądania ani od modelu.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  // Błędy w trybie analizy zwracamy jako JSON (tak je czyta interfejs analizy), pozostałe jako tekst.
  const wantsJson = typeof raw === "object" && raw !== null && (raw as { mode?: unknown }).mode === "analyze";

  // Limit wywołań na osobę (lib/usage-limit.ts): zaraz po sprawdzeniu logowania, przed walidacją. Odrzucona potem prośba też zużywa limit.
  const usage = await checkAndRecordUsage(auth.user, wantsJson ? "/api/agent:analyze" : "/api/agent:chat", process.env.OPENROUTER_MODEL);
  if (!usage.ok) {
    return wantsJson ? analysisFail({ code: "rate_limited", status: usage.status, message: usage.message }) : text(usage.message, usage.status);
  }

  const parsed = agentRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const message =
      "Nieprawidłowe żądanie: wymagane pole mode (chat albo analyze) i tylko pola dozwolone dla danego trybu.";
    return wantsJson ? analysisFail({ code: "bad_request", status: 400, message }) : text(message, 400);
  }
  const request = parsed.data;

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    const message =
      "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.";
    return request.mode === "analyze" ? analysisFail({ code: "config", status: 500, message }) : text(message, 500);
  }

  // Zalogowana osoba z zweryfikowanej sesji: do limitów (narzędzie obrazu) i zdarzeń bezpieczeństwa.
  const user = { id: auth.user.id, email: auth.user.email };
  // Tokeny z AI SDK i nazwa modelu uzupełniają wiersz api_usage tego wywołania po jego zakończeniu.
  if (request.mode === "analyze") return withUsage(usage, model, () => runAnalysis({ message: request.message, apiKey, model, user }));
  return withUsage(usage, model, () =>
    runChat({
      messages: request.messages,
      apiKey,
      model,
      signal: req.signal,
      conversationId: request.conversationId,
      db: auth.db,
      user,
    }),
  );
}
