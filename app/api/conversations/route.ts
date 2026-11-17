import { listConversations } from "@/lib/chat-store";
import { hasValidSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Lista zapisanych rozmów (strona /history): tytuł, data i liczba wiadomości, najnowsze na górze.
export async function GET() {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed dotknięciem bazy.
  if (!(await hasValidSession())) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  if (!isSupabaseConfigured()) {
    return Response.json({ enabled: false, conversations: [] }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const conversations = await listConversations();
    return Response.json({ enabled: true, conversations }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu listy rozmów:", error);
    return text("Nie udało się wczytać historii rozmów. Spróbuj ponownie za chwilę.", 502);
  }
}
