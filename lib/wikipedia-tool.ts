import { tool } from "ai";
import { z } from "zod";

// Narzędzie „wikipedia”: pobiera krótkie streszczenie artykułu z polskiej Wikipedii wraz z linkiem.
const SUMMARY_API = "https://pl.wikipedia.org/api/rest_v1/page/summary";
const SEARCH_API = "https://pl.wikipedia.org/w/api.php";
const TIMEOUT_MS = 10_000;
const USER_AGENT = "PracowniaAsystent/1.0 (https://github.com/AD-72/moj-agent_l2)";

const summaryResponseSchema = z.object({
  type: z.string().optional(),
  title: z.string(),
  description: z.string().optional(),
  extract: z.string().optional(),
  content_urls: z
    .object({
      desktop: z
        .object({
          page: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

const searchResponseSchema = z.object({
  query: z
    .object({
      search: z
        .array(
          z.object({
            title: z.string(),
          }),
        )
        .optional(),
    })
    .optional(),
});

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

export type WikipediaResult =
  | {
      ok: true;
      zrodlo: "Wikipedia (pl.wikipedia.org)";
      tytul: string;
      opis: string | null;
      streszczenie: string;
      link: string;
      pobrano: string;
    }
  | { ok: false; blad: string };

async function fetchSummaryByTitle(title: string) {
  const encoded = encodeURIComponent(title.trim().replace(/\s+/g, "_"));
  const res = await fetch(`${SUMMARY_API}/${encoded}`, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Wikipedia summary: HTTP ${res.status}`);
  return summaryResponseSchema.parse(await res.json());
}

async function searchFirstTitle(query: string): Promise<string | null> {
  const url = new URL(SEARCH_API);
  url.searchParams.set("action", "query");
  url.searchParams.set("list", "search");
  url.searchParams.set("srsearch", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("srlimit", "1");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Wikipedia search: HTTP ${res.status}`);
  const parsed = searchResponseSchema.parse(await res.json());
  return parsed.query?.search?.[0]?.title ?? null;
}

export async function lookupWikipedia(haslo: string): Promise<WikipediaResult> {
  const query = haslo.trim();
  if (query.length === 0 || query.length > 120) {
    return { ok: false, blad: "Podaj hasło (do 120 znaków) do sprawdzenia w Wikipedii." };
  }

  try {
    let summary = await fetchSummaryByTitle(query);
    if (!summary || summary.type === "disambiguation" || !summary.extract?.trim()) {
      const foundTitle = await searchFirstTitle(query);
      if (foundTitle) {
        const searchedSummary = await fetchSummaryByTitle(foundTitle);
        if (searchedSummary) summary = searchedSummary;
      }
    }

    if (!summary || !summary.extract?.trim()) {
      return {
        ok: false,
        blad: `Nie znalazłem artykułu dla hasła „${query.slice(0, 60)}” w polskiej Wikipedii.`,
      };
    }

    const link =
      summary.content_urls?.desktop?.page ??
      `https://pl.wikipedia.org/wiki/${encodeURIComponent(summary.title.replace(/\s+/g, "_"))}`;

    return {
      ok: true,
      zrodlo: "Wikipedia (pl.wikipedia.org)",
      tytul: summary.title,
      opis: summary.description ?? null,
      streszczenie: summary.extract,
      link,
      pobrano: formatRetrieved(new Date()),
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło Wikipedia (pl.wikipedia.org) nie odpowiada." };
    }
    console.error("Błąd pobierania danych z Wikipedii:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać artykułu z polskiej Wikipedii. Spróbuj ponownie za chwilę.",
    };
  }
}

export const wikipediaTool = tool({
  description:
    "Pobiera krótkie streszczenie hasła oraz link do artykułu z polskiej Wikipedii (pl.wikipedia.org). " +
    "Użyj, gdy użytkownik pyta o informacje encyklopedyczne o mieście, kraju, pojęciu, osobie lub prosi o podsumowanie z Wikipedii wraz z linkiem. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż komunikat i nie zmyślaj linku.",
  inputSchema: z.object({
    haslo: z.string().max(120).describe("Szukane hasło, np. Lizbona, Warszawa, Twierdzenie Pitagorasa."),
  }),
  execute: async ({ haslo }) => lookupWikipedia(haslo),
});
