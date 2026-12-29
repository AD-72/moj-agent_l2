import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getAdminDashboardData } from "@/lib/admin-analytics";
import { logSecurityEvent } from "@/lib/security-store";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import AdminDashboardClient from "./admin-dashboard-client";

export default function AdminDashboardPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie panelu administratora…</p>}>
        <AdminDashboardGate />
      </Suspense>
    </div>
  );
}

async function AdminDashboardGate() {
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Fadmin%2Fdashboard");
  }

  const userDisplay = extractUserDisplayInfo(user);

  if (!isAdminEmail(user.email)) {
    await logSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wejścia na /admin/dashboard bez uprawnień administratora",
    });
    return (
      <AppShell userEmail={user.email} userDisplay={userDisplay}>
        <section className={styles.securityCard} aria-label="Brak dostępu">
          <h1 className={styles.title}>Brak dostępu</h1>
          <p className={styles.error} role="alert">
            Panel administratora jest dostępny wyłącznie dla osób z listy ADMIN_EMAILS.
          </p>
        </section>
      </AppShell>
    );
  }

  let initialData = null;
  let initialError: string | null = null;
  try {
    initialData = await getAdminDashboardData(7);
  } catch (error) {
    console.error("Błąd ładowania /admin/dashboard:", error);
    initialError =
      error instanceof Error
        ? error.message
        : "Nie udało się pobrać statystyk panelu administratora.";
  }

  return (
    <AdminDashboardClient
      userEmail={user.email}
      userDisplay={userDisplay}
      initialData={initialData}
      initialError={initialError}
    />
  );
}
