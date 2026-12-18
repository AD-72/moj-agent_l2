import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import DashboardClient from "./dashboard-client";

export default function DashboardPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie…</p>}>
        <DashboardGate />
      </Suspense>
    </div>
  );
}

// Sesję sprawdzamy po stronie serwera za <Suspense> (Cache Components).
async function DashboardGate() {
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Fdashboard");
  }
  return <DashboardClient userDisplay={extractUserDisplayInfo(user)} />;
}
