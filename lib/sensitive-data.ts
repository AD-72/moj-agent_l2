// Wykrywanie danych, których agent biura placówki oświatowej nie powinien ani przyjmować, ani wypisywać: numerów PESEL
// (uczniów i rodziców) oraz numerów kart płatniczych. Czysta logika (bez sieci i bazy), łatwa do testów.
// Numer jest rozpoznawany tylko wtedy, gdy zgadza się suma kontrolna (PESEL: wagi i cyfra kontrolna, karta: algorytm Luhna),
// więc zwykłe liczby (telefony, kwoty, numery zamówień) nie są zatrzymywane przez pomyłkę.

export type SensitiveKind = "pesel" | "karta";

function isValidPesel(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  const sum = weights.reduce((total, weight, i) => total + weight * Number(digits[i]), 0);
  if ((10 - (sum % 10)) % 10 !== Number(digits[10])) return false;
  // Miesiąc z przesunięciem wieku (01–12, 21–32, 41–52, 61–72, 81–92) i dzień 01–31.
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  return month >= 1 && month <= 92 && month % 20 >= 1 && month % 20 <= 12 && day >= 1 && day <= 31;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

// Pierwszy rozpoznany numer w tekście albo null. PESEL: 11 cyfr z poprawną sumą kontrolną i datą.
// Karta: 13–19 cyfr (mogą być rozdzielone pojedynczymi spacjami lub myślnikami) z poprawną sumą Luhna.
export function findSensitiveNumber(text: string): SensitiveKind | null {
  for (const match of text.matchAll(/(?<!\d)\d{11}(?!\d)/g)) {
    if (isValidPesel(match[0])) return "pesel";
  }
  for (const match of text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) return "karta";
  }
  return null;
}
