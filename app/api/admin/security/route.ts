import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getSecurityDashboardData, logSecurityEvent } from "@/lib/security-store";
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
  // 1. Zawsze najpierw weryfikujemy sesję zalogowanej osoby.
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore(
      { ok: false, error: { code: "unauthorized", message: "Wymagane logowanie." } },
      401,
    );
  }

  // 2. Panel i logi są dostępne wyłącznie dla adresów z ADMIN_EMAILS.
  if (!isAdminEmail(user.email)) {
    await logSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba pobrania danych GET /api/admin/security bez uprawnień administratora",
    });
    return jsonNoStore(
      { ok: false, error: { code: "forbidden", message: "Brak dostępu." } },
      403,
    );
  }

  try {
    const data = await getSecurityDashboardData();
    return jsonNoStore({ ok: true, data }, 200);
  } catch (error) {
    console.error("Błąd odczytu panelu bezpieczeństwa (/api/admin/security):", error);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: "db_error",
          message:
            error instanceof Error
              ? error.message
              : "Nie udało się pobrać danych bezpieczeństwa z Supabase.",
        },
      },
      500,
    );
  }
}
