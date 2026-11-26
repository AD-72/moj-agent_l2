import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import { publicMissions } from "@/lib/missions";
import styles from "../page.module.css";
import Missions from "./missions";

export const metadata: Metadata = {
  title: "Misje",
  description: "Zadania, które agent wykonuje od danych wejściowych do gotowego wyniku.",
};

export default function MissionsPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak pozostałe strony: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji przenosimy na /login. Do przeglądarki idą tylko publiczne dane misji (bez instrukcji dla modelu).
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <Missions account={accountOf(user)} missions={publicMissions()} />;
}
