import { runTravelSummary, travelSummaryRequestSchema } from "@/lib/travel-summary";
import { getAuthUser } from "@/lib/auth";
import { withUsage } from "@/lib/usage-context";
import { checkAndRecordUsage } from "@/lib/usage-limit";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Podsumowanie panelu podróży napisane przez agenta (2-3 zdania). Wywołuje model, więc działa tylko po zalogowaniu.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i wywołaniem modelu.
  const user = await getAuthUser();
  if (!user) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  // Limit wywołań na osobę (lib/usage-limit.ts): zaraz po sprawdzeniu logowania, przed walidacją. Odrzucona potem prośba też zużywa limit.
  const usage = await checkAndRecordUsage(user, "/api/dashboard/summary", process.env.OPENROUTER_MODEL);
  if (!usage.ok) return text(usage.message, usage.status);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = travelSummaryRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return text("Nieprawidłowe żądanie: wymagane pola miasto, data i karty (do 5) w dozwolonym formacie.", 400);
  }

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    return text(
      "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
      500,
    );
  }

  // Tokeny z AI SDK uzupełniają wiersz api_usage tego wywołania.
  return Response.json(await withUsage(usage, model, () => runTravelSummary({ request: parsed.data, apiKey, model, signal: req.signal })));
}
