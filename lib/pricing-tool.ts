import { tool } from "ai";
import { z } from "zod";

// Oficjalny kalkulator wyceny zajęć Pracowni z Oknem na Świat.
// Stawki za 60 minut oraz proporcjonalne przeliczenie dla 90 minut (1,5x).
const LESSON_INFO = {
  korepetycyjne: {
    label: "zajęcia korepetycyjne",
    rate60: 130,
  },
  egzaminacyjne: {
    label: "zajęcia przygotowujące do egzaminów",
    rate60: 160,
  },
  konkursowe: {
    label: "zajęcia przygotowujące do konkursów i olimpiad",
    rate60: 170,
  },
} as const;

export type LessonKind = keyof typeof LESSON_INFO;

export type PricingResult =
  | {
      ok: true;
      rodzaj: LessonKind;
      opisRodzaju: string;
      czasMinut: 60 | 90;
      liczbaZajec: number;
      cenaZa60MinZl: number;
      cenaJednychZajecZl: number;
      lacznaKwotaZl: number;
      zaliczkaZl: number;
      doZaplatyZl: number;
      nadplataZl: number;
      uwagaORabatach: string;
      pobrano: string;
    }
  | { ok: false; blad: string };

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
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

export function calculateLessonPrice(params: {
  rodzaj: LessonKind;
  czasMinut: number;
  liczbaZajec?: number;
  zaliczkaZl?: number;
}): PricingResult {
  const { rodzaj, czasMinut, liczbaZajec = 1, zaliczkaZl = 0 } = params;

  if (czasMinut !== 60 && czasMinut !== 90) {
    return { ok: false, blad: "Pracownia prowadzi wyłącznie zajęcia 60- lub 90-minutowe." };
  }

  if (!Number.isInteger(liczbaZajec) || liczbaZajec < 1 || liczbaZajec > 100) {
    return { ok: false, blad: "Liczba zajęć musi być liczbą całkowitą od 1 do 100." };
  }

  if (!Number.isFinite(zaliczkaZl) || zaliczkaZl < 0 || zaliczkaZl > 100000) {
    return { ok: false, blad: "Zaliczka musi być kwotą od 0 do 100 000 zł." };
  }

  const info = LESSON_INFO[rodzaj];
  const cenaJednychZajecZl = czasMinut === 90 ? info.rate60 * 1.5 : info.rate60;
  const lacznaKwotaZl = roundMoney(cenaJednychZajecZl * liczbaZajec);
  const roundedAdvance = roundMoney(zaliczkaZl);
  const diff = roundMoney(lacznaKwotaZl - roundedAdvance);

  return {
    ok: true,
    rodzaj,
    opisRodzaju: info.label,
    czasMinut,
    liczbaZajec,
    cenaZa60MinZl: info.rate60,
    cenaJednychZajecZl,
    lacznaKwotaZl,
    zaliczkaZl: roundedAdvance,
    doZaplatyZl: diff > 0 ? diff : 0,
    nadplataZl: diff < 0 ? -diff : 0,
    uwagaORabatach: "Firma nie udostępniła zasad rabatów — ewentualny rabat wymaga decyzji pracownika.",
    pobrano: formatRetrieved(new Date()),
  };
}

export const wycenaZajecTool = tool({
  description:
    "Oblicza oficjalną cenę zajęć edukacyjnych w Pracowni z Oknem na Świat na podstawie cennika firmy " +
    "(korepetycyjne, egzaminacyjne, konkursowe/olimpijskie, w wariancie 60 lub 90 minut), liczby zajęć oraz ewentualnej zaliczki. " +
    "Użyj zawsze, gdy pytanie wymaga wyceny pakietu, kilku zajęć, wariantu 90-minutowego albo odjęcia zaliczki, zamiast liczyć w pamięci.",
  inputSchema: z.object({
    rodzaj: z
      .enum(["korepetycyjne", "egzaminacyjne", "konkursowe"])
      .describe("Rodzaj zajęć: korepetycyjne, egzaminacyjne lub konkursowe (konkursy i olimpiady)."),
    czasMinut: z
      .number()
      .int()
      .describe("Czas trwania jednych zajęć w minutach: wyłącznie 60 albo 90."),
    liczbaZajec: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Liczba zajęć (domyślnie 1)."),
    zaliczkaZl: z
      .number()
      .min(0)
      .max(100000)
      .optional()
      .describe("Wpłacona wcześniej zaliczka w złotych (domyślnie 0)."),
  }),
  execute: async (params) => calculateLessonPrice(params),
});
