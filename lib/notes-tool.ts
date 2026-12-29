import type { SupabaseClient } from "@supabase/supabase-js";
import { tool } from "ai";
import { z } from "zod";
import { BLOCKED_OUTPUT_MESSAGE, checkOutputSafety } from "@/lib/security-rules";
import { logSecurityEvent } from "@/lib/security-store";
import { createServerSupabaseClient, isPublicSupabaseConfigured } from "@/lib/supabase/server";

export interface ToolUserContext {
  userId: string;
  userEmail: string | null;
}

// Narzędzie „notatki”: prywatne notatki zalogowanego użytkownika w tabeli public.notes (RLS).
// Nigdy nie używa pamięci serwera ani klucza secret — o właścicielu decyduje zweryfikowana sesja.
export type NoteItem = {
  id: number;
  tresc: string;
  utworzono: string;
};

interface NoteRow {
  id: number | string;
  created_at: string;
  content: string | null;
}

const MAX_NOTES = 100;
const MAX_NOTE_LENGTH = 500;
const STORAGE_NOTE = "Notatki są zapisane prywatnie na Twoim koncie w bazie danych (RLS).";

function formatWarsaw(date: Date): string {
  return (
    date.toLocaleString("pl-PL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Warsaw",
    }) + " (czas polski)"
  );
}

function mapNoteRow(row: NoteRow): NoteItem {
  const parsedDate = new Date(row.created_at);
  return {
    id: Number(row.id),
    tresc: row.content ?? "",
    utworzono: Number.isNaN(parsedDate.getTime()) ? row.created_at : formatWarsaw(parsedDate),
  };
}

export type NotesResult =
  | {
      ok: true;
      akcja: "zapisz" | "pokaz" | "usun";
      komunikat: string;
      liczbaNotatek: number;
      notatki: NoteItem[];
      uwaga: string;
      pobrano: string;
    }
  | { ok: false; blad: string };

async function fetchOwnNotes(supabase: SupabaseClient): Promise<NoteItem[]> {
  const { data, error } = await supabase
    .from("notes")
    .select("id, created_at, content")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(MAX_NOTES);

  if (error) {
    throw new Error(`Nie udało się odczytać notatek: ${error.message}`);
  }

  return ((data ?? []) as NoteRow[]).map(mapNoteRow);
}

export async function manageNotes(
  params: {
    akcja: "zapisz" | "pokaz" | "usun";
    tresc?: string;
    id?: number;
  },
  client?: SupabaseClient,
  userCtx?: ToolUserContext,
): Promise<NotesResult> {
  if (!client && !isPublicSupabaseConfigured()) {
    return {
      ok: false,
      blad: "Brak konfiguracji Supabase (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).",
    };
  }

  const pobrano = formatWarsaw(new Date());

  try {
    const supabase = client ?? (await createServerSupabaseClient());

    if (params.akcja === "zapisz") {
      const tresc = params.tresc?.trim() ?? "";
      if (!tresc) {
        return { ok: false, blad: "Podaj treść notatki, którą mam zapisać." };
      }
      if (tresc.length > MAX_NOTE_LENGTH) {
        return {
          ok: false,
          blad: `Notatka jest za długa (maksymalnie ${MAX_NOTE_LENGTH} znaków).`,
        };
      }

      const safety = checkOutputSafety(tresc);
      if (!safety.safe) {
        await logSecurityEvent({
          userId: userCtx?.userId ?? null,
          userEmail: userCtx?.userEmail ?? null,
          kind: "zatrzymana odpowiedź",
          reason: `Próba zapisu zablokowanej treści w notatkach: ${safety.reason}`,
        });
        return { ok: false, blad: BLOCKED_OUTPUT_MESSAGE };
      }

      // user_id ustawia sama baza (default auth.uid()), a polityka RLS pilnuje własności.
      const { data: inserted, error: insertError } = await supabase
        .from("notes")
        .insert({ content: tresc })
        .select("id, created_at, content")
        .single<NoteRow>();

      if (insertError || !inserted) {
        return {
          ok: false,
          blad: `Nie udało się zapisać notatki w bazie: ${insertError?.message ?? "brak odpowiedzi"}.`,
        };
      }

      const items = await fetchOwnNotes(supabase);
      return {
        ok: true,
        akcja: "zapisz",
        komunikat: `Zapisano notatkę #${inserted.id}.`,
        liczbaNotatek: items.length,
        notatki: items,
        uwaga: STORAGE_NOTE,
        pobrano,
      };
    }

    if (params.akcja === "usun") {
      if (params.id === undefined || !Number.isInteger(params.id) || params.id <= 0) {
        return { ok: false, blad: "Podaj poprawny numer (id) notatki do usunięcia." };
      }

      // RLS gwarantuje, że nie da się usunąć notatki należącej do innego konta.
      const { data: deleted, error: deleteError } = await supabase
        .from("notes")
        .delete()
        .eq("id", params.id)
        .select("id");

      if (deleteError) {
        return {
          ok: false,
          blad: `Nie udało się usunąć notatki: ${deleteError.message}.`,
        };
      }

      if (!Array.isArray(deleted) || deleted.length === 0) {
        return {
          ok: false,
          blad: `Nie znaleziono Twojej notatki o numerze #${params.id}.`,
        };
      }

      const items = await fetchOwnNotes(supabase);
      return {
        ok: true,
        akcja: "usun",
        komunikat: `Usunięto notatkę #${params.id}.`,
        liczbaNotatek: items.length,
        notatki: items,
        uwaga: STORAGE_NOTE,
        pobrano,
      };
    }

    const items = await fetchOwnNotes(supabase);
    return {
      ok: true,
      akcja: "pokaz",
      komunikat:
        items.length === 0
          ? "Twoja lista notatek jest pusta."
          : `Twoje zapisane notatki (${items.length}):`,
      liczbaNotatek: items.length,
      notatki: items,
      uwaga: STORAGE_NOTE,
      pobrano,
    };
  } catch (error) {
    console.error("Błąd narzędzia notatek:", error instanceof Error ? error.message : "nieznany błąd");
    return {
      ok: false,
      blad:
        error instanceof Error
          ? error.message
          : "Nie udało się połączyć z tabelą notatek w Supabase.",
    };
  }
}

export function createNotatkiTool(client?: SupabaseClient, userCtx?: ToolUserContext) {
  return tool({
    description:
      "Zapisuje prywatną notatkę, pokazuje wszystkie prywatne notatki zalogowanego użytkownika albo usuwa jego notatkę w bazie danych (tabela notes, chroniona RLS). " +
      "Użyj, gdy użytkownik prosi o zapisanie, przypomnienie, wyświetlenie lub usunięcie notatki.",
    inputSchema: z.object({
      akcja: z.enum(["zapisz", "pokaz", "usun"]).describe("Operacja na notatkach."),
      tresc: z
        .string()
        .max(MAX_NOTE_LENGTH)
        .optional()
        .describe("Treść notatki (wymagana przy akcja='zapisz')."),
      id: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Numer notatki (wymagany przy akcja='usun')."),
    }),
    execute: async (params) => manageNotes(params, client, userCtx),
  });
}

export const notatkiTool = createNotatkiTool();
