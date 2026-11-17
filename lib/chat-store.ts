import "server-only";
import { isConversationId, messageToText, rowsToMessages, titleFromText } from "@/lib/chat-content";
import type { ChatMessage } from "@/lib/chat-types";
import { getSupabase } from "@/lib/supabase";

// Zapis i odczyt rozmów w Supabase. Tylko serwer, wołane dopiero po sprawdzeniu sesji.
// Tabele: conversations (id, created_at, title) i messages (id, created_at, conversation_id, role, content, position).
// Kolejność wiadomości w rozmowie wyznacza kolumna position (0, 1, 2...), a para (conversation_id, position)
// jest unikalna, więc ten sam zapis wykonany dwa razy nie tworzy duplikatów.

const MAX_LOADED_MESSAGES = 500;
const MAX_LISTED_CONVERSATIONS = 100;

export { isConversationId };

export type LoadedConversation = {
  conversation: { id: string; title: string | null } | null;
  messages: ChatMessage[];
};

// Wiadomości jednej rozmowy w kolejności zapisu (kolumna position).
async function loadMessages(db: NonNullable<ReturnType<typeof getSupabase>>, conversationId: string) {
  const rows = await db
    .from("messages")
    .select("role, content, position")
    .eq("conversation_id", conversationId)
    .order("position", { ascending: true })
    .limit(MAX_LOADED_MESSAGES);
  if (rows.error) throw rows.error;
  return rowsToMessages(conversationId, (rows.data ?? []) as { role: string; content: string; position: number }[]);
}

// Ostatnia rozmowa (najnowsza wg created_at) z wiadomościami w kolejności. Rzuca błąd przy awarii bazy.
export async function loadLatestConversation(): Promise<LoadedConversation> {
  const db = getSupabase();
  if (!db) return { conversation: null, messages: [] };

  const latest = await db
    .from("conversations")
    .select("id, title")
    .order("created_at", { ascending: false })
    .limit(1);
  if (latest.error) throw latest.error;
  const conversation = latest.data?.[0] as { id: string; title: string | null } | undefined;
  if (!conversation) return { conversation: null, messages: [] };

  return {
    conversation: { id: conversation.id, title: conversation.title },
    messages: await loadMessages(db, conversation.id),
  };
}

// Rozmowa o podanym identyfikatorze. Gdy jej nie ma (np. nowa rozmowa, która nie ma jeszcze wiadomości),
// zwraca conversation: null i pustą listę. Rzuca błąd przy awarii bazy albo złym identyfikatorze.
export async function loadConversationById(id: string): Promise<LoadedConversation> {
  if (!isConversationId(id)) throw new Error("Niepoprawny identyfikator rozmowy.");
  const db = getSupabase();
  if (!db) return { conversation: null, messages: [] };

  const found = await db.from("conversations").select("id, title").eq("id", id).limit(1);
  if (found.error) throw found.error;
  const conversation = found.data?.[0] as { id: string; title: string | null } | undefined;
  if (!conversation) return { conversation: null, messages: [] };

  return { conversation: { id: conversation.id, title: conversation.title }, messages: await loadMessages(db, id) };
}

export type ConversationSummary = { id: string; title: string; createdAt: string; messageCount: number };

// Lista zapisanych rozmów (najnowsze na górze) z liczbą wiadomości. Rzuca błąd przy awarii bazy.
export async function listConversations(): Promise<ConversationSummary[]> {
  const db = getSupabase();
  if (!db) return [];

  // messages(count) = liczba powiązanych wiadomości (osadzenie przez klucz obcy messages.conversation_id).
  const rows = await db
    .from("conversations")
    .select("id, title, created_at, messages(count)")
    .order("created_at", { ascending: false })
    .limit(MAX_LISTED_CONVERSATIONS);
  if (rows.error) throw rows.error;

  type Row = { id: string; title: string | null; created_at: string; messages?: { count: number }[] };
  return ((rows.data ?? []) as Row[]).map((row) => ({
    id: row.id,
    title: row.title?.trim() || "Rozmowa bez tytułu",
    createdAt: row.created_at,
    messageCount: row.messages?.[0]?.count ?? 0,
  }));
}

// Zapisuje jedną wymianę po zakończeniu odpowiedzi: wiadomość użytkownika, a po niej odpowiedź agenta
// (tylko tekst). Rozmowa powstaje przy pierwszym zapisie. Wiadomości trafiają do bazy jednym zapytaniem,
// w dobrej kolejności, a powtórzenie tego samego zapisu niczego nie dubluje.
// Zwraca false, gdy baza jest wyłączona; rzuca błąd przy awarii bazy.
export async function saveTurn(options: {
  conversationId: string;
  userMessage: Pick<ChatMessage, "parts"> | undefined;
  assistantMessage: Pick<ChatMessage, "parts"> | undefined;
  // Powitanie, od którego zaczęła się rozmowa (wiadomość asystenta przed pierwszą wiadomością użytkownika).
  // Zapisywane tylko w nowej rozmowie, żeby po wczytaniu z historii zaczynała się tak samo.
  leadingMessage?: Pick<ChatMessage, "parts">;
}): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  if (!isConversationId(options.conversationId)) throw new Error("Niepoprawny identyfikator rozmowy.");

  const userText = options.userMessage ? messageToText(options.userMessage) : "";
  const assistantText = options.assistantMessage ? messageToText(options.assistantMessage) : "";
  const leadingText = options.leadingMessage ? messageToText(options.leadingMessage) : "";
  const entries: { role: "user" | "assistant"; content: string }[] = [];
  if (userText) entries.push({ role: "user", content: userText });
  if (assistantText) entries.push({ role: "assistant", content: assistantText });
  if (entries.length === 0) return true; // nie ma czego zapisywać

  // Rozmowa: tworzona przy pierwszym zapisie (tytuł z pierwszej wiadomości), później zostaje bez zmian.
  const conversation = await db
    .from("conversations")
    .upsert(
      { id: options.conversationId, title: titleFromText(userText || assistantText) },
      { onConflict: "id", ignoreDuplicates: true },
    );
  if (conversation.error) throw conversation.error;

  // Następna wolna pozycja w rozmowie.
  const last = await db
    .from("messages")
    .select("position")
    .eq("conversation_id", options.conversationId)
    .order("position", { ascending: false })
    .limit(1);
  if (last.error) throw last.error;
  const next = typeof last.data?.[0]?.position === "number" ? (last.data[0].position as number) + 1 : 0;

  // Powitanie trafia na pozycję 0 tylko wtedy, gdy rozmowa nie ma jeszcze żadnych wiadomości.
  if (leadingText && next === 0) entries.unshift({ role: "assistant", content: leadingText });

  const saved = await db.from("messages").upsert(
    entries.map((entry, i) => ({
      conversation_id: options.conversationId,
      position: next + i,
      role: entry.role,
      content: entry.content,
    })),
    { onConflict: "conversation_id,position", ignoreDuplicates: true },
  );
  if (saved.error) throw saved.error;
  return true;
}
