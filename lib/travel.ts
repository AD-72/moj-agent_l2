import { getTime } from "@/lib/tools/czas";
import { getHolidays } from "@/lib/tools/swieta";
import { geocodeCity, getForecast, type Place } from "@/lib/tools/pogoda";
import { getRate } from "@/lib/tools/waluty";
import { getWikipediaSummary } from "@/lib/tools/wikipedia";
import { failure, retrievedAt, runTool } from "@/lib/tools/common";
import type { TravelCard, TravelCardId, TravelResponse } from "@/lib/travel-types";

// Panel podróży: dane z pięciu źródeł, pobierane tymi samymi funkcjami, z których korzystają narzędzia agenta
// (getForecast, getRate, getHolidays, getWikipediaSummary, getTime). Tylko serwer.

const EURO_AREA = [
  "AT", "BE", "BG", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK",
  "SI", "ES", "MC", "SM", "VA", "AD", "ME", "XK",
];

// Waluta kraju docelowego (kod ISO kraju -> kod waluty). Nie jest kompletna: dla kraju spoza listy karta
// „Waluty” pokaże informację, że nie znamy waluty.
const OTHER_CURRENCIES: Record<string, string> = {
  GB: "GBP", CH: "CHF", LI: "CHF", NO: "NOK", SE: "SEK", DK: "DKK", IS: "ISK", CZ: "CZK", HU: "HUF", RO: "RON",
  TR: "TRY", UA: "UAH", RS: "RSD", BA: "BAM", AL: "ALL", MK: "MKD", MD: "MDL", BY: "BYN", RU: "RUB", GE: "GEL",
  AM: "AMD", AZ: "AZN", US: "USD", CA: "CAD", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN",
  UY: "UYU", CU: "CUP", DO: "DOP", CR: "CRC", JM: "JMD", JP: "JPY", CN: "CNY", HK: "HKD", KR: "KRW", IN: "INR",
  TH: "THB", ID: "IDR", MY: "MYR", SG: "SGD", PH: "PHP", VN: "VND", IL: "ILS", AE: "AED", SA: "SAR", QA: "QAR",
  JO: "JOD", LK: "LKR", NP: "NPR", KH: "KHR", MV: "MVR", KZ: "KZT", UZ: "UZS", ZA: "ZAR", EG: "EGP", MA: "MAD",
  TN: "TND", KE: "KES", TZ: "TZS", SN: "XOF", MU: "MUR", CV: "CVE", NG: "NGN", GH: "GHS", ET: "ETB", AU: "AUD",
  NZ: "NZD", FJ: "FJD",
};

// Waluty z tabeli A kursów średnich NBP (tylko dla nich NBP podaje kurs).
const NBP_TABLE_A = new Set([
  "THB", "USD", "AUD", "HKD", "CAD", "NZD", "SGD", "EUR", "HUF", "CHF", "GBP", "UAH", "JPY", "CZK", "DKK", "ISK",
  "NOK", "SEK", "RON", "TRY", "ILS", "CLP", "PHP", "MXN", "ZAR", "BRL", "MYR", "IDR", "INR", "KRW", "CNY",
]);

