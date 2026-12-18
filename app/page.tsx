import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import { isValidConversationId, type ChatMessage } from "@/lib/chat-types";
import { loadConversation, loadLatestConversation } from "@/lib/conversations";
import { getProfile } from "@/lib/profile";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "./page.module.css";
import Workspace from "./workspace";

type HomeSearchParams = Promise<{ c?: string | string[]; tab?: string | string[] }>;

export default function Home({ searchParams }: { searchParams: HomeSearchParams }) {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

// Sesję i rozmowę z Supabase czytamy po stronie serwera, za <Suspense> (wymaga tego Cache Components).
async function Gate({ searchParams }: { searchParams: HomeSearchParams }) {
  await connection();
  const resolvedParams = await searchParams;
  const rawC = Array.isArray(resolvedParams.c) ? resolvedParams.c[0] : resolvedParams.c;
  const rawTab = Array.isArray(resolvedParams.tab) ? resolvedParams.tab[0] : resolvedParams.tab;

  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
    const query = new URLSearchParams();
    if (rawC) query.set("c", rawC);
    if (rawTab) query.set("tab", rawTab);
    const qs = query.toString();
    const safeNext = sanitizeNextPath(qs ? `/?${qs}` : "/");
    redirect(safeNext === "/" ? "/login" : `/login?next=${encodeURIComponent(safeNext)}`);
  }

  const { supabase, user } = auth;
  const initialTab = rawTab === "analysis" ? "analysis" : "chat";

  let initialConversationId: string | null = null;
  let initialMessages: ChatMessage[] = [];
  let initialProfileName: string | null = null;
  let initialHasProfile = false;
  let dbWarning: string | null = null;

  if (isPublicSupabaseConfigured()) {
    try {
      const profile = await getProfile(supabase);
      initialProfileName = profile.name;
      initialHasProfile = Boolean(profile.name || Object.keys(profile.preferences).length > 0);
    } catch (error) {
      console.error("Błąd odczytu profilu z Supabase:", error);
    }

    try {
      if (rawC === "new") {
        initialConversationId = null;
        initialMessages = [];
      } else if (isValidConversationId(rawC)) {
        const loaded = await loadConversation(rawC.trim(), supabase);
        if (loaded) {
          initialConversationId = loaded.id;
          initialMessages = loaded.messages;
        } else {
          dbWarning = "Nie znaleziono wybranej rozmowy — rozpoczęto nową.";
        }
      } else {
        const latest = await loadLatestConversation(supabase);
        if (latest) {
          initialConversationId = latest.id;
          initialMessages = latest.messages;
        }
      }
    } catch (error) {
      console.error("Błąd odczytu rozmowy z Supabase:", error);
      dbWarning =
        "Nie udało się wczytać historii rozmów z bazy danych. Sprawdź tabele i polityki RLS w Supabase.";
    }
  }

  const chatKey = `${user.id}:${rawC === "new" ? "new" : String(initialConversationId ?? "empty")}`;

  return (
    <Workspace
      userDisplay={extractUserDisplayInfo(user)}
      chatKey={chatKey}
      initialConversationId={initialConversationId}
      initialMessages={initialMessages}
      initialProfileName={initialProfileName}
      initialHasProfile={initialHasProfile}
      initialTab={initialTab}
      dbWarning={dbWarning}
    />
  );
}
