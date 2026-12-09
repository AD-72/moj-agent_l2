import { getCurrencyRate } from "@/lib/currency-tool";
import { checkPublicHolidays } from "@/lib/holidays-tool";
import { getTimeInZone } from "@/lib/time-tool";
import { getWeatherForecast } from "@/lib/weather-tool";
import { lookupWikipedia } from "@/lib/wikipedia-tool";

export type DashboardCardId = "weather" | "currency" | "holidays" | "wikipedia" | "time";

export type DashboardCard = {
  id: DashboardCardId;
  title: string;
  status: "ok" | "error";
  value?: string;
  details?: string;
  link?: string;
  source?: string;
  retrievedAt?: string;
  error?: string;
};

export type CityDashboardData = {
  city: string;
  resolvedPlace: string;
  cards: DashboardCard[];
};

const CARD_ERROR = "Brak danych — spróbuj odświeżyć";

const EUROZONE_COUNTRIES = new Set([
  "PT",
  "ES",
  "IT",
  "FR",
  "DE",
  "GR",
  "AT",
  "NL",
  "BE",
  "IE",
  "FI",
  "SK",
  "SI",
  "EE",
  "LV",
  "LT",
  "LU",
  "MT",
  "CY",
  "HR",
  "BG",
]);

const OTHER_COUNTRY_CURRENCIES: Record<string, string> = {
  PL: "PLN",
  GB: "GBP",
  NO: "NOK",
  SE: "SEK",
  DK: "DKK",
  CZ: "CZK",
  HU: "HUF",
  CH: "CHF",
  US: "USD",
  CA: "CAD",
  AU: "AUD",
  JP: "JPY",
};

const CITY_FALLBACKS: Record<string, { countryCode: string; timeZone: string }> = {
  lizbona: { countryCode: "PT", timeZone: "Europe/Lisbon" },
  porto: { countryCode: "PT", timeZone: "Europe/Lisbon" },
  rzym: { countryCode: "IT", timeZone: "Europe/Rome" },
  mediolan: { countryCode: "IT", timeZone: "Europe/Rome" },
  ateny: { countryCode: "GR", timeZone: "Europe/Athens" },
  oslo: { countryCode: "NO", timeZone: "Europe/Oslo" },
  londyn: { countryCode: "GB", timeZone: "Europe/London" },
  paryz: { countryCode: "FR", timeZone: "Europe/Paris" },
  madryt: { countryCode: "ES", timeZone: "Europe/Madrid" },
  barcelona: { countryCode: "ES", timeZone: "Europe/Madrid" },
  berlin: { countryCode: "DE", timeZone: "Europe/Berlin" },
  praga: { countryCode: "CZ", timeZone: "Europe/Prague" },
  wieden: { countryCode: "AT", timeZone: "Europe/Vienna" },
  tokio: { countryCode: "JP", timeZone: "Asia/Tokyo" },
  "nowy jork": { countryCode: "US", timeZone: "America/New_York" },
  warszawa: { countryCode: "PL", timeZone: "Europe/Warsaw" },
  krakow: { countryCode: "PL", timeZone: "Europe/Warsaw" },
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

function normalizeCityKey(city: string): string {
  return city
    .toLowerCase()
    .trim()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS[ch] ?? ch)
    .replace(/\s+/g, " ");
}

function nowWarsawTimestamp(): string {
  return new Date().toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "Europe/Warsaw",
  });
}

export function currencyForCountry(countryCode: string | null | undefined): string | null {
  if (!countryCode) return null;
  const upper = countryCode.toUpperCase().trim();
  if (EUROZONE_COUNTRIES.has(upper)) return "EUR";
  return OTHER_COUNTRY_CURRENCIES[upper] ?? null;
}

export function extractTwoSentences(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const sentences = cleaned.split(/(?<=[.!?])\s+/).filter(Boolean);
  if (sentences.length <= 2) return cleaned;
  return `${sentences[0]} ${sentences[1]}`;
}

