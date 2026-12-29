import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { setUserBanStatus } from "@/lib/admin-analytics";
import { logSecurityEvent } from "@/lib/security-store";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const banRequestSchema = z.strictObject({
  userId: z.string().uuid(),
  action: z.enum(["ban", "unban"]),
});

function jsonNoStore(payload: unknown, status: number): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    },
  });
}

export async function POST(req: Request) {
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
      reason: "Próba zmiany blokady konta POST /api/admin/users/ban bez uprawnień administratora",
    });
    return jsonNoStore(
      { ok: false, error: { code: "forbidden", message: "Brak dostępu." } },
      403,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonNoStore(
      { ok: false, error: { code: "bad_request", message: "Nieprawidłowy JSON w żądaniu." } },
      400,
    );
  }

  const parsed = banRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: "bad_request",
          message: "Podaj poprawny identyfikator użytkownika (UUID) oraz akcję ban albo unban.",
        },
      },
      400,
    );
  }

  try {
    const outcome = await setUserBanStatus({
      adminUserId: user.id,
      adminEmail: user.email ?? null,
      targetUserId: parsed.data.userId,
      action: parsed.data.action,
    });
    if (!outcome.ok) {
      return jsonNoStore(
        { ok: false, error: { code: "ban_rejected", message: outcome.message } },
        outcome.status,
      );
    }
    return jsonNoStore({ ok: true, user: outcome.user }, 200);
  } catch (error) {
    console.error("Błąd zmiany blokady konta (/api/admin/users/ban):", error);
    return jsonNoStore(
      {
        ok: false,
        error: {
          code: "server_error",
          message:
            error instanceof Error
              ? error.message
              : "Nie udało się zaktualizować stanu konta użytkownika.",
        },
      },
      500,
    );
  }
}
