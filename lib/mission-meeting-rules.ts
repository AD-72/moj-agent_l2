// Reguły misji „Notatki ze spotkania” (bez importów serwerowych, żeby dało się je testować osobno). Używa ich
// lib/mission-meeting.ts. Wynik ma trzy sekcje: Ustalenia, Zadania (kto, co, do kiedy) i Pytania otwarte. KONTROLA na
// serwerze: każde zadanie ma osobę (która występuje w notatkach) i termin (z notatek) albo dopisek „brak terminu”.
// Agent pracuje tylko na wklejonym tekście: osoby i terminy spoza notatek są odrzucane.
import type { MissionOutput } from "./mission-types";

export const NO_DEADLINE = "brak terminu";
export const MAX_LINES = 120;
const MAX_FINDINGS = 20;
const MAX_TASKS = 30;
const MAX_QUESTIONS = 15;
const MAX_PERSON_LENGTH = 80;
const MAX_TASK_LENGTH = 300;
const MAX_DEADLINE_LENGTH = 60;

export const NO_DATA = "brak danych";
// Poniżej tych progów notatki są za krótkie, żeby cokolwiek z nich wyciągać: agent nawet nie wywołuje modelu.
export const MIN_NOTES_CHARS = 40;
export const MIN_NOTES_WORDS = 6;
const MAX_MISSING = 4;

export type MeetingTask = { kto: string; co: string; do_kiedy: string };
// ocena: „ok” = to notatki ze spotkania i jest ich dość, „za_malo” = notatki są za krótkie albo zbyt ogólne,
// „nie_na_temat” = tekst nie wygląda na notatki ze spotkania. Przy ocenie innej niż „ok” listy są puste (agent nie zgaduje),
// a czego_brakuje mówi, co uzupełnić.
export type MeetingAssessment = "ok" | "za_malo" | "nie_na_temat";
export type MeetingDraft = {
  ocena: MeetingAssessment;
  czego_brakuje: string[];
  ustalenia: string[];
  zadania: MeetingTask[];
  pytania: string[];
};

// --- Dane z formularza ---

// Notatki mają od kilku do kilkudziesięciu linii: górny limit sprawdzamy tutaj (długość w znakach sprawdza ogólna walidacja pól).
export function validateMeetingInput(input: Record<string, string>): string | null {
  const lines = (input.notatki ?? "").split(/\r\n|\r|\n/).filter((line) => line.trim() !== "");
  if (lines.length > MAX_LINES) return `Notatki mają za dużo linii (${lines.length}, najwyżej ${MAX_LINES}). Podziel je na części.`;
  return null;
}

// --- Puste albo za krótkie notatki: agent niczego nie zgaduje ---

// Wynik „potrzebuję więcej informacji”: nie ma ustaleń ani zadań, jest lista braków i prośba o uzupełnienie.
export function buildNeedsInputOutput(kind: "za_malo" | "nie_na_temat" | "puste", missing: string[]): MissionOutput {
  const notice =
    kind === "nie_na_temat"
      ? "Ten tekst nie wygląda na notatki ze spotkania, więc nie przygotowałem ustaleń ani zadań (nie zgaduję)."
      : kind === "puste"
        ? "Notatki są puste, więc nie mam z czego przygotować ustaleń ani zadań."
        : "Notatki są za krótkie albo zbyt ogólne, więc nie przygotowałem ustaleń ani zadań (nie zgaduję).";
  return {
    title: "Potrzebuję więcej informacji",
    needsInput: true,
    notice,
    sections: [
      { title: "Czego brakuje", bullets: missing },
      { title: "Co zrobić", paragraphs: ["Uzupełnij notatki o powyższe i uruchom misję ponownie."] },
    ],
  };
}

