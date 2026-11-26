import type { MissionOutput, MissionRunSummary } from "./mission-types";

// Odczyt wierszy tabeli mission_runs (bez importów serwerowych, żeby dało się testować osobno). Tabela ma kolumny mission,
// input i result (user_id wypełnia baza), a o reszcie (id, data dodania, typy kolumn: tekst albo jsonb) niczego nie zakładamy:
// - kolumny input i result mogą wrócić jako obiekt (jsonb) albo jako tekst z JSON-em,
// - data to created_at (gdy tabela ją ma), a w przeciwnym razie data wykonania misji zapisana w samym wyniku (generatedAt),
// - wynik z bazy sprawdzamy, zanim trafi do przeglądarki (musi mieć tytuł i listę sekcji).

export const RECENT_RUNS = 5;

type Row = Record<string, unknown>;

// Wartość kolumny jako obiekt: jsonb wraca jako obiekt, a kolumna tekstowa jako napis z JSON-em.
export function asObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return asObject(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

export function looksLikeOutput(value: unknown): value is MissionOutput {
  const output = asObject(value);
  return output !== null && typeof output.title === "string" && Array.isArray(output.sections);
}

// Krótki podgląd danych wejściowych do listy: pierwsza niepusta linia pierwszego pola tekstowego.
export function inputPreview(input: unknown): string {
  const object = asObject(input);
  let text = "";
  if (object) {
    text = Object.values(object).find((value): value is string => typeof value === "string" && value.trim() !== "") ?? "";
  } else if (typeof input === "string") {
    text = input;
  }
  const first = text.split(/\r\n|\r|\n/).find((line) => line.trim() !== "")?.trim() ?? "";
  return first.length > 70 ? `${first.slice(0, 70)}…` : first;
}

const DATE_COLUMNS = ["created_at", "inserted_at", "createdAt"];

// Data wykonania (ISO): z kolumny daty, a gdy jej nie ma albo jest nieczytelna, z pola generatedAt w wyniku.
export function rowDate(row: Row): string | null {
  const candidates = [...DATE_COLUMNS.map((name) => row[name]), asObject(row.result)?.generatedAt];
  for (const value of candidates) {
    if (typeof value === "string" && !Number.isNaN(new Date(value).getTime())) return value;
  }
  return null;
}

export function rowToSummary(row: Row, index: number): MissionRunSummary | null {
  const result = asObject(row.result);
  if (!looksLikeOutput(result)) return null;
  const id = row.id !== undefined && row.id !== null ? String(row.id) : `${rowDate(row) ?? "wiersz"}-${index}`;
  return { id, date: rowDate(row), preview: inputPreview(row.input), output: result };
}

// Najnowsze wykonania: sortujemy po dacie malejąco (wiersze bez daty na końcu) i bierzemy `limit` pierwszych.
// Wiersze z uszkodzonym wynikiem pomijamy.
export function pickRecent(rows: Row[], limit = RECENT_RUNS): MissionRunSummary[] {
  const summaries = rows.map((row, index) => rowToSummary(row, index)).filter((s): s is MissionRunSummary => s !== null);
  const time = (s: MissionRunSummary) => (s.date ? new Date(s.date).getTime() : -Infinity);
  return summaries.sort((a, b) => time(b) - time(a)).slice(0, limit);
}
