import { tool } from "ai";
import { z } from "zod";

// Narzędzie „Kalendarz ferii i wakacji w polskich szkołach”: pobiera terminy ferii zimowych,
// wakacji letnich i przerw świątecznych z darmowego API OpenHolidays (bez klucza).
// Dokumentacja: https://openholidaysapi.org/SchoolHolidays oraz /Subdivisions
const API_BASE = "https://openholidaysapi.org";
const TIMEOUT_MS = 10_000;
const MIN_YEAR = 2020;
const MAX_YEAR = 2030;

const localizedTextSchema = z.object({
  language: z.string(),
  text: z.string(),
});

export const subdivisionItemSchema = z.object({
  code: z.string(),
  shortName: z.string().optional(),
  name: z.array(localizedTextSchema).optional(),
});

export const schoolHolidayItemSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  name: z.array(localizedTextSchema),
  nationwide: z.boolean().optional(),
  subdivisions: z
    .array(
      z.object({
        code: z.string(),
        shortName: z.string().optional(),
      }),
    )
    .optional(),
});

export type SubdivisionItem = z.infer<typeof subdivisionItemSchema>;
export type SchoolHolidayItem = z.infer<typeof schoolHolidayItemSchema>;

export type FormattedSchoolHoliday = {
  nazwa: string;
  od: string;
  do: string;
  ogolnopolskie: boolean;
  wojewodztwa?: string[];
};

export type SchoolHolidaysResult =
  | {
      ok: true;
      zrodlo: "OpenHolidays API (openholidaysapi.org)";
      zakres: { od: string; do: string };
      wojewodztwo: string | null;
      liczbaPrzerw: number;
      przerwy: FormattedSchoolHoliday[];
      pobrano: string;
    }
  | { ok: false; blad: string };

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

function pickLocalizedText(items: ReadonlyArray<{ language: string; text: string }> | undefined): string {
  if (!items || items.length === 0) return "";
  const pl = items.find((t) => t.language.toUpperCase() === "PL");
  if (pl) return pl.text;
  const en = items.find((t) => t.language.toUpperCase() === "EN");
  if (en) return en.text;
  return items[0].text;
}

// Normalizuje nazwę województwa (usuwa prefiksy i końcówki fleksyjne typu -ie/-im/-iego).
export function normalizeVoivodeship(value: string): string {
  const ascii = value
    .toLowerCase()
    .trim()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS[ch] ?? ch)
    .replace(/^(wojewodztw[oaeu]|woj\.?)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  const stem = ascii.replace(/(iego|ego|iej|ich|im|ie|a|e)$/, "");
  return stem.length >= 4 ? stem : ascii;
}

export function findSubdivision(
  subdivisions: ReadonlyArray<SubdivisionItem>,
  query: string,
): SubdivisionItem | null {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const upperQuery = trimmed.toUpperCase();
  const byCode = subdivisions.find(
    (s) => s.code.toUpperCase() === upperQuery || s.shortName?.toUpperCase() === upperQuery,
  );
  if (byCode) return byCode;

  const normalizedQuery = normalizeVoivodeship(trimmed);
  if (!normalizedQuery) return null;

  return (
    subdivisions.find((s) => {
      const candidates = [s.shortName ?? "", ...(s.name?.map((n) => n.text) ?? [])].filter(Boolean);
      return candidates.some((c) => normalizeVoivodeship(c) === normalizedQuery);
    }) ?? null
  );
}

export function formatSchoolHolidays(
  holidays: ReadonlyArray<SchoolHolidayItem>,
  subdivisions: ReadonlyArray<SubdivisionItem>,
): FormattedSchoolHoliday[] {
  const subdivisionNames = new Map<string, string>();
  for (const sub of subdivisions) {
    const label = pickLocalizedText(sub.name) || sub.shortName || sub.code;
    subdivisionNames.set(sub.code, label);
  }

  return holidays.map((item) => {
    const ogolnopolskie = Boolean(item.nationwide);
    const nazwa = pickLocalizedText(item.name) || "Przerwa szkolna";

    if (ogolnopolskie || !item.subdivisions || item.subdivisions.length === 0) {
      return {
        nazwa,
        od: item.startDate,
        do: item.endDate,
        ogolnopolskie,
      };
    }

    const wojewodztwa = item.subdivisions.map(
      (s) => subdivisionNames.get(s.code) ?? s.shortName ?? s.code,
    );

    return {
      nazwa,
      od: item.startDate,
      do: item.endDate,
      ogolnopolskie: false,
      wojewodztwa,
    };
  });
}

async function fetchOpenHolidaysJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`openholidaysapi.org: HTTP ${res.status}`);
  return res.json();
}

async function fetchPolishSubdivisions(): Promise<SubdivisionItem[]> {
  const raw = await fetchOpenHolidaysJson(
    `${API_BASE}/Subdivisions?countryIsoCode=PL&languageIsoCode=PL`,
  );
  const parsed = z.array(subdivisionItemSchema).safeParse(raw);
  return parsed.success ? parsed.data : [];
}

