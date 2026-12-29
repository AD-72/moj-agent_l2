import type { SupabaseClient } from "@supabase/supabase-js";
import { tool } from "ai";
import { z } from "zod";
import { mergeProfile } from "@/lib/profile";
import { BLOCKED_OUTPUT_MESSAGE, checkOutputSafety } from "@/lib/security-rules";
import { logSecurityEvent } from "@/lib/security-store";
import { isPublicSupabaseConfigured } from "@/lib/supabase/server";

interface ProfileToolUserContext {
  userId: string;
  userEmail: string | null;
}

// Narzędzie zapisujące wyłącznie jawne, podane wprost informacje o użytkowniku w tabeli user_profiles (RLS).
export function createZapiszProfilTool(client?: SupabaseClient, userCtx?: ProfileToolUserContext) {
  return tool({
    description:
      "Zapisuje imię oraz fakty/preferencje o użytkowniku w trwałym profilu w bazie danych (user_profiles). " +
      "Użyj TYLKO wtedy, gdy użytkownik mówi coś o sobie wprost (np. podaje imię, miasto, ulubione jedzenie, preferowany styl odpowiedzi " +
      "albo preferencje Pracowni z Oknem na Świat: preferowany typ zajęć, długość 60/90 min, województwo). " +
      "NIGDY nie wywołuj dla domysłów, żartów ani planów na przyszłość (np. „może kiedyś przeprowadzę się do Gdańska”). " +
      "NIGDY nie zapisuj haseł, kluczy API, tokenów, numeru PESEL ani danych wrażliwych. " +
      "Nowe fakty dopisują się obok starych, nie kasując poprzednich.",
    inputSchema: z.object({
      imie: z
        .string()
        .trim()
        .min(1)
        .max(80)
        .optional()
        .describe("Imię użytkownika podane wprost."),
      preferowanyTypZajec: z
        .enum(["korepetycje", "egzaminacyjne", "konkursy_i_olimpiady"])
        .optional()
        .describe("Preferowany rodzaj zajęć w Pracowni z Oknem na Świat."),
      preferowanyCzasMin: z
        .enum(["60", "90"])
        .optional()
        .describe("Preferowana długość zajęć w minutach (60 lub 90)."),
      wojewodztwo: z
        .string()
        .trim()
        .min(2)
        .max(60)
        .optional()
        .describe("Województwo w Polsce (np. mazowieckie) podane wprost."),
      fakty: z
        .array(
          z.object({
            klucz: z
              .string()
              .trim()
              .min(1)
              .max(60)
              .describe("Nazwa faktu, np. miasto, ulubione_jedzenie, styl_odpowiedzi."),
            wartosc: z
              .string()
              .trim()
              .min(1)
              .max(200)
              .describe("Wartość podana wprost przez użytkownika."),
          }),
        )
        .max(10)
        .optional()
        .describe("Pozostałe fakty o użytkowniku podane wprost."),
    }),
    execute: async ({ imie, preferowanyTypZajec, preferowanyCzasMin, wojewodztwo, fakty }) => {
      if (!client && !isPublicSupabaseConfigured()) {
        return {
          ok: false as const,
          blad: "Brak konfiguracji Supabase: uzupełnij NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w .env.local.",
        };
      }

      const prefs: Record<string, string> = {};
      if (preferowanyTypZajec) prefs.preferowany_typ_zajec = preferowanyTypZajec;
      if (preferowanyCzasMin) prefs.preferowany_czas_min = preferowanyCzasMin;
      if (wojewodztwo) prefs.wojewodztwo = wojewodztwo.toLowerCase();
      for (const item of fakty ?? []) {
        prefs[item.klucz] = item.wartosc;
      }

      if (!imie && Object.keys(prefs).length === 0) {
        return {
          ok: false as const,
          blad: "Nie przekazano żadnych jawnych informacji do zapisania.",
        };
      }

      const combinedProfileText = [imie ?? "", ...Object.keys(prefs), ...Object.values(prefs)].join(" ");
      const safety = checkOutputSafety(combinedProfileText);
      if (!safety.safe) {
        await logSecurityEvent({
          userId: userCtx?.userId ?? null,
          userEmail: userCtx?.userEmail ?? null,
          kind: "zatrzymana odpowiedź",
          reason: `Próba zapisu zablokowanej treści w profilu: ${safety.reason}`,
        });
        return {
          ok: false as const,
          blad: BLOCKED_OUTPUT_MESSAGE,
        };
      }

      try {
        const { profile, savedFields, blockedKeys } = await mergeProfile(
          {
            name: imie,
            preferences: prefs,
          },
          client,
        );

        return {
          ok: true as const,
          zapisano: savedFields,
          pominietoWrazliwe: blockedKeys,
          profil: profile,
        };
      } catch (error) {
        return {
          ok: false as const,
          blad:
            error instanceof Error ? error.message : "Nie udało się zapisać profilu w bazie.",
        };
      }
    },
  });
}

export const zapiszProfilTool = createZapiszProfilTool();
