import { tool } from "ai";
import { z } from "zod";
import { classifyImageError } from "@/lib/image-errors";
import { generateIcon } from "@/lib/image-generation";
import { MAX_IMAGE_PROMPT_LENGTH } from "@/lib/request-guard";
import type { ModelSource } from "@/lib/model-source";
import type { AllowedImageType } from "@/lib/image-validation";

import { IMAGE_TOOL_NAME } from "@/lib/image-tool-name";

export { IMAGE_TOOL_NAME };

// Wynik narzędzia trafia do PRZEGLĄDARKI (z obrazem). Do MODELU wraca tylko krótki tekst.
export type ImageToolOutput =
  | { ok: true; mediaType: AllowedImageType; base64: string; modelId: string; modelSource: ModelSource }
  | { ok: false; error: string };

// To jedyna informacja o wyniku, jaką dostaje model: nigdy sam plik ani dane base64.
// Wynik z historii pochodzi z przeglądarki (może być podrobiony lub okrojony), dlatego treść
// dla modelu jest stała i nie zawiera tekstu z wyniku.
export function imageToolModelText(output: unknown): string {
  const ok = typeof output === "object" && output !== null && (output as { ok?: unknown }).ok === true;
  return ok ? "obraz wygenerowany" : "nie udało się wygenerować obrazu (powód widzi użytkownik w rozmowie)";
}

// beforeCall: sprawdzenie limitu wywołań (lib/usage-limit.ts) przed każdym obrazem; zwraca komunikat po polsku, gdy limit jest wyczerpany.
export function createGenerujObrazTool(apiKey: string, beforeCall?: () => Promise<string | null>) {
  return tool({
    description:
      "Generuje prostą ikonkę (jedna linia, kolory Pracowni z Oknem na Świat, pogodny nastrój) na podstawie krótkiego opisu tematu. " +
      "Użyj, gdy użytkownik prosi o narysowanie, wygenerowanie lub stworzenie obrazu, ikonki albo grafiki. " +
      "W polu description podaj sam temat obrazu po polsku (styl dobiera narzędzie). " +
      "Gotowy obraz pojawia się użytkownikowi w rozmowie sam: nie opisuj go szczegółowo i nie wklejaj linków.",
    inputSchema: z.object({
      description: z.string().max(MAX_IMAGE_PROMPT_LENGTH).describe("Temat obrazu, np. uśmiechnięty uczeń przy tablicy."),
    }),
    execute: async ({ description }, { abortSignal }): Promise<ImageToolOutput> => {
      const subject = description.trim();
      if (subject.length === 0) return { ok: false, error: "Opis obrazu jest pusty." };
      const blocked = await beforeCall?.();
      if (blocked) return { ok: false, error: blocked };
      try {
        const image = await generateIcon(apiKey, subject, abortSignal);
        return { ok: true, ...image };
      } catch (error) {
        console.error("Błąd narzędzia generujObraz:", error);
        // Błąd nie przerywa rozmowy: użytkownik zobaczy komunikat, a model dostanie krótką informację.
        return { ok: false, error: classifyImageError(error).message };
      }
    },
    // Do modelu wraca tylko krótki tekst, a nie cały plik.
    toModelOutput: ({ output }) => ({ type: "text", value: imageToolModelText(output) }),
  });
}
