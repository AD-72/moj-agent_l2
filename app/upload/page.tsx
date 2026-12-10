import { Suspense } from "react";
import { connection } from "next/server";
import { listDocuments } from "@/lib/knowledge";
import type { DocumentSummary } from "@/lib/knowledge-chunking";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";
import LoginForm from "../login-form";
import styles from "../page.module.css";
import UploadClient from "./upload-client";

export default function UploadPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie bazy wiedzy…</p>}>
        <UploadGate />
      </Suspense>
    </main>
  );
}

// Sesję i dokumenty z Supabase sprawdzamy wyłącznie po stronie serwera za <Suspense>.
async function UploadGate() {
  await connection();
  if (!(await hasValidSession())) {
    return <LoginForm configured={isAuthConfigured()} />;
  }

  let documents: DocumentSummary[] = [];
  let initialError: string | null = null;

  if (!isSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      documents = await listDocuments();
    } catch (error) {
      console.error("Błąd ładowania dokumentów (/upload):", error);
      initialError = "Nie udało się pobrać listy dokumentów z Supabase.";
    }
  }

  return <UploadClient initialDocuments={documents} initialError={initialError} />;
}
