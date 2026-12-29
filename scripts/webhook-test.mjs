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
  console.error("Brak zmiennej WEBHOOK_SECRET w pliku .env.local. Dopisz ją i uruchom serwer ponownie.");
  process.exit(1);
}

const event = {
  event_id: "evt-101",
  type: "nowa_opinia",
  data: {
    klient: "Irena Sowa",
    ocena: 2,
    tresc: "Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.",
  },
};

try {
  const res = await fetch(`${BASE_URL}/api/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify(event),
  });

  const body = await res.json().catch(() => null);
  console.log(`Status HTTP: ${res.status}`);

  if (!res.ok || !body?.ok) {
    console.error("Błąd:", body?.error ?? `HTTP ${res.status}`);
    process.exit(1);
  }

  console.log(
    `Podsumowanie: id=${body.id}, event_id=${body.event_id}, duplicate=${body.duplicate}, status=${body.status}, czas=${body.timeWarsaw}`,
  );
  if (body.message) console.log(body.message);
  console.log("");
  console.log(body.content);
} catch {
  console.error(`Nie udało się połączyć z serwerem ${BASE_URL}. Sprawdź, czy działa npm run dev.`);
  process.exit(1);
}
