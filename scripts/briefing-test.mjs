import { existsSync } from "node:fs";

const BASE_URL = "http://localhost:3000";
const ENV_PATH = ".env.local";

if (existsSync(ENV_PATH)) {
  process.loadEnvFile(ENV_PATH);
} else {
  console.error("Brak pliku .env.local — utwórz go i ustaw zmienną CRON_SECRET.");
  process.exit(1);
}

const secret = process.env.CRON_SECRET?.trim();
if (!secret) {
  console.error("Brak zmiennej CRON_SECRET w pliku .env.local. Dopisz ją i uruchom serwer ponownie.");
  process.exit(1);
}

try {
  const res = await fetch(`${BASE_URL}/api/cron/morning`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${secret}`,
    },
  });

  const body = await res.json().catch(() => null);
  console.log(`Status HTTP: ${res.status}`);

  if (!res.ok || !body?.ok) {
    console.error("Błąd:", body?.error ?? `HTTP ${res.status}`);
    process.exit(1);
  }

  const infoParts = [
    `id=${body.id}`,
    `wyzwalacz=${body.triggerType}`,
    `status=${body.status}`,
    `czas=${body.timeWarsaw ?? body.createdAt}`,
  ];
  if (body.skipped) infoParts.push("pominięto=duplikat");
  if (body.modelUsed) infoParts.push(`model=${body.modelUsed}`);
  console.log(`Podsumowanie: ${infoParts.join(", ")}`);
  if (body.message) console.log(body.message);
  console.log("");
  console.log(body.content);
} catch {
  console.error(
    `Nie udało się połączyć z serwerem ${BASE_URL}. Sprawdź, czy działa npm run dev.`,
  );
  process.exit(1);
}
