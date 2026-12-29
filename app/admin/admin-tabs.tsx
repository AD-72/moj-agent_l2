"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "../page.module.css";

const ADMIN_LINKS = [
  { href: "/admin/dashboard", label: "Statystyki" },
  { href: "/admin/users", label: "Użytkownicy" },
  { href: "/admin/security", label: "Bezpieczeństwo" },
] as const;

export default function AdminTabs() {
  const pathname = usePathname();

  return (
    <nav className={styles.adminTabs} aria-label="Nawigacja panelu administratora">
      {ADMIN_LINKS.map((item) => {
        const active = pathname === item.href;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={active ? styles.adminTabActive : styles.adminTab}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
