import type { SupabaseClient } from "@supabase/supabase-js";
import { RECENT_RUNS, pickRecent } from "./mission-runs-rules";
import type { MissionOutput, MissionRunSummary } from "./mission-types";

// Zapis i odczyt wykonań misji w tabeli mission_runs (kolumny: mission, input, result). Tylko serwer (importują to endpointy
// po sprawdzeniu sesji). Każda funkcja dostaje klienta Supabase ZALOGOWANEJ osoby (klucz publishable + jej sesja, patrz
// getAuthContext), a NIE klucz secret, więc bazy pilnuje RLS: osoba zapisuje i widzi tylko własne wiersze. Kolumnę user_id
// wypełnia baza (domyślnie auth.uid()); kod nigdy jej nie przyjmuje ani nie wysyła.

// Zapisuje wynik misji. Zwraca true po udanym zapisie; błąd bazy nie psuje misji (trafia do logu serwera, a funkcja zwraca false).
export async function saveMissionRun(
  db: SupabaseClient,
  missionId: string,
  input: Record<string, string>,
  output: MissionOutput,
): Promise<boolean> {
  try {
    const saved = await db.from("mission_runs").insert({ mission: missionId, input, result: output });
    if (saved.error) throw saved.error;
    return true;
  } catch (error) {
    console.error("Błąd zapisu wykonania misji w mission_runs:", error);
    return false;
  }
}

// Pięć ostatnich wykonań misji (najnowsze pierwsze). Rzuca błąd przy awarii bazy.
export async function listMissionRuns(db: SupabaseClient, missionId: string, limit = RECENT_RUNS): Promise<MissionRunSummary[]> {
  // Sortowanie po created_at w bazie. Gdy tabela nie ma takiej kolumny (kod 42703), pobieramy wiersze bez sortowania
  // i porządkujemy je po dacie z wyniku.
  const sorted = await db
    .from("mission_runs")
    .select("*")
    .eq("mission", missionId)
    .order("created_at", { ascending: false })
    .limit(limit * 4);
  if (!sorted.error) return pickRecent((sorted.data ?? []) as Record<string, unknown>[], limit);
  if (sorted.error.code !== "42703") throw sorted.error;

  const unsorted = await db.from("mission_runs").select("*").eq("mission", missionId).limit(200);
  if (unsorted.error) throw unsorted.error;
  return pickRecent((unsorted.data ?? []) as Record<string, unknown>[], limit);
}
