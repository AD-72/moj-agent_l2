import type { UIMessage } from "ai";

export type AgentStopReason = "step_limit" | "tool_limit" | "timeout";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
export type ChatMessage = UIMessage<{
  conversationId?: string;
  retrievedAt?: string;
  modelId?: string;
  stepCount?: number;
  toolCallCount?: number;
  durationMs?: number;
  maxSteps?: number;
  stopReason?: AgentStopReason;
  stoppedByUser?: boolean;
}>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INT_ID_RE = /^[1-9]\d*$/;

export function isValidConversationId(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) || INT_ID_RE.test(trimmed);
}

export function normalizeConversationId(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return String(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (UUID_RE.test(trimmed) || INT_ID_RE.test(trimmed)) return trimmed;
  }
  return null;
}
