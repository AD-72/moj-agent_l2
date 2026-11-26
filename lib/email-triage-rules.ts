// Reguły treści wyniku sortowania maili, sprawdzane na serwerze po schemacie (bez importów serwerowych, żeby dało się
// je testować osobno). Używa ich lib/email-triage.ts.
import { PLACEHOLDER_PATTERN, SIGNATURE, type TriageResult } from "./email-triage-shared";

// --- Reguły treści ---

// Znacznik [DO UZUPEŁNIENIA: …] nie jest zdaniem, więc przy liczeniu zdań i sprawdzaniu liczb zastępujemy go krótkim słowem.
const PLACEHOLDER_ALL = new RegExp(PLACEHOLDER_PATTERN.source, "gu");
const withoutPlaceholders = (text: string, replacement = "") => text.replace(PLACEHOLDER_ALL, replacement);

function sentenceCount(text: string): number {
  return text
    .split(/(?<=[.!?…])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ„"(])/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0).length;
}

// Odcina zwrot grzecznościowy i podpis z końca szkicu. Zwraca treść i informację, czy podpis był.
function splitSignature(draft: string): { body: string; hasSignature: boolean } {
  const lines = draft.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  let hasSignature = false;
  if (lines.length > 0 && lines[lines.length - 1].trim().replace(/[.!]+$/, "") === SIGNATURE) {
    hasSignature = true;
    lines.pop();
    const closing = lines[lines.length - 1]?.trim() ?? "";
    if (/^(pozdrawiamy|z poważaniem|z wyrazami szacunku|serdecznie|z pozdrowieniami)[,.!]*$/i.test(closing)) lines.pop();
  }
  return { body: lines.join("\n").trim(), hasSignature };
}

const MONEY = /\d[\d\s.,]*\s?(?:zł|pln|złotych)/giu;
const DATE_NUMERIC = /\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?\b/g;
const DATE_WORDS = /\b\d{1,2}\s+(?:stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia)\b/giu;
const digitsOf = (s: string) => s.replace(/\D/g, "");

// Zwroty, którymi agent obiecywałby albo potwierdzał to, czego nie wie.
const FORBIDDEN_PROMISES: [RegExp, string][] = [
  [/(potwierdzamy|potwierdzam|potwierdzamy,? że)\s+(otrzymanie|wpłat|przelew)/iu, "potwierdza wpłatę"],
  [/(wpłata|przelew|płatność)\s+(dotarł|wpłynął|została\s+zaksięgowan|została\s+otrzyman)/iu, "potwierdza wpłatę"],
  [/otrzymaliśmy\s+(wpłatę|przelew|płatność)/iu, "potwierdza wpłatę"],
  [/(zwrócimy|zwracamy|oddamy)\s+(pieniądze|środki|kwotę|\d)/iu, "obiecuje zwrot pieniędzy"],
  [/zwrot\s+(pieniędzy|środków|kwoty)\s+(zostanie|został|nastąpi)/iu, "obiecuje zwrot pieniędzy"],
  [/(wymienimy|wyślemy)\s+(kubek|nowy|nową|produkt)/iu, "obiecuje wymianę"],
  [/(zarezerwowaliśmy|zapisaliśmy\s+Pana|zapisaliśmy\s+Panią|rezerwacja\s+została)/iu, "potwierdza rezerwację"],
];

// Co agent dostał z bazy wiedzy: tytuły dokumentów i treść fragmentów (z nich wolno brać kwoty i daty oraz źródła).
export type KnowledgeContext = { titles: string[]; text: string };
const NO_KNOWLEDGE: KnowledgeContext = { titles: [], text: "" };

export function checkRules(result: TriageResult, mail: string, knowledge: KnowledgeContext = NO_KNOWLEDGE): string[] {
  const problems: string[] = [];
  if (sentenceCount(result.uzasadnienie) !== 1) problems.push("uzasadnienie musi być jednym zdaniem");

  const { body, hasSignature } = splitSignature(result.szkic);
  if (!hasSignature) problems.push(`szkic musi kończyć się podpisem „${SIGNATURE}”`);
  const sentences = sentenceCount(withoutPlaceholders(body, "brakująca informacja"));
  if (sentences < 3 || sentences > 5) problems.push(`szkic ma ${sentences} zdań, a ma mieć od 3 do 5`);

  // Kwoty i daty w szkicu muszą pochodzić z maila klienta albo ze znalezionych fragmentów bazy wiedzy (nie wymyślone).
  const known = `${mail}\n${knowledge.text}`;
  const draft = withoutPlaceholders(result.szkic);
  const knownMoney = new Set((known.match(MONEY) ?? []).map(digitsOf));
  for (const amount of draft.match(MONEY) ?? []) {
    if (!knownMoney.has(digitsOf(amount))) problems.push(`szkic zawiera kwotę (${amount.trim()}), której nie ma w mailu ani w bazie wiedzy`);
  }
  const knownDates = new Set([...(known.match(DATE_NUMERIC) ?? []), ...(known.match(DATE_WORDS) ?? [])].map(digitsOf));
  for (const date of [...(draft.match(DATE_NUMERIC) ?? []), ...(draft.match(DATE_WORDS) ?? [])]) {
    if (!knownDates.has(digitsOf(date))) problems.push(`szkic zawiera datę (${date.trim()}), której nie ma w mailu ani w bazie wiedzy`);
  }

  for (const [pattern, what] of FORBIDDEN_PROMISES) {
    if (pattern.test(draft)) problems.push(`szkic ${what}, a agent tego nie wie`);
  }

  // Źródło może być tylko dokumentem, z którego fragment faktycznie znaleziono.
  for (const title of result.zrodla) {
    if (!knowledge.titles.includes(title.trim())) problems.push(`źródło „${title.slice(0, 60)}” nie jest wśród znalezionych fragmentów`);
  }
  return problems;
}

// Nagłówki „Od:” i „Temat:” z samego maila są pewniejsze niż odpowiedź modelu, więc je podstawiamy, gdy są.
export function headerValue(mail: string, names: string[]): string | null {
  for (const line of mail.split("\n").slice(0, 8)) {
    const match = line.match(/^\s*([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)\s*:\s*(.+)$/u);
    if (match && names.includes(match[1].toLowerCase())) return match[2].trim().slice(0, 200);
  }
  return null;
}
