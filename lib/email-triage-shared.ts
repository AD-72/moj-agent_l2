// Wspólne dla serwera i przeglądarki (bez importów serwerowych): limity, dozwolone wartości pól, typy wyniku,
// dzielenie wklejonego tekstu na maile oraz sortowanie i podsumowanie kart.
// Strona /email-triage i endpoint /api/email-triage korzystają z tych samych reguł.

export const MAX_EMAILS = 10;
// Jeden mail dłuższy niż to dostaje własny komunikat błędu (reszta maili jest przetwarzana normalnie).
export const MAX_EMAIL_LENGTH = 4000;
// Cały wklejony tekst: większe żądania odrzucamy bez czytania.
export const MAX_TOTAL_LENGTH = 50_000;

// Dokładnie te wartości, żadnych innych (sprawdza serwer).
export const CATEGORIES = ["zajęcia", "płatność", "kursy", "strona internetowa"] as const;
export const PRIORITIES = ["wysoki", "średni", "niski"] as const;
export const SIGNATURE = "Zespół obsługi";

// Widoczny znacznik w szkicu, gdy w bazie wiedzy nie ma odpowiedzi na pytanie o cenę, termin albo zasadę.
export const PLACEHOLDER_PATTERN = /\[DO UZUPEŁNIENIA:[^\]]*\]/u;

export type TriageResult = {
  nadawca: string;
  temat: string;
  kategoria: (typeof CATEGORIES)[number];
  priorytet: (typeof PRIORITIES)[number];
  uzasadnienie: string;
  szkic: string;
  // Tytuły dokumentów z bazy wiedzy, z których korzysta szkic (sprawdzone na serwerze: tylko znalezione fragmenty).
  zrodla: string[];
};

// Wynik jednego maila: albo karta z wynikiem, albo komunikat błędu po polsku. `index` to numer maila w wklejonym tekście.
export type TriageItem =
  | {
      index: number;
      preview: string;
      ok: true;
      result: TriageResult;
      // Uwaga pod kartą, np. że nie udało się przeszukać bazy wiedzy.
      note?: string;
    }
  | { index: number; preview: string; ok: false; error: { code: string; message: string } };

export type TriageSummary = { wysoki: number; sredni: number; niski: number; bledy: number };

// Karty od najwyższego priorytetu do najniższego; przy tym samym priorytecie zostaje kolejność maili.
// Maile, których nie udało się przetworzyć, nie mają priorytetu: idą na początku, żeby nikt ich nie przeoczył.
const ORDER: Record<(typeof PRIORITIES)[number], number> = { wysoki: 1, średni: 2, niski: 3 };

export function sortItems(items: TriageItem[]): TriageItem[] {
  const rank = (item: TriageItem) => (item.ok ? ORDER[item.result.priorytet] : 0);
  return [...items].sort((a, b) => rank(a) - rank(b) || a.index - b.index);
}

export function summarize(items: TriageItem[]): TriageSummary {
  const summary: TriageSummary = { wysoki: 0, sredni: 0, niski: 0, bledy: 0 };
  for (const item of items) {
    if (!item.ok) summary.bledy += 1;
    else if (item.result.priorytet === "wysoki") summary.wysoki += 1;
    else if (item.result.priorytet === "średni") summary.sredni += 1;
    else summary.niski += 1;
  }
  return summary;
}

// Maile oddziela linia zawierająca wyłącznie trzy myślniki (---). Puste fragmenty (np. dwa --- pod rząd) są pomijane.
export function splitEmails(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/^[ \t]*---[ \t]*$/m)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

// Krótki podgląd maila (pierwsza niepusta linia), żeby karta z błędem wskazywała, o który mail chodzi.
export function previewOf(mail: string): string {
  const first = mail.split("\n").find((line) => line.trim() !== "") ?? "";
  const clean = first.trim();
  return clean.length > 80 ? `${clean.slice(0, 80)}…` : clean;
}