// Nigdy nie rzuca wyjątku: każda awaria API zwraca czytelny komunikat błędu.
export async function getPolishSchoolHolidays(params: {
  rok?: number;
  wojewodztwo?: string;
  data?: string;
} = {}): Promise<SchoolHolidaysResult> {
  const { rok, wojewodztwo, data } = params;

  let validFrom: string;
  let validTo: string;

  if (data !== undefined) {
    const parsed = parseIsoDate(data);
    if (!parsed) {
      return { ok: false, blad: "Podaj poprawną datę w formacie RRRR-MM-DD (np. 2026-02-02)." };
    }
    if (parsed.year < MIN_YEAR || parsed.year > MAX_YEAR) {
      return { ok: false, blad: `Obsługiwany zakres lat to ${MIN_YEAR}–${MAX_YEAR}.` };
    }
    validFrom = data;
    validTo = data;
  } else {
    const targetYear = rok ?? currentWarsawYear();
    if (!Number.isInteger(targetYear) || targetYear < MIN_YEAR || targetYear > MAX_YEAR) {
      return { ok: false, blad: `Obsługiwany zakres lat to ${MIN_YEAR}–${MAX_YEAR}.` };
    }
    validFrom = `${targetYear}-01-01`;
    validTo = `${targetYear}-12-31`;
  }

  const trimmedVoivodeship = wojewodztwo?.trim();

  try {
    let subdivisions: SubdivisionItem[] = [];
    try {
      subdivisions = await fetchPolishSubdivisions();
    } catch (subErr) {
      if (trimmedVoivodeship) throw subErr;
    }

    let matchedSubdivision: SubdivisionItem | null = null;
    if (trimmedVoivodeship && subdivisions.length > 0) {
      matchedSubdivision = findSubdivision(subdivisions, trimmedVoivodeship);
      if (!matchedSubdivision) {
        return {
          ok: false,
          blad: `Nie rozpoznałem województwa „${trimmedVoivodeship.slice(0, 60)}”. Podaj polską nazwę województwa (np. mazowieckie, małopolskie, śląskie).`,
        };
      }
    }

    const query = new URLSearchParams({
      countryIsoCode: "PL",
      languageIsoCode: "PL",
      validFrom,
      validTo,
    });
    if (matchedSubdivision) {
      query.set("subdivisionCode", matchedSubdivision.code);
    }

    const rawHolidays = await fetchOpenHolidaysJson(`${API_BASE}/SchoolHolidays?${query.toString()}`);
    const holidays = z.array(schoolHolidayItemSchema).parse(rawHolidays);

    let filteredHolidays = holidays;
    let resolvedVoivodeship: string | null = matchedSubdivision
      ? pickLocalizedText(matchedSubdivision.name) || matchedSubdivision.shortName || matchedSubdivision.code
      : null;

    // Gdy API nie zwróciło listy podziałów na /Subdivisions, filtruj lokalnie po polach w /SchoolHolidays.
    if (trimmedVoivodeship && !matchedSubdivision) {
      const normalized = normalizeVoivodeship(trimmedVoivodeship);
      filteredHolidays = holidays.filter(
        (h) =>
          Boolean(h.nationwide) ||
          Boolean(
            h.subdivisions?.some(
              (s) =>
                s.code.toUpperCase() === trimmedVoivodeship.toUpperCase() ||
                normalizeVoivodeship(s.shortName ?? "") === normalized,
            ),
          ),
      );
      resolvedVoivodeship = trimmedVoivodeship;
    }

    const przerwy = formatSchoolHolidays(filteredHolidays, subdivisions);

    return {
      ok: true,
      zrodlo: "OpenHolidays API (openholidaysapi.org)",
      zakres: { od: validFrom, do: validTo },
      wojewodztwo: resolvedVoivodeship,
      liczbaPrzerw: przerwy.length,
      przerwy,
      pobrano: formatRetrieved(new Date()),
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło kalendarza ferii (openholidaysapi.org) nie odpowiada." };
    }
    console.error("Błąd pobierania kalendarza ferii z openholidaysapi.org:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać kalendarza ferii i wakacji z usługi openholidaysapi.org. Spróbuj ponownie za chwilę.",
    };
  }
}

export const kalendarzFeriiIWakacjiTool = tool({
  description:
    "Pobiera kalendarz ferii zimowych (z podziałem na województwa), wakacji letnich oraz przerw świątecznych " +
    "w polskich szkołach z publicznego API OpenHolidays (openholidaysapi.org), wraz z datą pobrania. " +
    "Użyj, gdy użytkownik pyta o terminy ferii zimowych, wakacji lub przerw szkolnych w Polsce (w całym kraju lub w konkretnym województwie). " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj terminów.",
  inputSchema: z.object({
    rok: z
      .number()
      .int()
      .min(MIN_YEAR)
      .max(MAX_YEAR)
      .optional()
      .describe("Rok kalendarzowy do sprawdzenia (2020–2030). Domyślnie bieżący rok."),
    wojewodztwo: z
      .string()
      .max(60)
      .optional()
      .describe("Opcjonalna nazwa województwa w Polsce, np. mazowieckie, małopolskie, śląskie."),
    data: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Opcjonalna konkretna data w formacie RRRR-MM-DD (np. 2026-02-02)."),
  }),
  execute: async (params) => getPolishSchoolHolidays(params),
});
