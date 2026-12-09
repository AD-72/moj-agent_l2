import type { UIMessage } from "ai";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
// retrievedAt: czas zakończenia odpowiedzi ustawiony przez serwer (ISO); służy do podpisu
// „pobrano:” pod listą źródeł.
export type ChatMessage = UIMessage<{
  retrievedAt?: string;
  modelId?: string;
  stoppedAtStepLimit?: boolean;
}>;
