import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getAdminUsersData } from "@/lib/admin-analytics";
import { logSecurityEvent } from "@/lib/security-store";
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

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore(
      { ok: false, error: { code: "unauthorized", message: "Wymagane logowanie." } },
      401,
    );
  }

  if (!isAdminEmail(user.email)) {
    await logSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba pobrania danych GET /api/admin/users bez uprawnień administratora",
    });
    return jsonNoStore(
      { ok: false, error: { code: "forbidden", message: "Brak dostępu." } },
      403,
    );
  }

  try {
    const users = await getAdminUsersData();
    return jsonNoStore({ ok: true, users }, 200);
  } catch (error) {
    console.error("Błąd odczytu /api/admin/users:", error);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: "db_error",
          message:
            error instanceof Error ? error.message : "Nie udało się pobrać listy kont użytkowników.",
        },
      },
      500,
    );
  }
}
