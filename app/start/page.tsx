import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import LandingPage from "../landing-page";
import styles from "../page.module.css";

export const metadata: Metadata = {
  title: "Strona powitalna — Asystent Pracowni z Oknem na Świat",
  description:
    "Podgląd strony powitalnej Asystenta Pracowni z Oknem na Świat dostępny także po zalogowaniu.",
};

export default function StartPage() {
  return (
    <Suspense fallback={<p className={styles.waitingCenter}>Ładowanie strony powitalnej…</p>}>
      <StartGate />
    </Suspense>
  );
}

async function StartGate() {
  await connection();
  const user = await getAuthenticatedUser();
  return <LandingPage isLoggedIn={Boolean(user)} />;
}
