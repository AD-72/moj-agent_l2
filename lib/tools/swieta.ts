import { tool } from "ai";
import { z } from "zod";
import { httpGet, retrievedAt, runTool, ToolUserError, weekdayPl } from "@/lib/tools/common";

// Narzędzie „swieta”: dni wolne od pracy w podanym kraju i roku.
// Dane: Nager.Date (date.nager.at, bez klucza). Zapytanie: GET /api/v3/PublicHolidays/{rok}/{kraj}.
// Nieznany kraj: HTTP 404 (JSON), rok spoza zakresu: HTTP 400 (JSON). Zakres lat: 1975-2075.

const NAGER_API = "https://date.nager.at/api/v3/PublicHolidays";
const MIN_YEAR = 1975;
const MAX_YEAR = 2075;
const MAX_ITEMS = 60;

const holidaysResponse = z.array(
  z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    localName: z.string(),
    name: z.string(),
    global: z.boolean(),
    types: z.array(z.string()),
  }),
);

export async function getHolidays(country: string, year?: number) {
  const code = country.trim().toUpperCase();
  const y = year ?? Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Warsaw" }).slice(0, 4));
  return runTool("Nager.Date", async () => {
    if (!/^[A-Z]{2}$/.test(code)) {
      throw new ToolUserError("Kraj podaj jako 2-literowy kod ISO, np. PL (Polska), DE (Niemcy), GB (Wielka Brytania).");
    }
    if (!Number.isInteger(y) || y < MIN_YEAR || y > MAX_YEAR) {
      throw new ToolUserError(`Rok poza zakresem. Dane są dostępne dla lat ${MIN_YEAR}-${MAX_YEAR}.`);
    }

    const res = await httpGet(`${NAGER_API}/${y}/${code}`);
    if (res.status === 404) {
      throw new ToolUserError(`Nie znam kraju o kodzie ${code}. Użyj 2-literowego kodu ISO, np. PL, DE, FR, CZ.`);
    }
    if (res.status === 400) {
      throw new ToolUserError(`Rok ${y} nie jest obsługiwany. Dane są dostępne dla lat ${MIN_YEAR}-${MAX_YEAR}.`);
    }
    if (!res.ok) throw new Error(`Nager.Date: HTTP ${res.status}`);

    // Dni wolne od pracy: typ „Public”. Pozostałe typy (np. Bank, Observance) pomijamy.
    const days = holidaysResponse
      .parse(res.json)
      .filter((h) => h.types.includes("Public"))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      ok: true as const,
      zrodlo: "Nager.Date",
      kraj: code,
      rok: y,
      liczba: days.length,
      dni: days.slice(0, MAX_ITEMS).map((h) => ({
        data: h.date,
        dzienTygodnia: weekdayPl(h.date),
        nazwaLokalna: h.localName,
        nazwa: h.name,
        ogolnokrajowe: h.global,
      })),
      pobrano: retrievedAt(),
    };
  });
}

export const swietaTool = tool({
  description:
    "Zwraca dni wolne od pracy (święta państwowe) w podanym kraju i roku (Nager.Date): data, dzień tygodnia, nazwa. " +
    "Użyj, gdy użytkownik pyta o święta, dni wolne, długie weekendy albo „czy dzień X jest wolny” w jakimś kraju. " +
    "Kraj podaj jako 2-literowy kod ISO (Polska = PL, Niemcy = DE). Rok domyślnie bieżący. " +
    "Pole ogolnokrajowe=false oznacza dzień wolny tylko w części kraju. Gdy wynik ma pole blad, przekaż je użytkownikowi.",
  inputSchema: z.object({
    kraj: z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/, "Kraj podaj jako 2-literowy kod ISO, np. PL.")
      .describe("Kod kraju ISO 3166-1 alfa-2, np. PL, DE, GB, US."),
    rok: z.number().int().min(MIN_YEAR).max(MAX_YEAR).optional().describe("Rok, np. 2026. Domyślnie bieżący."),
  }),
  execute: async ({ kraj, rok }) => getHolidays(kraj, rok),
});
