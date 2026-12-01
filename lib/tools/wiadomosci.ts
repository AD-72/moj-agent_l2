import { httpGet, retrievedAt, runTool } from "@/lib/tools/common";
import { parseNewsRss, type NewsItem } from "@/lib/tools/wiadomosci-parse";

// Wiadomości z darmowego kanału RSS Google News (bez klucza, bez wyszukiwania przez model i bez nowych bibliotek).
// To funkcja pobierająca dane, taka jak getForecast (pogoda) i getRate (waluty), a nie narzędzie agenta.
// Zapytanie: https://news.google.com/rss/search?q=TEMAT when:7d&hl=pl&gl=PL&ceid=PL:pl (temat zakodowany w adresie).

const NEWS_RSS = "https://news.google.com/rss/search";
export const NEWS_MAX_AGE_DAYS = 7;
export const NEWS_LIMIT = 3;

// Trzy najnowsze wiadomości z ostatnich 7 dni na zadany temat. Nie rzuca błędów (jak getForecast i getRate): przy awarii
// kanału zwraca { ok: false, blad }, a gdy wiadomości nie ma, { ok: true, wiadomosci: [] }.
export async function getNews(topic: string, now: Date = new Date()) {
  return runTool("Google News", async () => {
    const url = `${NEWS_RSS}?q=${encodeURIComponent(`${topic} when:${NEWS_MAX_AGE_DAYS}d`)}&hl=pl&gl=PL&ceid=PL:pl`;
    const res = await httpGet(url, { Accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8" });
    if (!res.ok) throw new Error(`Google News RSS: HTTP ${res.status}`);
    if (!/<rss\b|<channel\b/i.test(res.text)) throw new Error("Google News RSS: odpowiedź nie jest kanałem RSS");

    const wiadomosci: NewsItem[] = parseNewsRss(res.text, now, { maxAgeDays: NEWS_MAX_AGE_DAYS, limit: NEWS_LIMIT });
    return {
      ok: true as const,
      zrodlo: "Google News (RSS)",
      temat: topic,
      wiadomosci,
      pobrano: retrievedAt(),
    };
  });
}
