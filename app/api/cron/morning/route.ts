import { bearerMatches } from "@/lib/automation-auth";
import { createBriefing } from "@/lib/briefing";
import { responseSummary } from "@/lib/briefing-content";

function json(body: unknown, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Briefing tworzy model i kilka zapytań do sieci, więc limit jak w innych endpointach z modelem.
export const maxDuration = 90;

// Czas z bazy (created_at, UTC) albo, gdy go nie ma, bieżący.
function timeOf(value: string | null): Date {
  const parsed = value ? new Date(value) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

// Poranny briefing z harmonogramu (Vercel Cron wysyła GET z nagłówkiem Authorization: Bearer <CRON_SECRET>).
// Endpoint dla automatu: zamiast zalogowanej osoby sprawdza sekret. Brak zmiennej CRON_SECRET albo zły nagłówek = 401,
// zanim cokolwiek się uruchomi (model, sieć, baza). Odczyt nagłówka sprawia, że wykonuje się przy każdym wywołaniu
// (przy Cache Components handler GET czytający żądanie nie jest prerenderowany ani buforowany).
export async function GET(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ ok: false, error: "Brak dostępu." }, 401);
  }

  // Vercel Cron dodaje nagłówek x-vercel-cron-schedule (wywołanie z harmonogramu = „cron”). Bez niego to wywołanie ręczne
  // (np. npm run briefing:test albo briefing:prod z poprawnym sekretem). Ręczne zawsze tworzy nowy briefing,
  // a drugie wywołanie „cron” tego samego dnia (czas polski) niczego nie tworzy.
  const trigger = request.headers.has("x-vercel-cron-schedule") ? "cron" : "ręcznie";
  const result = await createBriefing(trigger);

  // Jedna linijka w logach Vercel (wyzwalacz, status, godzina) i to samo w odpowiedzi.
  if (!result.ok) {
    const podsumowanie = responseSummary(trigger, result.savedId ? "błąd (zapisano wiersz)" : "błąd (nie zapisano)", new Date());
    console.log(`Briefing: ${podsumowanie}`);
    return json({ ok: false, podsumowanie, error: result.error, savedId: result.savedId ?? null }, result.status);
  }
  if (result.already) {
    const podsumowanie = responseSummary(trigger, `już istnieje (${result.status})`, timeOf(result.createdAt));
    console.log(`Briefing: ${podsumowanie}`);
    return json(
      {
        ok: true,
        already: true,
        podsumowanie,
        message: "Briefing z wyzwalaczem „cron” na dzisiaj już istnieje, więc nie utworzyłem drugiego.",
        id: result.id,
        createdAt: result.createdAt,
        status: result.status,
      },
      200,
    );
  }
  const podsumowanie = responseSummary(trigger, result.status, timeOf(result.createdAt));
  console.log(`Briefing: ${podsumowanie}`);
  return json(
    { ok: true, podsumowanie, id: result.id, createdAt: result.createdAt, status: result.status, missing: result.missing, content: result.content },
    200,
  );
}
