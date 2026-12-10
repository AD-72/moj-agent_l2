import type { ChatMessage } from "@/lib/chat-types";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

export interface ConversationSummary {
  id: string;
  createdAt: string;
  title: string;
  messageCount: number;
}

export interface LoadedConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
}

interface ConversationRow {
  id: string | number;
  created_at: string;
  title: string | null;
}

interface MessageRow {
  id: string | number;
  created_at: string;
  conversation_id: string | number;
  role: string | null;
  content: string | null;
}

// Zamienia części wiadomości AI SDK na czysty tekst do bazy.
// Obrazów (załączników ani wygenerowanych grafik base64) nie zapisujemy — zastępujemy je dopiskiem "[obraz]".
export function extractPersistableContent(message: {
  parts?: ReadonlyArray<Record<string, unknown>>;
}): string {
  const parts = Array.isArray(message.parts) ? message.parts : [];
  const segments: string[] = [];

  for (const part of parts) {
    const type = part.type;
    if (type === "text" && typeof part.text === "string") {
      const cleaned = part.text.trim();
      if (cleaned) segments.push(cleaned);
      continue;
    }
    if (type === "file") {
      segments.push("[obraz]");
      continue;
    }
    if (type === "tool-wygenerujObraz") {
      const state = part.state;
      const output = part.output as { ok?: unknown } | undefined;
      if ((state === "output-available" || state === "result") && output?.ok === true) {
        segments.push("[obraz]");
      }
    }
  }

  return segments.join("\n\n").trim();
}

export function fallbackTitleFromText(rawText: string): string {
  const withoutImageTag = rawText.replace(/\[obraz\]/g, "").replace(/\s+/g, " ").trim();
  if (!withoutImageTag) return "Grafika dla Pracowni";
  if (withoutImageTag.length <= 56) return withoutImageTag;
  const sliced = withoutImageTag.slice(0, 56);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace >= 24 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut}…`;
}

function dbRowToChatMessage(row: MessageRow): ChatMessage {
  return {
    id: `db-${row.id}`,
    role: row.role === "assistant" ? "assistant" : "user",
    parts: [{ type: "text", text: row.content ?? "" }],
  };
}

export async function createConversation(initialTitle: string): Promise<string> {
  const supabase = getSupabaseClient();
  const title = initialTitle.trim().slice(0, 120) || "Nowa rozmowa";
  const { data, error } = await supabase
    .from("conversations")
    .insert({ title })
    .select("id")
    .single<{ id: string | number }>();

  if (error || !data) {
    throw new Error(`Nie udało się utworzyć rozmowy w bazie: ${error?.message ?? "brak danych"}`);
  }
  return String(data.id);
}

export async function updateConversationTitle(conversationId: string, title: string): Promise<void> {
  const cleaned = title.replace(/[\r\n"„”]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!cleaned) return;

  const supabase = getSupabaseClient();
  const { error } = await supabase
    .from("conversations")
    .update({ title: cleaned })
    .eq("id", conversationId);

  if (error) {
    console.error("Nie udało się zaktualizować tytułu rozmowy:", error.message);
  }
}

export async function conversationExists(conversationId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle<{ id: string | number }>();

  if (error) {
    throw new Error(`Nie udało się sprawdzić rozmowy w bazie: ${error.message}`);
  }
  return Boolean(data);
}

export async function saveTurnMessages(params: {
  conversationId: string;
  userContent: string;
  assistantContent: string;
}): Promise<void> {
  const rows: Array<{ conversation_id: string; role: "user" | "assistant"; content: string }> = [];
  const userTrimmed = params.userContent.trim();
  const assistantTrimmed = params.assistantContent.trim();

  if (userTrimmed) {
    rows.push({
      conversation_id: params.conversationId,
      role: "user",
      content: userTrimmed,
    });
  }
  if (assistantTrimmed) {
    rows.push({
      conversation_id: params.conversationId,
      role: "assistant",
      content: assistantTrimmed,
    });
  }

  if (rows.length === 0) return;

  const supabase = getSupabaseClient();
  const { error } = await supabase.from("messages").insert(rows);
  if (error) {
    throw new Error(`Nie udało się zapisać wiadomości w bazie: ${error.message}`);
  }
}

export async function loadConversation(conversationId: string): Promise<LoadedConversation | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = getSupabaseClient();

  const { data: conv, error: convError } = await supabase
    .from("conversations")
    .select("id, created_at, title")
    .eq("id", conversationId)
    .maybeSingle<ConversationRow>();

  if (convError) {
    throw new Error(`Nie udało się odczytać rozmowy: ${convError.message}`);
  }
  if (!conv) return null;

  const { data: msgRows, error: msgError } = await supabase
    .from("messages")
    .select("id, created_at, conversation_id, role, content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (msgError) {
    throw new Error(`Nie udało się odczytać wiadomości: ${msgError.message}`);
  }

  return {
    id: String(conv.id),
    title: conv.title?.trim() || "Rozmowa bez tytułu",
    messages: ((msgRows ?? []) as MessageRow[]).map(dbRowToChatMessage),
  };
}

export async function loadLatestConversation(): Promise<LoadedConversation | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("conversations")
    .select("id")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: string | number }>();

  if (error) {
    throw new Error(`Nie udało się odczytać ostatniej rozmowy: ${error.message}`);
  }
  if (!data) return null;

  return loadConversation(String(data.id));
}

export async function listConversations(): Promise<ConversationSummary[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = getSupabaseClient();

  const { data: convRows, error: convError } = await supabase
    .from("conversations")
    .select("id, created_at, title")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);

  if (convError) {
    throw new Error(`Nie udało się pobrać historii rozmów: ${convError.message}`);
  }

  const conversations = (convRows ?? []) as ConversationRow[];
  if (conversations.length === 0) return [];

  const ids = conversations.map((c) => c.id);
  const { data: msgRows, error: msgError } = await supabase
    .from("messages")
    .select("conversation_id")
    .in("conversation_id", ids);

  if (msgError) {
    throw new Error(`Nie udało się policzyć wiadomości: ${msgError.message}`);
  }

  const counts = new Map<string, number>();
  for (const row of (msgRows ?? []) as Array<{ conversation_id: string | number }>) {
    const cid = String(row.conversation_id);
    counts.set(cid, (counts.get(cid) ?? 0) + 1);
  }

  return conversations.map((c) => {
    const cid = String(c.id);
    return {
      id: cid,
      createdAt: c.created_at,
      title: c.title?.trim() || "Rozmowa bez tytułu",
      messageCount: counts.get(cid) ?? 0,
    };
  });
}

export async function deleteConversation(conversationId: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("conversations")
    .delete()
    .eq("id", conversationId)
    .select("id");

  if (error) {
    throw new Error(`Nie udało się usunąć rozmowy: ${error.message}`);
  }
  return (data?.length ?? 0) > 0;
}
