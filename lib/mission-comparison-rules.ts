// Reguły misji „Porównanie trzech firm” (bez importów serwerowych, żeby dało się je testować osobno). Używa ich
// lib/mission-comparison.ts. Tabelę budujemy z wyniku w ustalonych polach, sprawdzonego na serwerze, a nie z tekstu
// pisanego przez model. Rekomendacja wynika z tabeli i podaje warunek („najlepszy wybór, jeśli zależy Ci na…”), a gdy w tabeli
// jest za dużo „brak danych”, SERWER pisze, że nie ma podstaw do rekomendacji. Źródła pochodzą z adresów, które naprawdę
// zwróciło wyszukiwanie.
import type { MissionOutput } from "./mission-types";
import { MAX_LISTED_SOURCES, type Source } from "./mission-report-rules";
import { sentenceCount } from "./text-sentences";

export const NO_DATA = "brak danych";
export const NO_RECOMMENDATION = "brak rekomendacji";
export const MIN_CRITERIA = 2;
export const MAX_CRITERIA = 5;
// Rekomendacja nie ma podstaw, gdy „brak danych” jest w połowie komórek tabeli albo w większej liczbie.
export const INSUFFICIENT_DATA_SHARE = 0.5;
const MAX_CRITERION_LENGTH = 60;
const MAX_CELL_LENGTH = 250;
const MAX_CONDITION_LENGTH = 80;

// --- Dane z formularza ---

// Kryteria wpisane po przecinku: od 2 do 5, niepuste, bez powtórzeń.
export function parseCriteria(raw: string): { ok: true; criteria: string[] } | { ok: false; message: string } {
  const criteria = raw
    .split(",")
    .map((part) => part.trim().replace(/\s+/g, " "))
    .filter((part) => part !== "");
  if (criteria.length < MIN_CRITERIA || criteria.length > MAX_CRITERIA) {
    return { ok: false, message: `Podaj od ${MIN_CRITERIA} do ${MAX_CRITERIA} kryteriów po przecinku (podano: ${criteria.length}).` };
  }
  if (criteria.some((criterion) => criterion.length > MAX_CRITERION_LENGTH)) {
    return { ok: false, message: `Jedno kryterium może mieć najwyżej ${MAX_CRITERION_LENGTH} znaków.` };
  }
  const seen = new Set<string>();
  for (const criterion of criteria) {
    const key = criterion.toLowerCase();
    if (seen.has(key)) return { ok: false, message: `Kryterium „${criterion}” jest wpisane dwa razy.` };
    seen.add(key);
  }
  return { ok: true, criteria };
}

export function companiesFromInput(input: Record<string, string>): string[] {
  return [input.firma1, input.firma2, input.firma3].map((name) => (name ?? "").trim().replace(/\s+/g, " "));
}

// Dodatkowe sprawdzenie pól misji (po ogólnej walidacji długości): trzy RÓŻNE firmy i poprawne kryteria.
// Zwraca komunikat po polsku albo null, gdy dane są poprawne.
export function validateComparisonInput(input: Record<string, string>): string | null {
  const companies = companiesFromInput(input);
  const keys = new Set(companies.map((name) => name.toLowerCase()));
  if (keys.size < 3) return "Wpisz trzy różne firmy lub produkty (nazwy nie mogą się powtarzać).";
  const parsed = parseCriteria(input.kryteria ?? "");
  return parsed.ok ? null : parsed.message;
}

// --- Wynik modelu ---

export type ComparisonDraft = {
  tabela: { kryterium: string; komorki: string[] }[];
  // Nazwa jednej z firm albo „brak rekomendacji”.
  rekomendacja: string;
  // Kryterium z tabeli (dokładnie jak podano), na którym opiera się rekomendacja, i krótki warunek („niskiej cenie”).
  kryterium_warunku: string;
  warunek: string;
  uzasadnienie: string;
  zrodla: number[];
};

const URL_IN_TEXT = /\bhttps?:\/\/|\bwww\./i;
// Zapisy, którymi model oznacza brak informacji: zamieniamy je na jedno, ustalone „brak danych”.
const PLACEHOLDER_CELL = /^(brak(\s+(danych|informacji))?|b\.?\s?d\.?|n\/?a|nie\s+(znaleziono|ustalono|podano)|nieznan[aey]|unknown|no\s+data|[-–—?]+)$/i;
// Samo zero (bez jednostki) to nie jest dana, tylko wypełniacz: zamiast niego ma być „brak danych”.
const BARE_ZERO = /^0([.,]0+)?$/;

export function normalizeCell(cell: string): string {
  const trimmed = cell.trim().replace(/\s+/g, " ");
  return PLACEHOLDER_CELL.test(trimmed) ? NO_DATA : trimmed;
}

