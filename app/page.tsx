import { Suspense } from "react";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import Chat from "./chat";
import LoginForm from "./login-form";
import styles from "./page.module.css";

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
async function Gate() {
  if (await hasValidSession()) return <Chat />;
  return <LoginForm configured={isAuthConfigured()} />;
}
