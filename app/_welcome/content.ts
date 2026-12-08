import { EXAMPLE_QUESTION, PRODUCT_NAME } from "@/lib/landing-content";

// Teksty strony powitalnej. Zasady z PRODUKT.md: spokojnie i rzeczowo, bez żargonu, bez wykrzykników i bez obietnic bez pokrycia.
// Każde zdanie o możliwościach agenta jest sprawdzone względem kodu aplikacji (opis przy każdej pozycji).
// Nie ma tu wymyślonych opinii, liczb użytkowników, logotypów firm ani cen.

export const META = {
  title: `${PRODUCT_NAME}: plan dnia według ważności`,
  description:
    "Wklej listę zadań, a Pomocnik biura ułoży z niej plan dnia według ważności. Dla pracowników biur w placówkach oświatowych.",
};

// 1. Góra strony
export const HERO = {
  // Dla kogo (PRODUKT.md): pracownik biura w placówce oświatowej.
  eyebrow: "Dla pracownika biura w placówce oświatowej",
  line1: "Lista zadań w kolejności,",
  line2: "w jakiej warto je robić.",
  // Czat układa z wklejonej listy plan dnia od najważniejszego zadania i podpowiada, co oddać współpracownikowi (lib/system-prompt.ts, „Plan dnia i tygodnia”).
  lead: "Pomocnik biura porządkuje zadania według ważności i układa z nich plan na dziś. Ty zaczynasz od pierwszego punktu.",
  cta: "Zacznij za darmo",
  // Logowanie: e-mail z hasłem albo konto Google (app/login).
  note: "Wystarczy adres e-mail albo konto Google.",
  login: "Mam już konto",
};

// Przykład rozmowy „pisany” na oczach odwiedzającego. To zwykły tekst na stronie, podpisany słowem „Przykład”.
// Odpowiedź jest zgodna z tym, co agent robi: bez listy zadań prosi o nią i o godziny pracy (sprawdzone na prawdziwym modelu).
export const DEMO = {
  label: "Przykład",
  title: `Rozmowa z agentem „${PRODUCT_NAME}”`,
  question: EXAMPLE_QUESTION,
  answer:
    "Wklej listę zadań w jednym ciągu i napisz, w jakich godzinach pracujesz. Ułożę je od najważniejszego, przy każdym napiszę krótko dlaczego, a na końcu wskażę to, co warto oddać współpracownikowi.",
};

// 2. Problem i rezultat
export const PROBLEM = {
  title: "Od listy do kolejności",
  todayLabel: "Dziś",
  today: "Zadań przybywa szybciej, niż da się je zrobić. Każde wygląda na pilne i trudno wybrać, od którego zacząć.",
  withLabel: "Z agentem",
  withParts: [
    "Wklejasz zadania jednym ciągiem. Dostajesz ",
    "plan dnia",
    ": zadania ułożone według ważności, a to, co się nie zmieściło, możesz oddać współpracownikowi.",
  ],
};

// 3. Trzy rzeczy, które agent potrafi (tylko te, które działają w kodzie)
export const FEATURES = {
  title: "Trzy rzeczy, w których agent pomaga",
  items: [
    {
      number: "01",
      title: "Kolejność według ważności",
      // Czat: instrukcja „Plan dnia i tygodnia”; narzędzia czas i swieta pomagają z datami i dniami wolnymi.
      text: "Wklej zadania jednym ciągiem i napisz, kiedy pracujesz. Agent układa plan dnia od najważniejszego zadania i krótko mówi, dlaczego jest na tym miejscu.",
    },
    {
      number: "02",
      title: "Pamięta Twój kalendarz pracy",
      // Narzędzie zapiszProfil zapisuje godziny pracy i stałe terminy (sprawdzone na prawdziwym modelu); profil można poprawić lub wyczyścić (/profile).
      text: "Powiedz raz, w jakich godzinach pracujesz i jakie masz stałe terminy. Agent to zapisze i uwzględni w kolejnych planach. W profilu możesz to w każdej chwili poprawić albo usunąć.",
    },
    {
      number: "03",
      title: "Porządkuje maile",
      // Strona „Triage maili”: do 10 wklejonych maili, wynik od najwyższego priorytetu, szkice odpowiedzi, niczego nie wysyła.
      text: "Wklej do dziesięciu maili naraz. Agent ułoży je od najpilniejszych i podpowie szkice odpowiedzi. Niczego nie wysyła.",
    },
  ],
  // Poranny briefing: w dni robocze (vercel.json), zapisany w tabeli i widoczny w zakładce „Briefingi”; nie jest wysyłany e-mailem.
  extraLabel: "Poranny briefing",
  extra: "W dni robocze rano w zakładce „Briefingi” czeka krótkie podsumowanie: pogoda, kursy walut i wiadomości z wybranego tematu.",
};

