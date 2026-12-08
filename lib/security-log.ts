import "server-only";
import { getSupabase } from "@/lib/supabase";

// Zdarzenia bezpieczeństwa w tabeli security_events (id, created_at, user_id, user_email, kind, reason). Tylko serwer.
// Tabela ma RLS bez polityk, więc czytamy ją i zapisujemy WYŁĄCZNIE kluczem secret (wyjątek z AGENTS.md).
// NIGDY nie zapisujemy treści rozmów ani odrzuconych wiadomości: reason to krótki, ogólny powód (kategoria), bez cytatów.
// Zapis nie może zepsuć obsługi żądania: błędy trafiają tylko do logu serwera (kod i komunikat bazy, bez danych użytkownika).

export const SECURITY_KINDS = [
  "odrzucone wejście",
  "odrzucony dokument",
  "zatrzymana odpowiedź",
  "limit godzinowy",
  "limit dzienny",
  "brak dostępu",
  // Działania administratora w panelu (/admin/users): user_id i user_email to ADMINISTRATOR (kto), a kogo dotyczy blokada,
  // mówi powód (adres konta). Czas to created_at.
  "blokada konta",
  "odblokowanie konta",
] as const;
export type SecurityKind = (typeof SECURITY_KINDS)[number];

// Przekroczenia limitów zapisujemy najwyżej raz na tyle minut dla jednej osoby i jednego rodzaju limitu.
export const LIMIT_EVENT_THROTTLE_MINUTES = 10;

const MAX_REASON_LENGTH = 200;

export type SecurityUser = { id: string; email: string };

export async function logSecurityEvent(
  user: SecurityUser | null,
  kind: SecurityKind,
  reason: string,
  options: { throttleMinutes?: number } = {},
): Promise<void> {
  try {
    const db = getSupabase();
    if (!db) {
      console.error("Zdarzenia bezpieczeństwa: brak połączenia z bazą (SUPABASE_URL lub SUPABASE_SECRET_KEY).");
      return;
    }
    if (options.throttleMinutes && user) {
      const since = new Date(Date.now() - options.throttleMinutes * 60_000).toISOString();
      const recent = await db
        .from("security_events")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("kind", kind)
        .gte("created_at", since);
      if (recent.error) {
        console.error("Zdarzenia bezpieczeństwa: nie udało się sprawdzić ostatnich zdarzeń:", recent.error.code, recent.error.message);
      } else if ((recent.count ?? 0) > 0) {
        return;
      }
    }
    const inserted = await db.from("security_events").insert({
      user_id: user?.id ?? null,
      user_email: user?.email || null,
      kind,
      reason: reason.replace(/\s+/g, " ").trim().slice(0, MAX_REASON_LENGTH),
    });
    if (inserted.error) console.error("Zdarzenia bezpieczeństwa: nie udało się zapisać zdarzenia:", inserted.error.code, inserted.error.message);
  } catch (error) {
    console.error("Zdarzenia bezpieczeństwa: błąd zapisu:", error instanceof Error ? error.message : "nieznany błąd");
  }
}
