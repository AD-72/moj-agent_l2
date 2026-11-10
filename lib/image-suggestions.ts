// Podpowiedzi tematów obrazu dopasowane do chatbota (Pracownia z Oknem na Świat:
// korepetycje oraz przygotowanie do olimpiad z matematyki i informatyki).
// To same tematy: styl (jedna linia, kolory strony, nastrój, ikonka) dokleja serwer.
// Kliknięcie tylko wpisuje opis w pole; obraz powstaje dopiero po kliknięciu „Wygeneruj obraz”.
export const IMAGE_PROMPT_SUGGESTIONS: ReadonlyArray<{ label: string; prompt: string }> = [
  {
    label: "Uczeń przy matematyce",
    prompt: "Uśmiechnięty uczeń rozwiązuje zadanie z matematyki i trzyma w górze kartkę z ptaszkiem",
  },
  {
    label: "Olimpiada informatyczna",
    prompt: "Laptop z kodem na ekranie i medal za olimpiadę informatyczną",
  },
  {
    label: "Okno na świat",
    prompt: "Otwarte okno, a w nim globus i książki, za oknem wschodzące słońce",
  },
];
