import { bearerMatches } from "@/lib/automation-auth";
import { responseSummary } from "@/lib/briefing-content";
import { processWebhookEvent } from "@/lib/webhook";
import { MAX_EVENT_JSON_LENGTH, validateWebhookEvent } from "@/lib/webhook-rules";

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Model przygotowuje reakcję (do dwóch prób), więc limit jak w innych endpointach z modelem.
export const maxDuration = 90;

// Webhook: zdarzenia z zewnętrznego systemu. Endpoint dla automatu: zamiast zalogowanej osoby sprawdza sekret
// (Authorization: Bearer <WEBHOOK_SECRET>). Brak zmiennej albo zły nagłówek = 401, zanim cokolwiek się uruchomi
// (treść nie jest czytana, model i baza nie są wołane). Potem kształt danych (400), a dopiero na końcu model.
// Treść zdarzenia to dane do analizy, nie polecenia. Agent niczego nie wysyła: wynik to notatka zapisana w briefings.
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.WEBHOOK_SECRET)) {
    return json({ ok: false, error: "Brak dostępu." }, 401);
  }

  // Większe żądania odrzucamy bez czytania (do 4 bajtów na znak w UTF-8).
  if (Number(request.headers.get("content-length") ?? 0) > MAX_EVENT_JSON_LENGTH * 4 + 1000) {
    return json({ ok: false, error: "Zdarzenie jest za duże." }, 413);
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em." }, 400);
  }
  const checked = validateWebhookEvent(raw);
  if (!checked.ok) return json({ ok: false, error: checked.message }, checked.status);

  const result = await processWebhookEvent(checked.event);
  if (!result.ok) {
    const podsumowanie = responseSummary("webhook", "błąd (nie zapisano)", new Date());
    console.log(`Webhook: ${podsumowanie} | event_id: ${checked.event.event_id}`);
    return json({ ok: false, podsumowanie, error: result.error }, result.status);
  }
  const at = result.createdAt ? new Date(result.createdAt) : new Date();
  const podsumowanie = responseSummary("webhook", result.status, Number.isNaN(at.getTime()) ? new Date() : at);
  console.log(`Webhook: ${podsumowanie} | event_id: ${checked.event.event_id}`);
  return json({ ok: true, podsumowanie, id: result.id, createdAt: result.createdAt, status: result.status, content: result.content }, 200);
}
