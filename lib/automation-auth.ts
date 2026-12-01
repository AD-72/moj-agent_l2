import { createHash, timingSafeEqual } from "node:crypto";

// Dostęp dla automatu (cron, webhook): sekret w nagłówku Authorization, a nie zalogowana osoba z ciasteczkiem.
// Czysta funkcja (bez Next.js), żeby dało się ją testować osobno. Sekretu nigdy nie wypisujemy ani nie zapisujemy w logach.

// Czy nagłówek Authorization jest równy „Bearer ” + sekret. Gdy sekretu brak albo jest pusty, zawsze false, więc brak
// zmiennej środowiskowej nigdy nie otwiera endpointu. Porównanie w stałym czasie (przez skróty SHA-256 o równej długości).
export function bearerMatches(authorizationHeader: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || secret.trim() === "") return false;
  if (typeof authorizationHeader !== "string") return false;
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  const received = createHash("sha256").update(authorizationHeader).digest();
  return timingSafeEqual(expected, received);
}
