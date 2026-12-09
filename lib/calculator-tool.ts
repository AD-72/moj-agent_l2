import { tool } from "ai";
import { z } from "zod";

// Narzędzie „kalkulator”: bezpieczne obliczenia na liczbach (bez eval/Function).
export type CalculatorOperation =
  | "dodaj"
  | "odejmij"
  | "pomnoz"
  | "podziel"
  | "procent"
  | "suma_pozycji";

export type CalculatorPosition = {
  ilosc: number;
  wartosc: number;
  etykieta?: string;
};

export type CalculatorResult =
  | {
      ok: true;
      operacja: CalculatorOperation;
      wyrazenie: string;
      wynik: number;
      pobrano: string;
    }
  | { ok: false; blad: string };

function roundClean(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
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

export function calculateMath(params: {
  operacja: CalculatorOperation;
  a?: number;
  b?: number;
  pozycje?: CalculatorPosition[];
}): CalculatorResult {
  const { operacja, a, b, pozycje } = params;
  const pobrano = formatRetrieved(new Date());

  if (operacja === "suma_pozycji") {
    if (!pozycje || pozycje.length === 0) {
      return { ok: false, blad: "Podaj przynajmniej jedną pozycję (ilosc, wartosc) do zsumowania." };
    }
    let total = 0;
    const parts: string[] = [];
    for (const p of pozycje) {
      if (!Number.isFinite(p.ilosc) || !Number.isFinite(p.wartosc)) {
        return { ok: false, blad: "Ilość i wartość każdej pozycji muszą być liczbami." };
      }
      total += p.ilosc * p.wartosc;
      const prefix = p.etykieta?.trim() ? `${p.etykieta.trim()}: ` : "";
      parts.push(`${prefix}${p.ilosc} × ${p.wartosc}`);
    }
    const wynik = roundClean(total);
    return {
      ok: true,
      operacja,
      wyrazenie: `${parts.join(" + ")} = ${wynik}`,
      wynik,
      pobrano,
    };
  }

  if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b)) {
    return { ok: false, blad: "Podaj dwie poprawne liczby (a oraz b) do wykonania działania." };
  }

  let wynik: number;
  let symbol: string;

  switch (operacja) {
    case "dodaj":
      wynik = roundClean(a + b);
      symbol = "+";
      break;
    case "odejmij":
      wynik = roundClean(a - b);
      symbol = "−";
      break;
    case "pomnoz":
      wynik = roundClean(a * b);
      symbol = "×";
      break;
    case "podziel":
      if (b === 0) {
        return { ok: false, blad: "Nie można dzielić przez zero." };
      }
      wynik = roundClean(a / b);
      symbol = "/";
      break;
    case "procent":
      wynik = roundClean((a * b) / 100);
      return {
        ok: true,
        operacja,
        wyrazenie: `${a}% z ${b} = ${wynik}`,
        wynik,
        pobrano,
      };
  }

  return {
    ok: true,
    operacja,
    wyrazenie: `${a} ${symbol} ${b} = ${wynik}`,
    wynik,
    pobrano,
  };
}

export const kalkulatorTool = tool({
  description:
    "Wykonuje dokładne działania matematyczne na liczbach podanych jako argumenty (dodaj, odejmij, pomnoz, podziel, procent oraz suma_pozycji dla wielu pozycji typu 3 × 420 + 2 × 389). " +
    "Użyj zawsze do przeliczeń budżetu, dzielenia kwot (np. PLN na walutę po kursie NBP) lub sumowania kosztów zamiast liczyć w głowie.",
  inputSchema: z.object({
    operacja: z
      .enum(["dodaj", "odejmij", "pomnoz", "podziel", "procent", "suma_pozycji"])
      .describe("Rodzaj działania. Dla sumy iloczynów (np. 3*420 + 2*389) wybierz suma_pozycji."),
    a: z.number().finite().optional().describe("Pierwsza liczba (dla procent: wartość procentowa)."),
    b: z.number().finite().optional().describe("Druga liczba (dla podziel: dzielnik; dla procent: podstawa)."),
    pozycje: z
      .array(
        z.object({
          ilosc: z.number().finite().describe("Liczba sztuk / jednostek."),
          wartosc: z.number().finite().describe("Cena lub wartość jednej jednostki."),
          etykieta: z.string().max(60).optional().describe("Opcjonalna nazwa pozycji."),
        }),
      )
      .min(1)
      .max(20)
      .optional()
      .describe("Lista pozycji do zsumowania (wyłącznie dla operacji suma_pozycji)."),
  }),
  execute: async (params) => calculateMath(params),
});
