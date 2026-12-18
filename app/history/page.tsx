import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { listConversations, type ConversationSummary } from "@/lib/conversations";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import HistoryClient from "./history-client";

export default function HistoryPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie historii…</p>}>
        <HistoryGate />
      </Suspense>
    </div>
  );
}

// Sesję i listę rozmów z Supabase sprawdzamy wyłącznie na serwerze za <Suspense>.
async function HistoryGate() {
  await connection();
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
    redirect("/login?next=%2Fhistory");
  }
  const { supabase, user } = auth;

  let conversations: ConversationSummary[] = [];
  let initialError: string | null = null;

  if (!isPublicSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      conversations = await listConversations(supabase);
    } catch (error) {
      console.error("Błąd ładowania historii (/history):", error);
      initialError = "Nie udało się pobrać listy zapisanych rozmów z Supabase.";
    }
  }

  return (
    <HistoryClient
      userDisplay={extractUserDisplayInfo(user)}
      initialConversations={conversations}
      initialError={initialError}
    />
  );
}
