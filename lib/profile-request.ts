import { z } from "zod";

// Żądanie zmiany profilu ze strony /profile. Schemat jest ścisły (żadnych dodatkowych pól).
// imie: tekst = nowe imię, null = usuń imię. fakty: klucz -> nowa wartość, null = usuń pozycję.
const factValue = z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.unknown()), z.record(z.string(), z.unknown())]);

export const profilePatchSchema = z
  .strictObject({
    imie: z.string().max(200).nullable().optional(),
    fakty: z.record(z.string().regex(/^[\p{L}\p{N}_]{1,40}$/u, "Nazwa faktu: litery, cyfry i _ (do 40 znaków)."), factValue).optional(),
  })
  .refine((body) => body.imie !== undefined || (body.fakty !== undefined && Object.keys(body.fakty).length > 0), "Brak zmian.");
