import type { Metadata } from "next";
import { Geist, Geist_Mono, Lora, Nunito } from "next/font/google";
import AnimatedBackground from "./animated-background";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "latin-ext"],
});

const lora = Lora({
  variable: "--font-lora",
  subsets: ["latin", "latin-ext"],
});

const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin", "latin-ext"],
});

function resolveMetadataBase(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      return new URL(raw);
    } catch {
      // nieprawidłowy adres — używamy bezpiecznego fallbacku
    }
  }
  return new URL("http://localhost:3000");
}

const APP_TITLE = "Asystent Pracowni z Oknem na Świat — odpowiedzi, plan tygodnia i briefing edukacyjny";
const APP_DESCRIPTION =
  "Gotowe szkice odpowiedzi z bazą wiedzy, uporządkowany plan tygodnia z Kalendarza Google i poranny briefing edukacyjny dla biura i nauczycieli.";

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  openGraph: {
    type: "website",
    locale: "pl_PL",
    siteName: "Asystent Pracowni z Oknem na Świat",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: APP_TITLE,
    description: APP_DESCRIPTION,
  },
};

// Przed pierwszym malowaniem odczytuje zapisany motyw, krój czcionki i schemat kolorów.
const THEME_INIT_SCRIPT = `(function(){try{var d=document.documentElement.dataset;var t=localStorage.getItem("pracownia-theme");if(t==="light"||t==="dark")d.theme=t;var f=localStorage.getItem("pracownia-font");if(f==="sans"||f==="serif"||f==="rounded"||f==="mono")d.font=f;var p=localStorage.getItem("pracownia-palette");if(p==="navy"||p==="forest"||p==="terracotta"||p==="plum")d.palette=p;}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="pl"
      className={`${geistSans.variable} ${geistMono.variable} ${lora.variable} ${nunito.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body suppressHydrationWarning>
        <AnimatedBackground />
        {children}
      </body>
    </html>
  );
}
