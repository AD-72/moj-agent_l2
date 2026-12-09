import { tool } from "ai";
import { z } from "zod";

// Narzędzie „katalogKsiazek”: wyszukuje książki, podręczniki i zbiory zadań
// w otwartej bazie Open Library (https://openlibrary.org/search.json, bez klucza).
const OPEN_LIBRARY_API = "https://openlibrary.org/search.json";
const TIMEOUT_MS = 10_000;
const USER_AGENT = "PracowniaAsystent/1.0 (https://github.com/AD-72/moj-agent_l2)";

const openLibraryResponseSchema = z.object({
  numFound: z.number().optional(),
  docs: z.array(
    z.object({
      key: z.string().optional(),
      title: z.string().optional(),
      author_name: z.array(z.string()).optional(),
      first_publish_year: z.number().optional(),
    }),
  ),
});

export type BookItem = {
  tytul: string;
  autorzy: string[];
  rokWydania: number | null;
  link: string | null;
};

export type BooksResult =
  | {
      ok: true;
      zrodlo: "Open Library (openlibrary.org)";
      zapytanie: string;
      liczbaWynikow: number;
      ksiazki: BookItem[];
      pobrano: string;
    }
  | { ok: false; blad: string };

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

export async function searchBooks(params: {
  zapytanie: string;
  jezyk?: "pl" | "en" | "wszystkie";
  limit?: number;
}): Promise<BooksResult> {
  const zapytanie = params.zapytanie.trim();
  if (zapytanie.length === 0 || zapytanie.length > 120) {
    return {
      ok: false,
      blad: "Podaj temat, tytuł lub autora książki (do 120 znaków) do wyszukania w Open Library.",
    };
  }

  const limit = Math.min(8, Math.max(1, params.limit ?? 5));
  const url = new URL(OPEN_LIBRARY_API);
  url.searchParams.set("q", zapytanie);
  url.searchParams.set("fields", "key,title,author_name,first_publish_year");
  url.searchParams.set("limit", String(limit));
  if (params.jezyk === "pl") url.searchParams.set("language", "pol");
  else if (params.jezyk === "en") url.searchParams.set("language", "eng");

  try {
    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Open Library: HTTP ${res.status}`);

    const parsed = openLibraryResponseSchema.parse(await res.json());
    const ksiazki: BookItem[] = parsed.docs
      .filter((doc) => Boolean(doc.title?.trim()))
      .slice(0, limit)
      .map((doc) => ({
        tytul: doc.title!.trim(),
        autorzy: doc.author_name && doc.author_name.length > 0 ? doc.author_name.slice(0, 3) : ["autor nieznany"],
        rokWydania: doc.first_publish_year ?? null,
        link: doc.key ? `https://openlibrary.org${doc.key}` : null,
      }));

    if (ksiazki.length === 0) {
      return {
        ok: false,
        blad: `Nie znalazłem książek pasujących do zapytania „${zapytanie.slice(0, 60)}” w bazie Open Library.`,
      };
    }

    return {
      ok: true,
      zrodlo: "Open Library (openlibrary.org)",
      zapytanie,
      liczbaWynikow: parsed.numFound ?? ksiazki.length,
      ksiazki,
      pobrano: formatRetrieved(new Date()),
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return { ok: false, blad: "Źródło książek (openlibrary.org) nie odpowiada." };
    }
    console.error("Błąd wyszukiwania książek w Open Library:", error);
    return {
      ok: false,
      blad: "Nie udało się pobrać katalogu książek z Open Library. Spróbuj ponownie za chwilę.",
    };
  }
}

export const katalogKsiazekTool = tool({
  description:
    "Wyszukuje polecane książki, podręczniki i zbiory zadań (np. z matematyki, informatyki, algorytmiki, fizyki) " +
    "w otwartej bazie Open Library (openlibrary.org), zwracając tytuł, autorów, rok wydania, link oraz godzinę pobrania. " +
    "Użyj, gdy użytkownik prosi o polecenie książek, literatury, podręcznika lub zbioru zadań na dany temat. " +
    "Jeśli wynik ma pole blad (ok: false), przekaż komunikat i nie zmyślaj tytułów ani linków.",
  inputSchema: z.object({
    zapytanie: z
      .string()
      .max(120)
      .describe("Temat, tytuł lub autor (np. algorytmy, olimpiada matematyczna, Cormen, algebra liniowa)."),
    jezyk: z
      .enum(["pl", "en", "wszystkie"])
      .optional()
      .describe("Opcjonalny filtr języka książek: pl, en albo wszystkie (domyślnie wszystkie)."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(8)
      .optional()
      .describe("Maksymalna liczba pozycji do zwrócenia (1–8, domyślnie 5)."),
  }),
  execute: async (params) => searchBooks(params),
});
