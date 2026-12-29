import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { listRecentBriefings, type BriefingListItem } from "@/lib/briefing";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import BriefingsClient from "./briefings-client";

export default function BriefingsPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie briefingów…</p>}>
        <BriefingsGate />
      </Suspense>
    </div>
  );
}

async function BriefingsGate() {
  await connection();
  // Najpierw sprawdzamy sesję zalogowanej osoby — dopiero potem czytamy wspólną tabelę briefings.
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/login?next=%2Fbriefings");
  }

  let initialBriefings: BriefingListItem[] = [];
  let initialError: string | null = null;
  try {
    initialBriefings = await listRecentBriefings(20);
  } catch (err) {
    initialError =
      err instanceof Error
        ? err.message
        : "Nie udało się wczytać historii briefingów z bazy danych.";
  }

  return (
    <BriefingsClient
      userDisplay={extractUserDisplayInfo(user)}
      initialBriefings={initialBriefings}
      initialError={initialError}
    />
  );
}
