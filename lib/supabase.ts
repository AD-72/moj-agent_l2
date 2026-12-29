import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedClient: SupabaseClient | null = null;

function assertServerOnly() {
  if (typeof window !== "undefined") {
    throw new Error("lib/supabase.ts może być używany wyłącznie po stronie serwera.");
  }
}

export function isSupabaseConfigured(): boolean {
  assertServerOnly();
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SECRET_KEY?.trim());
}

// Klient Supabase działa wyłącznie na serwerze i używa klucza secret (wyłącznie do tabel wspólnych:
// baza wiedzy documents/chunks oraz briefingi/webhooki briefings — nigdy do prywatnych tabel użytkowników,
// takich jak conversations, messages, user_profiles, mission_runs, notes).
export function getSupabaseClient(): SupabaseClient {
  assertServerOnly();
  if (cachedClient) return cachedClient;

  const url = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !secretKey) {
    throw new Error(
      "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w pliku .env.local i uruchom serwer ponownie.",
    );
  }

  cachedClient = createClient(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  return cachedClient;
}
