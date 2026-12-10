import { Suspense } from "react";
import { connection } from "next/server";
import { listConversations, type ConversationSummary } from "@/lib/conversations";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";
import LoginForm from "../login-form";
import styles from "../page.module.css";
import HistoryClient from "./history-client";

export default function HistoryPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie historii…</p>}>
        <HistoryGate />
      </Suspense>
    </main>
  );
}

// Sesję i listę rozmów z Supabase sprawdzamy wyłącznie na serwerze za <Suspense>.
async function HistoryGate() {
  await connection();
  if (!(await hasValidSession())) {
    return <LoginForm configured={isAuthConfigured()} />;
  }

  let conversations: ConversationSummary[] = [];
  let initialError: string | null = null;

  if (!isSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      conversations = await listConversations();
    } catch (error) {
      console.error("Błąd ładowania historii (/history):", error);
      initialError = "Nie udało się pobrać listy zapisanych rozmów z Supabase.";
    }
  }

  return <HistoryClient initialConversations={conversations} initialError={initialError} />;
}
