import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { isConversationId } from "@/lib/chat-content";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin";
import { accountOf, getAuthUser } from "@/lib/auth";
import Landing from "./_welcome/landing";
import { META } from "./_welcome/content";
import landing from "./_welcome/landing.module.css";
import styles from "./page.module.css";
import Workspace from "./workspace";

// Tytuł i opis strony (widoczne w karcie przeglądarki i w wynikach wyszukiwania).
export const metadata: Metadata = {
  title: { absolute: META.title },
  description: META.description,
};

// Adres „/” ma dwie twarze: bez logowania to strona powitalna (app/_welcome, bez modelu i bez danych z bazy), z logowaniem czat.
// Adres /?c=<id> otwiera zapisaną rozmowę o tym identyfikatorze (lista w /history); bez c czat otwiera ostatnią.
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    // Do czasu sprawdzenia sesji ekran ma granatowe tło strony powitalnej (bez „mrugnięcia” dla nowych odwiedzających).
    <Suspense fallback={<div className={landing.boot} />}>
      <Gate searchParams={searchParams} />
    </Suspense>
  );
}

// Sesję czytamy po stronie serwera, za <Suspense> (wymaga tego Cache Components).
// connection() kończy prerender: weryfikacja tokenu używa czasu (Date.now),
// więc musi działać wyłącznie przy prawdziwym żądaniu, nigdy w prefetchu.
async function Gate({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  await connection();
  const user = await getAuthUser();
  // Identyfikator z adresu przechodzi dalej tylko, gdy jest poprawnym UUID.
  const { c } = await searchParams;
  if (!user) {
    // Link do zapisanej rozmowy prowadzi przez logowanie; zwykłe wejście na „/” pokazuje stronę powitalną.
    if (isConversationId(c)) redirect(`/login?next=${encodeURIComponent(`/?c=${c}`)}`);
    return <Landing />;
  }
  return (
    <main className={styles.main}>
      <Workspace conversationId={isConversationId(c) ? c : undefined} account={accountOf(user)} isAdmin={isAdmin(user)} />
    </main>
  );
}
