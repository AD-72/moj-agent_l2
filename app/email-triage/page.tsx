import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import TriageClient from "./triage-client";

export default function EmailTriagePage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie triage…</p>}>
        <EmailTriageGate />
      </Suspense>
    </div>
  );
}

async function EmailTriageGate() {
  await connection();
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Femail-triage");
  }
  return <TriageClient userDisplay={extractUserDisplayInfo(user)} />;
}
