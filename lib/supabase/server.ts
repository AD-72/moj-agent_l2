import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// Klient dla serwera (strony i endpointy), czyta sesję z ciasteczek żądania.
// Nowy klient na każde żądanie, nigdy nie współdzielony.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Wywołane ze Server Component: zapis ciasteczek robi proxy.ts, więc można pominąć.
          }
        },
      },
    },
  );
}
