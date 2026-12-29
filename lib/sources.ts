export type Source = { url: string; title: string };

// Zbiera źródła z części wiadomości. Adresy pochodzą z internetu (przez model), więc:
// - przepuszczamy tylko http/https (nigdy javascript:, data: itp.),
// - usuwamy duplikaty adresów,
// - pusty tytuł zastępujemy nazwą domeny.
export function collectSources(parts: ReadonlyArray<{ type: string; url?: unknown; title?: unknown }>): Source[] {
  const seen = new Set<string>();
  const result: Source[] = [];
  for (const part of parts) {
    if (part.type !== "source-url" || typeof part.url !== "string") continue;
    let parsed: URL;
    try {
      parsed = new URL(part.url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    if (seen.has(parsed.href)) continue;
    seen.add(parsed.href);
    const title = typeof part.title === "string" && part.title.trim() ? part.title.trim() : parsed.hostname;
    result.push({ url: parsed.href, title });
  }
  return result;
}

// Zbiera rzeczywiste źródła URL zwrócone bezpośrednio przez generateText / streamText (bez adresów z tekstu modelu).
export function collectModelSources(
  sources: ReadonlyArray<{ sourceType?: unknown; url?: unknown; title?: unknown }>,
): Source[] {
  const seen = new Set<string>();
  const result: Source[] = [];
  for (const src of sources) {
    if (src.sourceType !== "url" || typeof src.url !== "string") continue;
    let parsed: URL;
    try {
      parsed = new URL(src.url);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    if (seen.has(parsed.href)) continue;
    seen.add(parsed.href);
    const title =
      typeof src.title === "string" && src.title.trim() ? src.title.trim() : parsed.hostname;
    result.push({ url: parsed.href, title });
  }
  return result;
}

// „pobrano:” w czasie polskim, np. 10.11.2026, 14:05.
export function formatRetrieved(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Warsaw",
  });
}
