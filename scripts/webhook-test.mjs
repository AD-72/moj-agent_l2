// Ręczny test webhooka: wysyła zdarzenie na POST /api/webhook lokalnego serwera (npm run dev) z sekretem WEBHOOK_SECRET
// z .env.local. Sekret jest wczytywany wbudowanym mechanizmem Node i nigdy nie jest wypisywany.
//
//   npm run webhook:test             zdarzenie testowe z poprawnym sekretem (model przygotowuje notatkę i zapisuje wpis)
//   npm run webhook:test:bad-secret  zły sekret: oczekiwane 401, bez wpisu i bez modelu
//   npm run webhook:test:bad-data    zdarzenie bez pola type: oczekiwane 400, bez wpisu i bez modelu
import { existsSync } from "node:fs";

const BASE = "http://localhost:3000";
const MODE = process.argv.includes("--bad-secret") ? "bad-secret" : process.argv.includes("--bad-data") ? "bad-data" : "ok";

const EVENT = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};
// Zdarzenie bez pola type (zły kształt danych).
const BAD_EVENT = { event_id: "evt-102", data: EVENT.data };

if (!existsSync(".env.local")) {
  console.error("Nie znalazłem pliku .env.local. Uruchom polecenie w głównym folderze projektu.");
  process.exit(1);
}
process.loadEnvFile(".env.local");

const realSecret = process.env.WEBHOOK_SECRET;
if (MODE !== "bad-secret" && !realSecret) {
  console.error("W .env.local brakuje zmiennej WEBHOOK_SECRET. Dopisz ją i uruchom polecenie ponownie.");
  process.exit(1);
}
// Zły sekret to zmyślony tekst, a nie prawdziwy sekret z drobną zmianą.
const secret = MODE === "bad-secret" ? "to-jest-zly-sekret-testowy" : realSecret;
const event = MODE === "bad-data" ? BAD_EVENT : EVENT;

const label = { ok: "poprawne zdarzenie", "bad-secret": "zdarzenie ze ZŁYM sekretem", "bad-data": "zdarzenie BEZ pola type" }[MODE];
console.log(`Wysyłam ${label} (${event.event_id}) na ${BASE}/api/webhook${MODE === "ok" ? " (to może potrwać do ok. minuty)" : ""}...`);

const started = Date.now();
let res;
try {
  res = await fetch(`${BASE}/api/webhook`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(event),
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
const elapsed = Date.now() - started;

console.log(`Status odpowiedzi: ${res.status} (czas: ${elapsed} ms)`);
const text = await res.text();
let body;
try {
  body = JSON.parse(text);
} catch {
  body = null;
}

// Tryby testujące odrzucenie: oczekujemy konkretnego statusu i braku wpisu.
if (MODE === "bad-secret" || MODE === "bad-data") {
  const expected = MODE === "bad-secret" ? 401 : 400;
  if (typeof body?.error === "string") console.log(`Komunikat: ${body.error}`);
  if (res.status === expected && !body?.id) {
    console.log(`OK: wywołanie zostało odrzucone (${expected}). Nie powstał wpis i nie był wołany model.`);
    process.exit(0);
  }
  console.error(`BŁĄD: oczekiwałem statusu ${expected} bez wpisu, a serwer odpowiedział ${res.status}${body?.id ? ` i utworzył wpis o id ${body.id}` : ""}.`);
  process.exit(1);
}

if (res.status === 401) {
  console.error("Odmowa (401): WEBHOOK_SECRET z .env.local nie zgadza się z tym, który zna uruchomiony serwer. Uruchom serwer ponownie po zmianie .env.local.");
  process.exit(1);
}
if (!body || typeof body !== "object") {
  console.error("Odpowiedź nie jest w formacie JSON. Początek odpowiedzi:");
  console.error(text.slice(0, 300));
  process.exit(1);
}
if (body.podsumowanie) console.log(body.podsumowanie);
if (!res.ok || body.ok !== true) {
  console.error(`Zdarzenie nie zostało przetworzone: ${typeof body.error === "string" ? body.error : "nieznany błąd"}`);
  process.exit(1);
}
console.log(`Zapisano w bazie (id: ${body.id ?? "?"}, status: ${body.status ?? "?"}).`);
console.log("\n" + body.content);
