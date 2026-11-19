import { MIN_SOURCE_SIMILARITY } from "@/lib/knowledge-threshold";

// Źródła z bazy wiedzy pokazywane pod odpowiedzią (bez importów serwerowych: używa tego czat w przeglądarce).
// Źródło to fragment zwrócony przez searchKnowledge z podobieństwem co najmniej MIN_SOURCE_SIMILARITY.

export type KnowledgeSource = { title: string; text: string; similarity: number };

type PartLike = { type: string; state?: unknown; output?: unknown };

const rec = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

// Źródła z wyników narzędzia searchKnowledge w tej odpowiedzi: tylko fragmenty powyżej progu, najlepsze pierwsze,
// bez powtórzeń (ten sam fragment z kilku wyszukań liczy się raz).
export function collectKnowledgeSources(parts: ReadonlyArray<PartLike>): KnowledgeSource[] {
  const found = new Map<string, KnowledgeSource>();
  for (const part of parts) {
    if (part.type !== "tool-searchKnowledge" || part.state !== "output-available") continue;
    const output = rec(part.output);
    if (!output || output.ok !== true || !Array.isArray(output.wyniki)) continue;
    for (const raw of output.wyniki) {
      const hit = rec(raw);
      const title = typeof hit?.tytul === "string" && hit.tytul.trim() ? hit.tytul.trim() : "Dokument bez tytułu";
      const text = typeof hit?.tresc === "string" ? hit.tresc.trim() : "";
      const similarity = typeof hit?.podobienstwo === "number" ? hit.podobienstwo : NaN;
      if (!text || !Number.isFinite(similarity) || similarity < MIN_SOURCE_SIMILARITY) continue;
      const key = `${title}\n${text}`;
      const previous = found.get(key);
      if (!previous || previous.similarity < similarity) found.set(key, { title, text, similarity });
    }
  }
  return [...found.values()].sort((a, b) => b.similarity - a.similarity);
}

// Podobieństwo w procentach, np. 0,567 -> „57%”.
export function similarityPercent(similarity: number): string {
  return `${Math.round(similarity * 100)}%`;
}
