import type { ChatMessage } from "@/lib/chat-types";
import { IMAGE_TOOL_NAME } from "@/lib/image-tool-name";

const IMAGE_TOOL_PART = `tool-${IMAGE_TOOL_NAME}`;

// Przed wysłaniem do serwera:
// 1) zostawiamy tylko NAJNOWSZE zdjęcie użytkownika w historii; starsze zdjęcia i obrazy
//    zamieniamy na krótką adnotację tekstową,
// 2) z wyniku narzędzia generującego obraz usuwamy sam plik (model i tak dostaje tylko tekst
//    „obraz wygenerowany”, więc przesyłanie obrazu z powrotem tylko zapchałoby żądanie).
// Dzięki temu żądanie nie rośnie z każdą wiadomością (i mieści się w limicie żądania na hostingu).
export function stripOldFiles(messages: ChatMessage[]): ChatMessage[] {
  let keepIndex = -1;
  messages.forEach((m, i) => {
    if (m.role === "user" && m.parts.some((p) => p.type === "file")) keepIndex = i;
  });

  return messages.map((m, i) => {
    const needsChange = m.parts.some((p) => p.type === "file" || p.type === IMAGE_TOOL_PART);
    if (!needsChange) return m;
    return {
      ...m,
      parts: m.parts.map((p) => {
        if (p.type === IMAGE_TOOL_PART) return stripToolImage(p);
        if (p.type !== "file") return p;
        if (i === keepIndex) return p;
        const note = m.role === "user" ? "[wcześniej dodane zdjęcie]" : "[wygenerowany obraz]";
        return { type: "text" as const, text: note };
      }),
    };
  });
}

// Zastępuje plik w wyniku narzędzia znacznikiem; reszta części (stan, wejście) zostaje bez zmian.
function stripToolImage<P extends { type: string }>(part: P): P {
  const output = (part as { output?: unknown }).output;
  if (typeof output !== "object" || output === null || !("base64" in output)) return part;
  return { ...part, output: { ok: true, stripped: true } } as P;
}
