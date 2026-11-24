import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import styles from "../page.module.css";
import Profile from "./profile";

export const metadata: Metadata = {
  title: "Profil",
  description: "Co asystent o Tobie pamięta: imię i preferencje.",
};

export default function ProfilePage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak strona główna: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji pokazujemy formularz hasła, a profil nigdy nie jest pobierany.
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <Profile account={accountOf(user)} />;
}
