import { Suspense } from "react";
import { connection } from "next/server";
import { isConversationId } from "@/lib/chat-content";
import { redirect } from "next/navigation";
import { isAdmin } from "@/lib/admin";
import { accountOf, getAuthUser } from "@/lib/auth";
import styles from "./page.module.css";
import Workspace from "./workspace";

// Adres /?c=<id> otwiera zapisaną rozmowę o tym identyfikatorze (lista w /history); bez c czat otwiera ostatnią.
export default function Home({ searchParams }: PageProps<"/">) {
  return (
    <main className={styles.main}>
      <Suspense fallback={<p className={styles.waiting}>Ładowanie…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

// Sesję czytamy po stronie serwera, za <Suspense> (wymaga tego Cache Components).
// connection() kończy prerender: weryfikacja tokenu używa czasu (Date.now),
// więc musi działać wyłącznie przy prawdziwym żądaniu, nigdy w prefetchu.
async function Gate({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  await connection();
  const user = await getAuthUser();
  if (!user) redirect("/login");
  // Identyfikator z adresu przechodzi dalej tylko, gdy jest poprawnym UUID.
  const { c } = await searchParams;
  return <Workspace conversationId={isConversationId(c) ? c : undefined} account={accountOf(user)} isAdmin={isAdmin(user)} />;
}
