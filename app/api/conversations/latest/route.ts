import { loadLatestConversation } from "@/lib/chat-store";
import { hasValidSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Ostatnia zapisana rozmowa (do pokazania w czacie po odświeżeniu strony).
// GET czyta ciasteczko sesji, więc działa przy każdym żądaniu, a nie podczas budowania strony.
export async function GET() {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed dotknięciem bazy.
  if (!(await hasValidSession())) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  // Bez konfiguracji bazy czat działa jak dotąd, tylko bez pamięci.
  if (!isSupabaseConfigured()) {
    return Response.json({ enabled: false, conversation: null, messages: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const { conversation, messages } = await loadLatestConversation();
    return Response.json({ enabled: true, conversation, messages }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu rozmowy:", error);
    return text("Nie udało się wczytać zapisanej rozmowy. Czat działa, ale bez pamięci.", 502);
  }
}
