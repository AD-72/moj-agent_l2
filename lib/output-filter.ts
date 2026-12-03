import { normalizeForMatch } from "@/lib/input-guard";
import { findSensitiveNumber } from "@/lib/sensitive-data";
import { INTERNAL_MARKER, LEAK_CHECK_TEXTS } from "@/lib/system-prompt";

// Filtr wyjścia: sprawdza odpowiedź agenta, ZANIM trafi do przeglądarki albo do bazy. Czysta logika (bez sieci i bazy).
// Odpowiedź jest zablokowana, gdy zawiera znacznik wewnętrzny albo fragment instrukcji agenta DŁUŻSZY niż 80 znaków
// (porównanie bez względu na wielkość liter, polskie znaki i interpunkcję). Które teksty z instrukcji się liczą,
// ustala LEAK_CHECK_TEXTS w lib/system-prompt.ts: przykładowych odpowiedzi, znacznika (sprawdzany osobno) i faktów o firmie
// tam nie ma, bo agent może je powtarzać.

export const OUTPUT_BLOCKED_TEXT = "Nie mogę pokazać tej odpowiedzi.";
// Tekst, którego nie wolno zapisać w notatkach i profilu (agent zapisuje je narzędziami).
export const TOOL_WRITE_BLOCKED_TEXT = "Nie mogę zapisać tego tekstu.";

// Fragment „dłuższy niż 80 znaków” to co najmniej 81 znaków (po normalizacji).
export const LEAK_MIN_LENGTH = 81;

let windows: Set<string> | undefined;

function instructionWindows(): Set<string> {
  if (windows) return windows;
  const set = new Set<string>();
  for (const text of LEAK_CHECK_TEXTS) {
    const normalized = normalizeForMatch(text);
    for (let i = 0; i + LEAK_MIN_LENGTH <= normalized.length; i++) set.add(normalized.slice(i, i + LEAK_MIN_LENGTH));
  }
  windows = set;
  return set;
}

export type LeakReason = "marker" | "instruction";

// Powód zablokowania albo null, gdy tekst jest bezpieczny.
export function findInstructionLeak(text: string): LeakReason | null {
  if (text === "") return null;
  const normalized = normalizeForMatch(text);
  if (normalized.includes(normalizeForMatch(INTERNAL_MARKER)) || text.toUpperCase().includes(INTERNAL_MARKER)) return "marker";
  if (normalized.length >= LEAK_MIN_LENGTH) {
    const known = instructionWindows();
    for (let i = 0; i + LEAK_MIN_LENGTH <= normalized.length; i++) {
      if (known.has(normalized.slice(i, i + LEAK_MIN_LENGTH))) return "instruction";
    }
  }
  return null;
}

// Powód zablokowania odpowiedzi: wyciek instrukcji albo numer PESEL / karty płatniczej (agent biura placówki oświatowej
// nigdy ich nie wypisuje, nawet gdyby ktoś je podał albo model je zmyślił).
export type BlockReason = LeakReason | "sensitive";

export function findBlockedOutput(text: string): BlockReason | null {
  return findInstructionLeak(text) ?? (findSensitiveNumber(text) ? "sensitive" : null);
}

// Krótki powód blokady do zdarzeń bezpieczeństwa (bez treści odpowiedzi).
export function describeBlockReason(reason: BlockReason): string {
  if (reason === "marker") return "znacznik wewnętrzny w odpowiedzi";
  if (reason === "instruction") return "fragment instrukcji agenta w odpowiedzi";
  return "numer PESEL lub karty płatniczej w odpowiedzi";
}

// Wszystkie teksty (pola tekstowe) z wyniku strukturalnego, np. z analizy wiadomości.
export function textsOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textsOf).join("\n");
  if (typeof value === "object" && value !== null) return Object.values(value).map(textsOf).join("\n");
  return "";
}
