import { existsSync } from "node:fs";

const ENV_PATH = ".env.local";

if (existsSync(ENV_PATH)) {
  process.loadEnvFile(ENV_PATH);
} else {
  console.error("Brak pliku .env.local — utwórz go i ustaw zmienne CRON_SECRET oraz APP_URL.");
  process.exit(1);
}

const secret = process.env.CRON_SECRET?.trim();
if (!secret) {
  console.error("Brak zmiennej CRON_SECRET w pliku .env.local.");
  process.exit(1);
}

const rawAppUrl = process.env.APP_URL?.trim();
if (!rawAppUrl) {
  console.error(
    "Brak zmiennej APP_URL w pliku .env.local. Dopisz np.:\nAPP_URL=https://twoj-adres.vercel.app",
  );
  process.exit(1);
}

if (!/^https?:\/\//i.test(rawAppUrl)) {
  console.error("Zmienna APP_URL musi zaczynać się od https:// (lub http://).");
  process.exit(1);
}

const appUrl = rawAppUrl.replace(/\/+$/, "");

try {
  const res = await fetch(`${appUrl}/api/cron/morning`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${secret}`,
    },
  });

  const body = await res.json().catch(() => null);
  console.log(`Adres: ${appUrl}/api/cron/morning`);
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
    `Nie udało się połączyć z ${appUrl}. Sprawdź, czy adres APP_URL jest poprawny i aplikacja jest opublikowana na Vercel.`,
  );
  process.exit(1);
}
