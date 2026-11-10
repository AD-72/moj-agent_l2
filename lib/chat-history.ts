import type { ChatMessage } from "@/lib/chat-types";

// Przed wysłaniem do serwera zostawiamy tylko NAJNOWSZE zdjęcie użytkownika w historii.
// Starsze zdjęcia i wygenerowane obrazy zamieniamy na krótką adnotację tekstową: dzięki temu
// żądanie nie rośnie z każdą wiadomością (i mieści się w limicie żądania na hostingu), a model
// nadal wie, że coś takiego było w rozmowie.
export function stripOldFiles(messages: ChatMessage[]): ChatMessage[] {
  let keepIndex = -1;
  messages.forEach((m, i) => {
    if (m.role === "user" && m.parts.some((p) => p.type === "file")) keepIndex = i;
  });

  return messages.map((m, i) => {
    if (!m.parts.some((p) => p.type === "file")) return m;
    return {
      ...m,
      parts: m.parts.map((p) => {
        if (p.type !== "file") return p;
        if (i === keepIndex) return p;
        const note = m.role === "user" ? "[wcześniej dodane zdjęcie]" : "[wygenerowany obraz]";
        return { type: "text" as const, text: note };
      }),
    };
  });
}
