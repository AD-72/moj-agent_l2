import { NextResponse } from "next/server";
import { generateWeeklyBriefingSummary } from "@/lib/briefing";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export const maxDuration = 60;

function jsonNoStore(payload: unknown, status: number): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      Pragma: "no-cache",
    },
  });
}

export async function POST() {
  // 1. Zawsze najpierw weryfikujemy sesję zalogowanej osoby.
  const user = await getAuthenticatedUser();
  if (!user) {
    return jsonNoStore({ ok: false, error: { message: "Wymagane logowanie." } }, 401);
  }

  const outcome = await generateWeeklyBriefingSummary();
  if (!outcome.ok) {
    return jsonNoStore({ ok: false, error: { message: outcome.error } }, outcome.status);
  }

  return jsonNoStore(outcome, 200);
}
