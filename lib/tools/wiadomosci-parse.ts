// Parser kanału RSS Google News (bez importów i bez nowych bibliotek, żeby dało się go testować osobno). Z każdej wiadomości
// bierze tytuł, nazwę serwisu, datę i link DOKŁADNIE w takiej postaci, w jakiej są w kanale.

export type NewsItem = {
  tytul: string;
  serwis: string;
  // Data publikacji (ISO).
  data: string;
  // Link z kanału RSS (adres przekierowania Google News), nigdy nie wymyślany.
  link: string;
};

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// Zamienia encje HTML/XML (np. &amp;, &#39;, &#x2019;) na znaki.
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? whole;
  });
}

// Treść znacznika (bez CDATA, z odkodowanymi encjami) albo null.
function tagText(block: string, name: string): string | null {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  if (!match) return null;
  const inner = match[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1");
  return decodeEntities(inner).replace(/\s+/g, " ").trim();
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Najnowsze wiadomości z ostatnich `maxAgeDays` dni (domyślnie 7), najnowsze pierwsze, najwyżej `limit` (domyślnie 3).
// Pomija pozycje bez tytułu, z niepoprawną datą, z linkiem innym niż http/https i powtórzone tytuły.
export function parseNewsRss(xml: string, now: Date = new Date(), options: { maxAgeDays?: number; limit?: number } = {}): NewsItem[] {
  const maxAge = (options.maxAgeDays ?? 7) * DAY_MS;
  const limit = options.limit ?? 3;
  const items: NewsItem[] = [];
  const seen = new Set<string>();

  for (const match of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const rawTitle = tagText(block, "title");
    const link = tagText(block, "link");
    const published = tagText(block, "pubDate");
    if (!rawTitle || !link || !published || !isHttpUrl(link)) continue;

    const date = new Date(published);
    if (Number.isNaN(date.getTime())) continue;
    const age = now.getTime() - date.getTime();
    // Starsze niż limit odrzucamy, a datę z przyszłości dopuszczamy tylko z drobnym zapasem (różnice stref czasowych).
    if (age > maxAge || age < -DAY_MS) continue;

    const serwis = tagText(block, "source") || "nieznany serwis";
    // Google News dopisuje serwis do tytułu („Tytuł - Serwis”): zostawiamy sam tytuł.
    const suffix = ` - ${serwis}`;
    const tytul = rawTitle.endsWith(suffix) ? rawTitle.slice(0, -suffix.length).trim() : rawTitle;
    if (!tytul) continue;

    const key = tytul.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ tytul, serwis, data: date.toISOString(), link });
  }

  return items.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime()).slice(0, limit);
}
