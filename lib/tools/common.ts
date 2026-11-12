// Wspólne elementy narzędzi agenta: pobieranie danych z limitem czasu, godzina pobrania
// i zamiana każdej awarii na czytelny komunikat po polsku (zamiast błędu aplikacji).

export const TOOL_TIMEOUT_MS = 6000;
const USER_AGENT = "moj-agent/1.0 (chatbot edukacyjny)";

// Godzina pobrania w czasie polskim, np. „12.11.2026, 19:23 (czas polski)”.
export function retrievedAt(date: Date = new Date()): string {
  return (
    date.toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Warsaw",
    }) + " (czas polski)"
  );
}

// Błąd z komunikatem po polsku, który wolno pokazać użytkownikowi i modelowi.
export class ToolUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolUserError";
  }
}

export type ToolFailure = { ok: false; blad: string; pobrano: string };

export function failure(blad: string): ToolFailure {
  return { ok: false, blad, pobrano: retrievedAt() };
}

export type HttpResult = {
  status: number;
  ok: boolean;
  text: string;
  // Sparsowany JSON, a przy niepoprawnym JSON-ie (np. strona błędu HTML) undefined.
  json: unknown;
};

// GET z limitem czasu. Rzuca tylko przy awarii sieci lub przekroczeniu czasu; statusy HTTP zwraca
// do obsługi przez wywołującego, bo każde API opisuje błędy inaczej.
export async function httpGet(url: string, headers?: Record<string, string>): Promise<HttpResult> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...headers },
    signal: AbortSignal.timeout(TOOL_TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    json = undefined;
  }
  return { status: res.status, ok: res.ok, text, json };
}

// Uruchamia narzędzie i nigdy nie rzuca błędu: awaria usługi, zły kształt danych albo timeout
// kończą się komunikatem { ok: false, blad }. Szczegóły techniczne idą tylko do logu serwera.
export async function runTool<T extends object>(
  serviceName: string,
  fn: () => Promise<T>,
): Promise<T | ToolFailure> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ToolUserError) return failure(error.message);
    console.error(`Błąd narzędzia (${serviceName}):`, error);
    return failure(
      `Nie udało się pobrać danych: usługa ${serviceName} nie odpowiada lub zwróciła nieoczekiwane dane. Spróbuj ponownie za chwilę.`,
    );
  }
}

// Zaokrąglenie do podanej liczby miejsc (bez artefaktów typu 0.30000000000000004).
export function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

export function weekdayPl(isoDate: string): string {
  // Dzień tygodnia dla daty kalendarzowej (RRRR-MM-DD), niezależnie od strefy czasowej serwera.
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("pl-PL", { weekday: "long", timeZone: "UTC" });
}
