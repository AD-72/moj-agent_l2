import { z } from "zod";
import { clearProfile, getProfile, replaceProfile } from "@/lib/profile";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";

const updateProfileSchema = z.strictObject({
  name: z.string().max(100).nullable(),
  preferences: z.record(z.string(), z.string()),
});

function unauthorizedResponse() {
  return Response.json(
    {
      ok: false,
      error: {
        code: "unauthorized",
        message: "Brak dostępu lub sesja wygasła. Zaloguj się ponownie.",
      },
    },
    { status: 401 },
  );
}

function unconfiguredResponse() {
  return Response.json(
    {
      ok: false,
      error: {
        code: "config",
        message:
          "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w .env.local i uruchom serwer ponownie.",
      },
    },
    { status: 500 },
  );
}

export async function GET() {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isPublicSupabaseConfigured()) return unconfiguredResponse();

  try {
    const profile = await getProfile(auth.supabase);
    return Response.json({ ok: true, profile });
  } catch (error) {
    console.error("Błąd odczytu profilu (/api/profile):", error);
    return Response.json(
      { ok: false, error: { code: "db_error", message: "Nie udało się pobrać profilu z bazy." } },
      { status: 500 },
    );
  }
}

export async function PUT(req: Request) {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isPublicSupabaseConfigured()) return unconfiguredResponse();

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      { status: 400 },
    );
  }

  const parsed = updateProfileSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: "Nieprawidłowe dane profilu: podaj pole name i słownik preferences.",
        },
      },
      { status: 400 },
    );
  }

  try {
    const { profile, blockedKeys } = await replaceProfile(parsed.data, auth.supabase);
    return Response.json({ ok: true, profile, blockedKeys });
  } catch (error) {
    console.error("Błąd zapisu profilu (/api/profile):", error);
    return Response.json(
      { ok: false, error: { code: "db_error", message: "Nie udało się zapisać profilu w bazie." } },
      { status: 500 },
    );
  }
}

export async function DELETE() {
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();
  if (!isPublicSupabaseConfigured()) return unconfiguredResponse();

  try {
    await clearProfile(auth.supabase);
    return Response.json({
      ok: true,
      profile: { id: null, name: null, preferences: {} },
    });
  } catch (error) {
    console.error("Błąd czyszczenia profilu (/api/profile):", error);
    return Response.json(
      { ok: false, error: { code: "db_error", message: "Nie udało się wyczyścić profilu w bazie." } },
      { status: 500 },
    );
  }
}
