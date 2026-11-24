import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { appOrigin } from "@/lib/app-origin";
import { googleFirstName } from "@/lib/auth";
import { NEXT_COOKIE } from "@/lib/oauth-next";
import { ensureProfileName } from "@/lib/profile-store";
import { safeNextPath } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";

// Powrót z Google: wymiana jednorazowego kodu na sesję (exchangeCodeForSession), a potem przejście do czatu
// albo na stronę, którą osoba chciała otworzyć przed logowaniem (tylko ścieżki wewnątrz aplikacji).
// Przy błędzie albo anulowaniu wracamy na /login z komunikatem po polsku (kody: google_anulowano, google_blad,
// google_konto_haslo).
//
// Konta nie są łączone: Supabase sam łączy tożsamości o tym samym zweryfikowanym adresie e-mail (nie ma przełącznika,
// który to wyłącza), więc logowanie Google na adres, pod którym istnieje już konto z hasłem, dałoby dostęp do tamtego
// konta i jego danych. Tego nie dopuszczamy: sesja jest od razu kończona, a dopisana tożsamość Google odłączana.
export async function GET(request: Request) {
  const origin = appOrigin(request);
  const url = new URL(request.url);
  const cookieStore = await cookies();
  const next = safeNextPath(cookieStore.get(NEXT_COOKIE)?.value ?? "/");
  cookieStore.delete({ name: NEXT_COOKIE, path: "/auth" });

  const back = (code: "google_anulowano" | "google_blad" | "google_konto_haslo") => NextResponse.redirect(`${origin}/login?error=${code}`);

  // Dostawca zgłosił błąd w adresie (np. osoba kliknęła „Anuluj” na ekranie Google: error=access_denied).
  const providerError = url.searchParams.get("error");
  if (providerError) return back(providerError === "access_denied" ? "google_anulowano" : "google_blad");

  const code = url.searchParams.get("code");
  if (!code) return back("google_blad");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    console.error("Błąd wymiany kodu z Google na sesję:", error?.code ?? error?.message ?? "brak użytkownika");
    return back("google_blad");
  }

  // Konto z hasłem (tożsamość e-mail) nie może być otwarte przez Google. Tożsamość Google, którą Supabase właśnie
  // dopisał, odłączamy (konto wraca do stanu sprzed logowania), a sesję kończymy. Gdyby odłączenie się nie udało,
  // blokada i tak działa przy każdej próbie, bo ta sama kontrola uruchamia się za każdym razem.
  if ((data.user.identities ?? []).some((identity) => identity.provider === "email")) {
    try {
      const identities = await supabase.auth.getUserIdentities();
      const google = identities.data?.identities.find((identity) => identity.provider === "google");
      if (google) {
        const unlinked = await supabase.auth.unlinkIdentity(google);
        if (unlinked.error) console.error("Nie udało się odłączyć tożsamości Google:", unlinked.error.code ?? unlinked.error.message);
      }
    } catch (linkError) {
      console.error("Błąd odłączania tożsamości Google:", linkError);
    }
    await supabase.auth.signOut({ scope: "local" });
    return back("google_konto_haslo");
  }

  // Imię z konta Google trafia do profilu tej osoby, jeśli profil nie ma jeszcze imienia (agent wita po imieniu już
  // w pierwszej rozmowie). Idzie przez klienta zalogowanej osoby (RLS). Błąd zapisu nie przerywa logowania.
  try {
    await ensureProfileName(supabase, googleFirstName(data.user.user_metadata));
  } catch (profileError) {
    console.error("Nie udało się zapisać imienia z konta Google w profilu:", profileError);
  }
  return NextResponse.redirect(`${origin}${next}`);
}
