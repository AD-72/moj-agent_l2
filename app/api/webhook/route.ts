import { timingSafeEqual } from "node:crypto";
import { connection, NextResponse } from "next/server";
import { processWebhookEvent, webhookEventSchema } from "@/lib/webhook";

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

export async function POST(req: Request) {
  await connection();

  // 1. Najpierw sprawdzamy sekret z nagłówka Authorization — bez dotykania bazy ani modelu.
  const webhookSecret = process.env.WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return jsonNoStore(
      { ok: false, error: "Brak dostępu: zmienna WEBHOOK_SECRET nie jest ustawiona na serwerze." },
      401,
    );
  }

  const authHeader = req.headers.get("authorization");
  if (!isValidBearerSecret(authHeader, webhookSecret)) {
    return jsonNoStore(
      { ok: false, error: "Brak dostępu: wymagany poprawny sekret w nagłówku Authorization." },
      401,
    );
  }

  // 2. Walidacja JSON i kształtu zdarzenia.
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonNoStore(
      { ok: false, error: "Nieprawidłowe dane: ciało żądania musi być poprawnym JSON-em." },
      400,
    );
  }

  const parsed = webhookEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const fieldName = firstIssue?.path?.join(".") || "żądanie";
    const details = firstIssue?.message || "nieprawidłowy format danych";
    return jsonNoStore(
      {
        ok: false,
        error: `Nieprawidłowy kształt zdarzenia (${fieldName}): ${details} Wymagane pola: event_id (tekst), type (tekst), data (obiekt).`,
      },
      400,
    );
  }

  // 3. Przetworzenie zdarzenia (z atomową ochroną przed powtórkami event_id).
  const outcome = await processWebhookEvent(parsed.data);
  if (!outcome.ok) {
    console.error("[webhook] Błąd:", { event_id: parsed.data.event_id, status: outcome.status, error: outcome.error });
    return jsonNoStore({ ok: false, error: outcome.error }, outcome.status);
  }

  console.info("[webhook]", {
    event_id: outcome.event_id,
    type: outcome.type,
    duplicate: outcome.duplicate,
    id: outcome.id,
    status: outcome.status,
    timeWarsaw: outcome.timeWarsaw,
  });

  return jsonNoStore(outcome, 200);
}