// Sprawdzenie bez modelu: puste albo bardzo krótkie notatki. Zwraca gotowy wynik „potrzebuję więcej informacji” albo null,
// gdy notatki wystarczają, żeby zapytać model.
export function precheckNotes(notes: string): MissionOutput | null {
  const text = notes.trim();
  const words = text.split(/\s+/).filter((word) => word !== "");
  if (text === "") {
    return buildNeedsInputOutput("puste", [
      "Notatki ze spotkania (kto był, o czym rozmawiano, co ustalono).",
      "Kto ma co zrobić i do kiedy.",
    ]);
  }
  if (text.length < MIN_NOTES_CHARS || words.length < MIN_NOTES_WORDS) {
    return buildNeedsInputOutput("za_malo", [
      `Notatki mają tylko ${text.length} znaków i ${words.length} słów, a potrzeba co najmniej ${MIN_NOTES_CHARS} znaków i ${MIN_NOTES_WORDS} słów.`,
      "Co zostało ustalone na spotkaniu.",
      "Kto ma co zrobić i do kiedy (osoba przy każdym zadaniu).",
    ]);
  }
  return null;
}

// --- Dopasowanie do notatek (osoby i terminy muszą z nich pochodzić) ---

// Słowa z tekstu (litery, od 3 znaków) i liczby (np. 15.12, 12/03, 10:30).
function wordsOf(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}]{3,}/gu) ?? [];
}
function numbersOf(text: string): string[] {
  return text.match(/\d+(?:[.:/-]\d+)*/g) ?? [];
}

// Czy każde słowo z `text` występuje w notatkach (w dowolnej odmianie: porównujemy początki słów, np. „piątek” i „piątku”)
// i czy każda liczba z `text` występuje w notatkach.
export function groundedIn(text: string, notes: string): boolean {
  const noteTokens = wordsOf(notes);
  const noteNumbers = new Set(numbersOf(notes));
  const allWords = wordsOf(text).every((word) => {
    const stem = word.slice(0, 4);
    return noteTokens.some((token) => token.startsWith(stem));
  });
  const allNumbers = numbersOf(text).every((token) => noteNumbers.has(token));
  return allWords && allNumbers;
}

// --- Normalizacja i kontrola ---

const NO_DEADLINE_ALIASES = /^(brak( terminu)?|bez terminu|nie podano( terminu)?|nieokreślony( termin)?|[-–—?]+)\.?$/i;
const PLACEHOLDER_PERSON = /^(brak( osoby)?|nie wiadomo|nikt|ktoś|nieznan[aey]|do ustalenia|tbd|n\/?a|[-–—?]+)\.?$/i;

export function normalizeDeadline(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, " ");
  return NO_DEADLINE_ALIASES.test(trimmed) ? NO_DEADLINE : trimmed;
}

