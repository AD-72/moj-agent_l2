import "server-only";
import { getSupabase } from "@/lib/supabase";

// Lista zapisanych raportów z tabeli briefings (wspólna dla wszystkich zalogowanych osób). Tylko serwer.
// Czyta kluczem secret (wyjątek z AGENTS.md), więc WOŁAJ DOPIERO PO sprawdzeniu, że ktoś jest zalogowany.

export const BRIEFINGS_LIMIT = 20;

export type BriefingRow = {
  id: number;
  // Czas zapisu w UTC (z bazy).
  createdAt: string;
  content: string;
  status: string;
  trigger: string;
};

export type BriefingsList = { ok: true; rows: BriefingRow[] } | { ok: false; error: string };

export async function listBriefings(): Promise<BriefingsList> {
  const db = getSupabase();
  if (!db) {
    return { ok: false, error: "Połączenie z bazą jest wyłączone: sprawdź SUPABASE_URL (adres projektu) i SUPABASE_SECRET_KEY." };
  }
  const { data, error } = await db
    .from("briefings")
    .select("id, created_at, content, status, trigger_type")
    .order("created_at", { ascending: false })
    .limit(BRIEFINGS_LIMIT);
  if (error) {
    console.error("Błąd odczytu briefingów:", error.code, error.message);
    return { ok: false, error: "Nie udało się wczytać briefingów z bazy. Spróbuj ponownie za chwilę." };
  }
  const rows: BriefingRow[] = [];
  for (const row of data ?? []) {
    if (typeof row.id !== "number" || typeof row.created_at !== "string" || typeof row.content !== "string") continue;
    rows.push({
      id: row.id,
      createdAt: row.created_at,
      content: row.content,
      status: typeof row.status === "string" ? row.status : "",
      trigger: typeof row.trigger_type === "string" ? row.trigger_type : "",
    });
  }
  return { ok: true, rows };
}
