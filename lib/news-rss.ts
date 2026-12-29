// Pobieranie darmowej prasówki z kanału RSS Google News (bez klucza API i bez dodatkowych bibliotek).
const TIMEOUT_MS = 10_000;
const TIME_ZONE = "Europe/Warsaw";

export interface NewsRssItem {
  title: string;
  source: string;
  publishedAt: string | null;
  publishedLabel: string;
  link: string;
  topicLabel: string;
}

export interface PressReviewTopic {
  label: string;
  query: string;
}

export interface PressReviewResult {
  ok: boolean;
  items: NewsRssItem[];
  errors: string[];
  retrievedAt: string;
}

function formatWarsaw(date: Date): string {
  return (
    date.toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: TIME_ZONE,
    }) + " (czas polski)"
  );
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i");
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]) : "";
}

function cleanArticleTitle(rawTitle: string, sourceName: string): string {
  const title = rawTitle.trim();
  if (!sourceName) return title;
  const suffix = ` - ${sourceName}`;
  if (title.endsWith(suffix) && title.length > suffix.length + 5) {
    return title.slice(0, -suffix.length).trim();
  }
  return title;
}

function parseRssItems(xml: string, topicLabel: string, maxItems: number): NewsRssItem[] {
  const matches = xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi);
  const items: NewsRssItem[] = [];

  for (const match of matches) {
    const block = match[1];
    const rawTitle = extractTag(block, "title");
    const link = extractTag(block, "link");
    const source = extractTag(block, "source") || "Google News";
    const pubDateRaw = extractTag(block, "pubDate");

    if (!rawTitle || !link || !/^https?:\/\//i.test(link)) continue;

    let publishedAt: string | null = null;
    let publishedLabel = "brak daty";
    if (pubDateRaw) {
      const parsedDate = new Date(pubDateRaw);
      if (!Number.isNaN(parsedDate.getTime())) {
        publishedAt = parsedDate.toISOString();
        publishedLabel = formatWarsaw(parsedDate);
      }
    }

    items.push({
      title: cleanArticleTitle(rawTitle, source),
      source,
      publishedAt,
      publishedLabel,
      link,
      topicLabel,
    });

    if (items.length >= maxItems) break;
  }

  return items;
}

export async function fetchGoogleNewsRss(
  topic: string,
  options?: { topicLabel?: string; maxItems?: number; signal?: AbortSignal },
): Promise<{ ok: true; items: NewsRssItem[] } | { ok: false; error: string }> {
  const trimmed = topic.trim();
  if (!trimmed) {
    return { ok: false, error: "Brak tematu wyszukiwania RSS." };
  }

  const topicLabel = options?.topicLabel?.trim() || trimmed;
  const maxItems = options?.maxItems ?? 5;
  const q = encodeURIComponent(`${trimmed} when:7d`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=pl&gl=PL&ceid=PL:pl`;

  try {
    const signal = options?.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(TIMEOUT_MS)])
      : AbortSignal.timeout(TIMEOUT_MS);

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; PracowniaBriefingBot/1.0)",
      },
      cache: "no-store",
      signal,
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Kanał RSS Google News dla tematu „${topicLabel}” zwrócił błąd HTTP ${res.status}.`,
      };
    }

    const xml = await res.text();
    const items = parseRssItems(xml, topicLabel, maxItems);
    return { ok: true, items };
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ok: false,
      error: isTimeout
        ? `Kanał RSS Google News dla tematu „${topicLabel}” nie odpowiedział na czas.`
        : `Nie udało się pobrać wiadomości RSS dla tematu „${topicLabel}”.`,
    };
  }
}

export async function fetchPressReviewByTopics(
  topics: ReadonlyArray<PressReviewTopic>,
  maxTotal = 3,
): Promise<PressReviewResult> {
  const retrievedAt = formatWarsaw(new Date());
  const perTopicResults = await Promise.all(
    topics.map(async (topic) => ({
      topic,
      result: await fetchGoogleNewsRss(topic.query, { topicLabel: topic.label, maxItems: 5 }),
    })),
  );

  const errors: string[] = [];
  const buckets: NewsRssItem[][] = [];

  for (const entry of perTopicResults) {
    if (entry.result.ok) {
      const sorted = [...entry.result.items].sort((a, b) => {
        const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
        return tb - ta;
      });
      buckets.push(sorted);
    } else {
      errors.push(entry.result.error);
    }
  }

  const seenLinks = new Set<string>();
  const seenTitles = new Set<string>();
  const selected: NewsRssItem[] = [];

  const isUnique = (item: NewsRssItem): boolean => {
    const normTitle = item.title.toLowerCase().replace(/\s+/g, " ").trim();
    if (seenLinks.has(item.link) || seenTitles.has(normTitle)) return false;
    seenLinks.add(item.link);
    seenTitles.add(normTitle);
    return true;
  };

  // Najpierw po jednym najnowszym artykule z każdego podtematu.
  for (const bucket of buckets) {
    if (selected.length >= maxTotal) break;
    const candidate = bucket.find(isUnique);
    if (candidate) selected.push(candidate);
  }

  // Jeśli nadal brakuje do maxTotal, uzupełniamy najświeższymi z pozostałych wyników.
  if (selected.length < maxTotal) {
    const leftover = buckets
      .flat()
      .sort((a, b) => {
        const ta = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        const tb = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
        return tb - ta;
      });
    for (const candidate of leftover) {
      if (selected.length >= maxTotal) break;
      if (isUnique(candidate)) selected.push(candidate);
    }
  }

  return {
    ok: selected.length > 0,
    items: selected,
    errors,
    retrievedAt,
  };
}
