import { isConversationId, loadConversationById } from "@/lib/chat-store";
import { getAuthContext } from "@/lib/auth";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Jedna zapisana rozmowa z wiadomościami w kolejności (czat otwiera ją po kliknięciu w historii).
// Rozmowa, której nie ma albo która należy do kogoś innego (RLS jej nie pokazuje), daje 404 „Nie znaleziono”
// i żadnych danych. Czat sam wie, które identyfikatory założył jako nowe (lib/new-conversations.ts).
export async function GET(_req: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem parametrów i dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  const { id } = await ctx.params;
  if (!isConversationId(id)) return text("Nieprawidłowy identyfikator rozmowy.", 400);

  try {
    const { conversation, messages } = await loadConversationById(auth.db, id);
    if (!conversation) return text("Nie znaleziono.", 404);
    return Response.json({ enabled: true, conversation, messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu rozmowy:", error);
    return text("Nie udało się wczytać zapisanej rozmowy. Czat działa, ale bez pamięci.", 502);
  }
}
