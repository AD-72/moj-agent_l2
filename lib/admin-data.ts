import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminSession } from "@/lib/admin-access";
import { parseAdminEmails } from "@/lib/admin";
import {
  buildAccountRows,
  buildDashboard,
  windowStart,
  type AccountRow,
  type AuthAccount,
  type ConversationRecord,
  type DashboardData,
  type Period,
  type UsageRecord,
} from "@/lib/admin-rules";
import { getSupabase } from "@/lib/supabase";
import { warsawDayBounds } from "@/lib/warsaw-time";

// Dane panelu administratora (/admin/dashboard i /admin/users). Tylko serwer; wymaga AdminSession, czyli wołać DOPIERO po
// sprawdzeniu ADMIN_EMAILS (lib/admin-access.ts). Czytamy kluczem secret (wyjątek z AGENTS.md, jak panel bezpieczeństwa):
// - Supabase Auth: lista kont (auth.admin.listUsers),
// - api_usage i security_events: RLS bez polityk,
// - conversations: z tej tabeli bierzemy WYŁĄCZNIE user_id i created_at (liczby), nigdy tytułów ani treści wiadomości.
// Nic stąd nie trafia do przeglądarki poza policzonymi liczbami i adresami e-mail kont, które widzi administrator.

const PAGE_SIZE = 1000;
const MAX_PAGES = 20;

const ERROR_TEXT = "Nie udało się wczytać danych panelu z bazy. Spróbuj ponownie za chwilę.";

type Page<T> = PromiseLike<{ data: T[] | null; error: { code?: string; message: string } | null }>;

