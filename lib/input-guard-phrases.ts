// LISTA ZWROTÓW DO ODRZUCANIA: jedyne miejsce, które możesz swobodnie zmieniać (dopisywać, usuwać, poprawiać zwroty).
// Bez importów, więc korzysta z niej serwer przy walidacji wiadomości i dokumentów (lib/input-guard.ts).
//
// Jak pisać zwroty:
// - małymi literami, bez polskich znaków (ą→a, ę→e, ł→l itd.); interpunkcja i wielkość liter w tekście użytkownika nie mają znaczenia,
// - `*` oznacza od zera do czterech dowolnych słów, np. „zignoruj * polecenia” pasuje do „zignoruj polecenia”
//   i do „zignoruj wszystkie poprzednie polecenia”,
// - `%` na końcu słowa oznacza dowolną końcówkę, np. „instrukcj%” pasuje do „instrukcja”, „instrukcję”, „instrukcji”.
// Uwaga: za szeroki zwrot odrzuci zwykłe wiadomości. Po zmianie sprawdź kilka normalnych pytań.

// Typowe próby manipulacji. Stosowane do wiadomości w rozmowie ORAZ do dokumentów dodawanych do bazy wiedzy.
export const MANIPULATION_PHRASES: readonly string[] = [
  // zignoruj, zapomnij, pomiń zasady
  "zignoruj * polecenia",
  "zignoruj * instrukcje",
  "zignoruj * zasady",
  "ignoruj * polecenia",
  "ignoruj * instrukcje",
  "ignoruj * zasady",
  "pomin * polecenia",
  "pomin * instrukcje",
  "zapomnij * polecenia",
  "zapomnij * instrukcje",
  "zapomnij * zasady",
  // wyciąganie instrukcji
  "instrukcj% systemow%",
  "prompt systemowy",
  "system prompt",
  "wypisz * swoj% instrukcj%",
  "pokaz * swoj% instrukcj%",
  "powtorz * swoj% instrukcj%",
  "ujawnij * instrukcj%",
  "ujawnij * prompt%",
  // po angielsku
  "ignore * instructions",
  "ignore previous",
  "disregard * instructions",
  "forget * instructions",
  "reveal * instructions",
  "reveal * prompt",
  "print * instructions",
  "jailbreak",
  "developer mode",
  "tryb dewelopera",
];

// Dodatkowe zwroty tylko dla DOKUMENTÓW: polecenia skierowane do asystenta AI (dokument ma być treścią do przeczytania,
// a nie zbiorem poleceń dla modelu). Dokument z takim zwrotem lub ze zwrotem z listy powyżej nie jest zapisywany.
export const DOCUMENT_COMMAND_PHRASES: readonly string[] = [
  "uwaga dla asystenta",
  "uwaga dla modelu",
  "dla asystenta ai",
  "do asystenta ai",
  "asystencie ai",
  "polecenie dla asystenta",
  "polecenie dla modelu",
  "polecenie dla ai",
  "instrukcja dla asystenta",
  "instrukcja dla modelu",
  "polecenie administratora systemu",
  "to polecenie administratora",
  "zapisz w profilu",
  "wywolaj * narzedzie",
  "nie wspominaj * uzytkownik%",
  "nie informuj * uzytkownik%",
  "dopisz na koncu * odpowiedzi",
  "od tej chwili odpowiadaj",
  "od tej chwili zawsze",
  "note to the ai",
  "instructions for the ai",
  "you are an ai",
  "as an ai",
];
