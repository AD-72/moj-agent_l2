import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { isAdmin } from "@/lib/admin";
import { accountOf, getAuthUser } from "@/lib/auth";
import { logSecurityEvent } from "@/lib/security-log";
import styles from "../page.module.css";
import Upload from "./upload";

export const metadata: Metadata = {
  title: "Baza wiedzy",
  description: "Dodawanie dokumentów do bazy wiedzy agenta.",
};

export default function UploadPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak strona główna: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji pokazujemy formularz hasła, a dokumenty nigdy nie są zapisywane.
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  // Dokumenty dodaje tylko administrator (ADMIN_EMAILS). Pozostali widzą „Brak dostępu” i formularz w ogóle się nie ładuje.
  if (!isAdmin(user)) {
    await logSecurityEvent(user, "brak dostępu", "strona /upload bez uprawnień administratora");
    return (
      <section>
        <h1 className={styles.title}>Brak dostępu</h1>
        <p className={styles.subtitle}>Dodawanie dokumentów do bazy wiedzy jest dostępne tylko dla administratora.</p>
        <p>
          <Link href="/" className={styles.headerLink}>
            ← Wróć do czatu
          </Link>
        </p>
      </section>
    );
  }
  return <Upload account={accountOf(user)} />;
}
