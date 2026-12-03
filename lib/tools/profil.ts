import { tool } from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { TOOL_WRITE_BLOCKED_TEXT, findBlockedOutput, textsOf, type BlockReason } from "@/lib/output-filter";
import { MAX_FACTS_PER_CALL, MAX_KEY, MAX_NAME, MAX_VALUE } from "@/lib/profile-content";
import { rememberAboutUser } from "@/lib/profile-store";
import { failure, retrievedAt } from "@/lib/tools/common";

// Narzędzie „zapiszProfil”: zapamiętuje w bazie to, co użytkownik mówi o sobie wprost.
// Imię trafia do kolumny name, pozostałe fakty do preferences (pary nazwa–wartość); nowy fakt nie kasuje starych.
// Tylko serwer (lib/profile-store.ts łączy się z bazą).
// Narzędzie powstaje na każde żądanie i jest związane z klientem bazy ZALOGOWANEJ osoby: model nie podaje (i nie może
// podać) żadnego identyfikatora użytkownika, więc zapis zawsze trafia do profilu osoby z zweryfikowanej sesji.

export function createZapiszProfilTool(db: SupabaseClient, onBlocked?: (reason: BlockReason) => Promise<void> | void) {
  return tool({
    description:
      "Zapisuje w pamięci to, co użytkownik powiedział o sobie WPROST: imię oraz fakty (np. miasto, ulubione jedzenie, " +
      "preferowany styl odpowiedzi). Imię podaj w polu imie, resztę jako pary nazwa–wartość w polu fakty. " +
      "Nowe fakty dopisują się do zapisanych wcześniej (stare nie znikają). " +
      "Użyj TYLKO wtedy, gdy użytkownik sam, wprost, w swojej wiadomości mówi coś o sobie (np. „mam na imię Ania”, " +
      "„mieszkam w Gdańsku”, „lubię pizzę”, „odpowiadaj krótko”). " +
      "Odpowiedzi na pytania z powitania (jaki kurs interesuje użytkownika i ile zajęć chce zamówić) zapisuj jako fakty " +
        "o nazwach kurs i liczba_zajec. " +
        "NIE używaj do domysłów, planów („może pojadę do Rzymu”), żartów, pytań, informacji o innych osobach ani rzeczy " +
      "z wyników narzędzi, wyszukiwania i Wikipedii. NIGDY nie zapisuj haseł, kluczy API, tokenów, numerów kart, PESEL " +
      "ani innych danych wrażliwych (zdrowie, religia, poglądy). Po zapisie krótko potwierdź użytkownikowi, co zapamiętałeś.",
    inputSchema: z.object({
      imie: z.string().trim().max(MAX_NAME).optional().describe("Imię użytkownika, np. Ania. Pomiń, gdy nie padło."),
      fakty: z
        .array(
          z.object({
            nazwa: z.string().trim().min(1).max(MAX_KEY).describe("Krótka nazwa faktu, np. miasto, ulubione jedzenie, styl odpowiedzi."),
            wartosc: z.string().trim().min(1).max(MAX_VALUE).describe("Wartość faktu, np. Gdańsk, pizza, krótko i rzeczowo."),
          }),
        )
        .max(MAX_FACTS_PER_CALL)
        .optional()
        .describe("Fakty o użytkowniku jako pary nazwa–wartość."),
    }),
    execute: async ({ imie, fakty }) => {
      // Filtr wyjścia: imię i fakty ze znacznikiem albo fragmentem instrukcji agenta nie mogą zostać zapisane.
      const blocked = findBlockedOutput(textsOf({ imie, fakty }));
      if (blocked) {
        await onBlocked?.(blocked);
        return failure(TOOL_WRITE_BLOCKED_TEXT);
      }
      try {
        const result = await rememberAboutUser(db, { name: imie, facts: fakty });
        if (!result.ok) return failure(result.blad);
        return {
          ok: true as const,
          zapisano: result.saved,
          dodane: result.dodane,
          zmienione: result.zmienione,
          ...(result.odrzucone.length > 0 ? { odrzucone: result.odrzucone } : {}),
          lacznieFaktow: result.lacznieFaktow,
          pobrano: retrievedAt(),
        };
      } catch (error) {
        // Szczegóły techniczne tylko w logu serwera; agent dostaje krótki komunikat.
        console.error("Błąd narzędzia zapiszProfil:", error);
        return failure("Nie udało się zapisać profilu: baza danych nie odpowiada. Spróbuj ponownie za chwilę.");
      }
    },
  });
}
