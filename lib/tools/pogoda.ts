import { tool } from "ai";
import { z } from "zod";
import { httpGet, retrievedAt, round, runTool, ToolUserError } from "@/lib/tools/common";

// Narzędzie „pogoda”: prognoza dla miasta i dnia z Open-Meteo (bez klucza).
// Dopasowane z wcześniejszego narzędzia asystentPogodowy (pogoda aktualna): dla dnia „dzisiaj”
// wynik zawiera także bieżące warunki. Dokumentacja: https://open-meteo.com/en/docs
// oraz https://open-meteo.com/en/docs/geocoding-api

const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_API = "https://api.open-meteo.com/v1/forecast";
const FORECAST_DAYS = 16; // maksimum dozwolone przez API

const geocodingResponse = z.object({
  // Gdy nic nie znaleziono, API zwraca obiekt bez pola "results".
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        country: z.string().optional(),
        country_code: z.string().optional(),
        timezone: z.string().optional(),
      }),
    )
    .optional(),
});

const nullableNumbers = z.array(z.number().nullable());

const forecastResponse = z.object({
  current: z.object({
    temperature_2m: z.number(),
    wind_direction_10m: z.number(),
    precipitation: z.number(),
    weather_code: z.number(),
  }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: nullableNumbers,
    temperature_2m_max: nullableNumbers,
    temperature_2m_min: nullableNumbers,
    precipitation_sum: nullableNumbers,
    precipitation_probability_max: nullableNumbers,
    wind_speed_10m_max: nullableNumbers,
    wind_direction_10m_dominant: nullableNumbers,
  }),
});

// Kody WMO z dokumentacji Open-Meteo. Opady (51-99) opisują też stan opadów.
const PRECIPITATION_BY_CODE: Record<number, string> = {
  51: "słaba mżawka",
  53: "umiarkowana mżawka",
  55: "silna mżawka",
  56: "słaba marznąca mżawka",
  57: "silna marznąca mżawka",
  61: "słaby deszcz",
  63: "umiarkowany deszcz",
  65: "silny deszcz",
  66: "słaby marznący deszcz",
  67: "silny marznący deszcz",
  71: "słaby śnieg",
  73: "umiarkowany śnieg",
  75: "silny śnieg",
  77: "ziarna śniegu",
  80: "słabe przelotne opady deszczu",
  81: "umiarkowane przelotne opady deszczu",
  82: "silne przelotne opady deszczu",
  85: "słabe przelotne opady śniegu",
  86: "silne przelotne opady śniegu",
  95: "burza",
  96: "burza z lekkim gradem",
  97: "silna burza",
  99: "burza z silnym gradem",
};

const WEATHER_BY_CODE: Record<number, string> = {
  0: "bezchmurnie",
  1: "prawie bezchmurnie",
  2: "częściowe zachmurzenie",
  3: "pochmurno",
  45: "mgła",
  48: "mgła osadzająca szron",
  ...PRECIPITATION_BY_CODE,
};

export function weatherDescription(code: number): string {
  return WEATHER_BY_CODE[code] ?? "pogoda nieokreślona";
}

export function precipitationState(weatherCode: number, precipitationMm: number): string {
  const byCode = PRECIPITATION_BY_CODE[weatherCode];
  if (byCode) return byCode;
  // Kod bez opadów, ale licznik opadów > 0: nie ukrywamy tego.
  return precipitationMm > 0 ? "opady (rodzaj nieokreślony)" : "bez opadów";
}

const DIRECTIONS = [
  "północny (N)",
  "północno-wschodni (NE)",
  "wschodni (E)",
  "południowo-wschodni (SE)",
  "południowy (S)",
  "południowo-zachodni (SW)",
  "zachodni (W)",
  "północno-zachodni (NW)",
];

// Kierunek meteorologiczny: strona, Z KTÓREJ wieje wiatr (0° = z północy, 270° = z zachodu).
export function windDirectionName(degrees: number): string {
  const normalized = ((degrees % 360) + 360) % 360;
  return DIRECTIONS[Math.round(normalized / 45) % 8];
}

// Zamienia „dzisiaj / jutro / pojutrze / RRRR-MM-DD” na indeks w liście dni z prognozy
// (lista zaczyna się od dzisiejszego dnia w mieście, bo prosimy API o strefę miasta).
export function resolveDayIndex(dates: string[], day: string | undefined): { index: number } | { error: string } {
  const raw = (day ?? "dzisiaj").trim().toLowerCase();
  const relative: Record<string, number> = { "": 0, dzisiaj: 0, dziś: 0, dzis: 0, jutro: 1, pojutrze: 2 };
  if (raw in relative) {
    const index = relative[raw];
    return index < dates.length ? { index } : { error: "Brak prognozy dla tego dnia." };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const index = dates.indexOf(raw);
    if (index >= 0) return { index };
    return {
      error: `Prognoza jest dostępna tylko na okres ${dates[0]} – ${dates[dates.length - 1]} (${FORECAST_DAYS} dni od dziś). Podaj datę z tego zakresu.`,
    };
  }
  return { error: `Nie rozumiem dnia „${raw.slice(0, 30)}”. Podaj: dzisiaj, jutro, pojutrze albo datę RRRR-MM-DD.` };
}

