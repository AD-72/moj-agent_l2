import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import styles from "../page.module.css";
import EmailTriage from "./email-triage";

export const metadata: Metadata = {
  title: "Triage maili",
  description: "Sortowanie wklejonych maili i szkice odpowiedzi.",
};

export default function EmailTriagePage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak pozostałe strony: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji przenosimy na /login, a maile nigdy nie trafiają do modelu.
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <EmailTriage account={accountOf(user)} />;
}
