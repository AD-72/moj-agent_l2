import { z } from "zod";
import { MAX_TASK_MS } from "@/lib/agent-limits";
import { getAuthContext } from "@/lib/auth";
import { withUsage } from "@/lib/usage-context";
import { checkAndRecordUsage } from "@/lib/usage-limit";
import { buildInputSchema, firstInputProblem } from "@/lib/mission-input";
import type { MissionResponse } from "@/lib/mission-types";
import { saveMissionRun } from "@/lib/mission-runs";
import { findMission } from "@/lib/missions";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

function json(body: MissionResponse, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Misja może trwać do minuty (lib/agent-limits.ts); platforma nie może uciąć jej wcześniej.
export const maxDuration = 90;

// Strict: dokładnie dwa pola. Instrukcje, narzędzia i limity ustawia serwer, przeglądarka podaje tylko id misji i dane formularza.
const requestSchema = z.strictObject({ mission: z.string(), input: z.record(z.string(), z.unknown()) });

// Uruchamianie misji (strona /misje). Wynik to wyłącznie tekst do przeczytania: endpoint niczego nie zapisuje i niczego nie wysyła.
export async function POST(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem treści i wywołaniem modelu.
  // Zwraca też klienta bazy zalogowanej osoby: z niego korzysta zapis wykonań misji (RLS).
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  // Limit wywołań na osobę (lib/usage-limit.ts): zaraz po sprawdzeniu logowania, przed walidacją. Odrzucona potem prośba też zużywa limit.
  const usage = await checkAndRecordUsage(auth.user, "/api/missions", process.env.OPENROUTER_MODEL);
  if (!usage.ok) return text(usage.message, usage.status);

  if (Number(req.headers.get("content-length") ?? 0) > 20_000) return text("Żądanie jest za duże.", 413);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return text("Nieprawidłowe żądanie: treść nie jest poprawnym JSON-em.", 400);
  }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return text("Nieprawidłowe żądanie: wymagane są pola mission i input.", 400);

  const mission = findMission(parsed.data.mission);
  if (!mission) return text("Nieznana misja.", 400);

  // Pola formularza sprawdzamy według definicji misji (tekst, niepusty, w limicie długości, bez dodatkowych pól).
  const input = buildInputSchema(mission.fields).safeParse(parsed.data.input);
  if (!input.success) return text(firstInputProblem(input.error), 400);
  // Reguły samej misji (np. trzy różne firmy, od 2 do 5 kryteriów).
  const problem = mission.validate?.(input.data);
  if (problem) return text(problem, 400);

  const apiKey = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;
  if (!apiKey || !model) {
    return text(
      "Brak konfiguracji: uzupełnij OPENROUTER_API_KEY i OPENROUTER_MODEL w pliku .env.local, a potem uruchom serwer ponownie.",
      500,
    );
  }

  // Wspólny limit czasu całej misji oraz przerwanie, gdy przeglądarka zamknie połączenie.
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(MAX_TASK_MS)]);
  // Tokeny z AI SDK (wyszukiwanie i układanie wyniku) uzupełniają wiersz api_usage tego wywołania.
  const result = await withUsage(usage, model, () => mission.run(input.data, { apiKey, model, signal }));
  if (!result.ok) return json({ ok: false, error: result.error }, result.status);
  // Data i godzina wykonania misji: ustawia serwer (strona pokazuje ją pod każdym wynikiem).
  const output = { ...result.output, generatedAt: new Date().toISOString() };

  // Misje z saveRuns zapisują wynik w mission_runs przez klienta zalogowanej osoby. Wyniku „potrzebuję więcej informacji”
  // nie zapisujemy (to prośba o uzupełnienie, a nie wynik). Błąd zapisu nie psuje misji: wynik wraca z saved: false.
  if (mission.saveRuns && !output.needsInput) {
    const saved = await saveMissionRun(auth.db, mission.id, input.data, output);
    return json({ ok: true, output, saved }, 200);
  }
  return json({ ok: true, output }, 200);
}
