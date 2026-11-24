import type { Metadata } from "next";
import { Suspense } from "react";
import styles from "../page.module.css";
import LoginForm from "./login-form";

export const metadata: Metadata = {
  title: "Logowanie",
  description: "Zaloguj się albo załóż konto, aby rozmawiać z asystentem.",
};

export default function LoginPage() {
  return (
    <main className={styles.main}>
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
