// Powitanie na początku nowej rozmowy (bez importów serwerowych: używa go czat w przeglądarce).
// - pierwsze wejście = profil bez żadnych zapamiętanych faktów (może mieć samo imię, np. z konta Google) i działa zapis
//   profilu: powitanie (po imieniu, gdy imię jest znane), jedno zdanie o tym, w czym agent pomaga, i dwa pytania
//   (kurs, liczba zajęć), na które odpowiedzi trafiają do profilu tej osoby,
// - profil ma już fakty (np. odpowiedzi z pierwszego wejścia): powitanie po imieniu albo zwykłe, bez pytań,
// - zapis profilu wyłączony (brak bazy): powitanie bez pytań, bo odpowiedzi i tak nie dałoby się zapamiętać.

export const GREETING_ID_PREFIX = "greeting-";

// Dwa pytania pierwszego wejścia. Serwer rozpoznaje po nich, że ma zapisać odpowiedzi w profilu.
export const ONBOARDING_QUESTION_COURSE = "Jaki kurs Cię interesuje?";
export const ONBOARDING_QUESTION_LESSONS = "Ile zajęć chcesz zamówić?";

// Nazwy faktów w profilu, pod którymi zapisujemy odpowiedzi na te pytania.
export const ONBOARDING_FACT_COURSE = "kurs";
export const ONBOARDING_FACT_LESSONS = "liczba_zajec";

export type GreetingProfile = {
  name?: string | null;
  preferences?: Record<string, unknown> | null;
};

export function isOnboardingGreeting(text: string): boolean {
  return text.includes(ONBOARDING_QUESTION_COURSE) && text.includes(ONBOARDING_QUESTION_LESSONS);
}

// Pierwsze wejście: profil nie ma jeszcze żadnych faktów (samo imię z konta Google tego nie zmienia).
export function isProfileEmpty(profile: GreetingProfile | null | undefined): boolean {
  return Object.keys(profile?.preferences ?? {}).length === 0;
}

export function greetingText(profile: GreetingProfile | null | undefined, canRemember: boolean): string {
  const name = profile?.name?.trim();
  if (canRemember && isProfileEmpty(profile)) {
    return (
      `${name ? `Cześć, ${name}!` : "Cześć!"} Jestem Pracownikiem biurowym Pracowni z Oknem na Świat i pomagam w sprawach kursów oraz zamawiania zajęć. ` +
      `Na początek dwa pytania: ${ONBOARDING_QUESTION_COURSE} ${ONBOARDING_QUESTION_LESSONS}`
    );
  }
  if (name) return `Cześć, ${name}! Miło Cię widzieć. W czym mogę dzisiaj pomóc?`;
  return "Cześć! Miło Cię widzieć. W czym mogę dzisiaj pomóc?";
}
