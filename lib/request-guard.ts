import { z } from "zod";
import { inspectImageDataUrl } from "@/lib/image-validation";
import { MAX_MESSAGE_LENGTH } from "@/lib/input-guard";

// Kontrola tego, co przeglądarka może wysłać do serwera. Przeglądarka dostarcza WYŁĄCZNIE
// treść wiadomości. Instrukcja, schemat, narzędzia i uprawnienia są ustawiane na serwerze.

// Limit długości wiadomości jest w jednym miejscu (lib/input-guard.ts), razem z resztą walidacji wejścia.
export { MAX_MESSAGE_LENGTH };

// Jeden endpoint /api/agent z dwoma trybami. Schemat jest ścisły: każde dodatkowe pole
// (send_now, role, system, permissions...) i nieznany tryb kończą się odmową.
export const agentRequestSchema = z.discriminatedUnion("mode", [
  // conversationId: identyfikator rozmowy zapisywanej w bazie (UUID tworzony w przeglądarce; pierwsza wymiana tworzy rozmowę).
  z.strictObject({ mode: z.literal("chat"), messages: z.array(z.unknown()).min(1), conversationId: z.uuid().optional() }),
  z.strictObject({ mode: z.literal("analyze"), message: z.string() }),
]);

// Generowanie obrazu: dokładnie jedno pole `prompt` (opis obrazu, 1-500 znaków po przycięciu spacji).
export const MAX_IMAGE_PROMPT_LENGTH = 500;
export const imageRequestSchema = z.strictObject({
  prompt: z.string(),
});

// Zwykły czat: przeglądarka przysyła historię rozmowy, więc nie może w niej podawać
// ról ani części, które dawałyby jej władzę nad modelem.
// - rola "system" (własna instrukcja systemowa) jest zabroniona,
// - wiadomość użytkownika może zawierać tekst oraz jedno zdjęcie (jpg/png/webp, do 4 MB,
//   jako data URL, z kontrolą zawartości pliku); inne części (fałszywe wyniki narzędzi, inne pliki) nie,
// - w całym żądaniu może być najwyżej jedno zdjęcie (przeglądarka usuwa starsze przed wysłaniem),
// - odpowiedzi asystenta nie mogą zawierać plików.
// Uwaga: wcześniejsze odpowiedzi asystenta w historii pochodzą z przeglądarki i serwer
// nie jest w stanie ich uwierzytelnić (brak stanu rozmowy po stronie serwera).
// Limity historii odsyłanej przez przeglądarkę: liczba wiadomości i łączna długość tekstu (bez zdjęć). Bez nich jedno
// wywołanie mogłoby wysłać do płatnego modelu bardzo dużo tekstu (limit tokenów liczy się dopiero po wywołaniu).
export const MAX_HISTORY_MESSAGES = 100;
export const MAX_HISTORY_CHARS = 200_000;

export function findForbiddenChatContent(messages: unknown): string | null {
  if (!Array.isArray(messages)) return "messages musi być tablicą";
  if (messages.length > MAX_HISTORY_MESSAGES) return `historia rozmowy jest za długa (najwyżej ${MAX_HISTORY_MESSAGES} wiadomości)`;
  let files = 0;
  let chars = 0;
  for (const m of messages) {
    if (typeof m !== "object" || m === null) return "wiadomość nie jest obiektem";
    const { role, parts } = m as { role?: unknown; parts?: unknown };
    if (role !== "user" && role !== "assistant") return `niedozwolona rola: ${String(role).slice(0, 20)}`;
    if (!Array.isArray(parts)) return "wiadomość nie ma listy części";
    for (const p of parts) {
      const part = (p ?? {}) as { type?: unknown; url?: unknown; mediaType?: unknown; filename?: unknown; text?: unknown };
      if (part.type === "text" && typeof part.text === "string") {
        chars += part.text.length;
        if (chars > MAX_HISTORY_CHARS) return `historia rozmowy jest za długa (najwyżej ${MAX_HISTORY_CHARS} znaków tekstu)`;
      }
      if (part.type === "file") {
        if (role !== "user") return "odpowiedź asystenta nie może zawierać plików";
        if (part.filename !== undefined && (typeof part.filename !== "string" || part.filename.length > 200)) {
          return "niepoprawna nazwa pliku";
        }
        const problem = inspectImageDataUrl(part.url, part.mediaType);
        if (problem) return problem;
        files += 1;
        if (files > 1) return "w jednym żądaniu można przesłać najwyżej jedno zdjęcie";
      } else if (role === "user" && part.type !== "text") {
        return `niedozwolona część wiadomości użytkownika: ${String(part.type).slice(0, 30)}`;
      }
    }
  }
  return null;
}
