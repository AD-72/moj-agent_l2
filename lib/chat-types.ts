import type { UIMessage } from "ai";

// Typ wiadomości czatu współdzielony przez serwer i przeglądarkę (bez importów serwerowych).
// retrievedAt: czas zakończenia odpowiedzi ustawiony przez serwer (ISO); podpis „pobrano:” pod źródłami.
// modelId: identyfikator modelu, który odpowiedział. modelSource: "api" = z odpowiedzi API,
//   "requested" = API go nie zwróciło, pokazujemy model zażądany.
// generated: wiadomość z obrazem wygenerowanym przez /api/image.
export type ChatMessage = UIMessage<{
  retrievedAt?: string;
  modelId?: string;
  modelSource?: "api" | "requested";
  generated?: boolean;
}>;
