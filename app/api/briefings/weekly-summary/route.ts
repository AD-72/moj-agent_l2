import { NextResponse } from "next/server";
import { generateWeeklyBriefingSummary } from "@/lib/briefing";
import { getBriefingModelName } from "@/lib/model";
import { checkAndRecordApiUsage, finalizeApiUsage } from "@/lib/security-store";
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

  let configuredModel: string | null = null;
  try {
    configuredModel = getBriefingModelName();
  } catch {
    configuredModel = process.env.OPENROUTER_BRIEFING_MODEL?.trim() || process.env.OPENROUTER_MODEL?.trim() || null;
  }

  const limitCheck = await checkAndRecordApiUsage({
    userId: user.id,
    userEmail: user.email ?? null,
    endpoint: "/api/briefings/weekly-summary",
    model: configuredModel,
  });
  if (!limitCheck.allowed) {
    return jsonNoStore(
      { ok: false, error: { code: limitCheck.code, message: limitCheck.message } },
      limitCheck.status,
    );
  }

  const outcome = await generateWeeklyBriefingSummary();
  if (!outcome.ok) {
    return jsonNoStore({ ok: false, error: { message: outcome.error } }, outcome.status);
  }

  await finalizeApiUsage(limitCheck.usageId, {
    model: outcome.modelUsed,
    inputTokens: outcome.usage.inputTokens,
    outputTokens: outcome.usage.outputTokens,
  });

  return jsonNoStore(outcome, 200);
}
