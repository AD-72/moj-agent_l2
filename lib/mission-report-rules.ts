// Reguły raportu misji „Raport” (bez importów serwerowych, żeby dało się je testować osobno). Używa ich
// lib/mission-report.ts. Raport składa się z sekcji w stałej kolejności: Podsumowanie, Fakty, Wnioski, Czego nie udało się
// ustalić, Źródła. Każdy fakt kończy się numerem źródła w nawiasie kwadratowym, np. [2], a sekcję Źródła (ponumerowaną)
// buduje SERWER z adresów, które naprawdę wróciły z wyszukiwania, a nie model. Wnioski to same interpretacje.
import type { MissionOutput } from "./mission-types";
import { sentenceCount } from "./text-sentences";

export type Source = { url: string; title: string };

// Tak wygląda wynik modelu (po schemacie). Numery źródeł model wpisuje tylko na końcu faktów, według numerowanej listy,
// którą dostał.
export type ReportDraft = {
  podsumowanie: string;
  fakty: string[];
  wnioski: string[];
  nieustalone: string[];
};

export const MAX_LISTED_SOURCES = 8;
export const MAX_UNKNOWN_ITEMS = 4;

// Adresy internetowe w treści (poza sekcją Źródła) są zabronione: wszystkie linki idą z wyszukiwania.
const URL_IN_TEXT = /\bhttps?:\/\/|\bwww\./i;
// Numery źródeł na końcu faktu: jeden albo kilka nawiasów kwadratowych, np. „… [2]” albo „… [1][3]”.
// Po numerach może stać jeszcze kropka (model często pisze „… [2].”), co też uznajemy za poprawne zakończenie faktu.
const TRAILING_MARKERS = /(?:\s*\[\d+\])+[\s.!?…]*$/;
const ANY_MARKER = /\[\d+\]/;
const NUMBER_TOKEN = /\d+(?:[.,]\d+)?/g;