// 4. Jak to działa w trzech krokach
export const STEPS = {
  title: "Jak zacząć",
  items: [
    { number: "1", title: "Załóż konto", text: "Wystarczy e-mail i hasło albo konto Google." },
    // Po zalogowaniu czat pokazuje przykład do kliknięcia (app/chat.tsx).
    { number: "2", title: "Kliknij przykład", text: "W czacie czeka gotowe pytanie. Jedno kliknięcie i widzisz, jak agent odpowiada." },
    { number: "3", title: "Zadaj własne pytanie", text: "Wklej swoje zadania i napisz, kiedy pracujesz." },
  ],
};

// 5. Dla kogo (odbiorca z PRODUKT.md: pracownik biura w placówce oświatowej)
export const AUDIENCE = {
  title: "Dla pracownika biura w placówce oświatowej",
  items: [
    { label: "Poniedziałek rano", text: "Skrzynka pełna, lista zadań długa i nie wiadomo, od czego zacząć." },
    { label: "Dzień pełen spraw", text: "Telefony do rodziców, dokumenty i zamówienia w jednym dniu, a czasu mało." },
    { label: "Wszystko jest pilne", text: "Część zadań mógłby wziąć współpracownik, ale trzeba zdecydować, które." },
  ],
};

// 6. Pytania i odpowiedzi (tylko to, co wynika z kodu)
export const FAQ = {
  title: "Pytania i odpowiedzi",
  items: [
    {
      q: "Co dzieje się z moimi danymi?",
      // Rozmowy i profil są przypisane do konta (RLS); treść wiadomości idzie do dostawcy modelu (OpenRouter); numery PESEL i kart są odrzucane (lib/input-guard.ts).
      a: "Każde konto ma własne rozmowy i własny profil. Treść wiadomości trafia do zewnętrznej usługi sztucznej inteligencji, która pisze odpowiedź. Agent nie przyjmuje numerów PESEL ani kart płatniczych. Profil możesz w każdej chwili poprawić albo wyczyścić.",
    },
    {
      q: "Jakie są limity?",
      // RATE_LIMIT_PER_HOUR (domyślnie 50), DAILY_TOKEN_LIMIT (dzienny, od północy czasu polskiego), MAX_MESSAGE_LENGTH 4000 znaków.
      a: "Jedna wiadomość może mieć do 4000 znaków. Każde konto ma limit próśb: domyślnie 50 na godzinę oraz dzienny limit pracy agenta, który odnawia się o północy czasu polskiego. Gdy go osiągniesz, agent pokaże komunikat i powie, kiedy możesz wrócić.",
    },
    {
      q: "Czy muszę coś instalować?",
      a: "Nie. Agent działa w przeglądarce, na komputerze i na telefonie. Wystarczy konto.",
    },
    {
      q: "Czy agent coś wysyła w moim imieniu?",
      // Instrukcja: nie wysyła wiadomości, nie ma dostępu do poczty ani zewnętrznych systemów (sprawdzone na prawdziwym modelu).
      a: "Nie. Agent przygotowuje plany, listy i szkice odpowiedzi, a wysyłasz je Ty. Nie ma dostępu do Twojej poczty ani do zewnętrznych systemów.",
    },
  ],
};

// 7. Dół strony
export const FINAL = {
  title: "Zacznij od jednej listy zadań.",
  cta: HERO.cta,
  footer: "Agent dla pracowników biur w placówkach oświatowych.",
  login: "Zaloguj się",
};

// Do testu tonu i prawdziwości (scripts/test-landing.mjs): wszystkie teksty widoczne na stronie.
export function allTexts(): string[] {
  const out: string[] = [
    META.title, META.description,
    HERO.eyebrow, HERO.line1, HERO.line2, HERO.lead, HERO.cta, HERO.note, HERO.login,
    DEMO.label, DEMO.title, DEMO.question, DEMO.answer,
    PROBLEM.title, PROBLEM.todayLabel, PROBLEM.today, PROBLEM.withLabel, PROBLEM.withParts.join(""),
    FEATURES.title, FEATURES.extraLabel, FEATURES.extra,
    STEPS.title, AUDIENCE.title, FAQ.title, FINAL.title, FINAL.cta, FINAL.footer, FINAL.login,
  ];
  for (const f of FEATURES.items) out.push(f.title, f.text);
  for (const s of STEPS.items) out.push(s.title, s.text);
  for (const a of AUDIENCE.items) out.push(a.label, a.text);
  for (const f of FAQ.items) out.push(f.q, f.a);
  return out;
}
