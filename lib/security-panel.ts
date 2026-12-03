import "server-only";
import {
  aggregateUsage,
  limitAlerts,
  LIMIT_KINDS,
  usersNearLimit,
  type LimitAlert,
  type SecurityEventRow,
  type TopUser,
  type UsageRow,
} from "@/lib/security-panel-rules";
import { getSupabase } from "@/lib/supabase";
import { parseDailyTokenLimit } from "@/lib/usage-rules";
import { warsawDayBounds } from "@/lib/warsaw-time";

// Dane panelu bezpieczeństwa (/admin/security). Tylko serwer. Tabele security_events i api_usage mają RLS bez polityk,
// więc czytamy je kluczem secret (wyjątek z AGENTS.md). WOŁAJ DOPIERO PO sprawdzeniu, że zalogowana osoba jest administratorem
// (ADMIN_EMAILS). Zdarzenia nie zawierają treści rozmów ani odrzuconych wiadomości.

export const LOG_LIMIT = 50;
const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

export type SecurityPanel = {
  logs: SecurityEventRow[];
  alerts: LimitAlert[];
  top: TopUser[];
  // Alert: użytkownicy, którzy dziś zużyli co najmniej 80% dziennego limitu tokenów.
  nearLimit: TopUser[];
  dailyLimit: number;
  // Początek dzisiejszego dnia (północ czasu polskiego) jako chwila w UTC i następna północ (odnowienie limitu).
  dayStart: string;
  nextReset: string;
  // Ile milisekund zostało do odnowienia dziennego limitu (w chwili wczytania panelu).
  msUntilReset: number;
};

export type SecurityPanelResult = { ok: true; panel: SecurityPanel } | { ok: false; error: string };

const ERROR_TEXT = "Nie udało się wczytać danych panelu z bazy. Spróbuj ponownie za chwilę.";

export async function loadSecurityPanel(now: Date = new Date()): Promise<SecurityPanelResult> {
  const db = getSupabase();
  if (!db) return { ok: false, error: "Połączenie z bazą jest wyłączone: sprawdź SUPABASE_URL (adres projektu) i SUPABASE_SECRET_KEY." };
  const bounds = warsawDayBounds(now);
  const dayStart = bounds.start.toISOString();
  const dailyLimit = parseDailyTokenLimit(process.env.DAILY_TOKEN_LIMIT);

  // 1. Logi: 50 ostatnich zdarzeń.
  const logs = await db
    .from("security_events")
    .select("id, created_at, user_id, user_email, kind, reason")
    .order("created_at", { ascending: false })
    .limit(LOG_LIMIT);
  if (logs.error) {
    console.error("Panel bezpieczeństwa: nie udało się odczytać zdarzeń:", logs.error.code, logs.error.message);
    return { ok: false, error: ERROR_TEXT };
  }

  // 2. Alerty: przekroczenia limitów od dzisiejszej północy.
  const limitEvents = await db
    .from("security_events")
    .select("id, created_at, user_id, user_email, kind, reason")
    .in("kind", [...LIMIT_KINDS])
    .gte("created_at", dayStart)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (limitEvents.error) {
    console.error("Panel bezpieczeństwa: nie udało się odczytać alertów:", limitEvents.error.code, limitEvents.error.message);
    return { ok: false, error: ERROR_TEXT };
  }

  // 3. Tokeny zużyte dziś: wszystkie wiersze api_usage od północy (stronami po 1000).
  const usage: UsageRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await db
      .from("api_usage")
      .select("user_id, user_email, input_tokens, output_tokens")
      .gte("created_at", dayStart)
      .order("id", { ascending: true })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (rows.error) {
      console.error("Panel bezpieczeństwa: nie udało się odczytać użycia:", rows.error.code, rows.error.message);
      return { ok: false, error: ERROR_TEXT };
    }
    const data = (rows.data ?? []) as UsageRow[];
    usage.push(...data);
    if (data.length < PAGE_SIZE) break;
  }

  const everyone = aggregateUsage(usage, dailyLimit);
  return {
    ok: true,
    panel: {
      logs: (logs.data ?? []) as SecurityEventRow[],
      alerts: limitAlerts((limitEvents.data ?? []) as SecurityEventRow[]),
      top: everyone.slice(0, 10),
      nearLimit: usersNearLimit(everyone, dailyLimit),
      dailyLimit,
      dayStart,
      nextReset: bounds.next.toISOString(),
      msUntilReset: Math.max(0, bounds.next.getTime() - now.getTime()),
    },
  };
}
