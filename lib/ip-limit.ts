// Dodatkowy, SŁABY hamulec: licznik w pamięci jednej instancji serwera.
// Na hostingu serverless każda instancja ma własny licznik i restart go zeruje,
// więc to NIE jest globalna ochrona. Prawdziwy limit wymaga wspólnego magazynu
// (np. Redis/KV) albo reguł zapory hostingu.

const WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 20;
const MAX_ENTRIES = 5000;

const failures = new Map<string, { count: number; resetAt: number }>();

export function clientIp(req: Request): string {
  // Wiarygodne tylko, gdy nagłówek ustawia zaufany hosting (np. Vercel).
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export function ipRetryAfterSeconds(ip: string): number {
  const entry = failures.get(ip);
  if (!entry) return 0;
  if (entry.resetAt <= Date.now()) {
    failures.delete(ip);
    return 0;
  }
  return entry.count >= MAX_FAILURES ? Math.ceil((entry.resetAt - Date.now()) / 1000) : 0;
}

export function recordIpFailure(ip: string): void {
  const now = Date.now();
  if (failures.size >= MAX_ENTRIES) {
    for (const [key, value] of failures) {
      if (value.resetAt <= now) failures.delete(key);
    }
    if (failures.size >= MAX_ENTRIES) failures.clear();
  }
  const entry = failures.get(ip);
  if (!entry || entry.resetAt <= now) {
    failures.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
}
