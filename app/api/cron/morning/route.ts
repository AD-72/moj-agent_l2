import { timingSafeEqual } from "node:crypto";
import { connection, NextResponse } from "next/server";
import { generateAndSaveMorningBriefing, type BriefingTriggerType } from "@/lib/briefing";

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

function isValidBearerSecret(headerValue: string | null, expectedSecret: string | undefined): boolean {
  const secret = expectedSecret?.trim();
  if (!secret || !headerValue) return false;
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(headerValue, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  // W Next.js 16 (cacheComponents: true) gwarantujemy wykonanie przy każdym wywołaniu.
  await connection();

  // 1. Najpierw sprawdzamy sekret z nagłówka Authorization — zanim dotkniemy bazy lub modelu.
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return jsonNoStore(
      {
        ok: false,
        error: "Brak dostępu: zmienna CRON_SECRET nie jest ustawiona na serwerze.",
      },
      401,
    );
  }

  const authHeader = req.headers.get("authorization");
  if (!isValidBearerSecret(authHeader, cronSecret)) {
    return jsonNoStore(
      {
        ok: false,
        error: "Brak dostępu: wymagany poprawny sekret w nagłówku Authorization.",
      },
      401,
    );
  }

  const triggerType: BriefingTriggerType = req.headers.get("x-vercel-cron-schedule")
    ? "cron"
    : "ręcznie";

  const outcome = await generateAndSaveMorningBriefing(triggerType);
  if (!outcome.ok) {
    console.error("[cron/morning] Błąd:", { triggerType, status: outcome.status, error: outcome.error });
    return jsonNoStore({ ok: false, error: outcome.error }, outcome.status);
  }

  console.info("[cron/morning]", {
    triggerType: outcome.triggerType,
    status: outcome.status,
    skipped: outcome.skipped,
    id: outcome.id,
    timeWarsaw: outcome.timeWarsaw,
    timeUtc: outcome.timeUtc,
  });

  return jsonNoStore(
    {
      ok: true,
      skipped: outcome.skipped,
      ...(outcome.message ? { message: outcome.message } : {}),
      id: outcome.id,
      triggerType: outcome.triggerType,
      status: outcome.status,
      timeWarsaw: outcome.timeWarsaw,
      timeUtc: outcome.timeUtc,
      createdAt: outcome.createdAt,
      modelUsed: outcome.modelUsed,
      content: outcome.content,
      sources: outcome.sources,
    },
    200,
  );
}
