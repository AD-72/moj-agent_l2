import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { accountOf, getAuthUser } from "@/lib/auth";
import styles from "../page.module.css";
import Upload from "./upload";

export const metadata: Metadata = {
  title: "Baza wiedzy",
  description: "Dodawanie dokumentów do bazy wiedzy agenta.",
};

export default function UploadPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}

// Tak jak strona główna: sesję czytamy po stronie serwera, za <Suspense>, dopiero przy prawdziwym żądaniu.
// Bez ważnej sesji pokazujemy formularz hasła, a dokumenty nigdy nie są zapisywane.
async function Gate() {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  return <Upload account={accountOf(user)} />;
}
