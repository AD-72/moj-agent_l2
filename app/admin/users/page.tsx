import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getAdminUsersData, type AdminUserRow } from "@/lib/admin-analytics";
import { logSecurityEvent } from "@/lib/security-store";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import AdminUsersClient from "./admin-users-client";

export default function AdminUsersPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie listy użytkowników…</p>}>
        <AdminUsersGate />
      </Suspense>
    </div>
  );
}

async function AdminUsersGate() {
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Fadmin%2Fusers");
  }

  const userDisplay = extractUserDisplayInfo(user);

  if (!isAdminEmail(user.email)) {
    await logSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wejścia na /admin/users bez uprawnień administratora",
    });
    return (
      <AppShell userEmail={user.email} userDisplay={userDisplay}>
        <section className={styles.securityCard} aria-label="Brak dostępu">
          <h1 className={styles.title}>Brak dostępu</h1>
          <p className={styles.error} role="alert">
            Zarządzanie użytkownikami jest dostępne wyłącznie dla osób z listy ADMIN_EMAILS.
          </p>
        </section>
      </AppShell>
    );
  }

  let initialUsers: AdminUserRow[] = [];
  let initialError: string | null = null;
  try {
    initialUsers = await getAdminUsersData();
  } catch (error) {
    console.error("Błąd ładowania /admin/users:", error);
    initialError =
      error instanceof Error ? error.message : "Nie udało się pobrać listy kont użytkowników.";
  }

  return (
    <AdminUsersClient
      userEmail={user.email}
      userDisplay={userDisplay}
      initialUsers={initialUsers}
      initialError={initialError}
    />
  );
}
