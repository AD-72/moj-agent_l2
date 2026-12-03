// Reguły limitu wywołań na zalogowaną osobę (bez sieci i bazy, łatwe do testów). Sam licznik (tabela api_usage) jest
// w lib/usage-limit.ts. Limit to liczba wierszy tej osoby z ostatnich 60 minut; próg czytamy ze zmiennej RATE_LIMIT_PER_HOUR.

export const DEFAULT_RATE_LIMIT_PER_HOUR = 50;
export const USAGE_WINDOW_MS = 60 * 60 * 1000;

// Próg ze zmiennej środowiskowej: dodatnia liczba całkowita, a gdy zmiennej nie ma albo jest błędna, 50.
export function parseRateLimit(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_RATE_LIMIT_PER_HOUR;
  if (!/^\d{1,6}$/.test(raw.trim())) return DEFAULT_RATE_LIMIT_PER_HOUR;
  const value = Number(raw.trim());
  return value >= 1 ? value : DEFAULT_RATE_LIMIT_PER_HOUR;
}

// Za ile pełnych minut zwolni się miejsce w limicie: najstarsze liczone wywołanie wypada z okna po 60 minutach od zapisu.
export function minutesUntilFree(oldestInWindowIso: string | null | undefined, now: Date = new Date()): number {
  const oldest = oldestInWindowIso ? new Date(oldestInWindowIso).getTime() : NaN;
  if (Number.isNaN(oldest)) return 60;
  const ms = oldest + USAGE_WINDOW_MS - now.getTime();
  return Math.min(60, Math.max(1, Math.ceil(ms / 60_000)));
}

export function minutesLabel(minutes: number): string {
  if (minutes === 1) return "1 minutę";
  const lastTwo = minutes % 100;
  const last = minutes % 10;
  const few = last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14);
  return `${minutes} ${few ? "minuty" : "minut"}`;
}

export function limitMessage(limit: number, minutes: number): string {
  return `Wykorzystano limit ${limit} wywołań na godzinę. Spróbuj ponownie za ${minutesLabel(minutes)}.`;
}

// Gdy licznika nie da się odczytać lub zapisać, odmawiamy wywołania (nie przepuszczamy bez limitu).
export const USAGE_UNAVAILABLE_TEXT =
  "Nie mogę teraz sprawdzić limitu wywołań, więc nie wykonam tej prośby. Spróbuj ponownie za chwilę.";

// Czy kolejne wywołanie mieści się w limicie, gdy w ostatnich 60 minutach jest już `count` wywołań tej osoby.
export function withinLimit(count: number, limit: number): boolean {
  return count < limit;
}

// ---------------------------------------------------------------------------------------------------------------------
// Dzienny limit tokenów (osobny od limitu godzinowego). Dzień liczymy od północy czasu polskiego (lib/warsaw-time.ts),
// a tokeny to suma wejściowych i wyjściowych z wierszy api_usage tej osoby z bieżącego dnia.

export const DEFAULT_DAILY_TOKEN_LIMIT = 10_000;

// Próg ze zmiennej DAILY_TOKEN_LIMIT: dodatnia liczba całkowita, a gdy zmiennej nie ma albo jest błędna, 10 000.
export function parseDailyTokenLimit(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_DAILY_TOKEN_LIMIT;
  if (!/^\d{1,9}$/.test(raw.trim())) return DEFAULT_DAILY_TOKEN_LIMIT;
  const value = Number(raw.trim());
  return value >= 1 ? value : DEFAULT_DAILY_TOKEN_LIMIT;
}

// Liczba tokenów z wiersza (brak, ujemna albo nie-liczba = 0).
export function tokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function sumTokens(rows: ReadonlyArray<{ input_tokens?: unknown; output_tokens?: unknown }>): number {
  return rows.reduce((total, row) => total + tokenCount(row.input_tokens) + tokenCount(row.output_tokens), 0);
}

export function withinTokenLimit(used: number, limit: number): boolean {
  return used < limit;
}

// „3 godz. 12 min” albo „45 min” (zawsze w górę do pełnej minuty, co najmniej 1 min).
export function formatDuration(ms: number): string {
  const totalMinutes = Math.max(1, Math.ceil(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} godz.` : `${hours} godz. ${minutes} min`;
}

export function dailyLimitMessage(limit: number, msUntilReset: number): string {
  const duration = formatDuration(msUntilReset);
  // „godz.” kończy się kropką, więc nie dopisujemy drugiej.
  return `Dzienny limit ${limit.toLocaleString("pl-PL")} tokenów został wykorzystany. Odnowi się o północy czasu polskiego, za ${duration}${duration.endsWith(".") ? "" : "."}`;
}
