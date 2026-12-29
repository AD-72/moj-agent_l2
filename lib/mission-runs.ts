import type { SupabaseClient } from "@supabase/supabase-js";
import { MISSION_IDS, type MissionExecutionResult, type MissionId } from "@/lib/missions";

export const MAX_SAVED_RUNS_PER_MISSION = 5;

export interface SavedMissionRun {
  id: string;
  createdAt: string;
  mission: MissionId;
  inputPreview: string;
  input: string;
  result: MissionExecutionResult | null;
  rawResultText: string | null;
}

interface MissionRunRow {
  id: string | number;
  created_at: string;
  mission: string;
  input: string | null;
  result: string | null;
}

export function isValidMissionId(value: string | null | undefined): value is MissionId {
  return Boolean(value && (MISSION_IDS as ReadonlyArray<string>).includes(value));
}

export function buildInputPreview(rawInput: string | null | undefined): string {
  const firstLine = (rawInput ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*-\s*/, "").trim())
    .find((line) => line.length > 0);
  if (!firstLine) return "(brak opisu wejścia)";
  if (firstLine.length <= 95) return firstLine;
  return `${firstLine.slice(0, 94).trimEnd()}…`;
}

function parseStoredResult(raw: string | null): {
  result: MissionExecutionResult | null;
  rawResultText: string | null;
} {
  if (!raw || !raw.trim()) {
    return { result: null, rawResultText: null };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<MissionExecutionResult> | null;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.ok === true &&
      typeof parsed.missionId === "string" &&
      isValidMissionId(parsed.missionId)
    ) {
      return { result: parsed as MissionExecutionResult, rawResultText: null };
    }
  } catch {
    // Fallback na czysty tekst, jeśli wiersz został zapisany poza JSON-em.
  }
  return { result: null, rawResultText: raw.trim() };
}

function mapRow(row: MissionRunRow): SavedMissionRun | null {
  if (!isValidMissionId(row.mission)) return null;
  const input = row.input ?? "";
  const { result, rawResultText } = parseStoredResult(row.result);
  return {
    id: String(row.id),
    createdAt: row.created_at,
    mission: row.mission,
    inputPreview: buildInputPreview(input),
    input,
    result,
    rawResultText,
  };
}

export async function saveMissionRun(params: {
  supabase: SupabaseClient;
  mission: MissionId;
  input: string;
  result: MissionExecutionResult;
}): Promise<SavedMissionRun | null> {
  const { supabase, mission, input, result } = params;
  try {
    // user_id baza wypełnia sama (default auth.uid()) i sprawdza polityką RLS.
    const { data, error } = await supabase
      .from("mission_runs")
      .insert({
        mission,
        input,
        result: JSON.stringify(result),
      })
      .select("id, created_at, mission, input, result")
      .single();

    if (error || !data) {
      console.error("Nie udało się zapisać wykonania misji w mission_runs:", error?.message);
      return null;
    }

    return mapRow(data as MissionRunRow);
  } catch (err) {
    console.error("Wyjątek podczas zapisu do mission_runs:", err);
    return null;
  }
}

export async function listRecentMissionRuns(
  supabase: SupabaseClient,
  mission: MissionId,
  limit = MAX_SAVED_RUNS_PER_MISSION,
): Promise<SavedMissionRun[]> {
  try {
    const { data, error } = await supabase
      .from("mission_runs")
      .select("id, created_at, mission, input, result")
      .eq("mission", mission)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) {
      console.error("Nie udało się pobrać historii mission_runs:", error?.message);
      return [];
    }

    return data
      .map((row) => mapRow(row as MissionRunRow))
      .filter((item): item is SavedMissionRun => item !== null);
  } catch (err) {
    console.error("Wyjątek podczas odczytu mission_runs:", err);
    return [];
  }
}

export function createEmptyRunsByMission(): Record<MissionId, SavedMissionRun[]> {
  return {
    raport: [],
    porownanie: [],
    "plan-tygodnia": [],
  };
}

export async function listRecentRunsForAllMissions(
  supabase: SupabaseClient,
): Promise<Record<MissionId, SavedMissionRun[]>> {
  const [raport, porownanie, planTygodnia] = await Promise.all([
    listRecentMissionRuns(supabase, "raport"),
    listRecentMissionRuns(supabase, "porownanie"),
    listRecentMissionRuns(supabase, "plan-tygodnia"),
  ]);
  return {
    raport,
    porownanie,
    "plan-tygodnia": planTygodnia,
  };
}
