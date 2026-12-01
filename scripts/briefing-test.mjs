// Ręczny test porannego briefingu: woła GET /api/cron/morning na lokalnym serwerze (npm run dev) z sekretem z .env.local.
// Sekret jest wczytywany wbudowanym mechanizmem Node i nigdy nie jest wypisywany.
import { existsSync } from "node:fs";

// Domyślnie woła lokalny serwer (npm run briefing:test). Z flagą --prod (npm run briefing:prod) woła adres APP_URL z .env.local,
// czyli aplikację na Vercel (to nie sekret, tylko adres, np. https://twoja-aplikacja.vercel.app).
const PROD = process.argv.includes("--prod");
let BASE = "http://localhost:3000";

if (!existsSync(".env.local")) {
  console.error("Nie znalazłem pliku .env.local. Uruchom polecenie w głównym folderze projektu.");
  process.exit(1);
}
process.loadEnvFile(".env.local");

if (PROD) {
  const raw = (process.env.APP_URL || "").trim();
  if (!raw) {
    console.error("W .env.local brakuje APP_URL. Dopisz linię APP_URL=https://adres-twojej-aplikacji.vercel.app (bez sekretów) i uruchom polecenie ponownie.");
    process.exit(1);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    console.error("APP_URL nie jest poprawnym adresem. Powinien zaczynać się od https://, np. https://twoja-aplikacja.vercel.app");
    process.exit(1);
  }
  // Sekret wysyłamy tylko szyfrowanym połączeniem (http dozwolone wyłącznie dla localhost).
  if (parsed.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsed.hostname)) {
    console.error("APP_URL musi zaczynać się od https://, żeby sekret nie szedł niezaszyfrowany.");
    process.exit(1);
  }
  BASE = parsed.origin;
}

const secret = process.env.CRON_SECRET;
if (!secret) {
  console.error("W .env.local brakuje zmiennej CRON_SECRET. Dopisz ją (taką samą jak na Vercel) i uruchom polecenie ponownie.");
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
      : PROD ? `Aplikacja nie odpowiada pod adresem ${BASE}. Sprawdź APP_URL i czy wdrożenie na Vercel jest gotowe.` : `Serwer nie odpowiada pod adresem ${BASE}. Uruchom go poleceniem: npm run dev (i poczekaj, aż będzie gotowy).`,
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
  console.error(PROD ? "Odmowa (401): CRON_SECRET z .env.local różni się od CRON_SECRET ustawionego na Vercel (albo po zmianie na Vercel nie było ponownego wdrożenia)." : "Odmowa (401): sekret z .env.local nie zgadza się z tym, który zna uruchomiony serwer. Uruchom serwer ponownie po zmianie .env.local.");
  process.exit(1);
}
if (!body || typeof body !== "object") {
  console.error("Odpowiedź nie jest w formacie JSON. Początek odpowiedzi:");
  console.error(text.slice(0, 300));
  process.exit(1);
}
if (!res.ok || body.ok !== true) {
  if (body && body.podsumowanie) console.error(body.podsumowanie);
  console.error(`Briefing nie powstał: ${typeof body.error === "string" ? body.error : "nieznany błąd"}${body.savedId ? ` (zapisano wiersz o id ${body.savedId} ze statusem „błąd”)` : ""}`);
  process.exit(1);
}

if (body.podsumowanie) console.log(body.podsumowanie);
if (body.already) {
  console.log(body.message ?? "Briefing na dzisiaj już istnieje.");
  process.exit(0);
}
console.log(`Zapisano w bazie (id: ${body.id ?? "?"}, status: ${body.status ?? "?"}).${Array.isArray(body.missing) && body.missing.length > 0 ? " Uwaga: briefing częściowy, część danych nie odpowiedziała (sekcja „Czego brakuje”)." : ""}`);
console.log("\n" + body.content);
