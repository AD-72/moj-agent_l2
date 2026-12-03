import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountInfo } from "@/lib/account-types";
import { createClient } from "@/lib/supabase/server";

// emailVerified: adres e-mail jest potwierdzony (potrzebne do uprawnień administratora, patrz lib/admin.ts).
export type AuthUser = { id: string; email: string; name: string; avatarUrl: string; emailVerified: boolean };

// Pierwszy niepusty tekst z danych konta (user_metadata) pod jedną z podanych nazw pól.
function pickString(meta: Record<string, unknown> | undefined, ...keys: string[]): string {
  for (const key of keys) {
    const value = meta?.[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return "";
}

// Pola z danych konta Google (user_metadata): imię to full_name (albo name), avatar to avatar_url (albo picture).
// Avatar przyjmujemy tylko jako adres https, nic innego nie trafia do znacznika img.
function accountFields(meta: Record<string, unknown> | undefined): { name: string; avatarUrl: string } {
  const name = pickString(meta, "full_name", "name");
  const avatar = pickString(meta, "avatar_url", "picture");
  return { name, avatarUrl: avatar.startsWith("https://") ? avatar : "" };
}

// Imię z konta Google do profilu: given_name, a gdy go nie ma, pierwsze słowo z pełnej nazwy.
export function googleFirstName(meta: Record<string, unknown> | undefined): string {
  const given = pickString(meta, "given_name");
  if (given) return given;
  return pickString(meta, "full_name", "name").split(/\s+/)[0] ?? "";
}

// Dane do nagłówka strony (bez identyfikatora użytkownika).
export function accountOf(user: AuthUser): AccountInfo {
  return { email: user.email, name: user.name, avatarUrl: user.avatarUrl };
}

export type AuthContext = {
  user: AuthUser;
  // Klient bazy ZALOGOWANEJ osoby (klucz publishable + jej sesja z ciasteczek). Zapytania przez niego podlegają RLS,
  // więc baza sama pilnuje, żeby osoba widziała i zapisywała tylko własne wiersze. Tworzony raz na żądanie.
  db: SupabaseClient;
};

// Jedyne źródło tożsamości: zweryfikowana sesja Supabase.
// getUser() pyta serwer Supabase Auth, czy sesja nadal istnieje. Samo getClaims() sprawdza tylko podpis
// tokenu, więc token skopiowany przed wylogowaniem działałby jeszcze do końca swojej ważności.
// Zwraca null, gdy nie ma ważnej sesji albo Supabase Auth nie jest skonfigurowany.
export async function getAuthContext(): Promise<AuthContext | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return null;
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user?.id) return null;
    const { name, avatarUrl } = accountFields(data.user.user_metadata);
    return {
      user: { id: data.user.id, email: data.user.email ?? "", name, avatarUrl, emailVerified: Boolean(data.user.email_confirmed_at) },
      db: supabase,
    };
  } catch {
    return null;
  }
}

export async function getAuthUser(): Promise<AuthUser | null> {
  return (await getAuthContext())?.user ?? null;
}

export function isAuthConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
}

export function unauthorized(): Response {
  return new Response("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", {
    status: 401,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
