// Administrator: osoba, której adres e-mail jest w zmiennej ADMIN_EMAILS (adresy po przecinku, wielkość liter bez znaczenia).
// Tylko administrator może dodawać dokumenty do bazy wiedzy. Sprawdzenie robi serwer (endpoint i strona) na podstawie
// zweryfikowanej sesji; przeglądarka dostaje najwyżej wynik „tak/nie” do pokazania linku. Gdy zmiennej nie ma lub jest pusta,
// nie ma żadnego administratora. Adres musi być potwierdzony (e-mail potwierdzony albo konto Google).

export function parseAdminEmails(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email !== "");
}

export function isAdmin(user: { email: string; emailVerified: boolean }, raw: string | undefined = process.env.ADMIN_EMAILS): boolean {
  if (!user.emailVerified) return false;
  const email = user.email.trim().toLowerCase();
  return email !== "" && parseAdminEmails(raw).includes(email);
}

export const ADMIN_ONLY_TEXT = "Brak dostępu. Dodawanie dokumentów do bazy wiedzy jest dostępne tylko dla administratora.";
