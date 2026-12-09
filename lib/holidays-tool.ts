import { tool } from "ai";
import { z } from "zod";

// Narzędzie „swieta”: ustawowe dni wolne od pracy w wybranym kraju i roku z Nager.Date (bez klucza).
const NAGER_API = "https://date.nager.at/api/v3/PublicHolidays";
const TIMEOUT_MS = 10_000;
const MIN_YEAR = 2020;
const MAX_YEAR = 2035;

const holidaysResponseSchema = z.array(
  z.object({
    date: z.string(),
    localName: z.string(),
    name: z.string().optional(),
  }),
);

const COUNTRY_ALIASES: Record<string, string> = {
  polska: "PL",
  polsce: "PL",
  polski: "PL",
  portugalia: "PT",
  portugalii: "PT",
  niemcy: "DE",
  niemczech: "DE",
  hiszpania: "ES",
  hiszpanii: "ES",
  wlochy: "IT",
  wloszech: "IT",
  francja: "FR",
  francji: "FR",
  grecja: "GR",
  grecji: "GR",
  norwegia: "NO",
  norwegii: "NO",
  czechy: "CZ",
  czechach: "CZ",
  slowacja: "SK",
  slowacji: "SK",
  austria: "AT",
  austrii: "AT",
  szwajcaria: "CH",
  szwajcarii: "CH",
  chorwacja: "HR",
  chorwacji: "HR",
  holandia: "NL",
  holandii: "NL",
  szwecja: "SE",
  szwecji: "SE",
  "wielka brytania": "GB",
  uk: "GB",
  usa: "US",
  "stany zjednoczone": "US",
  japonia: "JP",
  japonii: "JP",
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

export function resolveCountryCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase();

  const normalized = trimmed
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS[ch] ?? ch)
    .replace(/\s+/g, " ");

  return COUNTRY_ALIASES[normalized] ?? null;
}

export type HolidaysResult =
  | {
      ok: true;
      zrodlo: "Nager.Date (date.nager.at)";
      kraj: string;
      sprawdzanaData: string;
      dzienTygodnia: string;
      czySwieto: boolean;
      nazwaSwieta: string | null;
      pobrano: string;
    }
  | {
      ok: true;
      zrodlo: "Nager.Date (date.nager.at)";
      kraj: string;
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

export async function checkPublicHolidays(params: {
  kraj?: string;
  rok?: number;
  miesiac?: number;
  data?: string;
} = {}): Promise<HolidaysResult> {
  const { kraj = "PL", rok, miesiac, data } = params;

  const countryCode = resolveCountryCode(kraj);
  if (!countryCode) {
    return {
      ok: false,
      blad: `Nie rozpoznałem kraju „${kraj.slice(0, 40)}”. Podaj dwuliterowy kod ISO (np. PL, PT, DE) lub polską nazwę kraju.`,
    };
  }

  let targetYear = rok ?? currentWarsawYear();
  if (data !== undefined) {
    const parsed = parseIsoDate(data);
    if (!parsed) {
      return { ok: false, blad: "Podaj poprawną datę w formacie RRRR-MM-DD (np. 2026-12-25)." };
    }
    targetYear = parsed.year;
  }

  if (!Number.isInteger(targetYear) || targetYear < MIN_YEAR || targetYear > MAX_YEAR) {
    return { ok: false, blad: `Obsługiwany zakres lat to ${MIN_YEAR}–${MAX_YEAR}.` };
  }

  if (miesiac !== undefined && (!Number.isInteger(miesiac) || miesiac < 1 || miesiac > 12)) {
    return { ok: false, blad: "Numer miesiąca musi być liczbą całkowitą od 1 do 12." };
  }

  try {
    const res = await fetch(`${NAGER_API}/${targetYear}/${countryCode}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.status === 404) {
      return {
        ok: false,
        blad: `Brak danych o świętach w Nager.Date dla kraju ${countryCode} w roku ${targetYear}.`,
      };
    }
    if (!res.ok) throw new Error(`date.nager.at: HTTP ${res.status}`);

    const holidays = holidaysResponseSchema.parse(await res.json());
    const pobrano = formatRetrieved(new Date());

    if (data !== undefined) {
      const match = holidays.find((item) => item.date === data);
      return {
        ok: true,
        zrodlo: "Nager.Date (date.nager.at)",
        kraj: countryCode,
        sprawdzanaData: data,
        dzienTygodnia: weekdayFromIso(data),
        czySwieto: Boolean(match),
        nazwaSwieta: match ? match.localName : null,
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
      kraj: countryCode,
      rok: targetYear,
      ...(miesiac !== undefined ? { miesiac } : {}),
      liczbaSwiat: filtered.length,
      swieta: filtered.map((item) => ({
        data: item.date,
        dzienTygodnia: weekdayFromIso(item.date),
        nazwa: item.name && item.name !== item.localName ? `${item.localName} (${item.name})` : item.localName,
      })),
      pobrano,
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło świąt (date.nager.at) nie odpowiada." };
    }
    console.error("Błąd pobierania świąt z date.nager.at:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać listy dni wolnych i świąt z usługi date.nager.at. Spróbuj ponownie za chwilę.",
    };
  }
}

export const swietaTool = tool({
  description:
    "Sprawdza ustawowe dni wolne od pracy i święta w wybranym kraju (np. Polska PL, Portugalia PT, Niemcy DE) " +
    "z publicznego API date.nager.at (wraz z dniem tygodnia i godziną pobrania). " +
    "Użyj, gdy użytkownik pyta o święta lub dni wolne w danym kraju, roku, miesiącu albo konkretnej dacie. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj.",
  inputSchema: z.object({
    kraj: z
      .string()
      .max(40)
      .optional()
      .describe("Kod kraju ISO (np. PL, PT, DE, ES) lub polska nazwa kraju. Domyślnie PL."),
    rok: z
      .number()
      .int()
      .min(MIN_YEAR)
      .max(MAX_YEAR)
      .optional()
      .describe("Rok kalendarzowy (2020–2035). Domyślnie bieżący rok."),
    miesiac: z
      .number()
      .int()
      .min(1)
      .max(12)
      .optional()
      .describe("Opcjonalny numer miesiąca (1–12)."),
    data: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Opcjonalna konkretna data w formacie RRRR-MM-DD (np. 2026-12-26)."),
  }),
  execute: async (params) => checkPublicHolidays(params),
});
