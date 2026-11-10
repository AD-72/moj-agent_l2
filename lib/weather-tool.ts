import { tool } from "ai";
import { z } from "zod";

// Narzędzie „Asystent pogodowy dla turystów”: aktualna pogoda z publicznego API Open-Meteo
// (bez klucza). Działa tylko na serwerze. Nie wysyła żadnych sekretów ani treści rozmowy.
// Dokumentacja: https://open-meteo.com/en/docs oraz https://open-meteo.com/en/docs/geocoding-api

const GEOCODING_API = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_API = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 5000;

const geocodingResponse = z.object({
  // Gdy nic nie znaleziono, API zwraca obiekt bez pola "results".
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        country: z.string().optional(),
      }),
    )
    .optional(),
});

const forecastResponse = z.object({
  current: z.object({
    temperature_2m: z.number(),
    wind_direction_10m: z.number(),
    precipitation: z.number(),
    weather_code: z.number(),
  }),
});

// Kody WMO opisujące opady (tabela z dokumentacji Open-Meteo). Pozostałe kody (0-3, 45, 48)
// oznaczają brak opadów.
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

export type WeatherResult =
  | {
      ok: true;
      zrodlo: "Open-Meteo";
      miejsce: string;
      temperaturaC: number;
      kierunekWiatru: { stopnie: number; wiatrWiejeZ: string };
      opady: { stan: string; mm: number };
      pobrano: string;
    }
  | { ok: false; blad: string };

class WeatherLookupError extends Error {}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`Open-Meteo: HTTP ${res.status}`);
  return res.json();
}

// Nigdy nie rzuca błędu: każda awaria zamienia się w czytelny komunikat (ok: false).
export async function getTouristWeather(place: string): Promise<WeatherResult> {
  const query = place.trim();
  if (query.length === 0 || query.length > 80) {
    return { ok: false, blad: "Podaj nazwę miejscowości (do 80 znaków), dla której mam sprawdzić pogodę." };
  }

  try {
    const geo = geocodingResponse.parse(
      await fetchJson(`${GEOCODING_API}?name=${encodeURIComponent(query)}&count=1&language=pl&format=json`),
    );
    const found = geo.results?.[0];
    if (!found) throw new WeatherLookupError(`Nie znalazłem miejscowości „${query.slice(0, 50)}”. Sprawdź pisownię albo podaj większe miasto w pobliżu.`);

    const forecast = forecastResponse.parse(
      await fetchJson(
        `${FORECAST_API}?latitude=${found.latitude}&longitude=${found.longitude}` +
          `&current=temperature_2m,wind_direction_10m,precipitation,weather_code&timezone=Europe%2FWarsaw`,
      ),
    );
    const c = forecast.current;

    return {
      ok: true,
      zrodlo: "Open-Meteo",
      miejsce: found.country ? `${found.name}, ${found.country}` : found.name,
      temperaturaC: c.temperature_2m,
      kierunekWiatru: { stopnie: c.wind_direction_10m, wiatrWiejeZ: windDirectionName(c.wind_direction_10m) },
      opady: { stan: precipitationState(c.weather_code, c.precipitation), mm: c.precipitation },
      pobrano: formatRetrieved(new Date()),
    };
  } catch (error) {
    if (error instanceof WeatherLookupError) return { ok: false, blad: error.message };
    console.error("Błąd pobierania pogody:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać pogody: usługa Open-Meteo nie odpowiada lub zwróciła nieoczekiwane dane. Spróbuj ponownie za chwilę.",
    };
  }
}

export const asystentPogodowyTool = tool({
  description:
    "Asystent pogodowy dla turystów: zwraca aktualną temperaturę, kierunek wiatru i stan opadów " +
    "(deszcz, śnieg, burza lub brak opadów) dla podanej miejscowości, wraz z datą pobrania danych. " +
    "Użyj, gdy użytkownik pyta o pogodę, temperaturę, wiatr, deszcz lub śnieg w jakimś miejscu " +
    "(np. przed wycieczką). Do pytań o aktualną pogodę używaj tego narzędzia zamiast wyszukiwania w internecie. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż użytkownikowi ten komunikat i nie zgaduj pogody.",
  inputSchema: z.object({
    place: z.string().max(80).describe("Nazwa miejscowości, np. Zakopane, Kraków, Gdańsk."),
  }),
  execute: async ({ place }) => getTouristWeather(place),
});
