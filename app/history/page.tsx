import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import LoginForm from "../login-form";
import styles from "../page.module.css";
import History from "./history";

export const metadata: Metadata = {
  title: "Historia rozmów",
  description: "Lista zapisanych rozmów z asystentem.",
};

export default function HistoryPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak strona główna: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji pokazujemy formularz hasła, a lista rozmów nigdy nie jest pobierana.
async function Gate() {
  await connection();
  if (await hasValidSession()) return <History />;
  return <LoginForm configured={isAuthConfigured()} />;
}
