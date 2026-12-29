import { NextResponse } from "next/server";
import { deleteBriefingById, deleteBriefingsByIds } from "@/lib/briefing";
import { getAuthenticatedUser } from "@/lib/supabase/server";

function jsonNoStore(payload: unknown, status: number): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    },
  });
}

function normalizeId(raw: unknown): string | null {
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) {
    return String(raw);
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) return trimmed;
  }
  return null;
}

export async function DELETE(req: Request) {
  // 1. Zawsze najpierw sprawdzamy sesję zalogowanej osoby.
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore(
      { ok: false, error: { message: "Wymagane logowanie." } },
      401,
    );
  }

  const queryId = new URL(req.url).searchParams.get("id");
  let body: { id?: unknown; ids?: unknown } | null = null;
  if (!queryId) {
    body = (await req.json().catch(() => null)) as { id?: unknown; ids?: unknown } | null;
  }

  // Zbiorcze usuwanie (np. briefingi źródłowe po podsumowaniu tygodnia).
  if (body && Array.isArray(body.ids)) {
    const cleanIds = Array.from(
      new Set(body.ids.map(normalizeId).filter((v): v is string => v !== null)),
    );
    if (cleanIds.length === 0 || cleanIds.length > 100) {
      return jsonNoStore(
        {
          ok: false,
          error: { message: "Podaj od 1 do 100 poprawnych identyfikatorów wpisów do usunięcia." },
        },
        400,
      );
    }

    try {
      const deletedCount = await deleteBriefingsByIds(cleanIds);
      return jsonNoStore({ ok: true, deletedCount, deletedIds: cleanIds }, 200);
    } catch (err) {
      console.error("Błąd zbiorczego usuwania briefingów (/api/briefings):", err);
      return jsonNoStore(
        {
          ok: false,
          error: {
            message:
              err instanceof Error ? err.message : "Nie udało się usunąć wybranych wpisów.",
          },
        },
        500,
      );
    }
  }

  const rawId = queryId ?? body?.id;
  const id = normalizeId(rawId);
  if (!id) {
    return jsonNoStore(
      { ok: false, error: { message: "Podaj poprawny identyfikator wpisu do usunięcia." } },
      400,
    );
  }

  try {
    const deleted = await deleteBriefingById(id);
    if (!deleted) {
      return jsonNoStore(
        { ok: false, error: { message: "Nie znaleziono wpisu o podanym identyfikatorze." } },
        404,
      );
    }
    return jsonNoStore({ ok: true, id }, 200);
  } catch (err) {
    console.error("Błąd usuwania briefingu (/api/briefings):", err);
    return jsonNoStore(
      {
        ok: false,
        error: {
          message:
            err instanceof Error ? err.message : "Nie udało się usunąć wpisu z bazy danych.",
        },
      },
      500,
    );
  }
}