export async function fetchCityDashboard(cityInput: string, date: string): Promise<CityDashboardData> {
  const city = cityInput.trim();
  const fallback = CITY_FALLBACKS[normalizeCityKey(city)];

  const [weatherRes, wikiRes] = await Promise.all([
    getWeatherForecast({ miasto: city, data: date }).catch(() => ({ ok: false as const, blad: CARD_ERROR })),
    lookupWikipedia(city).catch(() => ({ ok: false as const, blad: CARD_ERROR })),
  ]);

  const resolvedPlace = weatherRes.ok ? weatherRes.miejsce : city;
  const countryCode = (weatherRes.ok ? weatherRes.kodKraju : null) ?? fallback?.countryCode ?? null;
  const timeZone = (weatherRes.ok ? weatherRes.strefaCzasowa : null) ?? fallback?.timeZone ?? null;
  const currencyCode = currencyForCountry(countryCode);
  const year = Number(date.slice(0, 4));

  const [currencyRes, holidaysRes, timeRes] = await Promise.all([
    currencyCode
      ? getCurrencyRate({ waluta: currencyCode }).catch(() => ({ ok: false as const, blad: CARD_ERROR }))
      : Promise.resolve({ ok: false as const, blad: CARD_ERROR }),
    countryCode
      ? checkPublicHolidays({ kraj: countryCode, rok: year }).catch(() => ({
          ok: false as const,
          blad: CARD_ERROR,
        }))
      : Promise.resolve({ ok: false as const, blad: CARD_ERROR }),
    timeZone
      ? Promise.resolve(getTimeInZone(timeZone))
      : Promise.resolve({ ok: false as const, blad: CARD_ERROR }),
  ]);

  const weatherCard: DashboardCard = weatherRes.ok
    ? {
        id: "weather",
        title: "Pogoda",
        status: "ok",
        value: `${weatherRes.temperaturaMinC}–${weatherRes.temperaturaMaxC} °C`,
        details: `${weatherRes.stanPogody} · opady: ${weatherRes.opadyMm} mm${
          weatherRes.wiatrMaxKmH !== null ? ` · wiatr do ${weatherRes.wiatrMaxKmH} km/h` : ""
        } (${weatherRes.data})`,
        source: weatherRes.zrodlo,
        retrievedAt: nowWarsawTimestamp(),
      }
    : {
        id: "weather",
        title: "Pogoda",
        status: "error",
        error: CARD_ERROR,
        retrievedAt: nowWarsawTimestamp(),
      };

  const currencyCard: DashboardCard = currencyRes.ok
    ? {
        id: "currency",
        title: "Waluta",
        status: "ok",
        value:
          currencyRes.kod === "PLN"
            ? "1 PLN (waluta lokalna)"
            : `1 ${currencyRes.kod} = ${currencyRes.kursSredniPLN} PLN`,
        details: `${currencyRes.waluta} · tabela ${currencyRes.numerTabeli} z ${currencyRes.dataKursu}`,
        source: currencyRes.zrodlo,
        retrievedAt: nowWarsawTimestamp(),
      }
    : {
        id: "currency",
        title: "Waluta",
        status: "error",
        error: CARD_ERROR,
        retrievedAt: nowWarsawTimestamp(),
      };

  let holidaysCard: DashboardCard;
  if (holidaysRes.ok && "swieta" in holidaysRes) {
    const upcoming = holidaysRes.swieta.filter((h) => h.data >= date).slice(0, 3);
    holidaysCard = {
      id: "holidays",
      title: "Święta",
      status: "ok",
      value:
        upcoming.length > 0
          ? `${upcoming[0].data} — ${upcoming[0].nazwa}`
          : `Brak kolejnych świąt w ${holidaysRes.rok} r.`,
      details:
        upcoming.length > 1
          ? `Kolejne (${holidaysRes.kraj}): ${upcoming
              .slice(1)
              .map((h) => `${h.data} ${h.nazwa}`)
              .join("; ")}`
          : `Kraj: ${holidaysRes.kraj} · rok ${holidaysRes.rok}`,
      source: holidaysRes.zrodlo,
      retrievedAt: nowWarsawTimestamp(),
    };
  } else {
    holidaysCard = {
      id: "holidays",
      title: "Święta",
      status: "error",
      error: CARD_ERROR,
      retrievedAt: nowWarsawTimestamp(),
    };
  }

  const wikiCard: DashboardCard = wikiRes.ok
    ? {
        id: "wikipedia",
        title: "Wikipedia",
        status: "ok",
        value: wikiRes.tytul,
        details: extractTwoSentences(wikiRes.streszczenie),
        link: wikiRes.link,
        source: wikiRes.zrodlo,
        retrievedAt: nowWarsawTimestamp(),
      }
    : {
        id: "wikipedia",
        title: "Wikipedia",
        status: "error",
        error: CARD_ERROR,
        retrievedAt: nowWarsawTimestamp(),
      };

  const timeCard: DashboardCard = timeRes.ok
    ? {
        id: "time",
        title: "Czas na miejscu",
        status: "ok",
        value: `${timeRes.godzina.slice(0, 5)} (${timeRes.dzienTygodnia})`,
        details: `${timeRes.data} · ${timeRes.roznicaWzgledemPolski} · ${timeRes.strefa}`,
        source: "Zegar systemowy / IANA",
        retrievedAt: nowWarsawTimestamp(),
      }
    : {
        id: "time",
        title: "Czas na miejscu",
        status: "error",
        error: CARD_ERROR,
        retrievedAt: nowWarsawTimestamp(),
      };

  return {
    city,
    resolvedPlace,
    cards: [weatherCard, currencyCard, holidaysCard, wikiCard, timeCard],
  };
}
