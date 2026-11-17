import type { ChatMessage } from "@/lib/chat-types";

// Zamiana wiadomości czatu na tekst zapisywany w bazie i z powrotem (bez importów serwerowych, łatwe do testów).
// W bazie ląduje tylko TEKST: obrazy zastępuje dopisek „[obraz]”, a kroki narzędzi, źródła i rozumowanie
// nie są zapisywane.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Identyfikator rozmowy to UUID (taki tworzy przeglądarka). Sprawdzany wszędzie, gdzie przychodzi z zewnątrz.
export function isConversationId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

export const IMAGE_PLACEHOLDER = "[obraz]";
export const MAX_STORED_CONTENT = 20_000;
export const MAX_TITLE_LENGTH = 60;

export function messageToText(message: Pick<ChatMessage, "parts">): string {
  const pieces: string[] = [];
  for (const part of message.parts) {
    if (part.type === "text") {
      if (part.text.trim()) pieces.push(part.text.trim());
    } else if (part.type === "file") {
      pieces.push(IMAGE_PLACEHOLDER);
    }
  }
  const text = pieces.join("\n\n");
  return text.length <= MAX_STORED_CONTENT ? text : text.slice(0, MAX_STORED_CONTENT - 1) + "…";
}

// Tytuł rozmowy: początek pierwszej wiadomości użytkownika.
export function titleFromText(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "Nowa rozmowa";
  return clean.length <= MAX_TITLE_LENGTH ? clean : clean.slice(0, MAX_TITLE_LENGTH - 1).trimEnd() + "…";
}

// „1 wiadomość”, a dla pozostałych liczb „wiadomości” (2, 5, 12, 22 wiadomości).
export function messageCountLabel(count: number): string {
  return count === 1 ? "1 wiadomość" : `${count} wiadomości`;
}

export type StoredRow = { role: string; content: string; position: number };

// Wiersze z bazy -> wiadomości czatu. Puste wiadomości (np. odpowiedź bez tekstu) pomijamy,
// a nieznane role odrzucamy: baza nie może wprowadzić roli „system”.
export function rowsToMessages(conversationId: string, rows: StoredRow[]): ChatMessage[] {
  return rows
    .filter((row) => (row.role === "user" || row.role === "assistant") && row.content.trim() !== "")
    .map((row) => ({
      id: `${conversationId}-${row.position}`,
      role: row.role as "user" | "assistant",
      parts: [{ type: "text" as const, text: row.content }],
    }));
}
