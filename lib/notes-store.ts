import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { TOOL_WRITE_BLOCKED_TEXT, findBlockedOutput, type BlockReason } from "@/lib/output-filter";
import { failure, retrievedAt } from "@/lib/tools/common";

// Notatki agenta w tabeli notes (id, created_at, user_id, content). Tylko serwer.
// Każda funkcja dostaje klienta ZALOGOWANEJ osoby (klucz publishable + jej sesja, patrz getAuthContext), nigdy klucza secret.
// Kolumnę user_id wypełnia baza (domyślnie auth.uid()), a RLS („tylko własne wiersze”) pokazuje i zmienia wyłącznie
// notatki tej osoby. O tym, czyje to notatki, decyduje więc sesja sprawdzona na serwerze, a nie model: model nie podaje
// (i nie może podać) żadnego identyfikatora. Nic nie jest trzymane w pamięci serwera.

export const NOTES_LIMIT = 50;
export const NOTE_MAX_LENGTH = 500;

const DB_ERROR = "Nie udało się połączyć z bazą notatek. Spróbuj ponownie za chwilę.";
const PRIVATE_NOTE = "Notatki są zapisane w bazie i widzisz tylko swoje.";

export async function saveNote(db: SupabaseClient, content: string, onBlocked?: (reason: BlockReason) => Promise<void> | void) {
  const text = content.replace(/\s+/g, " ").trim();
  if (text.length === 0) return failure("Treść notatki jest pusta.");
  if (text.length > NOTE_MAX_LENGTH) {
    return failure(`Notatka jest za długa (maksymalnie ${NOTE_MAX_LENGTH} znaków).`);
  }

  // Filtr wyjścia: tekst ze znacznikiem albo fragmentem instrukcji agenta nie może zostać zapisany (lib/output-filter.ts).
  const blocked = findBlockedOutput(text);
  if (blocked) {
    await onBlocked?.(blocked);
    return failure(TOOL_WRITE_BLOCKED_TEXT);
  }

  // RLS: liczą się tylko notatki tej osoby.
  const counted = await db.from("notes").select("id", { count: "exact", head: true });
  if (counted.error) {
    console.error("Błąd narzędzia notatki (liczenie):", counted.error.code, counted.error.message);
    return failure(DB_ERROR);
  }
  const before = counted.count ?? 0;
  if (before >= NOTES_LIMIT) {
    return failure(`Osiągnięto limit ${NOTES_LIMIT} notatek. Na razie nie da się ich usuwać.`);
  }

  // user_id wpisuje baza (auth.uid()); kod go nie wysyła.
  const inserted = await db.from("notes").insert({ content: text }).select("created_at").single();
  if (inserted.error) {
    console.error("Błąd narzędzia notatki (zapis):", inserted.error.code, inserted.error.message);
    return failure(DB_ERROR);
  }
  const savedAt = typeof inserted.data?.created_at === "string" ? new Date(inserted.data.created_at) : new Date();
  return {
    ok: true as const,
    akcja: "zapisz" as const,
    zapisano: { numer: before + 1, tresc: text, zapisano: retrievedAt(Number.isNaN(savedAt.getTime()) ? new Date() : savedAt) },
    liczbaNotatek: before + 1,
    uwaga: PRIVATE_NOTE,
    pobrano: retrievedAt(),
  };
}

export async function listNotes(db: SupabaseClient) {
  // RLS: tylko notatki tej osoby, od najstarszej. Numer to kolejny numer na jej liście.
  const rows = await db
    .from("notes")
    .select("created_at, content")
    .order("created_at", { ascending: true })
    .limit(NOTES_LIMIT);
  if (rows.error) {
    console.error("Błąd narzędzia notatki (odczyt):", rows.error.code, rows.error.message);
    return failure(DB_ERROR);
  }
  const notes = (rows.data ?? [])
    .filter((row) => typeof row.content === "string")
    .map((row, index) => {
      const when = typeof row.created_at === "string" ? new Date(row.created_at) : new Date(NaN);
      return {
        numer: index + 1,
        tresc: row.content as string,
        zapisano: Number.isNaN(when.getTime()) ? "brak daty" : retrievedAt(when),
      };
    });
  return {
    ok: true as const,
    akcja: "pokaz" as const,
    liczbaNotatek: notes.length,
    notatki: notes,
    uwaga: PRIVATE_NOTE,
    pobrano: retrievedAt(),
  };
}
