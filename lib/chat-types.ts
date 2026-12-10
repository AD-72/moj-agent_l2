import type { UIMessage } from "ai";

export type AgentStopReason = "step_limit" | "tool_limit" | "timeout";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
export type ChatMessage = UIMessage<{
  conversationId?: number;
  retrievedAt?: string;
  modelId?: string;
  stepCount?: number;
  toolCallCount?: number;
  durationMs?: number;
  maxSteps?: number;
  stopReason?: AgentStopReason;
  stoppedByUser?: boolean;
}>;
