import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getAdminDashboardData } from "@/lib/admin-analytics";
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

export async function GET(req: Request) {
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
      reason: "Próba pobrania danych GET /api/admin/dashboard bez uprawnień administratora",
    });
    return jsonNoStore(
      { ok: false, error: { code: "forbidden", message: "Brak dostępu." } },
      403,
    );
  }

  const rawDays = new URL(req.url).searchParams.get("days") ?? "7";
  if (rawDays !== "7" && rawDays !== "30") {
    return jsonNoStore(
      { ok: false, error: { code: "bad_request", message: "Dozwolony zakres to 7 albo 30 dni." } },
      400,
    );
  }
  const days = rawDays === "30" ? 30 : 7;

  try {
    const data = await getAdminDashboardData(days);
    return jsonNoStore({ ok: true, data }, 200);
  } catch (error) {
    console.error("Błąd odczytu /api/admin/dashboard:", error);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: "db_error",
          message:
            error instanceof Error
              ? error.message
              : "Nie udało się pobrać statystyk panelu administratora.",
        },
      },
      500,
    );
  }
}
