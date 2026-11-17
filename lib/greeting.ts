// Powitanie na początku nowej rozmowy (bez importów serwerowych: używa go czat w przeglądarce).
// - imię w profilu: powitanie po imieniu,
// - brak imienia i działa zapis profilu: zwykłe powitanie i pytanie, jak zwracać się do użytkownika,
// - zapis profilu wyłączony (brak bazy): zwykłe powitanie bez pytania, bo imienia i tak nie dałoby się zapamiętać.

export const GREETING_ID_PREFIX = "greeting-";

export function greetingText(name: string | null | undefined, canRemember: boolean): string {
  const clean = name?.trim();
  if (clean) return `Cześć, ${clean}! Miło Cię widzieć. W czym mogę dzisiaj pomóc?`;
  if (canRemember) return "Cześć! Jestem asystentem Pracowni z Oknem na Świat. W czym mogę pomóc? I jeszcze jedno: jak mam się do Ciebie zwracać?";
  return "Cześć! Jestem asystentem Pracowni z Oknem na Świat. W czym mogę pomóc?";
}
