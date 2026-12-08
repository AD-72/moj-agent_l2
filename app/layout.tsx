import type { Metadata, Viewport } from "next";
import { Cinzel, Lora } from "next/font/google";
import { getSiteUrl, SITE_DESCRIPTION } from "@/lib/site";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "./globals.css";

// Nagłówki: Cinzel (klasyczne kapitaliki). Tekst: Lora (czytelna antykwa). Oba mają polskie znaki (latin-ext).
const cinzel = Cinzel({
  variable: "--font-cinzel",
  subsets: ["latin", "latin-ext"],
});

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  metadataBase: getSiteUrl(),
  title: { default: "Pomocnik biura", template: "%s | Pomocnik biura" },
  description: SITE_DESCRIPTION,
  openGraph: { siteName: "Pomocnik biura", locale: "pl_PL", type: "website" },
};

// Kolor paska przeglądarki na telefonie: granat w obu motywach.
export const viewport: Viewport = {
  themeColor: "#0a1630",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning na <html>: skrypt w <head> ustawia data-theme (zapamiętany motyw)
    // jeszcze przed hydracją, więc atrybut różni się od tego, co wyrenderował serwer.
    <html lang="pl" className={`${cinzel.variable} ${lora.variable}`} suppressHydrationWarning>
      <head>
        {/* Ustawia zapamiętany motyw przed pierwszym narysowaniem strony (bez „mrugnięcia”). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      {/* Rozszerzenia przeglądarki (np. Grammarly) dopisują atrybuty do <body> przed hydracją.
          Ostrzeżenie dotyczy tylko atrybutów samego <body>, nie jego zawartości. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
