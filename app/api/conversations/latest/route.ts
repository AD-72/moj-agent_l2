import { loadLatestConversation } from "@/lib/chat-store";
import { getAuthContext } from "@/lib/auth";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Ostatnia zapisana rozmowa (do pokazania w czacie po odświeżeniu strony).
// GET czyta ciasteczko sesji, więc działa przy każdym żądaniu, a nie podczas budowania strony.
export async function GET() {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  try {
    const { conversation, messages } = await loadLatestConversation(auth.db);
    return Response.json({ enabled: true, conversation, messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu rozmowy:", error);
    return text("Nie udało się wczytać zapisanej rozmowy. Czat działa, ale bez pamięci.", 502);
  }
}
