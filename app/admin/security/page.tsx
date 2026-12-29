import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import { getSecurityDashboardData, logSecurityEvent } from "@/lib/security-store";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import AppShell from "../../app-shell";
import styles from "../../page.module.css";
import SecurityClient from "./security-client";

export default function SecurityAdminPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie panelu bezpieczeństwa…</p>}>
        <SecurityGate />
      </Suspense>
    </div>
  );
}

// Dostęp weryfikowany wyłącznie po stronie serwera za <Suspense>.
async function SecurityGate() {
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Fadmin%2Fsecurity");
  }

  const userDisplay = extractUserDisplayInfo(user);

  if (!isAdminEmail(user.email)) {
    await logSecurityEvent({
      userId: user.id,
      userEmail: user.email ?? null,
      kind: "brak dostępu",
      reason: "Próba wejścia na /admin/security bez uprawnień administratora",
    });
    return (
      <AppShell userEmail={user.email} userDisplay={userDisplay}>
        <section className={styles.securityCard} aria-label="Brak dostępu">
          <h1 className={styles.title}>Brak dostępu</h1>
          <p className={styles.error} role="alert">
            Panel bezpieczeństwa jest dostępny wyłącznie dla administratora.
          </p>
        </section>
      </AppShell>
    );
  }

  let initialData = null;
  let initialError: string | null = null;
  try {
    initialData = await getSecurityDashboardData();
  } catch (error) {
    console.error("Błąd ładowania /admin/security:", error);
    initialError =
      error instanceof Error
        ? error.message
        : "Nie udało się pobrać danych bezpieczeństwa z Supabase.";
  }

  return (
    <SecurityClient
      userEmail={user.email}
      userDisplay={userDisplay}
      initialData={initialData}
      initialError={initialError}
    />
  );
}
