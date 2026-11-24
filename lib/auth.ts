import "server-only";
import { createClient } from "@/lib/supabase/server";

export type AuthUser = { id: string; email: string };

// Jedyne źródło tożsamości: zweryfikowana sesja Supabase.
// getUser() pyta serwer Supabase Auth, czy sesja nadal istnieje. Samo getClaims() sprawdza tylko podpis
// tokenu, więc token skopiowany przed wylogowaniem działałby jeszcze do końca swojej ważności.
// Zwraca null, gdy nie ma ważnej sesji albo Supabase Auth nie jest skonfigurowany.
export async function getAuthUser(): Promise<AuthUser | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return null;
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user?.id) return null;
    return { id: data.user.id, email: data.user.email ?? "" };
  } catch {
    return null;
  }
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