export function checkMeetingDraft(draft: MeetingDraft, notes: string): string[] {
  const problems: string[] = [];

  // Notatki nie na temat albo za krótkie: agent niczego nie zgaduje, więc listy są puste, a brakujące rzeczy wypisane.
  if (draft.ocena !== "ok") {
    if (draft.czego_brakuje.length < 1 || draft.czego_brakuje.length > MAX_MISSING || draft.czego_brakuje.some((item) => item.trim() === "")) {
      problems.push(`przy ocenie „${draft.ocena}” wpisz od 1 do ${MAX_MISSING} konkretnych braków w polu czego_brakuje`);
    }
    if (draft.ustalenia.length > 0 || draft.zadania.length > 0 || draft.pytania.length > 0) {
      problems.push(`przy ocenie „${draft.ocena}” listy ustaleń, zadań i pytań mają być puste (nie zgaduj)`);
    }
    return problems;
  }

  if (draft.ustalenia.length > MAX_FINDINGS) problems.push(`Ustaleń jest za dużo (najwyżej ${MAX_FINDINGS})`);
  if (draft.zadania.length > MAX_TASKS) problems.push(`Zadań jest za dużo (najwyżej ${MAX_TASKS})`);
  if (draft.pytania.length > MAX_QUESTIONS) problems.push(`Pytań otwartych jest za dużo (najwyżej ${MAX_QUESTIONS})`);
  if ([...draft.ustalenia, ...draft.pytania].some((item) => item.trim() === "")) problems.push("żadne ustalenie ani pytanie nie może być puste");

  draft.zadania.forEach((task, i) => {
    const n = i + 1;
    const person = task.kto.trim();
    if (person === "" || PLACEHOLDER_PERSON.test(person)) {
      problems.push(`zadanie ${n} nie ma osoby (zadanie bez wskazanej osoby ma trafić do pytań otwartych)`);
    } else if (person.length > MAX_PERSON_LENGTH) {
      problems.push(`zadanie ${n}: pole „kto” jest za długie`);
    } else if (!groundedIn(person, notes)) {
      problems.push(`zadanie ${n}: osoby „${person.slice(0, 40)}” nie ma w notatkach`);
    }

    if (task.co.trim() === "") problems.push(`zadanie ${n} nie ma opisu (co)`);
    if (task.co.length > MAX_TASK_LENGTH) problems.push(`zadanie ${n}: opis jest za długi`);

    const deadline = normalizeDeadline(task.do_kiedy);
    if (deadline === "") {
      problems.push(`zadanie ${n} nie ma terminu (wpisz termin z notatek albo „${NO_DEADLINE}”)`);
    } else if (deadline !== NO_DEADLINE) {
      if (deadline.length > MAX_DEADLINE_LENGTH) problems.push(`zadanie ${n}: termin jest za długi`);
      else if (!groundedIn(deadline, notes)) {
        problems.push(`zadanie ${n}: terminu „${deadline.slice(0, 40)}” nie ma w notatkach (przepisz termin tak, jak w notatkach, albo wpisz „${NO_DEADLINE}”)`);
      }
    }
  });
  return problems;
}

// --- Budowa wyniku ---

export function buildMeetingOutput(draft: MeetingDraft): MissionOutput {
  if (draft.ocena !== "ok") {
    return buildNeedsInputOutput(
      draft.ocena,
      draft.czego_brakuje.map((item) => item.trim()).filter((item) => item !== ""),
    );
  }
  const findings = draft.ustalenia.map((item) => item.trim()).filter((item) => item !== "");
  const questions = draft.pytania.map((item) => item.trim()).filter((item) => item !== "");
  const tasks = draft.zadania.map((task) => ({
    kto: task.kto.trim(),
    co: task.co.trim(),
    do_kiedy: normalizeDeadline(task.do_kiedy),
  }));
  const withoutDeadline = tasks.filter((task) => task.do_kiedy === NO_DEADLINE).length;

  return {
    title: "Notatki ze spotkania",
    sections: [
      findings.length > 0
        ? { title: "Ustalenia", bullets: findings }
        : { title: "Ustalenia", empty: `${NO_DATA}: w notatkach nie ma żadnych ustaleń.` },
      tasks.length > 0
        ? {
            title: "Zadania (kto, co, do kiedy)",
            // Kontrola widoczna dla czytającego: ile zadań, ile z terminem, ile z dopiskiem „brak terminu”.
            paragraphs: [`Zadań: ${tasks.length}, z terminem: ${tasks.length - withoutDeadline}, „${NO_DEADLINE}”: ${withoutDeadline}. Każde zadanie ma osobę.`],
            table: {
              columns: ["Kto", "Co", "Do kiedy"],
              rows: tasks.map((task) => ({ label: task.kto, cells: [task.co, task.do_kiedy] })),
            },
          }
        : { title: "Zadania (kto, co, do kiedy)", empty: `${NO_DATA}: w notatkach nie ma zadań z przypisaną osobą.` },
      questions.length > 0
        ? { title: "Pytania otwarte", bullets: questions }
        : { title: "Pytania otwarte", empty: `${NO_DATA}: w notatkach nie ma pytań otwartych.` },
    ],
  };
}
