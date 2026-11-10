import type { UIMessage } from "ai";
import type { ModelSource } from "@/lib/model-source";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
// retrievedAt: czas zakończenia odpowiedzi ustawiony przez serwer (ISO); podpis „pobrano:” pod źródłami.
// modelId: identyfikator modelu, który odpowiedział. modelSource: "api" = z odpowiedzi API,
//   "requested" = API go nie zwróciło, pokazujemy model zażądany.
// generated: wiadomość z obrazem wygenerowanym przez /api/image.
// stoppedAtStepLimit: pętla agenta została zatrzymana przez limit kroków (lib/agent-limits.ts).
export type ChatMessage = UIMessage<{
  retrievedAt?: string;
  modelId?: string;
  modelSource?: ModelSource;
  generated?: boolean;
  // true, gdy agent doszedł do limitu kroków i nie zdążył udzielić pełnej odpowiedzi.
  stoppedAtStepLimit?: boolean;
}>;
