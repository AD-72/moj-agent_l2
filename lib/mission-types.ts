// Wspólne dla serwera i przeglądarki (bez importów serwerowych): opis misji pokazywany na stronie /misje i wynik misji
// w jednym, ogólnym kształcie, żeby strona umiała pokazać każdą kolejną misję bez zmian.

export type MissionField = {
  // Nazwa pola w zapytaniu do serwera.
  name: string;
  // Etykieta nad polem na stronie.
  label: string;
  placeholder: string;
  // Najwyżej tyle znaków (sprawdza strona i serwer).
  maxLength: number;
  // Duże pole tekstowe na kilka linii (np. wklejone notatki) zamiast jednej linii.
  multiline?: boolean;
  // Co wpisać, gdy pole jest puste (pokazywane pod pustym polem i jako komunikat serwera, zamiast ogólnego „pole jest wymagane”).
  emptyMessage?: string;
};

// Rozwijany opis misji pod jej nazwą: cel, narzędzia, format wyniku i to, co człowiek sprawdza przed użyciem wyniku.
export type MissionDetails = {
  goal: string;
  tools: string;
  resultFormat: string;
  checkBeforeUse: string[];
};

// To, co przeglądarka wie o misji. Instrukcja dla modelu zostaje na serwerze (lib/missions.ts).
export type PublicMission = {
  id: string;
  name: string;
  description: string;
  fields: MissionField[];
  details?: MissionDetails;
  // Wyniki tej misji są zapisywane w bazie i strona pokazuje pięć ostatnich wykonań.
  savesRuns?: boolean;
};

// Wynik misji to lista sekcji: akapity, punkty i/lub linki. Strona pokazuje je w podanej kolejności.
export type MissionSection = {
  title: string;
  paragraphs?: string[];
  bullets?: string[];
  links?: { title: string; url: string }[];
  // Linki jako lista ponumerowana (1., 2., …): numery zgadzają się z numerami [1], [2] w treści.
  ordered?: boolean;
  // Tabela: pierwsza kolumna to etykieta wiersza (np. kryterium), pozostałe to kolumny z nagłówkami (np. firmy).
  table?: { columns: string[]; rows: { label: string; cells: string[] }[] };
  // Napis, gdy sekcja nie ma treści (np. „Brak źródeł.”).
  empty?: string;
};

export type MissionOutput = {
  title: string;
  // Agent nie miał dość danych i niczego nie zgadywał: wynik opisuje, czego brakuje, i prosi o uzupełnienie.
  needsInput?: boolean;
  // Data i godzina wykonania misji (ISO). Ustawia serwer przy odpowiedzi, a strona pokazuje ją pod wynikiem.
  generatedAt?: string;
  // Ważna uwaga nad sekcjami (np. że wyszukiwanie nic nie zwróciło).
  notice?: string;
  sections: MissionSection[];
};

// Zapisane wykonanie misji (lista „Ostatnie wykonania”): data, krótki podgląd danych wejściowych i pełny wynik.
export type MissionRunSummary = {
  id: string;
  // Data wykonania (ISO) albo null, gdy nie da się jej ustalić.
  date: string | null;
  preview: string;
  output: MissionOutput;
};

export type MissionResponse =
  // saved: czy wynik trafił do historii (false = zapis się nie udał, wynik i tak jest pokazany); brak pola, gdy misja nie zapisuje.
  | { ok: true; output: MissionOutput; saved?: boolean }
  | { ok: false; error: { code: string; message: string } };

// Uruchomienie misji na serwerze: klucz, model i wspólny sygnał (przerwanie przez użytkownika albo limit czasu misji).
export type MissionRunContext = { apiKey: string; model: string; signal: AbortSignal };

// Wynik uruchomienia: wynik w ogólnym kształcie albo błąd z komunikatem po polsku i kodem HTTP.
export type MissionRunResult =
  | { ok: true; output: MissionOutput }
  | { ok: false; status: number; error: { code: string; message: string } };
