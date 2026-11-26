// Liczenie zdań w polskim tekście (bez importów, żeby dało się testować osobno). Wspólne dla reguł triage maili
// i raportów misji. Zdanie kończy się znakiem . ! ? albo … i po nim zaczyna się następne od dużej litery, cudzysłowu
// albo nawiasu, więc skróty typu „np.” czy „godz.” przed małą literą lub liczbą nie dzielą zdania.
export function sentenceCount(text: string): number {
  return text
    .split(/(?<=[.!?…])\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ„"(])/u)
    .map((part) => part.trim())
    .filter((part) => part.length > 0).length;
}
