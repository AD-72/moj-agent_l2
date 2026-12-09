import { tool } from "ai";
import { z } from "zod";

// Narzędzie „czas”: aktualna data, dzień tygodnia, godzina i różnica względem Polski
// w podanej strefie czasowej lub dla nazwy miasta (bez zależności od zewnętrznego API).
const WARSAW = "Europe/Warsaw";

const CITY_TIMEZONES: Record<string, string> = {
  warszawa: "Europe/Warsaw",
  krakow: "Europe/Warsaw",
  polska: "Europe/Warsaw",
  lizbona: "Europe/Lisbon",
  porto: "Europe/Lisbon",
  portugalia: "Europe/Lisbon",
  londyn: "Europe/London",
  rzym: "Europe/Rome",
  madryt: "Europe/Madrid",
  barcelona: "Europe/Madrid",
  paryz: "Europe/Paris",
  berlin: "Europe/Berlin",
  ateny: "Europe/Athens",
  oslo: "Europe/Oslo",
  praga: "Europe/Prague",
  wieden: "Europe/Vienna",
  zurich: "Europe/Zurich",
  zurych: "Europe/Zurich",
  "nowy jork": "America/New_York",
  tokio: "Asia/Tokyo",
  sydney: "Australia/Sydney",
};

const POLISH_DIACRITICS: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

export function resolveTimeZone(input?: string): string {
  const trimmed = input?.trim();
  if (!trimmed) return WARSAW;
  const normalized = trimmed
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS[ch] ?? ch)
    .replace(/\s+/g, " ");
  return CITY_TIMEZONES[normalized] ?? trimmed;
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("pl-PL", { timeZone });
    return true;
  } catch {
    return false;
  }
}

function getZoneOffsetMinutes(timeZone: string, date: Date): number {
  const formatParts = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(date);

  const toUtcTimestamp = (parts: Intl.DateTimeFormatPart[]) => {
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const hour = get("hour") === 24 ? 0 : get("hour");
    return Date.UTC(get("year"), get("month") - 1, get("day"), hour, get("minute"), get("second"));
  };

  return Math.round((toUtcTimestamp(formatParts(timeZone)) - toUtcTimestamp(formatParts("UTC"))) / 60_000);
}

function formatOffsetDiff(diffMinutes: number): string {
  if (diffMinutes === 0) return "taki sam czas jak w Polsce";
  const sign = diffMinutes > 0 ? "+" : "-";
  const abs = Math.abs(diffMinutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return mins === 0
    ? `${sign}${hours} godz. względem Polski`
    : `${sign}${hours} godz. ${mins} min względem Polski`;
}

export type TimeResult =
  | {
      ok: true;
      strefa: string;
      data: string;
      isoData: string;
      dzienTygodnia: string;
      godzina: string;
      roznicaWzgledemPolski: string;
      pobrano: string;
    }
  | { ok: false; blad: string };

export function getTimeInZone(strefa?: string, now: Date = new Date()): TimeResult {
  const resolved = resolveTimeZone(strefa);
  if (!isValidTimeZone(resolved)) {
    return {
      ok: false,
      blad: `Nieznana strefa czasowa „${String(strefa).slice(0, 50)}”. Podaj nazwę IANA (np. Europe/Lisbon, America/New_York) albo nazwę miasta.`,
    };
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: resolved,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const isoData = `${get("year")}-${get("month")}-${get("day")}`;
  const data = `${get("day")}.${get("month")}.${get("year")}`;
  const dzienTygodnia = now.toLocaleDateString("pl-PL", { timeZone: resolved, weekday: "long" });
  const godzina = now.toLocaleTimeString("pl-PL", { timeZone: resolved, hour12: false });

  const diffMinutes = getZoneOffsetMinutes(resolved, now) - getZoneOffsetMinutes(WARSAW, now);

  const pobrano =
    now.toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: WARSAW,
    }) + " (czas polski)";

  return {
    ok: true,
    strefa: resolved,
    data,
    isoData,
    dzienTygodnia,
    godzina,
    roznicaWzgledemPolski: formatOffsetDiff(diffMinutes),
    pobrano,
  };
}

export const czasTool = tool({
  description:
    "Zwraca aktualną datę, dzień tygodnia, godzinę oraz różnicę czasu względem Polski dla podanej strefy czasowej lub miasta (domyślnie Europe/Warsaw). " +
    "Użyj przy każdym pytaniu o „dziś”, „jutro”, „za ile dni”, „ile dni zostało”, o aktualną godzinę w Polsce lub w innym mieście/strefie (np. Lizbona, Nowy Jork, Tokio). " +
    "Nie zgaduj daty ani godziny z pamięci — zawsze wywołaj to narzędzie.",
  inputSchema: z.object({
    strefa: z
      .string()
      .max(64)
      .optional()
      .describe("Strefa czasowa IANA (np. Europe/Lisbon, America/New_York) lub miasto (np. Lizbona). Domyślnie Europe/Warsaw."),
  }),
  execute: async ({ strefa }) => getTimeInZone(strefa),
});
