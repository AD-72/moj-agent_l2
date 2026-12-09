import { Suspense } from "react";
import { connection } from "next/server";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import LoginForm from "../login-form";
import styles from "../page.module.css";
import DashboardClient from "./dashboard-client";

export default function DashboardPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <DashboardGate />
      </Suspense>
    </main>
  );
}

// Sesję sprawdzamy po stronie serwera za <Suspense> (Cache Components).
async function DashboardGate() {
  await connection();
  if (await hasValidSession()) return <DashboardClient />;
  return <LoginForm configured={isAuthConfigured()} />;
}
