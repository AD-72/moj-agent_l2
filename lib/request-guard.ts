import { z } from "zod";
import { validateImageFilePart } from "./image-validation";

// Kontrola tego, co przeglądarka może wysłać do serwera. Przeglądarka dostarcza WYŁĄCZNIE
// treść wiadomości. Instrukcja, schemat, narzędzia i uprawnienia są ustawiane na serwerze.

export const MAX_MESSAGE_LENGTH = 4000;

// Tryb analizy: dokładnie jedno pole `message`. Każde inne (send_now, role, system,
// permissions, schema...) jest odrzucane, a nie ignorowane po cichu.
export const analyzeRequestSchema = z.strictObject({
  message: z.string(),
});

export const agentAnalyzeRequestSchema = z.strictObject({
  mode: z.literal("analyze"),
  message: z.string(),
});

export const agentImageRequestSchema = z.strictObject({
  mode: z.literal("image"),
  prompt: z.string(),
  conversationId: z.union([z.string().min(1).max(64), z.number().int().positive()]).nullable().optional(),
});

// Zwykły czat: przeglądarka przysyła historię rozmowy, więc nie może w niej podawać
// ról ani części, które dawałyby jej władzę nad modelem.
// - rola "system" (własna instrukcja systemowa) jest zabroniona,
// - wiadomość użytkownika może zawierać tylko tekst (bez fałszywych wyników narzędzi i plików).
// Uwaga: wcześniejsze odpowiedzi asystenta w historii pochodzą z przeglądarki i serwer
// nie jest w stanie ich uwierzytelnić (brak stanu rozmowy po stronie serwera).
export function findForbiddenChatContent(messages: unknown): string | null {
  if (!Array.isArray(messages)) return "messages musi być tablicą";
  for (const m of messages) {
    if (typeof m !== "object" || m === null) return "wiadomość nie jest obiektem";
    const { role, parts } = m as { role?: unknown; parts?: unknown };
    if (role !== "user" && role !== "assistant") return `niedozwolona rola: ${String(role).slice(0, 20)}`;
    if (!Array.isArray(parts)) return "wiadomość nie ma listy części";
    if (role === "user") {
      for (const p of parts) {
        const type = (p as { type?: unknown } | null)?.type;
        if (type === "text") continue;
        if (type === "file") {
          const fileError = validateImageFilePart(p);
          if (fileError) return fileError;
          continue;
        }
        return `niedozwolona część wiadomości użytkownika: ${String(type).slice(0, 30)}`;
      }
    }
  }
  return null;
}