export function currencyForCountry(countryCode: string | undefined): string | undefined {
  if (!countryCode) return undefined;
  const code = countryCode.toUpperCase();
  if (EURO_AREA.includes(code)) return "EUR";
  return OTHER_CURRENCIES[code];
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function formatDatePl(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

// Liczba dni między dwiema datami kalendarzowymi (RRRR-MM-DD): to − from.
export function daysBetween(from: string, to: string): number {
  const toUtc = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

// Pierwsze `count` zdań tekstu (granica: kropka, wykrzyknik lub pytajnik i wielka litera albo cyfra).
export function firstSentences(text: string, count: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentences = clean.split(/(?<=[.!?])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ0-9„"(])/u);
  return sentences.slice(0, count).join(" ");
}

function offsetMinutes(timeZone: string, at: Date): number {
  const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const match = part?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!match) return 0; // „GMT” bez przesunięcia = UTC
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

// Różnica czasu na miejscu względem Polski w minutach (dodatnia: na miejscu jest później).
export function minutesAheadOfPoland(timeZone: string, at: Date = new Date()): number {
  return offsetMinutes(timeZone, at) - offsetMinutes("Europe/Warsaw", at);
}

export function describeTimeDifference(minutes: number): string {
  if (minutes === 0) return "Bez różnicy względem Polski";
  const hours = Math.abs(minutes) / 60;
  const text = String(Number.isInteger(hours) ? hours : hours.toFixed(1).replace(".", ","));
  const sign = minutes > 0 ? "+" : "−";
  return `Różnica względem Polski: ${sign}${text} godz. (na miejscu jest ${minutes > 0 ? "później" : "wcześniej"})`;
}

const TITLES: Record<TravelCardId, string> = {
  pogoda: "Pogoda",
  waluty: "Waluty",
  swieta: "Święta",
  wikipedia: "Wikipedia",
  czas: "Czas",
};

type Failed = { ok: false; blad: string; pobrano: string };

function isFailed(result: object): result is Failed {
  return (result as { ok?: unknown }).ok === false;
}

function errorCard(id: TravelCardId, source: string, failed: Failed): TravelCard {
  return { id, title: TITLES[id], status: "error", value: "", details: [], source, fetchedAt: failed.pobrano, message: failed.blad };
}

function infoCard(id: TravelCardId, source: string, message: string): TravelCard {
  return { id, title: TITLES[id], status: "info", value: "", details: [], source, fetchedAt: retrievedAt(), message };
}

// Każda karta jest budowana osobno: błąd jednego źródła nie psuje pozostałych.
async function safeCard(id: TravelCardId, source: string, build: () => Promise<TravelCard>): Promise<TravelCard> {
  try {
    return await build();
  } catch (error) {
    console.error(`Panel podróży (${id}):`, error);
    return errorCard(id, source, failure("Nie udało się przygotować tej karty."));
  }
}

const fmt = (n: number, digits = 4) => n.toLocaleString("pl-PL", { maximumFractionDigits: digits });

// Prognoza zaczyna się od dzisiejszego dnia W MIEŚCIE. Dla miast „przed Polską” (np. Tokio) dzisiejsza data
// użytkownika bywa już wczorajsza na miejscu, więc zamiast błędu bierzemy najwcześniejszy dostępny dzień.
export function earliestForecastDate(date: string, timeZone: string | undefined, now: Date = new Date()): string {
  if (!timeZone) return date;
  try {
    const localToday = now.toLocaleDateString("en-CA", { timeZone });
    return date < localToday ? localToday : date;
  } catch {
    return date;
  }
}

async function weatherCard(place: Place, date: string): Promise<TravelCard> {
  const source = "Open-Meteo";
  const day = earliestForecastDate(date, place.timezone);
  const r = await getForecast(place.name, day, place);
  if (isFailed(r)) return errorCard("pogoda", source, r);
  const temps = [
    r.temperaturaMaxC !== undefined ? `max ${fmt(r.temperaturaMaxC, 1)} °C` : null,
    r.temperaturaMinC !== undefined ? `min ${fmt(r.temperaturaMinC, 1)} °C` : null,
  ].filter(Boolean);
  const details = [`${r.pogoda}`, `Opady: ${r.opady.stan}, ${fmt(r.opady.sumaMm, 1)} mm`];
  if (r.opady.prawdopodobienstwoProc !== undefined) details.push(`Prawdopodobieństwo opadów: ${r.opady.prawdopodobienstwoProc}%`);
  if (day !== date) details.push(`Na miejscu jest już ${formatDatePl(day)}, więc to najwcześniejszy dzień prognozy.`);
  if (r.wiatr.maxKmH !== undefined) {
    details.push(`Wiatr do ${fmt(r.wiatr.maxKmH, 0)} km/h${r.wiatr.wiatrWiejeZ ? `, wieje z: ${r.wiatr.wiatrWiejeZ}` : ""}`);
  }
  return {
    id: "pogoda",
    title: `${TITLES.pogoda} na ${formatDatePl(r.dzien)}`,
    status: "ok",
    value: temps.length > 0 ? temps.join(", ") : "brak danych o temperaturze",
    details,
    source: r.zrodlo,
    fetchedAt: r.pobrano,
  };
}

async function currencyCard(place: Place): Promise<TravelCard> {
  const source = "NBP, tabela A (kurs średni)";
  if (place.countryCode === "PL") {
    return infoCard("waluty", source, "Jedziesz do Polski: walutą jest złoty, więc nie ma kursu do sprawdzenia.");
  }
  const code = currencyForCountry(place.countryCode);
  if (!code) {
    return infoCard("waluty", source, `Nie znam waluty kraju${place.country ? ` „${place.country}”` : ""}, więc nie sprawdzam kursu.`);
  }
  if (!NBP_TABLE_A.has(code)) {
    return infoCard("waluty", source, `Walutą jest ${code}, ale NBP nie podaje jej kursu w tabeli A. Sprawdź kurs w banku lub kantorze.`);
  }
  const r = await getRate(code);
  if (isFailed(r)) return errorCard("waluty", source, r);
  return {
    id: "waluty",
    title: `${TITLES.waluty}: ${r.waluta}`,
    status: "ok",
    value: `1 ${r.waluta} = ${fmt(r.kursSredniPLN)} zł`,
    details: [r.nazwa, `Kurs z dnia ${formatDatePl(r.dataKursu)}`, "Kurs średni NBP, nie kantorowy"],
    source: r.zrodlo,
    fetchedAt: r.pobrano,
  };
}

async function holidaysCard(place: Place, date: string): Promise<TravelCard> {
  const source = "Nager.Date";
  if (!place.countryCode) return infoCard("swieta", source, "Nie znam kraju tej miejscowości, więc nie sprawdzam świąt.");
  const year = Number(date.slice(0, 4));
  const first = await getHolidays(place.countryCode, year);
  if (isFailed(first)) return errorCard("swieta", source, first);
  let upcoming = first.dni.filter((d) => d.data >= date);
  let pobrano = first.pobrano;
  // Koniec roku: kilka najbliższych świąt może wypadać w następnym roku.
  if (upcoming.length < 3) {
    const next = await getHolidays(place.countryCode, year + 1);
    if (!isFailed(next)) {
      upcoming = [...upcoming, ...next.dni];
      pobrano = next.pobrano;
    }
  }
  const nearest = upcoming.slice(0, 3);
  if (nearest.length === 0) return infoCard("swieta", source, "Brak danych o najbliższych dniach wolnych w tym kraju.");
  const days = daysBetween(date, nearest[0].data);
  return {
    id: "swieta",
    title: `${TITLES.swieta}: ${place.country ?? place.countryCode}`,
    status: "ok",
    value: days === 0 ? "w dniu wyjazdu" : days === 1 ? "za 1 dzień" : `za ${days} dni`,
    details: nearest.map((h) => {
      const name = h.nazwaLokalna === h.nazwa ? h.nazwa : `${h.nazwaLokalna} (${h.nazwa})`;
      return `${formatDatePl(h.data)}, ${h.dzienTygodnia}: ${name}${h.ogolnokrajowe ? "" : " (tylko część kraju)"}`;
    }),
    source: first.zrodlo,
    fetchedAt: pobrano,
  };
}

async function wikipediaCard(place: Place): Promise<TravelCard> {
  const source = "Wikipedia (pl)";
  const r = await getWikipediaSummary(place.name);
  if (isFailed(r)) return errorCard("wikipedia", source, r);
  return {
    id: "wikipedia",
    title: `${TITLES.wikipedia}: ${r.tytul}`,
    status: "ok",
    value: firstSentences(r.streszczenie, 2),
    details: r.uwaga ? [r.uwaga] : [],
    source: r.zrodlo,
    fetchedAt: r.pobrano,
    link: { url: r.link, label: "Czytaj na Wikipedii" },
  };
}

async function timeCard(place: Place): Promise<TravelCard> {
  const source = "timeapi.io";
  if (!place.timezone) return infoCard("czas", source, "Nie znam strefy czasowej tej miejscowości.");
  const r = await getTime(place.timezone);
  if (isFailed(r)) return errorCard("czas", source, r);
  const diff = minutesAheadOfPoland(place.timezone);
  return {
    id: "czas",
    title: `${TITLES.czas} w: ${place.name}`,
    status: "ok",
    value: `${r.godzina.slice(0, 5)} (czas lokalny)`,
    details: [describeTimeDifference(diff), `${r.dzienTygodnia}, ${r.data}`, `Strefa: ${r.strefa}`],
    source: r.zrodlo,
    fetchedAt: r.pobrano,
  };
}

// Pobiera dane z pięciu źródeł równolegle. Nie wołać przed sprawdzeniem sesji.
export async function buildTravelPanel(cityInput: string, date: string): Promise<TravelResponse> {
  const found = await runTool("Open-Meteo", () => geocodeCity(cityInput));
  if (isFailed(found)) return { ok: false, error: found.blad };
  const place = found as Place;

  const cards = await Promise.all([
    safeCard("pogoda", "Open-Meteo", () => weatherCard(place, date)),
    safeCard("waluty", "NBP", () => currencyCard(place)),
    safeCard("swieta", "Nager.Date", () => holidaysCard(place, date)),
    safeCard("wikipedia", "Wikipedia (pl)", () => wikipediaCard(place)),
    safeCard("czas", "timeapi.io", () => timeCard(place)),
  ]);

  return {
    ok: true,
    place: { name: place.name, country: place.country, countryCode: place.countryCode, timezone: place.timezone },
    date,
    cards,
  };
}