const num = (values: Array<number | null>, i: number): number | undefined => {
  const v = values[i];
  return typeof v === "number" ? v : undefined;
};

// Miejscowość znaleziona przez geokodowanie Open-Meteo (nazwa po polsku, kraj, kod kraju ISO, strefa IANA).
export type Place = {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  countryCode?: string;
  timezone?: string;
};

// Szuka miejscowości po nazwie. Rzuca ToolUserError (komunikat po polsku) albo zwykły błąd przy awarii usługi;
// wołać wewnątrz runTool.
export async function geocodeCity(city: string): Promise<Place> {
  const query = city.trim();
  if (query.length === 0 || query.length > 80) {
    throw new ToolUserError("Podaj nazwę miasta (do 80 znaków), dla którego mam sprawdzić pogodę.");
  }
  const geoRes = await httpGet(`${GEOCODING_API}?name=${encodeURIComponent(query)}&count=1&language=pl&format=json`);
  if (!geoRes.ok) throw new Error(`geokodowanie: HTTP ${geoRes.status}`);
  const found = geocodingResponse.parse(geoRes.json).results?.[0];
  if (!found) {
    throw new ToolUserError(
      `Nie znalazłem miejscowości „${query.slice(0, 50)}”. Sprawdź pisownię albo podaj większe miasto w pobliżu.`,
    );
  }
  return {
    name: found.name,
    latitude: found.latitude,
    longitude: found.longitude,
    country: found.country,
    countryCode: found.country_code?.toUpperCase(),
    timezone: found.timezone,
  };
}

// `place`: miejscowość już znaleziona (np. przez panel podróży), żeby nie geokodować drugi raz.
export async function getForecast(city: string, day?: string, place?: Place) {
  return runTool("Open-Meteo", async () => {
    const found = place ?? (await geocodeCity(city));

    const forecastRes = await httpGet(
      `${FORECAST_API}?latitude=${found.latitude}&longitude=${found.longitude}` +
        `&current=temperature_2m,wind_direction_10m,precipitation,weather_code` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_direction_10m_dominant` +
        `&timezone=auto&forecast_days=${FORECAST_DAYS}`,
    );
    if (!forecastRes.ok) throw new Error(`prognoza: HTTP ${forecastRes.status}`);
    const data = forecastResponse.parse(forecastRes.json);
    const d = data.daily;

    const resolved = resolveDayIndex(d.time, day);
    if ("error" in resolved) throw new ToolUserError(resolved.error);
    const i = resolved.index;

    const code = num(d.weather_code, i);
    const precipSum = num(d.precipitation_sum, i) ?? 0;
    const probability = num(d.precipitation_probability_max, i);
    const windDirection = num(d.wind_direction_10m_dominant, i);
    const windMax = num(d.wind_speed_10m_max, i);

    return {
      ok: true as const,
      zrodlo: "Open-Meteo",
      miejsce: found.country ? `${found.name}, ${found.country}` : found.name,
      dzien: d.time[i],
      pogoda: code === undefined ? "brak danych" : weatherDescription(code),
      temperaturaMinC: num(d.temperature_2m_min, i),
      temperaturaMaxC: num(d.temperature_2m_max, i),
      opady: {
        stan: code === undefined ? precipitationState(-1, precipSum) : precipitationState(code, precipSum),
        sumaMm: round(precipSum, 1),
        ...(probability === undefined ? {} : { prawdopodobienstwoProc: probability }),
      },
      wiatr: {
        ...(windMax === undefined ? {} : { maxKmH: round(windMax, 0) }),
        ...(windDirection === undefined ? {} : { wiatrWiejeZ: windDirectionName(windDirection) }),
      },
      // Bieżące warunki tylko dla dnia „dzisiaj”.
      ...(i === 0
        ? {
            teraz: {
              temperaturaC: data.current.temperature_2m,
              wiatrWiejeZ: windDirectionName(data.current.wind_direction_10m),
              opady: precipitationState(data.current.weather_code, data.current.precipitation),
            },
          }
        : {}),
      pobrano: retrievedAt(),
    };
  });
}

export const pogodaTool = tool({
  description:
    "Prognoza pogody dla miasta i dnia (Open-Meteo): opis pogody, temperatura minimalna i maksymalna, opady, wiatr. " +
    "Dla dnia „dzisiaj” zawiera też aktualne warunki. Użyj, gdy użytkownik pyta o pogodę, temperaturę, deszcz, śnieg " +
    "albo wiatr w jakimś miejscu, dziś lub w ciągu najbliższych 16 dni (np. przed wycieczką). " +
    "Do pytań o pogodę używaj tego narzędzia zamiast wyszukiwania w internecie. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj pogody.",
  inputSchema: z.object({
    miasto: z.string().trim().min(1).max(80).describe("Nazwa miasta lub miejscowości, np. Zakopane, Kraków, Gdańsk."),
    dzien: z
      .string()
      .trim()
      .max(10)
      .optional()
      .describe("Dzień: dzisiaj, jutro, pojutrze albo data RRRR-MM-DD (do 15 dni od dziś). Domyślnie dzisiaj."),
  }),
  execute: async ({ miasto, dzien }) => getForecast(miasto, dzien),
});
