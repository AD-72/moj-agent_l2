import { Suspense } from "react";
import { connection } from "next/server";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import LoginForm from "./login-form";
import styles from "./page.module.css";
import Workspace from "./workspace";

export default function Home() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Sesję czytamy po stronie serwera, za <Suspense> (wymaga tego Cache Components).
// connection() kończy prerender: weryfikacja tokenu używa czasu (Date.now),
// więc musi działać wyłącznie przy prawdziwym żądaniu, nigdy w prefetchu.
async function Gate() {
  await connection();
  if (await hasValidSession()) return <Workspace />;
  return <LoginForm configured={isAuthConfigured()} />;
}