// Ile komórek tabeli ma „brak danych” i czy to za dużo na rekomendację.
export function noDataStats(rows: { komorki: string[] }[]): { total: number; missing: number; insufficient: boolean } {
  const cells = rows.flatMap((row) => row.komorki);
  const missing = cells.filter((cell) => normalizeCell(cell) === NO_DATA).length;
  const total = cells.length;
  return { total, missing, insufficient: total === 0 || missing / total >= INSUFFICIENT_DATA_SHARE };
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Rdzenie słów (pierwsze 4 litery słów od 4 liter) z opisu „Dla kogo wybieramy”. Dzięki rdzeniom odmiana nie przeszkadza:
// „małym budżetem” i „małego budżetu” mają te same rdzenie.
const STEM_LENGTH = 4;
function stemsOf(text: string): Set<string> {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.filter((word) => word.length >= STEM_LENGTH).map((word) => word.slice(0, STEM_LENGTH)));
}

// Czy uzasadnienie powołuje się na opis odbiorcy: używa przynajmniej jednego słowa z opisu (w dowolnej odmianie).
// Pusty opis nie wymaga niczego.
export function referencesAudience(justification: string, audience: string): boolean {
  const wanted = stemsOf(audience);
  if (wanted.size === 0) return true;
  for (const stem of stemsOf(justification)) {
    if (wanted.has(stem)) return true;
  }
  return false;
}

export function checkComparisonDraft(
  draft: ComparisonDraft,
  companies: string[],
  criteria: string[],
  sourceCount: number,
  audience = "",
): string[] {
  const problems: string[] = [];

  if (draft.tabela.length !== criteria.length) {
    problems.push(`tabela ma ${draft.tabela.length} wierszy, a ma ich być ${criteria.length} (po jednym na kryterium)`);
  } else {
    criteria.forEach((criterion, i) => {
      const row = draft.tabela[i];
      if (!sameName(row.kryterium, criterion)) {
        problems.push(`wiersz ${i + 1} ma kryterium „${row.kryterium.slice(0, 40)}”, a ma być „${criterion}”`);
      }
      if (row.komorki.length !== companies.length) {
        problems.push(`wiersz „${criterion}” ma ${row.komorki.length} komórek, a ma ich być ${companies.length} (po jednej na firmę)`);
      }
    });
  }

  const cells = draft.tabela.flatMap((row) => row.komorki);
  if (cells.some((cell) => cell.trim() === "")) problems.push(`pusta komórka (przy braku informacji wpisz „${NO_DATA}”)`);
  if (cells.some((cell) => BARE_ZERO.test(cell.trim()))) problems.push(`komórka z samym zerem (przy braku informacji wpisz „${NO_DATA}”, a nie 0)`);
  if (cells.some((cell) => cell.length > MAX_CELL_LENGTH)) problems.push(`komórka dłuższa niż ${MAX_CELL_LENGTH} znaków`);
  if ([...cells, draft.uzasadnienie, draft.warunek].some((text) => URL_IN_TEXT.test(text))) {
    problems.push("w tabeli, warunku i uzasadnieniu nie może być adresów internetowych (linki są tylko w sekcji Źródła)");
  }

  // Rekomendacja. Gdy w tabeli jest za dużo „brak danych”, to serwer pisze, że nie ma podstaw do rekomendacji,
  // niezależnie od odpowiedzi modelu, więc nie sprawdzamy jej i nie wymuszamy poprawki.
  if (!noDataStats(draft.tabela).insufficient) {
    const allowed = [...companies, NO_RECOMMENDATION];
    if (!allowed.some((name) => sameName(name, draft.rekomendacja))) {
      problems.push(`rekomendacja musi być jedną z firm (${companies.join(", ")}) albo „${NO_RECOMMENDATION}”`);
    } else if (!sameName(draft.rekomendacja, NO_RECOMMENDATION)) {
      // Rekomendacja wynika z tabeli: warunek opiera się na kryterium, dla którego rekomendowana firma ma dane.
      const column = companies.findIndex((name) => sameName(name, draft.rekomendacja));
      const rowIndex = criteria.findIndex((criterion) => sameName(criterion, draft.kryterium_warunku));
      if (rowIndex === -1) {
        problems.push(`kryterium_warunku musi być jednym z kryteriów (${criteria.join(", ")})`);
      } else {
        const cell = draft.tabela[rowIndex]?.komorki[column];
        if (cell === undefined || normalizeCell(cell) === NO_DATA) {
          problems.push(`rekomendowana firma nie ma danych dla kryterium „${criteria[rowIndex]}”, na którym opiera się rekomendacja`);
        }
      }
      const condition = draft.warunek.trim();
      if (condition === "") problems.push("warunek rekomendacji nie może być pusty");
      if (condition.length > MAX_CONDITION_LENGTH) problems.push(`warunek rekomendacji jest dłuższy niż ${MAX_CONDITION_LENGTH} znaków`);
    }
    if (sentenceCount(draft.uzasadnienie) !== 1) problems.push("uzasadnienie rekomendacji musi być jednym zdaniem");
    // Rekomendacja bierze pod uwagę opis „Dla kogo wybieramy” i powołuje się na niego w uzasadnieniu.
    if (!referencesAudience(draft.uzasadnienie, audience)) {
      problems.push("uzasadnienie musi powołać się na opis „Dla kogo wybieramy” (użyj słów z tego opisu)");
    }
  }

  if (draft.zrodla.some((n) => !Number.isInteger(n) || n < 1 || n > sourceCount)) {
    problems.push(`numery źródeł muszą być z listy (od 1 do ${sourceCount})`);
  }
  return problems;
}

