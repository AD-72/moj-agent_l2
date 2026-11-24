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

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const isLogin = path === "/login" || path.startsWith("/login/");
  // Trasy /auth (start i powrót z Google) muszą działać bez sesji: dopiero one ją tworzą.
  const isAuthRoute = path.startsWith("/auth/");

  // Między createServerClient a sprawdzeniem sesji nie wolno wstawiać żadnego kodu (zalecenie dokumentacji).
  // Strony: getUser() pyta Supabase, czy sesja nadal istnieje (po wylogowaniu stary token nie przechodzi),
  // więc niezalogowana osoba dostaje prawdziwe 307 na /login, a nie 200 z przekierowaniem w treści.
  // Endpointy /api: samo getClaims() wystarczy do odświeżenia sesji, bo każdy endpoint i tak woła getAuthUser()
  // (getUser) i zwraca 401, więc nie płacimy za dwa zapytania do Supabase.
  let user: boolean;
  if (isApi) {
    const { data } = await supabase.auth.getClaims();
    user = Boolean(data?.claims);
  } else {
    const { data } = await supabase.auth.getUser();
    user = Boolean(data.user);
  }

  // Endpointy /api same sprawdzają użytkownika i zwracają 401 (bez przekierowania HTML).
  if (!user && !isLogin && !isAuthRoute && !isApi) {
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