// Czyta wszystkie strony po 1000 wierszy. null = błąd odczytu. truncated = doszliśmy do bezpiecznika (dane niepełne).
async function readAll<T>(label: string, page: (from: number, to: number) => Page<T>): Promise<{ rows: T[]; truncated: boolean } | null> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i++) {
    const result = await page(i * PAGE_SIZE, i * PAGE_SIZE + PAGE_SIZE - 1);
    if (result.error) {
      console.error(`Panel administratora: nie udało się odczytać (${label}):`, result.error.code, result.error.message);
      return null;
    }
    const data = result.data ?? [];
    rows.push(...data);
    if (data.length < PAGE_SIZE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

function usageSince(db: SupabaseClient, sinceIso: string) {
  return readAll<UsageRecord>("api_usage", (from, to) =>
    db
      .from("api_usage")
      .select("user_id, created_at, model, input_tokens, output_tokens")
      .gte("created_at", sinceIso)
      .order("id", { ascending: true })
      .range(from, to),
  );
}

// Tylko liczby: identyfikator właściciela i czas założenia rozmowy.
function conversationsSince(db: SupabaseClient, sinceIso: string | null) {
  return readAll<ConversationRecord>("conversations", (from, to) => {
    const query = db.from("conversations").select("user_id, created_at");
    return (sinceIso ? query.gte("created_at", sinceIso) : query).order("created_at", { ascending: true }).range(from, to);
  });
}

export type DashboardResult =
  | { ok: true; data: DashboardData; notes: string[] }
  | { ok: false; error: string };

export async function loadDashboard(_session: AdminSession, period: Period = 7, now: Date = new Date()): Promise<DashboardResult> {
  const db = getSupabase();
  if (!db) return { ok: false, error: "Połączenie z bazą jest wyłączone: sprawdź SUPABASE_URL (adres projektu) i SUPABASE_SECRET_KEY." };
  const since = windowStart(now, period).toISOString();

  const usage = await usageSince(db, since);
  if (!usage) return { ok: false, error: ERROR_TEXT };
  // Rozmowy: gdy tabeli nie da się odczytać (np. brak uprawnień dla klucza serwisowego), liczba rozmów to „brak danych”.
  const conversations = await conversationsSince(db, since);

  const notes: string[] = [];
  if (usage.truncated) notes.push(`Dane z api_usage są niepełne: odczytano najwyżej ${MAX_PAGES * PAGE_SIZE} wierszy.`);
  if (conversations?.truncated) notes.push(`Dane z conversations są niepełne: odczytano najwyżej ${MAX_PAGES * PAGE_SIZE} wierszy.`);
  if (!conversations) notes.push("Nie udało się odczytać tabeli conversations, więc liczba rozmów to „brak danych” (patrz SQL na końcu baza.sql).");
  return { ok: true, data: buildDashboard(usage.rows, conversations?.rows ?? null, now, undefined, period), notes };
}

export type AccountsResult =
  | { ok: true; rows: AccountRow[]; notes: string[] }
  | { ok: false; error: string };

export async function loadAccounts(session: AdminSession, now: Date = new Date()): Promise<AccountsResult> {
  const db = getSupabase();
  if (!db) return { ok: false, error: "Połączenie z bazą jest wyłączone: sprawdź SUPABASE_URL (adres projektu) i SUPABASE_SECRET_KEY." };

  // 1. Konta z Supabase Auth (strony po 1000).
  const accounts: AuthAccount[] = [];
  let truncatedAccounts = false;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const listed = await db.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (listed.error) {
      console.error("Panel administratora: nie udało się pobrać listy kont:", listed.error.code, listed.error.message);
      return { ok: false, error: ERROR_TEXT };
    }
    for (const user of listed.data.users) {
      accounts.push({
        id: user.id,
        email: user.email ?? null,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at ?? null,
        banned_until: user.banned_until ?? null,
      });
    }
    if (listed.data.users.length < PAGE_SIZE) break;
    if (page === MAX_PAGES) truncatedAccounts = true;
  }

  // 2. Zużycie z 7 dni (dziś liczymy z tych samych wierszy: dzień od północy czasu polskiego).
  const usage = await usageSince(db, windowStart(now).toISOString());
  if (!usage) return { ok: false, error: ERROR_TEXT };

  // 3. Liczba rozmów na konto (cała historia, tylko liczby) i zablokowane próby (zdarzenia bezpieczeństwa konta).
  const conversations = await conversationsSince(db, null);
  const conversationCounts = conversations ? new Map<string, number>() : null;
  for (const row of conversations?.rows ?? []) {
    if (row.user_id) conversationCounts?.set(row.user_id, (conversationCounts.get(row.user_id) ?? 0) + 1);
  }
  const events = await readAll<{ user_id: string | null; kind: string }>("security_events", (from, to) =>
    db.from("security_events").select("user_id, kind").not("user_id", "is", null).order("id", { ascending: true }).range(from, to),
  );
  // Blokady i odblokowania zapisane przez administratora mają w user_id administratora, więc nie są „próbami” tego konta.
  const blockedCounts = events ? new Map<string, number>() : null;
  for (const event of events?.rows ?? []) {
    if (!event.user_id || event.kind === "blokada konta" || event.kind === "odblokowanie konta") continue;
    blockedCounts?.set(event.user_id, (blockedCounts.get(event.user_id) ?? 0) + 1);
  }

  const notes: string[] = [];
  if (truncatedAccounts) notes.push(`Lista kont jest niepełna: pokazano najwyżej ${MAX_PAGES * PAGE_SIZE} kont.`);
  if (usage.truncated) notes.push(`Zużycie z api_usage jest niepełne: odczytano najwyżej ${MAX_PAGES * PAGE_SIZE} wierszy.`);
  if (!conversations) notes.push("Nie udało się odczytać tabeli conversations, więc liczba rozmów to „brak danych” (patrz SQL na końcu baza.sql).");
  else if (conversations.truncated) notes.push(`Liczba rozmów jest niepełna: odczytano najwyżej ${MAX_PAGES * PAGE_SIZE} rozmów.`);
  if (!events) notes.push("Nie udało się odczytać tabeli security_events, więc liczba zablokowanych prób to „brak danych”.");
  else if (events.truncated) notes.push(`Liczba zablokowanych prób jest niepełna: odczytano najwyżej ${MAX_PAGES * PAGE_SIZE} zdarzeń.`);

  return {
    ok: true,
    notes,
    rows: buildAccountRows({
      accounts,
      usage7d: usage.rows,
      todayStart: warsawDayBounds(now).start,
      conversationCounts,
      blockedCounts,
      adminEmails: parseAdminEmails(process.env.ADMIN_EMAILS),
      selfId: session.user.id,
      now,
    }),
  };
}
