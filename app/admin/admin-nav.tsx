"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./admin.module.css";

// Wspólne menu panelu. Tylko wygląd (zaznacza bieżącą stronę); dostęp do stron i tak sprawdza serwer na każdej z nich.
const ITEMS = [
  { href: "/admin/dashboard", label: "Podsumowanie" },
  { href: "/admin/users", label: "Użytkownicy" },
  { href: "/admin/security", label: "Bezpieczeństwo" },
];

export default function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className={styles.nav} aria-label="Panel administratora">
      {ITEMS.map((item) => (
        <Link key={item.href} href={item.href} className={styles.navLink} aria-current={pathname === item.href ? "page" : undefined}>
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
