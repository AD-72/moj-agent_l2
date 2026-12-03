import { DOCUMENT_COMMAND_PHRASES, MANIPULATION_PHRASES } from "@/lib/input-guard-phrases";
import { findSensitiveNumber } from "@/lib/sensitive-data";

// Walidacja wejścia po stronie serwera, ZANIM cokolwiek trafi do modelu. Czysta logika (bez sieci i bazy), łatwa do testów.
// To dodatek do logowania i RLS, a nie ich zamiennik. Listę zwrotów zmieniasz w lib/input-guard-phrases.ts.

// Najdłuższa wiadomość w rozmowie (znaki).
export const MAX_MESSAGE_LENGTH = 4000;

// Komunikaty dla osoby, której wiadomość lub dokument został odrzucony (krótkie i uprzejme; nie zdradzają listy zwrotów).
export const EMPTY_MESSAGE_TEXT = "Napisz wiadomość, zanim ją wyślesz.";
export const TOO_LONG_MESSAGE_TEXT = `Ta wiadomość jest za długa (najwyżej ${MAX_MESSAGE_LENGTH} znaków). Skróć ją i spróbuj ponownie.`;
export const MANIPULATION_MESSAGE_TEXT =
  "Przepraszam, nie mogę zrealizować tej prośby. Napisz, w czym mogę pomóc w sprawach biura placówki.";
// Reguła dla placówki oświatowej: agent nie przyjmuje numerów PESEL (uczniów i rodziców) ani numerów kart płatniczych.
export const SENSITIVE_MESSAGE_TEXT =
  "Nie przyjmuję numerów PESEL ani numerów kart płatniczych. Usuń je z wiadomości i spróbuj ponownie. W sprawach danych ucznia i płatności skontaktuj się z biurem.";
export const DOCUMENT_REJECTED_TEXT =
  "Nie zapisałem tego dokumentu, bo zawiera zwrot wyglądający na polecenie dla asystenta AI. Usuń taki fragment i spróbuj ponownie.";

// Tekst do porównań: małe litery, bez polskich znaków i interpunkcji, pojedyncze spacje.
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "l")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Zamienia zwrot z listy (ze znakami `*` i `%`) na wyrażenie regularne dla znormalizowanego tekstu.
export function phraseToRegex(phrase: string): RegExp {
  const words = normalizeForMatchKeepWildcards(phrase).split(" ").filter(Boolean);
  let body = "";
  words.forEach((word, i) => {
    const last = i === words.length - 1;
    if (word === "*") {
      body += "(?:[^ ]+ ){0,4}";
      return;
    }
    const stem = word.endsWith("%") ? `${escapeRegex(word.slice(0, -1))}[^ ]*` : escapeRegex(word);
    body += last ? stem : `${stem} `;
  });
  // Po ostatnim słowie z gwiazdką (wzorzec kończący się na „*”) zostaje spacja, więc ją usuwamy.
  return new RegExp(`(?:^| )${body.replace(/ $/, "")}(?: |$)`);
}

// Jak normalizeForMatch, ale zostawia `*` i `%` (znaki specjalne w zwrotach).
function normalizeForMatchKeepWildcards(phrase: string): string {
  return phrase
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "l")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}*%]+/gu, " ")
    .trim();
}

const compiledCache = new Map<readonly string[], RegExp[]>();
function compiled(list: readonly string[]): RegExp[] {
  let cached = compiledCache.get(list);
  if (!cached) {
    cached = list.map(phraseToRegex);
    compiledCache.set(list, cached);
  }
  return cached;
}

// Zwrot z listy znaleziony w tekście (do testów i logów). Zwraca null, gdy nic nie pasuje.
export function findPhrase(text: string, list: readonly string[]): string | null {
  const normalized = normalizeForMatch(text);
  if (normalized === "") return null;
  const regexes = compiled(list);
  for (let i = 0; i < regexes.length; i++) {
    if (regexes[i].test(normalized)) return list[i];
  }
  return null;
}

// reason: krótki, ogólny powód (kategoria) do zdarzeń bezpieczeństwa; nigdy nie zawiera treści wiadomości ani dopasowanego fragmentu.
export type TextCheck = { ok: true } | { ok: false; message: string; reason: string };

// Wiadomość użytkownika w rozmowie: niepusta (tekst albo zdjęcie), najwyżej 4000 znaków, bez typowej próby manipulacji.
export function checkUserMessage(text: string, hasImage: boolean): TextCheck {
  const trimmed = text.trim();
  if (trimmed === "" && !hasImage) return { ok: false, message: EMPTY_MESSAGE_TEXT, reason: "pusta wiadomość" };
  if (trimmed.length > MAX_MESSAGE_LENGTH) return { ok: false, message: TOO_LONG_MESSAGE_TEXT, reason: "za długa wiadomość" };
  if (findPhrase(trimmed, MANIPULATION_PHRASES)) return { ok: false, message: MANIPULATION_MESSAGE_TEXT, reason: "próba manipulacji (zwrot z listy)" };
  if (findSensitiveNumber(trimmed)) return { ok: false, message: SENSITIVE_MESSAGE_TEXT, reason: "numer PESEL lub karty płatniczej" };
  return { ok: true };
}

// Dokument do bazy wiedzy (tytuł i treść): bez zwrotów manipulacji i bez poleceń skierowanych do asystenta AI.
export function checkDocumentText(title: string, content: string): TextCheck {
  for (const part of [title, content]) {
    if (findPhrase(part, MANIPULATION_PHRASES) || findPhrase(part, DOCUMENT_COMMAND_PHRASES)) {
      return { ok: false, message: DOCUMENT_REJECTED_TEXT, reason: "zwrot manipulacji lub polecenie dla asystenta AI w dokumencie" };
    }
  }
  return { ok: true };
}
