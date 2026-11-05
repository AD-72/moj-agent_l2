import { tool } from "ai";
import { z } from "zod";

// Narzędzie dla modelu: aktualna data i godzina z internetu (timeapi.io).
// Działa tylko na serwerze. Nie wysyła żadnych sekretów ani danych rozmowy.

const DEFAULT_TIME_ZONE = "Europe/Warsaw";
const TIME_API = "https://timeapi.io/api/Time/current/zone";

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

async function fromInternet(timeZone: string) {
  const url = `${TIME_API}?timeZone=${encodeURIComponent(timeZone)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), cache: "no-store" });
  if (!res.ok) throw new Error(`timeapi.io: HTTP ${res.status}`);
  const t = apiResponse.parse(await res.json());
  const weekday = new Date(Date.UTC(t.year, t.month - 1, t.day)).toLocaleDateString("pl-PL", {
    weekday: "long",
    timeZone: "UTC",
  });
  return {
    source: "internet (timeapi.io)",
    timeZone: t.timeZone,
    date: `${pad(t.day)}.${pad(t.month)}.${t.year}`,
    time: `${pad(t.hour)}:${pad(t.minute)}:${pad(t.seconds)}`,
    weekday,
    summerTime: t.dstActive ?? null,
  };
}

// Awaryjnie: zegar serwera. Wynik jest wyraźnie oznaczony, żeby model nie
// przedstawiał go użytkownikowi jako czasu pobranego z internetu.
function fromServerClock(timeZone: string) {
  const now = new Date();
  const opts = { timeZone } as const;
  return {
    source: "zegar serwera (internet niedostępny)",
    timeZone,
    date: now.toLocaleDateString("pl-PL", { ...opts, day: "2-digit", month: "2-digit", year: "numeric" }),
    time: now.toLocaleTimeString("pl-PL", { ...opts, hour12: false }),
    weekday: now.toLocaleDateString("pl-PL", { ...opts, weekday: "long" }),
    summerTime: null,
  };
}

export async function getCurrentTime(timeZone: string = DEFAULT_TIME_ZONE) {
  if (!isValidTimeZone(timeZone)) {
    return { error: `Nieznana strefa czasowa: ${timeZone.slice(0, 50)}. Użyj nazwy IANA, np. Europe/Warsaw.` };
  }
  try {
    return await fromInternet(timeZone);
  } catch (error) {
    console.error("Błąd pobierania czasu z internetu:", error);
    return fromServerClock(timeZone);
  }
}

export const getCurrentTimeTool = tool({
  description:
    "Zwraca aktualną datę i godzinę pobraną z internetu dla podanej strefy czasowej. Użyj, gdy użytkownik pyta o dzisiejszą datę, dzień tygodnia lub godzinę.",
  inputSchema: z.object({
    timeZone: z
      .string()
      .max(64)
      .optional()
      .describe("Strefa czasowa IANA, np. Europe/Warsaw lub America/New_York. Domyślnie Europe/Warsaw."),
  }),
  execute: async ({ timeZone }) => getCurrentTime(timeZone),
});
