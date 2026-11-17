import { profilePatchSchema } from "@/lib/profile-request";
import { clearProfile, editProfile, loadProfile } from "@/lib/profile-store";
import { hasValidSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

const noStore = { "Cache-Control": "no-store" };
const EMPTY = { name: null, preferences: {} };
const DB_ERROR = "Nie udało się połączyć z bazą. Spróbuj ponownie za chwilę.";

// Profil użytkownika (strona /profile i powitanie w czacie): imię i preferencje z tabeli user_profiles.
// Każda metoda najpierw sprawdza sesję, zanim dotknie bazy.
export async function GET() {
  if (!(await hasValidSession())) return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  if (!isSupabaseConfigured()) return Response.json({ enabled: false, profile: EMPTY }, { headers: noStore });
  try {
    return Response.json({ enabled: true, profile: (await loadProfile()) ?? EMPTY }, { headers: noStore });
  } catch (error) {
    console.error("Błąd odczytu profilu:", error);
    return text(DB_ERROR, 502);
  }
}

// Poprawienie albo usunięcie pojedynczych pozycji (imienia lub faktów). Zmiany trafiają do tego samego wiersza.
export async function PATCH(req: Request) {
  if (!(await hasValidSession())) return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = profilePatchSchema.safeParse(raw);
  if (!parsed.success) return text("Nieprawidłowe żądanie: podaj imie (tekst albo null) i/lub fakty (nazwa → wartość albo null).", 400);

  if (!isSupabaseConfigured()) return text("Zapis profilu jest wyłączony (brak konfiguracji bazy).", 503);
  try {
    const result = await editProfile({ name: parsed.data.imie, facts: parsed.data.fakty });
    if (!result.ok) return text(result.error, 400);
    return Response.json({ ok: true, profile: result.profile }, { headers: noStore });
  } catch (error) {
    console.error("Błąd zapisu profilu:", error);
    return text(DB_ERROR, 502);
  }
}

// Wyczyszczenie całego profilu.
export async function DELETE() {
  if (!(await hasValidSession())) return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  if (!isSupabaseConfigured()) return text("Zapis profilu jest wyłączony (brak konfiguracji bazy).", 503);
  try {
    await clearProfile();
    return Response.json({ ok: true, profile: EMPTY }, { headers: noStore });
  } catch (error) {
    console.error("Błąd czyszczenia profilu:", error);
    return text(DB_ERROR, 502);
  }
}
