import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { listDocuments } from "@/lib/knowledge";
import type { DocumentSummary } from "@/lib/knowledge-chunking";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import UploadClient from "./upload-client";

export default function UploadPage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie bazy wiedzy…</p>}>
        <UploadGate />
      </Suspense>
    </div>
  );
}

// Sesję i dokumenty z Supabase sprawdzamy wyłącznie po stronie serwera za <Suspense>.
async function UploadGate() {
  await connection();
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
    redirect("/login?next=%2Fupload");
  }
  const { supabase, user } = auth;

  let documents: DocumentSummary[] = [];
  let initialError: string | null = null;

  if (!isPublicSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      documents = await listDocuments(supabase);
    } catch (error) {
      console.error("Błąd ładowania dokumentów (/upload):", error);
      initialError = "Nie udało się pobrać listy dokumentów z Supabase.";
    }
  }

  return (
    <UploadClient
      userDisplay={extractUserDisplayInfo(user)}
      initialDocuments={documents}
      initialError={initialError}
    />
  );
}
