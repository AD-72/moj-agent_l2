import type { UIMessage } from "ai";
import type { StopReason } from "@/lib/agent-limits";
import type { ModelSource } from "@/lib/model-source";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
// retrievedAt: czas zakończenia odpowiedzi ustawiony przez serwer (ISO); podpis „pobrano:” pod źródłami.
// modelId: identyfikator modelu, który odpowiedział. modelSource: "api" = z odpowiedzi API,
//   "requested" = API go nie zwróciło, pokazujemy model zażądany.
// generated: wiadomość z obrazem wygenerowanym przez /api/image.
// stopReason: pętla agenta została zatrzymana przez limit (lib/agent-limits.ts); stats: kroki, narzędzia, czas.
export type ChatMessage = UIMessage<{
  retrievedAt?: string;
  modelId?: string;
  modelSource?: ModelSource;
  generated?: boolean;
  // Powód, dla którego agent został zatrzymany przez limit (kroków, wywołań narzędzi albo czasu).
  stopReason?: StopReason;
  // true, gdy użytkownik przerwał zadanie przyciskiem „Stop” (ustawiane w przeglądarce).
  stoppedByUser?: boolean;
  // Statystyki zadania liczone przez serwer: kroki modelu, wywołania narzędzi, czas w ms.
  stats?: { steps: number; toolCalls: number; ms: number };
}>;
