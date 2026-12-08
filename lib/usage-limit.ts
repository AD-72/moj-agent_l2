import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAccountBlocked } from "@/lib/account-block";
import { BLOCKED_ACCOUNT_TEXT } from "@/lib/admin-rules";
import { LIMIT_EVENT_THROTTLE_MINUTES, logSecurityEvent } from "@/lib/security-log";
import { getSupabase } from "@/lib/supabase";
import type { UsageHandle } from "@/lib/usage-context";
import {
  USAGE_UNAVAILABLE_TEXT,
  USAGE_WINDOW_MS,
  dailyLimitMessage,
  limitMessage,
  minutesUntilFree,
  parseDailyTokenLimit,
  parseRateLimit,
  sumTokens,
  withinLimit,
  withinTokenLimit,
} from "@/lib/usage-rules";
import { warsawDayBounds } from "@/lib/warsaw-time";

// Dwa wspólne limity na zalogowaną osobę dla wszystkich miejsc, które wywołują model albo płatną usługę (rozmowa, analiza,
// misje, triage, obraz także z narzędzia agenta, dodawanie dokumentów, podsumowania na dashboardzie). Tylko serwer.
// 1. godzinowy: RATE_LIMIT_PER_HOUR wywołań (domyślnie 50) z ostatnich 60 minut,
// 2. dzienny: DAILY_TOKEN_LIMIT tokenów (domyślnie 10 000) od północy czasu polskiego; liczy tokeny zapisane w api_usage.
// Limity działają osobno: wystarczy, że jeden jest wyczerpany, a wywołanie jest odrzucane przed wywołaniem modelu.
//
// Licznik to tabela api_usage (id, created_at, user_id, user_email, endpoint, model, input_tokens, output_tokens).
// Tabela ma RLS bez polityk, więc czytamy ją i zapisujemy WYŁĄCZNIE kluczem secret (wyjątek z AGENTS.md) i tylko po
// sprawdzeniu, że ktoś jest zalogowany (user pochodzi z zweryfikowanej sesji, a nie z żądania ani od modelu).
// Każde wywołanie w granicach limitów to jeden nowy wiersz; po jego zakończeniu `complete` uzupełnia w nim nazwę modelu
// i tokeny (z informacji o użyciu z AI SDK, patrz lib/usage-context.ts). Odrzucone wywołanie nie tworzy wiersza,
// ale zostaje zapisane w security_events (najwyżej raz na 10 minut dla osoby i rodzaju limitu).
// Funkcję woła każde z tych miejsc zaraz po sprawdzeniu logowania, PRZED walidacją: odrzucona potem wiadomość też zużywa limit.
// Endpointów dla automatu (cron, webhook) nie dotyczy: chroni je sekret.

export type UsageUser = { id: string; email: string };
export type UsageCheck = ({ ok: true } & UsageHandle) | { ok: false; status: 403 | 429 | 503; message: string };

const unavailable: UsageCheck = { ok: false, status: 503, message: USAGE_UNAVAILABLE_TEXT };

const PAGE_SIZE = 1000;
// Bezpiecznik: tyle stron po 1000 wierszy czytamy najwyżej (dalej odmawiamy zamiast przepuszczać bez limitu).
const MAX_PAGES = 20;

type UsageRow = { input_tokens: number | null; output_tokens: number | null };

