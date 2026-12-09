import { tool } from "ai";
import { z } from "zod";

// Narzędzie „Dni wolne i święta w Polsce”: pobiera oficjalne święta państwowe
// z publicznego API date.nager.at (bez klucza). Działa wyłącznie po stronie serwera.
const NAGER_API = "https://date.nager.at/api/v3/PublicHolidays";
const TIMEOUT_MS = 5000;
const MIN_YEAR = 2020;
const MAX_YEAR = 2035;

const holidayItemSchema = z.object({
  date: z.string(),
  localName: z.string(),
});

const holidaysResponseSchema = z.array(holidayItemSchema);

export type HolidaysResult =
  | {
      ok: true;
      zrodlo: "Nager.Date (date.nager.at)";
      sprawdzanaData: string;
      dzienTygodnia: string;
      czySwieto: boolean;
      nazwaSwieta: string | null;
      pobrano: string;
    }
  | {
      ok: true;
      zrodlo: "Nager.Date (date.nager.at)";
      rok: number;
      miesiac?: number;
      liczbaSwiat: number;
      swieta: Array<{ data: string; dzienTygodnia: string; nazwa: string }>;
      pobrano: string;
    }
  | { ok: false; blad: string };

function currentWarsawYear(): number {
  return Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Warsaw",
      year: "numeric",
    }).format(new Date()),
  );
}

function formatRetrieved(date: Date): string {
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

function parseIsoDate(isoDate: string): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function weekdayFromIso(isoDate: string): string {
  const parsed = parseIsoDate(isoDate);
  if (!parsed) return "";
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).toLocaleDateString("pl-PL", {
    weekday: "long",
    timeZone: "UTC",
  });
}

// Nigdy nie rzuca wyjątku: w razie awarii sieci lub API zwraca czytelny obiekt błędu.
export async function checkPolishHolidays(params: {
  rok?: number;
  miesiac?: number;
  data?: string;
} = {}): Promise<HolidaysResult> {
  const { rok, miesiac, data } = params;

  let targetYear = rok ?? currentWarsawYear();
  if (data !== undefined) {
    const parsed = parseIsoDate(data);
    if (!parsed) {
      return { ok: false, blad: "Podaj poprawną datę w formacie RRRR-MM-DD (np. 2026-12-25)." };
    }
    targetYear = parsed.year;
  }

  if (!Number.isInteger(targetYear) || targetYear < MIN_YEAR || targetYear > MAX_YEAR) {
    return {
      ok: false,
      blad: `Obsługiwany zakres lat to ${MIN_YEAR}–${MAX_YEAR}.`,
    };
  }

  if (miesiac !== undefined && (!Number.isInteger(miesiac) || miesiac < 1 || miesiac > 12)) {
    return { ok: false, blad: "Numer miesiąca musi być liczbą całkowitą od 1 do 12." };
  }

  try {
    const res = await fetch(`${NAGER_API}/${targetYear}/PL`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`date.nager.at: HTTP ${res.status}`);

    const holidays = holidaysResponseSchema.parse(await res.json());
    const pobrano = formatRetrieved(new Date());

    if (data !== undefined) {
      const match = holidays.find((item) => item.date === data);
      return {
        ok: true,
        zrodlo: "Nager.Date (date.nager.at)",
        sprawdzanaData: data,
        dzienTygodnia: weekdayFromIso(data),
        czySwieto: Boolean(match),
        nazwaSwieta: match?.localName ?? null,
        pobrano,
      };
    }

    const filtered =
      miesiac !== undefined
        ? holidays.filter((item) => Number(item.date.slice(5, 7)) === miesiac)
        : holidays;

    return {
      ok: true,
      zrodlo: "Nager.Date (date.nager.at)",
      rok: targetYear,
      ...(miesiac !== undefined ? { miesiac } : {}),
      liczbaSwiat: filtered.length,
      swieta: filtered.map((item) => ({
        data: item.date,
        dzienTygodnia: weekdayFromIso(item.date),
        nazwa: item.localName,
      })),
      pobrano,
    };
  } catch (error) {
    console.error("Błąd pobierania świąt z date.nager.at:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać listy dni wolnych i świąt z usługi date.nager.at. Spróbuj ponownie za chwilę.",
    };
  }
}

export const dniWolneISwietaTool = tool({
  description:
    "Sprawdza ustawowe dni wolne i święta w Polsce z publicznego API date.nager.at (wraz z dniem tygodnia i datą pobrania). " +
    "Użyj, gdy użytkownik pyta o święta lub dni wolne w Polsce w danym roku albo miesiącu, " +
    "albo czy konkretny dzień (np. podczas planowania terminu zajęć) jest świętem. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj.",
  inputSchema: z.object({
    rok: z
      .number()
      .int()
      .min(MIN_YEAR)
      .max(MAX_YEAR)
      .optional()
      .describe("Rok do sprawdzenia (2020–2035). Domyślnie bieżący rok."),
    miesiac: z
      .number()
      .int()
      .min(1)
      .max(12)
      .optional()
      .describe("Opcjonalny numer miesiąca (1–12), gdy pytanie dotyczy konkretnego miesiąca."),
    data: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Opcjonalna konkretna data w formacie RRRR-MM-DD (np. 2026-12-26)."),
  }),
  execute: async (params) => checkPolishHolidays(params),
});
