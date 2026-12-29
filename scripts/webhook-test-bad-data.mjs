import { existsSync } from "node:fs";

const BASE_URL = "http://localhost:3000";
const ENV_PATH = ".env.local";

if (existsSync(ENV_PATH)) {
  process.loadEnvFile(ENV_PATH);
} else {
  console.error("Brak pliku .env.local — utwórz go i ustaw zmienną WEBHOOK_SECRET.");
  process.exit(1);
}

const secret = process.env.WEBHOOK_SECRET?.trim();
if (!secret) {
  console.error("Brak zmiennej WEBHOOK_SECRET w pliku .env.local.");
  process.exit(1);
}

// Celowo brakuje wymaganego pola „type” — endpoint ma zwrócić 400.
const invalidEvent = {
  event_id: "evt-bad-data",
  data: {
    klient: "Test",
    tresc: "Zdarzenie bez pola type.",
  },
};

try {
  const res = await fetch(`${BASE_URL}/api/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify(invalidEvent),
  });

  const body = await res.json().catch(() => null);
  console.log(`Status HTTP: ${res.status}`);
  console.log("Odpowiedź:", body?.error ?? JSON.stringify(body));
} catch {
  console.error(`Nie udało się połączyć z serwerem ${BASE_URL}. Sprawdź, czy działa npm run dev.`);
  process.exit(1);
}
