import { bearerMatches } from "@/lib/automation-auth";
import { createBriefing } from "@/lib/briefing";

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Briefing tworzy model i kilka zapytań do sieci, więc limit jak w innych endpointach z modelem.
export const maxDuration = 90;

// Poranny briefing z harmonogramu (Vercel Cron wysyła GET z nagłówkiem Authorization: Bearer <CRON_SECRET>).
// Endpoint dla automatu: zamiast zalogowanej osoby sprawdza sekret. Brak zmiennej CRON_SECRET albo zły nagłówek = 401,
// zanim cokolwiek się uruchomi (model, sieć, baza). Odczyt nagłówka sprawia, że wykonuje się przy każdym wywołaniu
// (przy Cache Components handler GET czytający żądanie nie jest prerenderowany ani buforowany).
export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ ok: false, error: "Brak dostępu." }, 401);
  }

  const result = await createBriefing("cron");
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  return json({ ok: true, id: result.id, createdAt: result.createdAt, missing: result.missing, content: result.content }, 200);
}
