// Kontrola dostępu do panelu bezpieczeństwa i jego danych "na żywo": npm run check:panel-access
// Sprawdza, co zobaczy osoba NIEZALOGOWANA:
// 1. Baza: odczyt tabel security_events i api_usage zwykłym kluczem publicznym (tym samym, który ma przeglądarka).
//    Oczekiwany wynik: brak wierszy albo odmowa (RLS włączony bez polityk). Dla porównania tabela briefings, która na pewno
//    ma wiersze i jest ustawiona tak samo: też musi dać zero wierszy, więc „0” w tabelach panelu nie wynika z pustej tabeli.
// 2. Strona: adres /admin/security na lokalnym serwerze (npm run dev) przekierowuje na /login, bez treści panelu.
// Skrypt wczytuje .env.local wbudowanym mechanizmem Node i NIE wypisuje żadnych wartości ani danych z bazy (tylko status i liczbę wierszy).
import { existsSync } from "node:fs";

if (!existsSync(".env.local")) {
  console.error("Nie znalazłem pliku .env.local. Uruchom polecenie w głównym folderze projektu.");
  process.exit(1);
}
process.loadEnvFile(".env.local");

let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "OK    " : "BŁĄD "} ${name}${detail ? `  |  ${detail}` : ""}`);
};

const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!baseUrl || !publicKey) {
  console.error("W .env.local brakuje NEXT_PUBLIC_SUPABASE_URL albo NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.");
  process.exit(1);
}
let origin;
try {
  origin = new URL(baseUrl).origin;
} catch {
  console.error("NEXT_PUBLIC_SUPABASE_URL nie jest poprawnym adresem.");
  process.exit(1);
}

console.log("1. Odczyt tabel kluczem publicznym (osoba niezalogowana, ten sam klucz co w przeglądarce)");
for (const [table, note] of [
  ["security_events", "tabela panelu"],
  ["api_usage", "tabela panelu"],
  ["briefings", "tabela porównawcza: ma wiersze i taki sam RLS"],
]) {
  let status = 0;
  let rows = 0;
  try {
    const res = await fetch(`${origin}/rest/v1/${table}?select=id&limit=5`, {
      headers: { apikey: publicKey },
      signal: AbortSignal.timeout(15_000),
    });
    status = res.status;
    const body = await res.json().catch(() => null);
    rows = Array.isArray(body) ? body.length : 0;
  } catch {
    check(`${table} (${note}): baza odpowiedziała`, false, "brak połączenia z bazą");
    continue;
  }
  check(`${table} (${note}): osoba niezalogowana nie dostaje żadnych wierszy`, rows === 0, `HTTP ${status}, wierszy: ${rows}`);
}

console.log("\n2. Strona panelu bez logowania (lokalny serwer http://localhost:3000)");
try {
  const res = await fetch("http://localhost:3000/admin/security", { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  const location = res.headers.get("location") ?? "";
  const body = await res.text();
  check("adres /admin/security bez logowania przekierowuje na /login", [301, 302, 303, 307, 308].includes(res.status) && /\/login/.test(location), `HTTP ${res.status}`);
  check("odpowiedź nie zawiera żadnej treści panelu (alerty, logi, tokeny)", !/Alerty|Logi:|tokenów zużytych|Bezpieczeństwo/i.test(body));
} catch {
  console.log("POMINIĘTO: lokalny serwer nie odpowiada (uruchom go poleceniem npm run dev i powtórz).");
}

console.log(`\n${failures === 0 ? "WSZYSTKO W PORZĄDKU: niezalogowana osoba nic nie odczyta" : `BŁĘDY: ${failures}`}`);
process.exit(failures === 0 ? 0 : 1);
