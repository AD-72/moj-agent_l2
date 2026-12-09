import { tool } from "ai";
import { z } from "zod";

// Narzędzie „notatki”: tymczasowe notatki w pamięci serwera (znikną po jego restarcie).
export type NoteItem = {
  id: number;
  tresc: string;
  utworzono: string;
};

type NotesStore = {
  items: NoteItem[];
  nextId: number;
};

const MAX_NOTES = 100;
const MAX_NOTE_LENGTH = 500;
const MEMORY_NOTE = "Notatki są zapisane w pamięci serwera — znikną po jego restarcie.";

const globalForNotes = globalThis as typeof globalThis & {
  __pracowniaNotesStore?: NotesStore;
};

function getStore(): NotesStore {
  if (!globalForNotes.__pracowniaNotesStore) {
    globalForNotes.__pracowniaNotesStore = { items: [], nextId: 1 };
  }
  return globalForNotes.__pracowniaNotesStore;
}

function formatRetrieved(date: Date): string {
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

export function manageNotes(params: {
  akcja: "zapisz" | "pokaz" | "usun";
  tresc?: string;
  id?: number;
}): NotesResult {
  const store = getStore();
  const pobrano = formatRetrieved(new Date());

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
    if (store.items.length >= MAX_NOTES) {
      store.items.shift();
    }

    const item: NoteItem = {
      id: store.nextId++,
      tresc,
      utworzono: pobrano,
    };
    store.items.push(item);

    return {
      ok: true,
      akcja: "zapisz",
      komunikat: `Zapisano notatkę #${item.id}.`,
      liczbaNotatek: store.items.length,
      notatki: [...store.items],
      uwaga: MEMORY_NOTE,
      pobrano,
    };
  }

  if (params.akcja === "usun") {
    if (params.id === undefined || !Number.isInteger(params.id)) {
      return { ok: false, blad: "Podaj numer (id) notatki do usunięcia." };
    }
    const index = store.items.findIndex((n) => n.id === params.id);
    if (index === -1) {
      return { ok: false, blad: `Nie znaleziono notatki o numerze #${params.id}.` };
    }
    store.items.splice(index, 1);
    return {
      ok: true,
      akcja: "usun",
      komunikat: `Usunięto notatkę #${params.id}.`,
      liczbaNotatek: store.items.length,
      notatki: [...store.items],
      uwaga: MEMORY_NOTE,
      pobrano,
    };
  }

  return {
    ok: true,
    akcja: "pokaz",
    komunikat:
      store.items.length === 0
        ? "Lista notatek jest pusta."
        : `Zapisane notatki (${store.items.length}):`,
    liczbaNotatek: store.items.length,
    notatki: [...store.items],
    uwaga: MEMORY_NOTE,
    pobrano,
  };
}

export const notatkiTool = tool({
  description:
    "Zapisuje notatkę, pokazuje wszystkie zapisane notatki albo usuwa notatkę w pamięci serwera. " +
    "Użyj, gdy użytkownik prosi o zapisanie, przypomnienie, wyświetlenie lub usunięcie notatki.",
  inputSchema: z.object({
    akcja: z.enum(["zapisz", "pokaz", "usun"]).describe("Operacja na notatkach."),
    tresc: z.string().max(MAX_NOTE_LENGTH).optional().describe("Treść notatki (wymagana przy akcja='zapisz')."),
    id: z.number().int().positive().optional().describe("Numer notatki (wymagany przy akcja='usun')."),
  }),
  execute: async (params) => manageNotes(params),
});
