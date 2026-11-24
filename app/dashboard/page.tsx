import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import styles from "../page.module.css";
import Dashboard from "./dashboard";

export const metadata: Metadata = {
  title: "Asystent podróży",
  description: "Pogoda, waluta, święta, Wikipedia i czas dla wybranego miasta.",
};

export default function DashboardPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak strona główna: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji pokazujemy formularz hasła, a dane panelu nigdy nie są pobierane.
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <Dashboard account={accountOf(user)} />;
}
