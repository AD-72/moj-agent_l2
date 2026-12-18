import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";

export function isPublicSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim(),
  );
}

export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    throw new Error(
      "Brak konfiguracji Supabase Auth na serwerze (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Wywołanie z Server Component nie może zapisać ciasteczek — odświeżaniem zajmuje się proxy.ts.
        }
      },
    },
  });
}

// Tworzy klienta Supabase zalogowanego użytkownika (RLS) i weryfikuje sesję po stronie serwera.
export async function getAuthenticatedSupabaseContext(): Promise<{
  supabase: SupabaseClient;
  user: User;
} | null> {
  if (!isPublicSupabaseConfigured()) return null;

  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return null;
    return { supabase, user };
  } catch {
    return null;
  }
}

// Weryfikuje sesję po stronie serwera w Supabase Auth (nigdy nie ufa samemu odczytowi ciasteczka).
export async function getAuthenticatedUser(): Promise<User | null> {
  const ctx = await getAuthenticatedSupabaseContext();
  return ctx?.user ?? null;
}
