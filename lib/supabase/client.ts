import { createBrowserClient } from "@supabase/ssr";

// Klient dla przeglądarki (logowanie, rejestracja, wylogowanie).
// Używa tylko publicznego klucza „publishable”; sekretny klucz zostaje na serwerze.
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
