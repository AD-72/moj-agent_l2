// Dane konta pokazywane w nagłówku (bez importów serwerowych: używają ich komponenty w przeglądarce).
// Tylko to, co potrzeba do wyświetlenia: nigdy identyfikator użytkownika ani tokeny.
export type AccountInfo = {
  email: string;
  // Imię i nazwisko z konta Google (puste przy logowaniu e-mailem).
  name: string;
  // Adres obrazka (https) z konta Google; pusty, gdy konto nie ma avatara.
  avatarUrl: string;
};
