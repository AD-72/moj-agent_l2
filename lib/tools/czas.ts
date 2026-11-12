import { tool } from "ai";
import { z } from "zod";
import { retrievedAt, runTool, ToolUserError, weekdayPl } from "@/lib/tools/common";

// Narzędzie „czas”: aktualna data i godzina w podanej strefie czasowej (domyślnie Polska).
// Dopasowane z wcześniejszych narzędzi aktualnyCzas i getCurrentTime: źródłem jest internet (timeapi.io),
// a przy jego awarii zegar serwera, wyraźnie oznaczony w polu „zrodlo”.

const DEFAULT_TIME_ZONE = "Europe/Warsaw";
const TIME_API = "https://timeapi.io/api/Time/current/zone";
const TIMEOUT_MS = 5000;

const apiResponse = z.object({
  year: z.number(),
  month: z.number(),
  day: z.number(),
  hour: z.number(),
  minute: z.number(),
  seconds: z.number(),
  timeZone: z.string(),
  dstActive: z.boolean().optional(),
});

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("pl-PL", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const pad = (n: number) => String(n).padStart(2, "0");

export type TimeInfo = {
  strefa: string;
  data: string; // DD.MM.RRRR
  dataISO: string; // RRRR-MM-DD
  dzienTygodnia: string;
  godzina: string; // GG:MM:SS
  zrodlo: string;
  czasLetni: boolean | null;
};

async function fromInternet(timeZone: string): Promise<TimeInfo> {
  const url = `${TIME_API}?timeZone=${encodeURIComponent(timeZone)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`timeapi.io: HTTP ${res.status}`);
  const t = apiResponse.parse(await res.json());
  const dataISO = `${t.year}-${pad(t.month)}-${pad(t.day)}`;
  return {
    strefa: t.timeZone,
    data: `${pad(t.day)}.${pad(t.month)}.${t.year}`,
    dataISO,
    dzienTygodnia: weekdayPl(dataISO),
    godzina: `${pad(t.hour)}:${pad(t.minute)}:${pad(t.seconds)}`,
    zrodlo: "internet (timeapi.io)",
    czasLetni: t.dstActive ?? null,
  };
}

// Awaryjnie: zegar serwera. Wynik jest wyraźnie oznaczony, żeby model nie przedstawiał go
// użytkownikowi jako czasu pobranego z internetu.
export function fromServerClock(timeZone: string, now: Date = new Date()): TimeInfo {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const dataISO = `${get("year")}-${get("month")}-${get("day")}`;
  return {
    strefa: timeZone,
    data: `${get("day")}.${get("month")}.${get("year")}`,
    dataISO,
    dzienTygodnia: weekdayPl(dataISO),
    godzina: now.toLocaleTimeString("pl-PL", { timeZone, hour12: false }),
    zrodlo: "zegar serwera (internet niedostępny)",
    czasLetni: null,
  };
}

export async function getTime(timeZone: string = DEFAULT_TIME_ZONE) {
  return runTool("czas", async () => {
    if (!isValidTimeZone(timeZone)) {
      throw new ToolUserError(
        `Nieznana strefa czasowa: ${timeZone.slice(0, 50)}. Użyj nazwy IANA, np. Europe/Warsaw, America/New_York, Asia/Tokyo.`,
      );
    }
    let info: TimeInfo;
    try {
      info = await fromInternet(timeZone);
    } catch (error) {
      console.error("Błąd pobierania czasu z internetu (używam zegara serwera):", error);
      info = fromServerClock(timeZone);
    }
    return { ok: true as const, ...info, pobrano: retrievedAt() };
  });
}

export const czasTool = tool({
  description:
    "Zwraca aktualną datę, dzień tygodnia i godzinę w podanej strefie czasowej (domyślnie w Polsce, Europe/Warsaw). " +
    "Użyj, gdy pytanie dotyczy „dziś”, „jutro”, „pojutrze”, „za ile dni”, dnia tygodnia, aktualnej godziny " +
    "albo godziny w innym mieście lub kraju, a także wtedy, gdy musisz znać dzisiejszą datę, żeby coś policzyć. " +
    "Nie zgaduj daty z pamięci: zawsze wywołaj to narzędzie. Gdy wynik ma pole blad, przekaż je użytkownikowi.",
  inputSchema: z.object({
    strefa: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .optional()
      .describe("Strefa czasowa IANA, np. Europe/Warsaw, America/New_York, Asia/Tokyo. Domyślnie Europe/Warsaw."),
  }),
  execute: async ({ strefa }) => getTime(strefa),
});
