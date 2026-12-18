import { z } from "zod";
import { normalizeConversationId } from "@/lib/chat-types";
import { deleteConversation, listConversations } from "@/lib/conversations";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";

const deleteSchema = z.strictObject({
  id: z.union([z.string().min(1).max(64), z.number().int().positive()]),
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
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();

  if (!isPublicSupabaseConfigured()) {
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

  try {
    const conversations = await listConversations(auth.supabase);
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
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) return unauthorizedResponse();

  if (!isPublicSupabaseConfigured()) {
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
  const normalizedId = parsed.success ? normalizeConversationId(parsed.data.id) : null;
  if (!normalizedId) {
    return Response.json(
      { ok: false, error: { code: "bad_request", message: "Podaj poprawne id rozmowy." } },
      { status: 400 },
    );
  }

  try {
    const deleted = await deleteConversation(normalizedId, auth.supabase);
    if (!deleted) {
      return Response.json(
        { ok: false, error: { code: "not_found", message: "Nie znaleziono rozmowy do usunięcia." } },
        { status: 404 },
      );
    }
    return Response.json({ ok: true, id: normalizedId });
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
