import { Suspense } from "react";
import { connection } from "next/server";
import type { ChatMessage } from "@/lib/chat-types";
import { loadConversation, loadLatestConversation } from "@/lib/conversations";
import { getProfile } from "@/lib/profile";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";
import LoginForm from "./login-form";
import styles from "./page.module.css";
import Workspace from "./workspace";

type HomeSearchParams = Promise<{ c?: string | string[] }>;

export default function Home({ searchParams }: { searchParams: HomeSearchParams }) {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Sesję i rozmowę z Supabase czytamy po stronie serwera, za <Suspense> (wymaga tego Cache Components).
async function Gate({ searchParams }: { searchParams: HomeSearchParams }) {
  await connection();
  if (!(await hasValidSession())) {
    return <LoginForm configured={isAuthConfigured()} />;
  }

  const resolvedParams = await searchParams;
  const rawC = Array.isArray(resolvedParams.c) ? resolvedParams.c[0] : resolvedParams.c;

  let initialConversationId: number | null = null;
  let initialMessages: ChatMessage[] = [];
  let initialProfileName: string | null = null;
  let dbWarning: string | null = null;

  if (isSupabaseConfigured()) {
    try {
      const profile = await getProfile();
      initialProfileName = profile.name;
    } catch (error) {
      console.error("Błąd odczytu profilu z Supabase:", error);
    }

    try {
      if (rawC === "new") {
        initialConversationId = null;
        initialMessages = [];
      } else if (rawC && /^\d+$/.test(rawC)) {
        const requestedId = Number.parseInt(rawC, 10);
        const loaded = requestedId > 0 ? await loadConversation(requestedId) : null;
        if (loaded) {
          initialConversationId = loaded.id;
          initialMessages = loaded.messages;
        } else {
          dbWarning = "Nie znaleziono wybranej rozmowy — rozpoczęto nową.";
        }
      } else {
        const latest = await loadLatestConversation();
        if (latest) {
          initialConversationId = latest.id;
          initialMessages = latest.messages;
        }
      }
    } catch (error) {
      console.error("Błąd odczytu rozmowy z Supabase:", error);
      dbWarning =
        "Nie udało się wczytać historii rozmów z bazy danych. Sprawdź tabele w Supabase.";
    }
  }

  const chatKey = rawC === "new" ? "new" : String(initialConversationId ?? "empty");

  return (
    <Workspace
      chatKey={chatKey}
      initialConversationId={initialConversationId}
      initialMessages={initialMessages}
      initialProfileName={initialProfileName}
      dbWarning={dbWarning}
    />
  );
}
