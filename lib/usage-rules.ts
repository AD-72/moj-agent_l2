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