export function factSourceNumbers(fact: string): number[] {
  const tail = fact.match(TRAILING_MARKERS)?.[0] ?? "";
  return [...tail.matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
}

export function stripMarkers(fact: string): string {
  return fact.replace(TRAILING_MARKERS, "").trim();
}

// Treść faktu bez numerów i bez końcowej kropki: wynik pokazujemy jako „treść [n]”, czyli z numerem na samym końcu.
function factBody(fact: string): string {
  return stripMarkers(fact).replace(/[.!?…]+$/, "").trim();
}

const numbersIn = (text: string) => new Set((text.match(NUMBER_TOKEN) ?? []).map((token) => token.replace(",", ".")));

export function checkReportDraft(draft: ReportDraft, sourceCount: number): string[] {
  const problems: string[] = [];
  if (sentenceCount(draft.podsumowanie) !== 3) problems.push("Podsumowanie musi mieć dokładnie 3 zdania");

  if (draft.fakty.length < 4 || draft.fakty.length > 6) {
    problems.push(`Faktów ma być od 4 do 6 (jest ${draft.fakty.length})`);
  }
  draft.fakty.forEach((fact, i) => {
    const numbers = factSourceNumbers(fact);
    const body = stripMarkers(fact);
    if (body === "") problems.push(`fakt ${i + 1} jest pusty`);
    if (numbers.length === 0) problems.push(`fakt ${i + 1} musi kończyć się numerem źródła w nawiasie kwadratowym, np. [2]`);
    else if (numbers.some((n) => n < 1 || n > sourceCount)) problems.push(`fakt ${i + 1} ma numer źródła spoza listy (od 1 do ${sourceCount})`);
    if (ANY_MARKER.test(body)) problems.push(`fakt ${i + 1} ma numer źródła w środku, a ma go mieć tylko na końcu`);
  });

  if (draft.wnioski.length < 2 || draft.wnioski.length > 3) {
    problems.push(`Wniosków ma być od 2 do 3 (jest ${draft.wnioski.length})`);
  }
  if (draft.wnioski.some((text) => text.trim() === "")) problems.push("żaden wniosek nie może być pusty");
  if (draft.wnioski.some((text) => ANY_MARKER.test(text))) problems.push("wnioski to interpretacje i nie mają numerów źródeł");
  // Wniosek to interpretacja faktów, a nie nowy fakt: liczby we wnioskach muszą pochodzić z faktów albo podsumowania.
  const known = numbersIn([draft.podsumowanie, ...draft.fakty.map(stripMarkers)].join(" "));
  for (const text of draft.wnioski) {
    const unknown = [...numbersIn(text)].filter((token) => !known.has(token));
    if (unknown.length > 0) problems.push(`wniosek zawiera liczbę (${unknown[0]}), której nie ma w faktach (wnioski to interpretacje, a nie nowe fakty)`);
  }

  if (draft.nieustalone.length > MAX_UNKNOWN_ITEMS) problems.push(`Czego nie udało się ustalić: najwyżej ${MAX_UNKNOWN_ITEMS} punkty`);
  if (draft.nieustalone.some((text) => text.trim() === "")) problems.push("żaden punkt „Czego nie udało się ustalić” nie może być pusty");

  const texts = [draft.podsumowanie, ...draft.fakty, ...draft.wnioski, ...draft.nieustalone];
  if (texts.some((text) => URL_IN_TEXT.test(text))) problems.push("w treści nie może być adresów internetowych (linki są tylko w sekcji Źródła)");
  return problems;
}

// Gotowy raport. Źródła to te, na które powołują się fakty. Numerujemy je od 1 po kolei i tak samo przenumerowujemy
// numery na końcach faktów, więc numery w faktach zawsze zgadzają się z numerami na liście Źródła. Wszystkie adresy
// pochodzą z wyszukiwania.
export function buildReportOutput(topic: string, draft: ReportDraft, sources: Source[]): MissionOutput {
  const cited = [...new Set(draft.fakty.flatMap(factSourceNumbers))].filter((n) => n >= 1 && n <= sources.length).sort((a, b) => a - b);
  const renumber = new Map(cited.map((oldNumber, i) => [oldNumber, i + 1]));
  const facts = draft.fakty.map((fact) => {
    const numbers = [...new Set(factSourceNumbers(fact).map((n) => renumber.get(n)).filter((n): n is number => n !== undefined))].sort((a, b) => a - b);
    return `${factBody(fact)} ${numbers.map((n) => `[${n}]`).join("")}`.trim();
  });
  const unknown = draft.nieustalone.map((item) => item.trim()).filter((item) => item !== "");
  return {
    title: `Raport: ${topic}`,
    sections: [
      { title: "Podsumowanie", paragraphs: [draft.podsumowanie.trim()] },
      { title: "Fakty", bullets: facts },
      { title: "Wnioski", bullets: draft.wnioski.map((item) => item.trim()) },
      unknown.length > 0
        ? { title: "Czego nie udało się ustalić", bullets: unknown }
        : { title: "Czego nie udało się ustalić", empty: "Agent nie wskazał braków." },
      { title: "Źródła", ordered: true, links: cited.map((n) => ({ title: sources[n - 1].title, url: sources[n - 1].url })) },
    ],
  };
}

// Wyszukiwanie nic nie zwróciło: raport mówi to wprost i niczego nie wymyśla.
export function buildNoResultsOutput(topic: string): MissionOutput {
  return {
    title: `Raport: ${topic}`,
    notice: "Wyszukiwanie w internecie nie zwróciło żadnych wyników, więc nie ma na czym oprzeć raportu.",
    sections: [
      {
        title: "Podsumowanie",
        paragraphs: [`Wyszukiwanie w internecie nie zwróciło żadnych wyników dla tematu „${topic}”, więc raportu nie przygotowano.`],
      },
      { title: "Fakty", empty: "Brak faktów: wyszukiwanie nic nie zwróciło." },
      { title: "Wnioski", empty: "Brak wniosków: nie ma faktów, z których można by je wyciągnąć." },
      { title: "Czego nie udało się ustalić", bullets: [`Wszystkiego o temacie „${topic}”: wyszukiwanie nic nie zwróciło.`] },
      { title: "Źródła", empty: "Brak źródeł: wyszukiwanie nic nie zwróciło." },
    ],
  };
}
