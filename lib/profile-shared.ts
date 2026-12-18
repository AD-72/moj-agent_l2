export interface UserProfile {
  id: number | null;
  name: string | null;
  preferences: Record<string, string>;
}

export const PRACOWNIA_PREFERENCE_DEFS = {
  preferowany_typ_zajec: {
    label: "Preferowany typ zajęć",
    options: [
      { value: "korepetycje", label: "Korepetycje (130 zł / 60 min)" },
      { value: "egzaminacyjne", label: "Przygotowanie do egzaminów (160 zł / 60 min)" },
      { value: "konkursy_i_olimpiady", label: "Konkursy i olimpiady (170 zł / 60 min)" },
    ],
  },
  preferowany_czas_min: {
    label: "Preferowana długość zajęć",
    options: [
      { value: "60", label: "60 minut" },
      { value: "90", label: "90 minut" },
    ],
  },
  wojewodztwo: {
    label: "Województwo (dla terminów ferii)",
    placeholder: "np. mazowieckie",
  },
} as const;

const KNOWN_PREFERENCE_LABELS: Record<string, string> = {
  preferowany_typ_zajec: "Preferowany typ zajęć",
  preferowany_czas_min: "Preferowana długość zajęć (min)",
  wojewodztwo: "Województwo",
  miasto: "Miasto",
  ulubione_jedzenie: "Ulubione jedzenie",
  styl_odpowiedzi: "Styl odpowiedzi",
};

export function labelForPreferenceKey(key: string): string {
  return KNOWN_PREFERENCE_LABELS[key] ?? key;
}

export function buildGreetingText(name: string | null, hasPreferences = false): string {
  const trimmed = name?.trim();
  if (trimmed) {
    return `Cześć, ${trimmed}! W czym mogę Ci dziś pomóc w Pracowni z Oknem na Świat?`;
  }
  if (!hasPreferences) {
    return "Dzień dobry! Jestem asystentem biura Pracowni z Oknem na Świat — pomagam przygotowywać szkice odpowiedzi do klientów, wyceniać zajęcia i sprawdzać bazę wiedzy oraz ferie. Na początek powiedz mi: jak mam się do Ciebie zwracać oraz jaki rodzaj zajęć (korepetycje, egzaminacyjne, konkursy/olimpiady; 60 lub 90 min) i województwo obsługujesz najczęściej?";
  }
  return "Dzień dobry! W czym mogę Ci dziś pomóc w Pracowni z Oknem na Świat?";
}
