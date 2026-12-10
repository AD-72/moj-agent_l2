import { z } from "zod";
import { deleteConversation, listConversations } from "@/lib/conversations";
import { hasValidSession } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";

const deleteSchema = z.strictObject({
  id: z.number().int().positive(),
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

export async function GET() {
  if (!(await hasValidSession())) return unauthorizedResponse();

  if (!isSupabaseConfigured()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w .env.local i uruchom serwer ponownie.",
        },
      },
      { status: 500 },
    );
  }

  try {
    const conversations = await listConversations();
    return Response.json({ ok: true, conversations });
  } catch (error) {
    console.error("Błąd odczytu historii rozmów (/api/conversations):", error);
    return Response.json(
      {
        ok: false,
        error: {
          code: "db_error",
          message: "Nie udało się pobrać listy zapisanych rozmów z Supabase.",
        },
      },
      { status: 500 },
    );
  }
}

export async function DELETE(req: Request) {
  if (!(await hasValidSession())) return unauthorizedResponse();

  if (!isSupabaseConfigured()) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "config",
          message:
            "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w .env.local i uruchom serwer ponownie.",
        },
      },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      { status: 400 },
    );
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Podaj poprawne id rozmowy." } },
      { status: 400 },
    );
  }

  try {
    const deleted = await deleteConversation(parsed.data.id);
    if (!deleted) {
      return Response.json(
        { ok: false, error: { code: "not_found", message: "Nie znaleziono rozmowy do usunięcia." } },
        { status: 404 },
      );
    }
    return Response.json({ ok: true, id: parsed.data.id });
  } catch (error) {
    console.error("Błąd usuwania rozmowy (/api/conversations):", error);
    return Response.json(
      {
        ok: false,
        error: {
          code: "db_error",
          message: "Nie udało się usunąć rozmowy z bazy danych.",
        },
      },
      { status: 500 },
    );
  }
}
