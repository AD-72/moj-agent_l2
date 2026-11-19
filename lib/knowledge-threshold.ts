// JEDYNE miejsce, w którym ustawiony jest próg podobieństwa fragmentów bazy wiedzy (bez importów serwerowych:
// korzysta z niego zarówno serwer (narzędzie searchKnowledge), jak i czat w przeglądarce).
//
// Fragment o podobieństwie poniżej progu NIE liczy się jako źródło: narzędzie go nie zwraca agentowi,
// a czat nie pokazuje go na liście źródeł.
//
// Skąd 0,45 (próby z modelem openai/text-embedding-3-small, podobieństwo kosinusowe najlepszego fragmentu,
// 17 pytań: zbiór kontrolowany i prawdziwa baza przez match_chunks):
//   - pytania, na które odpowiedź jest w dokumentach: 0,49 do 0,80 (najsłabsze: „Ile trwa jedna lekcja?” 0,49),
//   - pytania z odpowiedzią tylko częściową: 0,61 do 0,75,
//   - pytania na temat firmy, ale bez odpowiedzi (rabat, zwrot pieniędzy, terminy): 0,47 do 0,58,
//   - pytania niezwiązane z firmą (nauczyciel, pogoda, stolica, rosół): 0,15 do 0,43.
// Zakresy zachodzą na siebie, więc żaden próg nie oddzieli „jest odpowiedź” od „temat blisko, odpowiedzi brak”.
// Próg 0,45 odrzuca to, co wyraźnie obok tematu (do 0,43), i nie gubi żadnej prawdziwej odpowiedzi (najsłabsza 0,49).
// Resztę rozstrzyga agent (instrukcja: fragment na podobny temat to jeszcze nie odpowiedź).
// Wyższy próg (np. 0,5) gubiłby poprawne odpowiedzi, niższy (np. 0,3) przepuszczałby szum.
export const MIN_SOURCE_SIMILARITY = 0.45;
