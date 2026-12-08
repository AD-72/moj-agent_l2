import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminSession } from "@/lib/admin-access";
import { parseAdminEmails } from "@/lib/admin";
import { BAN_DURATION, canBlock, isBanned, isUserId, UNBAN_DURATION } from "@/lib/admin-rules";
import { logSecurityEvent } from "@/lib/security-log";
import { getSupabase } from "@/lib/supabase";

// Blokowanie i odblokowywanie kont. Tylko serwer, kluczem secret (administracyjne funkcje Supabase Auth:
// auth.admin.getUserById i auth.admin.updateUserById z ban_duration; sprawdzone w typach @supabase/auth-js).
// Funkcja wymaga AdminSession (lib/admin-access.ts), czyli przejścia przez sprawdzenie ADMIN_EMAILS po stronie serwera.
// Identyfikator konta przychodzi z przeglądarki, więc: musi być UUID, konto musi istnieć w Supabase Auth, a blokada
// nie dotyczy siebie ani adresów z ADMIN_EMAILS. Każda zmiana zostaje w security_events: kto (administrator), kogo i kiedy.

export type BlockResult = { ok: true; email: string; blocked: boolean } | { ok: false; message: string };

export async function setAccountBlocked(session: AdminSession, userId: unknown, block: boolean): Promise<BlockResult> {
  if (!isUserId(userId)) return { ok: false, message: "Niepoprawny identyfikator konta." };
  const db = getSupabase();
  if (!db) return { ok: false, message: "Połączenie z bazą jest wyłączone (sprawdź SUPABASE_URL i SUPABASE_SECRET_KEY)." };

  // Konto musi istnieć: nie ufamy temu, co przysłała przeglądarka (adres e-mail bierzemy z bazy, nie z formularza).
  const found = await db.auth.admin.getUserById(userId);
  if (found.error || !found.data.user) return { ok: false, message: "Nie znaleziono takiego konta." };
  const target = found.data.user;
  const targetEmail = target.email ?? "";

  if (block) {
    const decision = canBlock(session.user, { id: target.id, email: targetEmail || null }, parseAdminEmails(process.env.ADMIN_EMAILS));
    if (!decision.ok) {
      await logSecurityEvent(session.user, "brak dostępu", `próba zablokowania konta administratora albo własnego: ${targetEmail || target.id}`);
      return { ok: false, message: decision.reason };
    }
  }

  const updated = await db.auth.admin.updateUserById(target.id, { ban_duration: block ? BAN_DURATION : UNBAN_DURATION });
  if (updated.error) {
    console.error("Blokada konta: nie udało się zmienić stanu konta:", updated.error.code, updated.error.message);
    return { ok: false, message: "Nie udało się zmienić stanu konta. Spróbuj ponownie za chwilę." };
  }

  await logSecurityEvent(
    session.user,
    block ? "blokada konta" : "odblokowanie konta",
    `${block ? "zablokowano" : "odblokowano"} konto ${targetEmail || target.id}`,
  );
  return { ok: true, email: targetEmail, blocked: block };
}

// Czy konto jest teraz zablokowane (stan z Supabase Auth). true/false albo null, gdy nie da się tego sprawdzić.
// Woła to lib/usage-limit.ts przed każdym wywołaniem modelu, więc blokada działa od razu, a nie dopiero po wygaśnięciu
// tokenu logowania (do godziny).
export async function isAccountBlocked(db: SupabaseClient, userId: string): Promise<boolean | null> {
  try {
    const found = await db.auth.admin.getUserById(userId);
    if (found.error || !found.data.user) {
      console.error("Blokada konta: nie udało się sprawdzić stanu konta:", found.error?.code, found.error?.message);
      return null;
    }
    return isBanned(found.data.user.banned_until, new Date());
  } catch (error) {
    console.error("Blokada konta: błąd sprawdzania stanu konta:", error instanceof Error ? error.message : "nieznany błąd");
    return null;
  }
}
