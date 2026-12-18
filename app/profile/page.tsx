import { redirect } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getProfile } from "@/lib/profile";
import type { UserProfile } from "@/lib/profile-shared";
import { getAuthenticatedSupabaseContext, isPublicSupabaseConfigured } from "@/lib/supabase/server";
import { extractUserDisplayInfo } from "@/lib/user-display";
import styles from "../page.module.css";
import ProfileClient from "./profile-client";

export default function ProfilePage() {
  return (
    <div className={styles.pageRoot}>
      <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie profilu…</p>}>
        <ProfileGate />
      </Suspense>
    </div>
  );
}

// Sesję i profil z Supabase sprawdzamy wyłącznie na serwerze za <Suspense>.
async function ProfileGate() {
  await connection();
  const auth = await getAuthenticatedSupabaseContext();
  if (!auth) {
    redirect("/login?next=%2Fprofile");
  }
  const { supabase, user } = auth;

  let profile: UserProfile = { id: null, name: null, preferences: {} };
  let initialError: string | null = null;

  if (!isPublicSupabaseConfigured()) {
    initialError =
      "Brak konfiguracji Supabase: ustaw NEXT_PUBLIC_SUPABASE_URL i NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY w pliku .env.local i uruchom serwer ponownie.";
  } else {
    try {
      profile = await getProfile(supabase);
    } catch (error) {
      console.error("Błąd odczytu profilu (/profile):", error);
      initialError = "Nie udało się pobrać profilu użytkownika z Supabase.";
    }
  }

  return (
    <ProfileClient
      userDisplay={extractUserDisplayInfo(user)}
      initialProfile={profile}
      initialError={initialError}
    />
  );
}
