// Czas polski (Europe/Warsaw): wspólne funkcje dla briefingów, limitu dziennego i panelu bezpieczeństwa. Bez importów.
// W bazie czasy są w UTC; tutaj tylko przeliczanie na dzień i godzinę w Polsce (z uwzględnieniem czasu zimowego i letniego).

// Dzień kalendarzowy w Polsce (RRRR-MM-DD).
export function warsawDay(date: Date): string {
  return date.toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
}

// Czas polski z dopiskiem strefy, np. „01.12.2026, 19:16 CET (czas polski)” (CET zimą, CEST latem).
// W bazie czasy są w UTC (kolumna created_at i pola ISO w sources); to jest tylko wygląd na ekranie i w treści.
export function formatWarsawDateTime(date: Date): string {
  if (Number.isNaN(date.getTime())) return "nieznany czas";
  const text = date.toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" });
  const zone = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", timeZoneName: "short" })
    .formatToParts(date)
    .find((part) => part.type === "timeZoneName")?.value;
  return `${text}${zone ? ` ${zone}` : ""} (czas polski)`;
}

// Początek dnia kalendarzowego w Polsce (RRRR-MM-DD) jako chwila w UTC. Uwzględnia zmianę czasu (zimowy/letni).
export function warsawDayStartUtc(day: string): Date {
  const midnightUtc = Date.parse(`${day}T00:00:00Z`);
  const HOUR = 60 * 60 * 1000;
  for (const offsetHours of [1, 2, 0]) {
    const candidate = new Date(midnightUtc - offsetHours * HOUR);
    if (warsawDay(candidate) === day && warsawDay(new Date(candidate.getTime() - 1)) !== day) return candidate;
  }
  return new Date(midnightUtc - HOUR);
}

// Dzisiejsza północ w Polsce (początek dnia) i następna północ (kiedy odnawiają się dzienne limity).
export function warsawDayBounds(now: Date): { start: Date; next: Date } {
  const day = warsawDay(now);
  const nextDay = new Date(Date.parse(`${day}T12:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { start: warsawDayStartUtc(day), next: warsawDayStartUtc(nextDay) };
}
