import { getAuthContext } from "@/lib/auth";
import { listMissionRuns } from "@/lib/mission-runs";
import { findMission } from "@/lib/missions";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

// Pięć ostatnich wykonań misji zalogowanej osoby (lista pod misją na stronie /misje). Czyta bazę klientem tej osoby (RLS),
// więc widzi tylko własne wiersze. Identyfikator osoby pochodzi wyłącznie z sesji, nigdy z adresu ani z treści żądania.
export async function GET(req: Request) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem adresu i dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }

  const missionId = new URL(req.url).searchParams.get("mission") ?? "";
  const mission = findMission(missionId);
  if (!mission) return text("Nieznana misja.", 400);
  if (!mission.saveRuns) return Response.json({ ok: true, runs: [] }, { headers: { "Cache-Control": "no-store" } });

  try {
    const runs = await listMissionRuns(auth.db, mission.id);
    return Response.json({ ok: true, runs }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Błąd odczytu wykonań misji z mission_runs:", error);
    return text("Nie udało się wczytać zapisanych wykonań. Spróbuj ponownie za chwilę.", 502);
  }
}
