import { Suspense } from "react";
import { connection } from "next/server";
import { getProfile } from "@/lib/profile";
import type { UserProfile } from "@/lib/profile-shared";
import { hasValidSession, isAuthConfigured } from "@/lib/session";
import { isSupabaseConfigured } from "@/lib/supabase";
import LoginForm from "../login-form";
import styles from "../page.module.css";
import ProfileClient from "./profile-client";

export default function ProfilePage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie profilu…</p>}>
        <ProfileGate />
      </Suspense>
    </main>
  );
}

// Sesję i profil z Supabase sprawdzamy wyłącznie na serwerze za <Suspense>.
async function ProfileGate() {
  await connection();
  if (!(await hasValidSession())) {
    return <LoginForm configured={isAuthConfigured()} />;
  }

  let profile: UserProfile = { id: null, name: null, preferences: {} };
  let initialError: string | null = null;

  if (!isSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw SUPABASE_URL i SUPABASE_SECRET_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      profile = await getProfile();
    } catch (error) {
      console.error("Błąd odczytu profilu (/profile):", error);
      initialError = "Nie udało się pobrać profilu użytkownika z Supabase.";
    }
  }

  return <ProfileClient initialProfile={profile} initialError={initialError} />;
}
