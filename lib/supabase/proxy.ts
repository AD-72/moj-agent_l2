import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Odświeża sesję Supabase przy każdym żądaniu i przekierowuje niezalogowanych na /login.
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  // Nowy klient na każde żądanie (nie w zmiennej globalnej).
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
          Object.entries(headers).forEach(([key, value]) => supabaseResponse.headers.set(key, value));
        },
      },
    },
  );

  // Między createServerClient a getClaims nie wolno wstawiać żadnego kodu (zalecenie dokumentacji).
  // getClaims() sprawdza podpis tokenu i odświeża sesję, gdy wygasa.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const isLogin = path === "/login" || path.startsWith("/login/");

  // Endpointy /api same sprawdzają użytkownika i zwracają 401 (bez przekierowania HTML).
  if (!user && !isLogin && !isApi) {
    const url = request.nextUrl.clone();
    // Zapamiętujemy, dokąd osoba chciała wejść (wewnętrzna ścieżka), żeby wrócić tam po zalogowaniu.
    const wanted = request.nextUrl.pathname + request.nextUrl.search;
    url.pathname = "/login";
    url.search = "";
    if (wanted !== "/") url.searchParams.set("next", wanted);
    const redirect = NextResponse.redirect(url);
    redirect.headers.set("Cache-Control", "private, no-store");
    return redirect;
  }

  // Strony po zalogowaniu nie mogą trafić do pamięci podręcznej przeglądarki,
  // żeby przycisk „Wstecz” po wylogowaniu nie pokazał danych poprzedniej osoby.
  if (!isLogin) supabaseResponse.headers.set("Cache-Control", "private, no-store");

  return supabaseResponse;
}
