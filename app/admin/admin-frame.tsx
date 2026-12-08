import Link from "next/link";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { checkAdminPage, type AdminSession } from "@/lib/admin-access";
import { accountOf, type AuthUser } from "@/lib/auth";
import { PRODUCT_NAME } from "@/lib/landing-content";
import AccountBar from "../account";
import ThemeToggle from "../theme-toggle";
import AdminNav from "./admin-nav";
import styles from "./admin.module.css";

// Wspólna oprawa stron panelu administratora: nagłówek z nazwą produktu, menu i konto. Kolory jak strona powitalna.
export function AdminHeader({ title, subtitle, user }: { title: string; subtitle: string; user: AuthUser }) {
  return (
    <>
      <header className={styles.header}>
        <div className={styles.brand}>
          <span className={styles.mark} aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <div>
            <p className={styles.tileLabel}>{PRODUCT_NAME}: panel administratora</p>
            <h1 className={styles.title}>{title}</h1>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
        </div>
        <div className={styles.actions}>
          <Link href="/" className={styles.link}>
            ← Wróć do czatu
          </Link>
          <ThemeToggle />
          <AccountBar account={accountOf(user)} />
        </div>
      </header>
      <AdminNav />
    </>
  );
}

// Strona panelu: najpierw logowanie, potem lista administratorów (ADMIN_EMAILS), dopiero potem odczyt jakichkolwiek danych.
// `render` dostaje AdminSession i jest wołane TYLKO dla administratora, więc konto spoza listy nigdy nie uruchamia odczytu danych.
export default async function AdminFrame({
  path,
  title,
  subtitle,
  render,
}: {
  path: string;
  title: string;
  subtitle: string;
  render: (session: AdminSession) => Promise<ReactNode>;
}) {
  await connection();
  const access = await checkAdminPage(path);
  if (access.status === "anonymous") redirect("/login");
  if (access.status === "denied") {
    return (
      <section className={styles.denied}>
        <h1 className={styles.title}>Brak dostępu</h1>
        <p className={styles.subtitle}>Panel administratora jest dostępny tylko dla administratora.</p>
        <p style={{ marginTop: 12 }}>
          <Link href="/" className={styles.link}>
            ← Wróć do czatu
          </Link>
        </p>
      </section>
    );
  }
  return (
    <>
      <AdminHeader title={title} subtitle={subtitle} user={access.user} />
      {await render(access.session)}
    </>
  );
}
