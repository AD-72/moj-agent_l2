export const MAX_KNOWLEDGE_TITLE_LENGTH = 160;
export const MAX_KNOWLEDGE_CONTENT_LENGTH = 20_000;
export const MAX_PARAGRAPH_CHUNK_LENGTH = 800;
export const FIXED_CHUNK_SIZE = 300;
export const FIXED_CHUNK_OVERLAP = 50;

export type ChunkingMode = "paragraphs" | "fixed";

export interface DocumentSummary {
  id: number;
  title: string;
  createdAt: string;
  chunkCount: number;
  missingEmbeddingsCount: number;
}

function splitLongSentenceByWords(sentence: string, maxLen: number): string[] {
  const words = sentence.trim().split(/\s+/);
  const parts: string[] = [];
  let current = "";

  for (const word of words) {
    if (!word) continue;
    if (word.length > maxLen) {
      if (current) {
        parts.push(current);
        current = "";
      }
      for (let i = 0; i < word.length; i += maxLen) {
        parts.push(word.slice(i, i + maxLen));
      }
      continue;
    }

    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) parts.push(current);
      current = word;
    }
  }

  if (current) parts.push(current);
  return parts;
}

function splitLongParagraphBySentences(paragraph: string, maxLen: number): string[] {
  const singleLine = paragraph.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine ? [singleLine] : [];

  const sentences = singleLine.split(/(?<=[.!?])\s+/).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > maxLen) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(...splitLongSentenceByWords(sentence, maxLen));
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxLen) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = sentence;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

// Dzielenie po akapitach (puste linie). Nigdy nie łączy krótkich akapitów.
export function splitIntoParagraphChunks(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];

  const paragraphs = normalized
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= MAX_PARAGRAPH_CHUNK_LENGTH) {
      chunks.push(paragraph);
    } else {
      chunks.push(...splitLongParagraphBySentences(paragraph, MAX_PARAGRAPH_CHUNK_LENGTH));
    }
  }
  return chunks;
}

// Dzielenie na stałe fragmenty o długości `size` z zakładką `overlap`.
export function splitIntoFixedChunks(
  text: string,
  size = FIXED_CHUNK_SIZE,
  overlap = FIXED_CHUNK_OVERLAP,
): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];

  const step = Math.max(1, size - overlap);
  const chunks: string[] = [];

  for (let start = 0; start < clean.length; start += step) {
    const end = Math.min(clean.length, start + size);
    const slice = clean.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= clean.length) break;
  }

  return chunks;
}

export function splitKnowledgeText(text: string, mode: ChunkingMode = "paragraphs"): string[] {
  if (mode === "fixed") return splitIntoFixedChunks(text);
  return splitIntoParagraphChunks(text);
}

export interface KnowledgeSourceChunk {
  id: number;
  documentId: number;
  title: string;
  content: string;
  similarity: number;
  similarityPercent: number;
}

export type KnowledgeSearchOutput =
  | {
      ok: true;
      znaleziono: boolean;
      progPodobienstwa: number;
      odfiltrowaneLiczba: number;
      instrukcjaCytowania?: string;
      fragmenty: KnowledgeSourceChunk[];
      komunikat?: string;
    }
  | {
      ok: false;
      blad: string;
    };

// Wyciąga fragmenty zwrócone przez searchKnowledge z części wiadomości asystenta,
// usuwa duplikaty po id fragmentu i sortuje od najwyższego podobieństwa.
export function extractKnowledgeSources(
  parts: ReadonlyArray<{ type: string; state?: string; output?: unknown }>,
): KnowledgeSourceChunk[] {
  const byId = new Map<number, KnowledgeSourceChunk>();

  for (const part of parts) {
    if (
      part.type !== "tool-searchKnowledge" ||
      (part.state !== "output-available" && part.state !== "result")
    ) {
      continue;
    }

    const out = part.output as KnowledgeSearchOutput | undefined;
    if (!out || !out.ok || !Array.isArray(out.fragmenty)) continue;

    for (const chunk of out.fragmenty) {
      if (!chunk || typeof chunk.id !== "number") continue;
      const existing = byId.get(chunk.id);
      if (!existing || chunk.similarity > existing.similarity) {
        byId.set(chunk.id, chunk);
      }
    }
  }

  return [...byId.values()].sort((a, b) => b.similarity - a.similarity);
}
