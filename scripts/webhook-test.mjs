// Ręczny test webhooka: wysyła zdarzenie testowe na POST /api/webhook lokalnego serwera (npm run dev) z sekretem WEBHOOK_SECRET
// z .env.local. Sekret jest wczytywany wbudowanym mechanizmem Node i nigdy nie jest wypisywany.
import { existsSync } from "node:fs";

const BASE = "http://localhost:3000";

const EVENT = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

if (!existsSync(".env.local")) {
  console.error("Nie znalazłem pliku .env.local. Uruchom polecenie w głównym folderze projektu.");
  process.exit(1);
}
process.loadEnvFile(".env.local");

const secret = process.env.WEBHOOK_SECRET;
if (!secret) {
  console.error("W .env.local brakuje zmiennej WEBHOOK_SECRET. Dopisz ją i uruchom polecenie ponownie.");
  process.exit(1);
}

console.log(`Wysyłam zdarzenie ${EVENT.event_id} (${EVENT.type}) na ${BASE}/api/webhook (to może potrwać do ok. minuty)...`);

let res;
try {
  res = await fetch(`${BASE}/api/webhook`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: JSON.stringify(EVENT),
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
