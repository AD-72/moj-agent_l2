import { isConversationId, loadConversationById } from "@/lib/chat-store";
import { hasValidSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Jedna zapisana rozmowa z wiadomościami w kolejności (czat otwiera ją po kliknięciu w historii).
// Rozmowa, której jeszcze nie ma w bazie (nowa, bez wiadomości), to pusty wynik, a nie błąd.
export async function GET(_req: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem parametrów i dotknięciem bazy.
  if (!(await hasValidSession())) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  const { id } = await ctx.params;
  if (!isConversationId(id)) return text("Nieprawidłowy identyfikator rozmowy.", 400);

  if (!isSupabaseConfigured()) {
    return Response.json({ enabled: false, conversation: null, messages: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const { conversation, messages } = await loadConversationById(id);
    return Response.json({ enabled: true, conversation, messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu rozmowy:", error);
    return text("Nie udało się wczytać zapisanej rozmowy. Czat działa, ale bez pamięci.", 502);
  }
}
