// Ręczny test porannego briefingu: woła GET /api/cron/morning na lokalnym serwerze (npm run dev) z sekretem z .env.local.
// Sekret jest wczytywany wbudowanym mechanizmem Node i nigdy nie jest wypisywany.
import { existsSync } from "node:fs";

const BASE = process.env.BRIEFING_TEST_URL || "http://localhost:3000";

if (!existsSync(".env.local")) {
  console.error("Nie znalazłem pliku .env.local. Uruchom polecenie w głównym folderze projektu.");
  process.exit(1);
}
process.loadEnvFile(".env.local");

const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("W .env.local brakuje zmiennej CRON_SECRET. Dopisz ją (oraz na Vercel) i uruchom serwer ponownie.");
  process.exit(1);
}

console.log(`Wywołuję ${BASE}/api/cron/morning (to może potrwać do ok. minuty)...`);

let res;
try {
  res = await fetch(`${BASE}/api/cron/morning`, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(100_000),
  });
} catch (error) {
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  console.error(
    timedOut
      ? "Serwer nie odpowiedział w ciągu 100 sekund."
      : `Serwer nie odpowiada pod adresem ${BASE}. Uruchom go poleceniem: npm run dev (i poczekaj, aż będzie gotowy).`,
  );
  process.exit(1);
}

console.log(`Status odpowiedzi: ${res.status}`);
const text = await res.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  body = null;
}

if (res.status === 401) {
  console.error("Odmowa (401): sekret z .env.local nie zgadza się z tym, który zna uruchomiony serwer. Uruchom serwer ponownie po zmianie .env.local.");
  process.exit(1);
}
if (!body || typeof body !== "object") {
  console.error("Odpowiedź nie jest w formacie JSON. Początek odpowiedzi:");
  console.error(text.slice(0, 300));
  process.exit(1);
}
if (!res.ok || body.ok !== true) {
  console.error(`Briefing nie powstał: ${typeof body.error === "string" ? body.error : "nieznany błąd"}`);
  process.exit(1);
}

console.log(`Zapisano w bazie (id: ${body.id ?? "?"}, czas: ${body.createdAt ?? "?"}).${body.missing ? " Uwaga: w briefingu brakuje części danych (patrz na dole)." : ""}`);
console.log("\n" + body.content);
