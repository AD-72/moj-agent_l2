import { tool } from "ai";
import { z } from "zod";

// Narzędzie „waluty”: aktualny (lub ostatni dostępny) kurs średni NBP oraz przeliczenie kwoty.
// API NBP nie wymaga klucza: https://api.nbp.pl/
const NBP_API = "https://api.nbp.pl/api/exchangerates/rates";
const TIMEOUT_MS = 10_000;

const nbpResponseSchema = z.object({
  table: z.string(),
  currency: z.string(),
  code: z.string(),
  rates: z
    .array(
      z.object({
        no: z.string(),
        effectiveDate: z.string(),
        mid: z.number().positive(),
      }),
    )
    .min(1),
});

const CURRENCY_ALIASES: Record<string, string> = {
  euro: "EUR",
  eur: "EUR",
  dolar: "USD",
  dolary: "USD",
  dolarow: "USD",
  usd: "USD",
  "dolar amerykanski": "USD",
  funt: "GBP",
  funty: "GBP",
  funtow: "GBP",
  gbp: "GBP",
  "funt szterling": "GBP",
  frank: "CHF",
  franki: "CHF",
  frankow: "CHF",
  chf: "CHF",
  "frank szwajcarski": "CHF",
  "korona czeska": "CZK",
  czk: "CZK",
  "korona norweska": "NOK",
  nok: "NOK",
  "korona szwedzka": "SEK",
  sek: "SEK",
  "korona dunska": "DKK",
  dkk: "DKK",
  forint: "HUF",
  huf: "HUF",
  jen: "JPY",
  jpy: "JPY",
  "dolar kanadyjski": "CAD",
  cad: "CAD",
  "dolar australijski": "AUD",
  aud: "AUD",
  zloty: "PLN",
  zlotych: "PLN",
  pln: "PLN",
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

export function resolveCurrencyCode(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const normalized = trimmed
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_DIACRITICS[ch] ?? ch)
    .replace(/\s+/g, " ");

  if (CURRENCY_ALIASES[normalized]) return CURRENCY_ALIASES[normalized];
  if (/^[A-Za-z]{3}$/.test(trimmed)) return trimmed.toUpperCase();
  return null;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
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

export type CurrencyResult =
  | {
      ok: true;
      zrodlo: "NBP (api.nbp.pl)";
      waluta: string;
      kod: string;
      kursSredniPLN: number;
      dataKursu: string;
      numerTabeli: string;
      kwotaWejsciowa?: number;
      przeliczenieNaPLN?: number;
      przeliczenieZPLN?: number;
      pobrano: string;
    }
  | { ok: false; blad: string };

async function fetchNbpRate(code: string) {
  for (const table of ["a", "b"] as const) {
    const res = await fetch(`${NBP_API}/${table}/${encodeURIComponent(code)}/?format=json`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (res.status === 404) continue;
    if (!res.ok) throw new Error(`NBP API: HTTP ${res.status}`);
    return nbpResponseSchema.parse(await res.json());
  }
  return null;
}

export async function getCurrencyRate(params: {
  waluta: string;
  kwota?: number;
}): Promise<CurrencyResult> {
  const code = resolveCurrencyCode(params.waluta);
  if (!code) {
    return {
      ok: false,
      blad: `Nie rozpoznałem waluty „${params.waluta.slice(0, 40)}”. Podaj kod ISO (np. EUR, USD, GBP, CHF) albo nazwę waluty.`,
    };
  }

  if (params.kwota !== undefined && (!Number.isFinite(params.kwota) || params.kwota < 0)) {
    return { ok: false, blad: "Kwota do przeliczenia musi być liczbą nieujemną." };
  }

  const pobrano = formatRetrieved(new Date());

  if (code === "PLN") {
    return {
      ok: true,
      zrodlo: "NBP (api.nbp.pl)",
      waluta: "polski złoty",
      kod: "PLN",
      kursSredniPLN: 1,
      dataKursu: new Date().toISOString().slice(0, 10),
      numerTabeli: "waluta bazowa",
      ...(params.kwota !== undefined
        ? {
            kwotaWejsciowa: roundMoney(params.kwota),
            przeliczenieNaPLN: roundMoney(params.kwota),
            przeliczenieZPLN: roundMoney(params.kwota),
          }
        : {}),
      pobrano,
    };
  }

  try {
    const data = await fetchNbpRate(code);
    if (!data) {
      return {
        ok: false,
        blad: `Nie znalazłem waluty o kodzie ${code} w tabelach kursów NBP.`,
      };
    }

    const rate = data.rates[0];
    const kwota = params.kwota;

    return {
      ok: true,
      zrodlo: "NBP (api.nbp.pl)",
      waluta: data.currency,
      kod: data.code,
      kursSredniPLN: rate.mid,
      dataKursu: rate.effectiveDate,
      numerTabeli: rate.no,
      ...(kwota !== undefined
        ? {
            kwotaWejsciowa: kwota,
            przeliczenieNaPLN: roundMoney(kwota * rate.mid),
            przeliczenieZPLN: roundMoney(kwota / rate.mid),
          }
        : {}),
      pobrano,
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło kursów walut (api.nbp.pl) nie odpowiada." };
    }
    console.error("Błąd pobierania kursu NBP:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać kursu waluty z API NBP. Spróbuj ponownie za chwilę.",
    };
  }
}

export const walutyTool = tool({
  description:
    "Sprawdza aktualny (lub ostatni opublikowany) kurs średni waluty wobec złotego w NBP (api.nbp.pl) i przelicza kwotę (zarówno z waluty na PLN, jak i z PLN na walutę). " +
    "Użyj przy każdym pytaniu o kurs euro, dolara, funta, franka lub przeliczenie kwoty między walutami. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż ten komunikat i nie zgaduj kursu.",
  inputSchema: z.object({
    waluta: z.string().max(40).describe("Kod waluty ISO (np. EUR, USD, GBP, CHF) lub jej polska nazwa (np. euro)."),
    kwota: z.number().min(0).max(1_000_000_000).optional().describe("Opcjonalna kwota do przeliczenia."),
  }),
  execute: async (params) => getCurrencyRate(params),
});
