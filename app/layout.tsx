import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Mój chatbot",
  description: "Mój pierwszy chatbot - LABA",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pl" className={`${geistSans.variable} ${geistMono.variable}`}>
      {/* Rozszerzenia przeglądarki (np. Grammarly) dopisują atrybuty do <body> przed hydracją.
          Ostrzeżenie dotyczy tylko atrybutów samego <body>, nie jego zawartości. */}
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
