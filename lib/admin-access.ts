import "server-only";
import { isAdmin } from "@/lib/admin";
import { getAuthUser, type AuthUser } from "@/lib/auth";
import { logSecurityEvent } from "@/lib/security-log";

// Dostęp do panelu administratora (/admin/…). JEDNO miejsce, z którego korzystają strony i akcje panelu.
// Zasada jak w /admin/security: tylko zalogowana osoba z ADMIN_EMAILS (potwierdzony e-mail), sprawdzana na serwerze
// na zweryfikowanej sesji (getUser pyta Supabase Auth), nigdy na podstawie czegokolwiek, co przysłała przeglądarka.
// Funkcje czytające dane panelu (lib/admin-data.ts) i zmieniające konta (lib/account-block.ts) wymagają AdminSession,
// więc nie da się ich wywołać bez przejścia przez to sprawdzenie. Konto spoza listy zostawia ślad „brak dostępu”.

declare const adminBrand: unique symbol;
export type AdminSession = { readonly [adminBrand]: true; readonly user: AuthUser };

export type AdminPageAccess =
  | { status: "anonymous" }
  | { status: "denied"; user: AuthUser }
  | { status: "admin"; session: AdminSession; user: AuthUser };

// Strona: brak sesji (przekieruj na /login), konto bez uprawnień (pokaż „Brak dostępu”) albo administrator.
export async function checkAdminPage(path: string): Promise<AdminPageAccess> {
  const user = await getAuthUser();
  if (!user) return { status: "anonymous" };
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", `strona ${path} bez uprawnień administratora`);
    return { status: "denied", user };
  }
  return { status: "admin", session: { user } as AdminSession, user };
}

// Akcja panelu (Server Function): wywołuje ją każdy, kto zna jej adres, więc sprawdzamy uprawnienia przy każdym wywołaniu.
export async function requireAdminForAction(action: string): Promise<AdminSession | null> {
  const user = await getAuthUser();
  if (!user) return null;
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", `akcja ${action} bez uprawnień administratora`);
    return null;
  }
  return { user } as AdminSession;
}
