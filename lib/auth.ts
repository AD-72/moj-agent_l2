import "server-only";
import { createClient } from "@/lib/supabase/server";

export type AuthUser = { id: string; email: string };

// Jedyne źródło tożsamości: zweryfikowana sesja Supabase.
// getClaims() sprawdza podpis tokenu (a nie tylko czyta ciasteczko).
// Zwraca null, gdy nie ma ważnej sesji albo Supabase Auth nie jest skonfigurowany.
export async function getAuthUser(): Promise<AuthUser | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) {
    return null;
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (error || !claims?.sub) return null;
    return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : "" };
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