// Suma tokenów (wejściowe + wyjściowe) tej osoby od podanej chwili. Zwraca null, gdy nie da się jej wiarygodnie policzyć.
export async function tokensUsedSince(db: SupabaseClient, userId: string, sinceIso: string): Promise<number | null> {
  let total = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await db
      .from("api_usage")
      .select("input_tokens, output_tokens")
      .eq("user_id", userId)
      .gte("created_at", sinceIso)
      .order("id", { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (rows.error) {
      console.error("Limit dzienny: nie udało się odczytać użycia tokenów:", rows.error.code, rows.error.message);
      return null;
    }
    const data = (rows.data ?? []) as UsageRow[];
    total += sumTokens(data);
    if (data.length < PAGE_SIZE) return total;
  }
  return null;
}

// Sprawdza oba limity i, gdy wywołanie się w nich mieści, zapisuje je jako jeden nowy wiersz (tokeny na razie 0).
// Ponad limit godzinowy lub dzienny: 429 z informacją, za ile można spróbować ponownie. Gdy licznika nie da się odczytać
// albo zapisać: 503 (nie przepuszczamy bez limitu).
export async function checkAndRecordUsage(user: UsageUser, endpoint: string, model?: string | null): Promise<UsageCheck> {
  const db = getSupabase();
  if (!db) {
    console.error("Limit wywołań: brak połączenia z bazą (SUPABASE_URL lub SUPABASE_SECRET_KEY).");
    return unavailable;
  }
  const now = new Date();

  // --- blokada konta przez administratora (panel /admin/users): działa od razu, bo stan konta czytamy z Supabase Auth
  // przy każdym wywołaniu modelu, a nie z tokenu logowania, który może ważyć jeszcze do godziny. Gdy stanu nie da się
  // sprawdzić, odmawiamy (jak przy liczniku): nie przepuszczamy bez kontroli. ---
  const blocked = await isAccountBlocked(db, user.id);
  if (blocked === null) return unavailable;
  if (blocked) {
    await logSecurityEvent(user, "brak dostępu", `${endpoint}: konto zablokowane przez administratora`, { throttleMinutes: LIMIT_EVENT_THROTTLE_MINUTES });
    return { ok: false, status: 403, message: BLOCKED_ACCOUNT_TEXT };
  }

  // --- limit godzinowy: liczba wywołań z ostatnich 60 minut ---
  const limit = parseRateLimit(process.env.RATE_LIMIT_PER_HOUR);
  const since = new Date(now.getTime() - USAGE_WINDOW_MS).toISOString();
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
    await logSecurityEvent(user, "limit godzinowy", `${endpoint}: przekroczono limit ${limit} wywołań na godzinę`, {
      throttleMinutes: LIMIT_EVENT_THROTTLE_MINUTES,
    });
    return { ok: false, status: 429, message: limitMessage(limit, minutesUntilFree(created, now)) };
  }

  // --- limit dzienny: tokeny od północy czasu polskiego (osobno od limitu godzinowego) ---
  const dailyLimit = parseDailyTokenLimit(process.env.DAILY_TOKEN_LIMIT);
  const bounds = warsawDayBounds(now);
  const used = await tokensUsedSince(db, user.id, bounds.start.toISOString());
  if (used === null) return unavailable;
  if (!withinTokenLimit(used, dailyLimit)) {
    await logSecurityEvent(user, "limit dzienny", `${endpoint}: wykorzystano dzienny limit ${dailyLimit} tokenów`, {
      throttleMinutes: LIMIT_EVENT_THROTTLE_MINUTES,
    });
    return { ok: false, status: 429, message: dailyLimitMessage(dailyLimit, bounds.next.getTime() - now.getTime()) };
  }

  const inserted = await db
    .from("api_usage")
    .insert({
      user_id: user.id,
      user_email: user.email || null,
      endpoint,
      model: model ?? null,
      input_tokens: 0,
      output_tokens: 0,
    })
    .select("id")
    .single();
  if (inserted.error || inserted.data?.id === undefined || inserted.data?.id === null) {
    console.error("Limit wywołań: nie udało się zapisać wywołania:", inserted.error?.code, inserted.error?.message);
    return unavailable;
  }
  const rowId = inserted.data.id as number | string;

  return {
    ok: true,
    // Po zakończeniu wywołania: nazwa modelu i tokeny z informacji o użyciu z AI SDK. Błąd tu nie psuje odpowiedzi.
    complete: async (usedModel, inputTokens, outputTokens) => {
      try {
        const updated = await db
          .from("api_usage")
          .update({ model: usedModel, input_tokens: inputTokens, output_tokens: outputTokens })
          .eq("id", rowId)
          .eq("user_id", user.id);
        if (updated.error) console.error("Limit wywołań: nie udało się uzupełnić tokenów:", updated.error.code, updated.error.message);
      } catch (error) {
        console.error("Limit wywołań: błąd uzupełniania tokenów:", error instanceof Error ? error.message : "nieznany błąd");
      }
    },
  };
}
