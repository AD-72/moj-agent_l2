import { Suspense, type ReactNode } from "react";
import styles from "./admin.module.css";

// Tło i szerokość stron panelu. Zawartość (AdminFrame) czyta sesję za <Suspense>, dopiero przy prawdziwym żądaniu.
export default function AdminShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.theme}>
      <main className={styles.main}>
        <Suspense fallback={<p className={styles.note}>Ładowanie…</p>}>{children}</Suspense>
      </main>
    </div>
  );
}
