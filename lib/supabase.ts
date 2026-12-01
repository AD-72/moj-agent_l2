import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Połączenie z bazą Supabase kluczem secret (omija RLS). Używamy go WYŁĄCZNIE dla tabeli briefings: poranny briefing
// tworzy cron albo webhook, a tam nie ma zalogowanej osoby, więc briefing jest wspólny i nie ma kolumny user_id.
// Rozmowy, wiadomości, profile, bazę wiedzy i wykonania misji czytamy i zapisujemy klientem zalogowanej osoby (RLS,
// lib/supabase/), a NIE tym połączeniem. Tylko serwer:
// - klucz SUPABASE_SECRET_KEY omija zabezpieczenia wierszy (RLS), więc nigdy nie może trafić do przeglądarki,
// - import "server-only" sprawia, że próba użycia tego pliku w komponencie klienckim kończy się błędem budowania,
// - zmienne nie mają prefiksu NEXT_PUBLIC_, więc Next.js nie dołącza ich do kodu przeglądarki.

let client: SupabaseClient | null | undefined;

// Adres projektu to sam adres główny, np. https://abcdefgh.supabase.co (bez ścieżki). Częsta pomyłka to wklejenie
// adresu panelu (supabase.com/dashboard/...): wtedy baza „odpowiada” stroną HTML zamiast danych.
// Przy takim adresie wyłączamy zapis i piszemy w logu serwera, co poprawić (wartość adresu nie trafia do logu).
function projectOrigin(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.hostname === "supabase.com" || parsed.hostname.endsWith(".supabase.com")) {
      console.error(
        "SUPABASE_URL wskazuje na panel Supabase (supabase.com). Wpisz adres projektu, np. https://abcdefgh.supabase.co (Project Settings → Data API).",
      );
      return null;
    }
    return parsed.origin;
  } catch {
    console.error("SUPABASE_URL nie jest poprawnym adresem (powinien zaczynać się od https://).");
    return null;
  }
}

// Zwraca klienta bazy albo null, gdy brakuje SUPABASE_URL lub SUPABASE_SECRET_KEY albo adres jest błędny
// (wtedy zapis rozmów jest wyłączony, a czat działa dalej bez pamięci).
export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const rawUrl = process.env.SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const url = rawUrl ? projectOrigin(rawUrl) : null;
  client =
    url && secretKey
      ? createClient(url, secretKey, {
          // Serwer nie loguje użytkowników Supabase: bez sesji, bez odświeżania tokenów i bez zapisu w pamięci.
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        })
      : null;
  return client;
}

export function isSupabaseConfigured(): boolean {
  return getSupabase() !== null;
}
