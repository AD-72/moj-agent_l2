import { tool } from "ai";
import { z } from "zod";
import { failure, retrievedAt } from "@/lib/tools/common";

// Narzędzie „kalkulator”: działania na liczbach podanych jako OSOBNE argumenty (a, b).
// Nie przyjmuje wyrażeń tekstowych i nic nie wykonuje jako kod (bez eval i bez new Function):
// każde działanie to zwykły rachunek na dwóch liczbach.

export const OPERATIONS = [
  "dodawanie",
  "odejmowanie",
  "mnozenie",
  "dzielenie",
  "potegowanie",
  "reszta",
  "pierwiastek",
  "procent",
] as const;
export type Operation = (typeof OPERATIONS)[number];

const SYMBOLS: Record<Operation, string> = {
  dodawanie: "+",
  odejmowanie: "−",
  mnozenie: "×",
  dzielenie: "÷",
  potegowanie: "^",
  reszta: "mod",
  pierwiastek: "√",
  procent: "% z",
};

// Usuwa szum zmiennoprzecinkowy (0.1 + 0.2 daje 0.3, a nie 0.30000000000000004).
function clean(value: number): number {
  return Number(value.toPrecision(12));
}

export function calculate(operation: Operation, a: number, b?: number) {
  if (!Number.isFinite(a) || (b !== undefined && !Number.isFinite(b))) {
    return failure("Podaj zwykłe liczby skończone (bez nieskończoności i wartości nieliczbowych).");
  }
  if (operation !== "pierwiastek" && b === undefined) {
    return failure("To działanie wymaga dwóch liczb: podaj także b.");
  }

  let result: number;
  switch (operation) {
    case "dodawanie":
      result = a + (b as number);
      break;
    case "odejmowanie":
      result = a - (b as number);
      break;
    case "mnozenie":
      result = a * (b as number);
      break;
    case "dzielenie":
      if (b === 0) return failure("Nie można dzielić przez zero.");
      result = a / (b as number);
      break;
    case "potegowanie":
      result = a ** (b as number);
      break;
    case "reszta":
      if (b === 0) return failure("Nie można liczyć reszty z dzielenia przez zero.");
      result = a % (b as number);
      break;
    case "pierwiastek":
      if (a < 0) return failure("Pierwiastek kwadratowy z liczby ujemnej nie jest liczbą rzeczywistą.");
      result = Math.sqrt(a);
      break;
    case "procent":
      // a procent z liczby b
      result = (a * (b as number)) / 100;
      break;
  }

  if (!Number.isFinite(result)) {
    return failure("Wynik jest nieokreślony albo zbyt duży, żeby go podać.");
  }
  const value = clean(result);
  const writing =
    operation === "pierwiastek"
      ? `√${a} = ${value}`
      : operation === "procent"
        ? `${a}% z ${b} = ${value}`
        : `${a} ${SYMBOLS[operation]} ${b} = ${value}`;

  return {
    ok: true as const,
    operacja: operation,
    a,
    ...(operation === "pierwiastek" ? {} : { b }),
    wynik: value,
    zapis: writing,
    pobrano: retrievedAt(),
  };
}

export const kalkulatorTool = tool({
  description:
    "Dokładne działania na dwóch liczbach: dodawanie, odejmowanie, mnozenie, dzielenie, potegowanie, reszta (modulo), " +
    "pierwiastek (kwadratowy z a) oraz procent (a procent z liczby b). Liczby podaj jako osobne argumenty a i b, " +
    "a nie jako wyrażenie tekstowe. Użyj zawsze, gdy trzeba coś policzyć (sumy, różnice, ceny, rabaty, przeliczenia), " +
    "zamiast liczyć z pamięci. Przy kilku działaniach wywołuj narzędzie po kolei. Gdy wynik ma pole blad, przekaż je użytkownikowi.",
  inputSchema: z.object({
    operacja: z.enum(OPERATIONS).describe("Rodzaj działania."),
    a: z.number().finite().describe("Pierwsza liczba (dla procentu: ile procent)."),
    b: z
      .number()
      .finite()
      .optional()
      .describe("Druga liczba (dla procentu: liczba, z której liczymy procent). Niepotrzebna przy pierwiastku."),
  }),
  execute: async ({ operacja, a, b }) => calculate(operacja, a, b),
});
