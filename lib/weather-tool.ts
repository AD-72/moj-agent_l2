import { tool } from "ai";
import { z } from "zod";

// Narzędzie „pogoda”: prognoza pogody dla miasta i opcjonalnego dnia z Open-Meteo (bez klucza).
// Dokumentacja: https://open-meteo.com/en/docs oraz https://open-meteo.com/en/docs/geocoding-api
const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_API = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 10_000;

const geocodingResponseSchema = z.object({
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

const forecastResponseSchema = z.object({
  timezone: z.string().optional(),
  current: z
    .object({
      temperature_2m: z.number(),
      precipitation: z.number(),
      weather_code: z.number(),
      wind_speed_10m: z.number().optional(),
    })
    .optional(),
  daily: z
    .object({
      time: z.array(z.string()),
      weather_code: z.array(z.number()),
      temperature_2m_max: z.array(z.number()),
      temperature_2m_min: z.array(z.number()),
      precipitation_sum: z.array(z.number()),
      wind_speed_10m_max: z.array(z.number()).optional(),
    })
    .optional(),
});

const WMO_WEATHER_CODES: Record<number, string> = {
  0: "bezchmurnie",
  1: "przeważnie bezchmurnie",
  2: "częściowe zachmurzenie",
  3: "pochmurno",
  45: "mgła",
  48: "mgła osadzająca szadź",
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
  99: "burza z silnym gradem",
};

export function describeWeatherCode(code: number, precipitationMm: number = 0): string {
  const label = WMO_WEATHER_CODES[code];
  if (label) return label;
  return precipitationMm > 0 ? "opady" : "zmienne zachmurzenie";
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

function isValidIsoDate(isoDate: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
  const [year, month, day] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export type WeatherForecastResult =
  | {
      ok: true;
      zrodlo: "Open-Meteo";
      miejsce: string;
      kodKraju: string | null;
      strefaCzasowa: string | null;
      data: string;
      temperaturaMinC: number;
      temperaturaMaxC: number;
      temperaturaAktualnaC?: number;
      opadyMm: number;
      wiatrMaxKmH: number | null;
      stanPogody: string;
      pobrano: string;
    }
  | { ok: false; blad: string };

class WeatherLookupError extends Error {}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) {
    if (res.status === 400) {
      throw new WeatherLookupError(
        "Wybrana data wykracza poza zakres prognozy Open-Meteo (dostępne do ok. 16 dni naprzód).",
      );
    }
    throw new Error(`Open-Meteo: HTTP ${res.status}`);
  }
  return res.json();
}

export async function getWeatherForecast(params: {
  miasto: string;
  data?: string;
}): Promise<WeatherForecastResult> {
  const query = params.miasto.trim();
  if (query.length === 0 || query.length > 80) {
    return { ok: false, blad: "Podaj nazwę miasta (do 80 znaków), dla którego mam sprawdzić pogodę." };
  }

  if (params.data !== undefined && !isValidIsoDate(params.data)) {
    return { ok: false, blad: "Podaj poprawną datę prognozy w formacie RRRR-MM-DD." };
  }

  try {
    const geo = geocodingResponseSchema.parse(
      await fetchJson(
        `${GEOCODING_API}?name=${encodeURIComponent(query)}&count=1&language=pl&format=json`,
      ),
    );
    const found = geo.results?.[0];
    if (!found) {
      throw new WeatherLookupError(
        `Nie znalazłem miasta „${query.slice(0, 50)}”. Sprawdź pisownię albo podaj większe miasto w pobliżu.`,
      );
    }

    const forecastUrl = new URL(FORECAST_API);
    forecastUrl.searchParams.set("latitude", String(found.latitude));
    forecastUrl.searchParams.set("longitude", String(found.longitude));
    forecastUrl.searchParams.set(
      "daily",
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max",
    );
    forecastUrl.searchParams.set("timezone", "auto");

    if (params.data) {
      forecastUrl.searchParams.set("start_date", params.data);
      forecastUrl.searchParams.set("end_date", params.data);
    } else {
      forecastUrl.searchParams.set(
        "current",
        "temperature_2m,precipitation,weather_code,wind_speed_10m",
      );
      forecastUrl.searchParams.set("forecast_days", "1");
    }

    const forecast = forecastResponseSchema.parse(await fetchJson(forecastUrl.toString()));
    const d = forecast.daily;
    if (!d || d.time.length === 0) {
      throw new WeatherLookupError("Open-Meteo nie zwróciło prognozy dla wybranego terminu.");
    }

    const precip = d.precipitation_sum[0] ?? 0;
    const code = d.weather_code[0] ?? forecast.current?.weather_code ?? 0;

    return {
      ok: true,
      zrodlo: "Open-Meteo",
      miejsce: found.country ? `${found.name}, ${found.country}` : found.name,
      kodKraju: found.country_code ?? null,
      strefaCzasowa: forecast.timezone ?? found.timezone ?? null,
      data: d.time[0],
      temperaturaMinC: d.temperature_2m_min[0],
      temperaturaMaxC: d.temperature_2m_max[0],
      ...(forecast.current ? { temperaturaAktualnaC: forecast.current.temperature_2m } : {}),
      opadyMm: precip,
      wiatrMaxKmH: d.wind_speed_10m_max?.[0] ?? forecast.current?.wind_speed_10m ?? null,
      stanPogody: describeWeatherCode(code, precip),
      pobrano: formatRetrieved(new Date()),
    };
  } catch (error) {
    if (error instanceof WeatherLookupError) return { ok: false, blad: error.message };
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło pogody (Open-Meteo) nie odpowiada." };
    }
    console.error("Błąd pobierania pogody:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać pogody z usługi Open-Meteo. Spróbuj ponownie za chwilę.",
    };
  }
}

export const pogodaTool = tool({
  description:
    "Sprawdza aktualną pogodę lub prognozę pogody dla podanego miasta i dnia z Open-Meteo (temperatura min/max, opady, wiatr, stan pogody i czas pobrania). " +
    "Jeśli użytkownik pyta o „jutro”, „pojutrze” lub konkretny dzień, najpierw ustal dzisiejszą datę narzędziem czas, a potem przekaż datę RRRR-MM-DD do pogoda. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj prognozy.",
  inputSchema: z.object({
    miasto: z.string().max(80).describe("Nazwa miasta, np. Warszawa, Kraków, Lizbona, Rzym."),
    data: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Opcjonalna data prognozy w formacie RRRR-MM-DD (do ok. 16 dni naprzód)."),
  }),
  execute: async ({ miasto, data }) => getWeatherForecast({ miasto, data }),
});
