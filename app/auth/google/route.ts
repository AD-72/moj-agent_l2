import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { appOrigin } from "@/lib/app-origin";
import { NEXT_COOKIE } from "@/lib/oauth-next";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

// Start logowania przez Google (przepływ PKCE po stronie serwera, jak w dokumentacji Supabase dla Next.js):
// serwer prosi Supabase o adres dostawcy, zapisuje w ciasteczku weryfikator kodu (robi to klient @supabase/ssr)
// i przekierowuje przeglądarkę do Google. Po zalogowaniu Google wraca na /auth/callback.
// To trasa POST wywoływana formularzem z /login. Nic tu nie czyta ani nie zwraca danych użytkownika.

export async function POST(request: Request) {
  const origin = appOrigin(request);
  const form = await request.formData().catch(() => null);
  // Dokąd wrócić po zalogowaniu: tylko ścieżka wewnątrz aplikacji (reszta daje „/”, czyli czat).
  const next = safeNextPath(typeof form?.get("next") === "string" ? (form?.get("next") as string) : "/");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    // Adres powrotu budujemy z adresu, pod którym aplikacja działa. Musi być na liście Redirect URLs w Supabase.
    options: { redirectTo: `${origin}/auth/callback` },
  });
  if (error || !data.url) {
    console.error("Błąd startu logowania przez Google:", error);
    return NextResponse.redirect(`${origin}/login?error=google_blad`, 303);
  }

  // „Dokąd wrócić” trzymamy w krótkotrwałym ciasteczku, a nie w adresie powrotu: adres wysyłany do Supabase
  // musi pasować do listy Redirect URLs, a wartość z adresu nie ma do tego wpływu.
  (await cookies()).set(NEXT_COOKIE, next, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/auth",
    maxAge: 600,
  });
  return NextResponse.redirect(data.url, 303);
}
