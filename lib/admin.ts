// Wyłącznie serwerowa weryfikacja listy administratorów (zmienna ADMIN_EMAILS).
// Nigdy nie zwracaj ani nie loguj zawartości ADMIN_EMAILS do przeglądarki.
export function isAdminEmail(email: string | null | undefined): boolean {
  if (typeof window !== "undefined") return false;
  const cleanEmail = email?.trim().toLowerCase();
  if (!cleanEmail) return false;

  const rawList = process.env.ADMIN_EMAILS ?? "";
  const admins = rawList
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  if (admins.length === 0) return false;
  return admins.includes(cleanEmail);
}
