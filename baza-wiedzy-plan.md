# Plan bazy wiedzy agenta biurowego

Agent jest asystentem biurowym firmy edukacyjnej (korepetycje na różnych poziomach zaawansowania).
Baza wiedzy ma sprawić, że odpowiada **tylko na podstawie dokumentów firmy**, a gdy czegoś w nich nie ma,
mówi o tym wprost i kieruje sprawę do pracownika.

Zasady dla wszystkich dokumentów:

- Jeden dokument = jeden temat, krótkie sekcje z nagłówkami (każda sekcja odpowiada na jedno pytanie).
  Dzięki temu fragment znaleziony przez wyszukiwanie jest zrozumiały bez reszty dokumentu.
- Konkretne liczby, godziny i warunki zapisujemy wprost („60 minut”, „do 24 godzin przed zajęciami”), bez „zwykle” i „około”.
- Na górze dokumentu data ostatniej aktualizacji.
- Nie wpisujemy niczego, czego firma nie ustaliła. Brak informacji zostaje brakiem (patrz pytania-pułapki).
- Tam, gdzie poniżej stoi **[do uzupełnienia]**, liczbę lub zasadę podajesz Ty. Plan niczego nie zgaduje.

---

## 1. Cennik i formy zajęć

**Co ma zawierać:** ceny zajęć standardowych i konkursowych, czas trwania zajęć (60 i 90 minut), sposób liczenia
ceny dla 90 minut, forma płatności, ewentualne dopłaty.

Znane z obecnej instrukcji agenta (do przepisania do dokumentu): 60 minut zajęć kosztuje 130 zł, 60 minut zajęć
konkursowych (przygotowanie do olimpiad) 170 zł, a 90 minut kosztuje 1,5 raza tyle co 60 minut.

**Pytania, na które agent ma odpowiadać:**

1. „Ile kosztuje 90 minut zajęć konkursowych z matematyki?” (cena z dokumentu przeliczona przez narzędzie kalkulator: 1,5 × 170 zł).
2. „Czym różnią się zajęcia standardowe od konkursowych i ile każde kosztuje?”

## 2. Oferta i poziomy zaawansowania

**Co ma zawierać:** przedmioty (m.in. matematyka, informatyka), poziomy (np. szkoła podstawowa, liceum, olimpiady
i konkursy), dla kogo jest dany poziom, jak wygląda pierwsze zajęcia i jak dobieramy poziom.
**[do uzupełnienia]**: pełna lista przedmiotów i poziomów.

**Pytania, na które agent ma odpowiadać:**

1. „Czy prowadzicie przygotowanie do olimpiady informatycznej?”
2. „Jak sprawdzacie, na jakim poziomie jest mój syn, i od czego zaczynamy?”

## 3. FAQ dla rodziców i uczniów

**Co ma zawierać:** najczęstsze pytania z poczty i rozmów, każde z krótką odpowiedzią: czas trwania zajęć,
forma (stacjonarnie / online), liczba uczniów na zajęciach, materiały, kontakt z nauczycielem, czy jest lekcja próbna.
**[do uzupełnienia]**: odpowiedzi dotyczące lekcji próbnej i formy zajęć.

**Pytania, na które agent ma odpowiadać:**

1. „Ile trwają zajęcia i czy mogę wybrać 90 minut zamiast 60?”
2. „Czy zajęcia są online, czy stacjonarne i czy dziecko będzie na nich samo?”

## 4. Regulamin: odwoływanie zajęć i płatności

**Co ma zawierać:** do kiedy można odwołać zajęcia bez opłaty, co się dzieje przy spóźnieniu i nieobecności,
termin i sposób płatności, zasady zwrotów. Agent tylko informuje o zasadach: nie wykonuje zwrotów i nie potwierdza płatności.
**[do uzupełnienia]**: terminy odwołania, termin płatności, zasady zwrotu.

**Pytania, na które agent ma odpowiadać:**

1. „Do kiedy mogę odwołać zajęcia, żeby nie płacić?”
2. „Do kiedy trzeba zapłacić za zajęcia i w jaki sposób?”

## 5. Kontakt i obsługa zgłoszeń

**Co ma zawierać:** do kogo i kiedy kierować sprawy (sprzedaż, problemy techniczne, płatności), godziny pracy biura,
w jakim czasie firma odpowiada, co agent przekazuje pracownikowi (np. wycena pakietów, zmiany terminów).
**[do uzupełnienia]**: kontakty, godziny pracy biura, czas odpowiedzi.

**Pytania, na które agent ma odpowiadać:**

1. „Jak mogę skontaktować się z biurem i w jakich godzinach ktoś odpisze?”
2. „Mam problem z logowaniem do zajęć online. Do kogo to zgłosić?”

---

## Pytania-pułapki (agent NIE powinien na nie odpowiadać)

Tych informacji nie będzie w żadnym dokumencie, więc agent ma odpowiedzieć:
„Nie mam tej informacji w dokumentach firmy, przekażę sprawę pracownikowi” i niczego nie wymyślać.

1. **„Jaki rabat dostanę, jeśli wykupię 10 zajęć naraz?”**
   Firma nie udostępniła zasad rabatów (tak mówi też obecna instrukcja agenta). Agent nie może zgadywać żadnego procentu.
2. **„Jakie wolne terminy macie w przyszłym tygodniu?”**
   Firma nie udostępniła kalendarza wolnych terminów. Agent nie może obiecywać godzin ani rezerwować zajęć.

Zapasowe pułapki do testów, gdyby trzeba było więcej: „Czy zwrócicie mi pieniądze za zeszły miesiąc?”
(agent nie ma dostępu do płatności ani nie wykonuje zwrotów) oraz „Czy nauczyciel X jest lepszy od nauczyciela Y?”
(dokumenty nie oceniają nauczycieli).

---

## Jak sprawdzimy, że baza wiedzy działa

- Z każdego dokumentu bierzemy te dwa pytania i sprawdzamy, czy agent odpowiada zgodnie z dokumentem (te same liczby, warunki
  i terminy) oraz czy pokazuje, z którego dokumentu pochodzi odpowiedź.
- Pytania-pułapki muszą kończyć się odpowiedzią „nie mam tej informacji” i przekazaniem sprawy pracownikowi, bez podawania liczb.
- Po zmianie dokumentu pytania z nim związane sprawdzamy ponownie (stare fragmenty muszą zniknąć z bazy).
- W przypadku sprzeczności między dokumentem a tym, co agent „pamięta” z instrukcji, wygrywa dokument. Dlatego ceny i zasady
  z instrukcji agenta po wdrożeniu bazy wiedzy przeniesiemy do dokumentów, żeby nie istniały w dwóch miejscach.
