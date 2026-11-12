import { tool } from "ai";
import { z } from "zod";
import { failure, retrievedAt } from "@/lib/tools/common";

// Narzędzie „notatki”: zapisz notatkę i pokaż zapisane notatki.
// Notatki są w PAMIĘCI SERWERA (zwykła tablica w module): znikną po restarcie serwera,
// a przy hostingu bezserwerowym (np. Vercel) mogą być osobne dla różnych instancji.
// Bazę danych dodamy na następnej lekcji. Notatki są wspólne dla wszystkich zalogowanych osób.

export const NOTES_LIMIT = 50;
export const NOTE_MAX_LENGTH = 500;

type Note = { numer: number; tresc: string; zapisano: string };

const notes: Note[] = [];
let nextNumber = 1;

// Tylko do testów.
export function resetNotes(): void {
  notes.length = 0;
  nextNumber = 1;
}

const MEMORY_NOTE = "Notatki są w pamięci serwera i znikną po jego restarcie.";

export function saveNote(content: string) {
  const text = content.replace(/\s+/g, " ").trim();
  if (text.length === 0) return failure("Treść notatki jest pusta.");
  if (text.length > NOTE_MAX_LENGTH) {
    return failure(`Notatka jest za długa (maksymalnie ${NOTE_MAX_LENGTH} znaków).`);
  }
  if (notes.length >= NOTES_LIMIT) {
    return failure(`Osiągnięto limit ${NOTES_LIMIT} notatek. Na razie nie da się ich usuwać; zrestartuj serwer albo poczekaj na bazę danych.`);
  }
  const note: Note = { numer: nextNumber++, tresc: text, zapisano: retrievedAt() };
  notes.push(note);
  return { ok: true as const, akcja: "zapisz" as const, zapisano: note, liczbaNotatek: notes.length, uwaga: MEMORY_NOTE, pobrano: retrievedAt() };
}

export function listNotes() {
  return {
    ok: true as const,
    akcja: "pokaz" as const,
    liczbaNotatek: notes.length,
    notatki: notes.map((n) => ({ ...n })),
    uwaga: MEMORY_NOTE,
    pobrano: retrievedAt(),
  };
}

export const notatkiTool = tool({
  description:
    "Notatnik użytkownika. Akcja „zapisz” zapisuje nową notatkę (podaj tresc), a akcja „pokaz” zwraca wszystkie zapisane notatki. " +
    "Użyj, gdy użytkownik prosi o zapamiętanie, zanotowanie czegoś („zapisz, że…”) albo o pokazanie swoich notatek. " +
    "Notatki są w pamięci serwera i znikną po jego restarcie, więc nie obiecuj trwałego przechowywania. " +
    "Gdy wynik ma pole blad, przekaż je użytkownikowi.",
  inputSchema: z.object({
    akcja: z.enum(["zapisz", "pokaz"]).describe("zapisz: dodaj notatkę. pokaz: wyświetl zapisane notatki."),
    tresc: z
      .string()
      .trim()
      .min(1)
      .max(NOTE_MAX_LENGTH)
      .optional()
      .describe("Treść notatki (tylko dla akcji zapisz, do 500 znaków)."),
  }),
  execute: async ({ akcja, tresc }) => {
    if (akcja === "pokaz") return listNotes();
    if (tresc === undefined) return failure("Do zapisania notatki podaj jej treść (pole tresc).");
    return saveNote(tresc);
  },
});
