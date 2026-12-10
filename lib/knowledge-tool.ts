import { tool } from "ai";
import { z } from "zod";
import { searchKnowledgeBase } from "@/lib/knowledge";
import type { KnowledgeSearchOutput } from "@/lib/knowledge-chunking";
import { isEmbeddingModelConfigured } from "@/lib/model";
import { isSupabaseConfigured } from "@/lib/supabase";

// Narzędzie wyszukujące po znaczeniu w dokumentach dodanych na stronie /upload (Supabase pgvector).
export const searchKnowledgeTool = tool({
  description:
    "Przeszukuje firmową bazę wiedzy (dokumenty wgrane przez /upload: cenniki, FAQ, regulaminy, pakiety, zasady). " +
    "Używaj przy KAŻDYM pytaniu o firmę (np. Kwantowy Borsuk, Pracownia z Oknem na Świat), ofertę, ceny, pakiety, czas wdrożenia, kontakt lub regulamin.",
  inputSchema: z.object({
    pytanie: z
      .string()
      .trim()
      .min(2)
      .max(500)
      .describe("Pytanie lub fraza do wyszukania w bazie wiedzy firmy."),
  }),
  execute: async ({ pytanie }): Promise<KnowledgeSearchOutput> => {
    if (!isSupabaseConfigured() || !isEmbeddingModelConfigured()) {
      return {
        ok: false,
        blad: "Baza wiedzy lub model embeddingów nie są skonfigurowane (sprawdź SUPABASE_URL, SUPABASE_SECRET_KEY i OPENROUTER_EMBEDDING_MODEL).",
      };
    }

    try {
      const { matches, filteredOutCount, threshold } = await searchKnowledgeBase(pytanie, 5);
      if (matches.length === 0) {
        return {
          ok: true,
          znaleziono: false,
          progPodobienstwa: threshold,
          odfiltrowaneLiczba: filteredOutCount,
          fragmenty: [],
          komunikat:
            "Brak fragmentów w bazie wiedzy spełniających minimalny próg podobieństwa dla tego pytania.",
        };
      }

      return {
        ok: true,
        znaleziono: true,
        progPodobienstwa: threshold,
        odfiltrowaneLiczba: filteredOutCount,
        fragmenty: matches,
      };
    } catch (error) {
      return {
        ok: false,
        blad:
          error instanceof Error ? error.message : "Nie udało się przeszukać bazy wiedzy w Supabase.",
      };
    }
  },
});
