import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import LoginForm from "../login-form";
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
  if (await hasValidSession()) return <Profile />;
  return <LoginForm configured={isAuthConfigured()} />;
}