// --- Budowa wyniku ---

function sourcesSection(sources: Source[]) {
  return sources.length > 0
    ? { title: "Źródła", links: sources.map((source) => ({ title: source.title, url: source.url })) }
    : { title: "Źródła", empty: "Brak źródeł: wyszukiwanie nic nie zwróciło." };
}

function comparisonTitle(companies: string[]): string {
  return `Porównanie: ${companies.join(", ")}`;
}

// Zdanie rekomendacji budowane przez serwer (z danych, które przeszły sprawdzenie), a nie wpisane przez model.
export function buildRecommendationText(companies: string[], draft: ComparisonDraft): string {
  const stats = noDataStats(draft.tabela);
  if (stats.insufficient) {
    return `Nie ma podstaw do rekomendacji: w tabeli jest zbyt wiele braków danych (${stats.missing} z ${stats.total} komórek).`;
  }
  const recommended = companies.find((name) => sameName(name, draft.rekomendacja));
  const justification = draft.uzasadnienie.trim();
  if (!recommended) return `Nie ma podstaw do rekomendacji. ${justification}`.trim();
  const condition = draft.warunek.trim().replace(/[.!?]+$/, "");
  return `Rekomendacja: ${recommended} — najlepszy wybór, jeśli zależy Ci na ${condition}. ${justification}`.trim();
}

// Gotowy wynik: tabela z wyniku w polach (firmy w kolumnach, kryteria w wierszach), rekomendacja z warunkiem i jednym
// zdaniem uzasadnienia (albo informacją, że nie ma podstaw) oraz źródła. Wiersze i kolumny bierzemy z danych formularza
// (kolejność jak wpisano), a nie z odpowiedzi modelu.
export function buildComparisonOutput(
  companies: string[],
  criteria: string[],
  draft: ComparisonDraft,
  sources: Source[],
  audience = "",
): MissionOutput {
  const chosen = [...new Set(draft.zrodla)].filter((n) => n >= 1 && n <= sources.length).map((n) => sources[n - 1]);
  const listed = (chosen.length > 0 ? chosen : sources).slice(0, MAX_LISTED_SOURCES);
  return {
    title: comparisonTitle(companies),
    sections: [
      {
        title: "Tabela porównania",
        table: {
          columns: ["Kryterium", ...companies],
          rows: criteria.map((criterion, i) => ({
            label: criterion,
            cells: companies.map((_, column) => normalizeCell(draft.tabela[i]?.komorki[column] ?? NO_DATA)),
          })),
        },
      },
      {
        title: "Rekomendacja",
        paragraphs: [...(audience.trim() ? [`Dla kogo wybieramy: ${audience.trim()}`] : []), buildRecommendationText(companies, draft)],
      },
      sourcesSection(listed),
    ],
  };
}

// Wyszukiwanie nic nie zwróciło: w każdej komórce „brak danych”, bez zgadywania i bez zer.
export function buildNoResultsComparison(companies: string[], criteria: string[], audience = ""): MissionOutput {
  return {
    title: comparisonTitle(companies),
    notice: "Wyszukiwanie w internecie nie zwróciło żadnych wyników, więc w tabeli nie ma danych.",
    sections: [
      {
        title: "Tabela porównania",
        table: {
          columns: ["Kryterium", ...companies],
          rows: criteria.map((criterion) => ({ label: criterion, cells: companies.map(() => NO_DATA) })),
        },
      },
      {
        title: "Rekomendacja",
        paragraphs: [
          ...(audience.trim() ? [`Dla kogo wybieramy: ${audience.trim()}`] : []),
          `Nie ma podstaw do rekomendacji: w tabeli jest zbyt wiele braków danych (${criteria.length * companies.length} z ${criteria.length * companies.length} komórek).`,
        ],
      },
      sourcesSection([]),
    ],
  };
}
