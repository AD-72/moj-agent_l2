import { z } from "zod";
import type { MissionField } from "./mission-types";

// Schemat danych wejściowych misji zbudowany z jej pól (bez importów serwerowych, żeby dało się testować osobno).
// Strict: żadnych dodatkowych pól. Każde pole to tekst: po przycięciu spacji niepusty i nie dłuższy niż maxLength.
export function buildInputSchema(fields: MissionField[]) {
  const shape: Record<string, z.ZodType<string>> = {};
  for (const field of fields) {
    shape[field.name] = z
      .string({ error: `Pole „${field.label}” musi być tekstem.` })
      .trim()
      .min(1, field.emptyMessage ?? `Pole „${field.label}” jest wymagane.`)
      .max(field.maxLength, `Pole „${field.label}” może mieć najwyżej ${field.maxLength} znaków.`);
  }
  return z.strictObject(shape, { error: "Nieprawidłowe dane misji: niedozwolone pola." });
}

// Pierwszy komunikat błędu walidacji po polsku.
export function firstInputProblem(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Nieprawidłowe dane misji.";
}
