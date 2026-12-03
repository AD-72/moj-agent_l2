import "server-only";
import { getSupabase } from "@/lib/supabase";
import {
  USAGE_UNAVAILABLE_TEXT,
  USAGE_WINDOW_MS,
  limitMessage,
  minutesUntilFree,
  parseRateLimit,
  withinLimit,
} from "@/lib/usage-rules";

// Jeden wspólny limit wywołań na zalogowaną osobę: rozmowa, analiza, misje, triage, obraz (także z narzędzia agenta),
// dodawanie dokumentów i podsumowania na dashboardzie. Tylko serwer.
//
// Licznik to tabela api_usage (id, created_at, user_id, user_email, endpoint, model, input_tokens, output_tokens).
// Tabela ma RLS bez polityk, więc czytamy ją i zapisujemy WYŁĄCZNIE kluczem secret (wyjątek z AGENTS.md) i tylko po
// sprawdzeniu, że ktoś jest zalogowany (user pochodzi z zweryfikowanej sesji, a nie z żądania ani od modelu).
// Funkcję woła każde z tych miejsc zaraz po sprawdzeniu logowania, PRZED walidacją: odrzucona potem wiadomość też zużywa limit.
// Endpointy dla automatu (cron, webhook) jej nie wołają: chroni je sekret.

export type UsageUser = { id: string; email: string };
export type UsageCheck = { ok: true } | { ok: false; status: 429 | 503; message: string };

const unavailable: UsageCheck = { ok: false, status: 503, message: USAGE_UNAVAILABLE_TEXT };

// Sprawdza limit i, gdy wywołanie mieści się w limicie, zapisuje je jako jeden nowy wiersz (tokeny na razie 0).
// Ponad limit: 429 z informacją, za ile minut można spróbować ponownie. Gdy licznika nie da się odczytać albo zapisać: 503.
export async function checkAndRecordUsage(user: UsageUser, endpoint: string, model?: string | null): Promise<UsageCheck> {
  const db = getSupabase();
  if (!db) {
    console.error("Limit wywołań: brak połączenia z bazą (SUPABASE_URL lub SUPABASE_SECRET_KEY).");
    return unavailable;
  }
  const limit = parseRateLimit(process.env.RATE_LIMIT_PER_HOUR);
  const since = new Date(Date.now() - USAGE_WINDOW_MS).toISOString();

  const counted = await db
    .from("api_usage")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", since);
  if (counted.error || counted.count === null) {
    console.error("Limit wywołań: nie udało się policzyć wywołań:", counted.error?.code, counted.error?.message);
    return unavailable;
  }
  const count = counted.count;

  if (!withinLimit(count, limit)) {
    // Miejsce zwolni się, gdy wypadnie z okna odpowiednio stare wywołanie (przy remisie najstarsze).
    const offset = Math.max(0, count - limit);
    const oldest = await db
      .from("api_usage")
      .select("created_at")
      .eq("user_id", user.id)
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .range(offset, offset);
    if (oldest.error) console.error("Limit wywołań: nie udało się odczytać czasu najstarszego wywołania:", oldest.error.code);
    const created = typeof oldest.data?.[0]?.created_at === "string" ? oldest.data[0].created_at : null;
    return { ok: false, status: 429, message: limitMessage(limit, minutesUntilFree(created)) };
  }

  const inserted = await db.from("api_usage").insert({
    user_id: user.id,
    user_email: user.email || null,
    endpoint,
    model: model ?? null,
    input_tokens: 0,
    output_tokens: 0,
  });
  if (inserted.error) {
    console.error("Limit wywołań: nie udało się zapisać wywołania:", inserted.error.code, inserted.error.message);
    return unavailable;
  }
  return { ok: true };
}
