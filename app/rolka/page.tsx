import type { Metadata } from "next";
import RolkaClient from "./rolka-client";

export const metadata: Metadata = {
  title: "Rolka — Asystent Pracowni z Oknem na Świat",
  description: "15-sekundowa prezentacja Asystenta Pracowni z Oknem na Świat.",
};

function formatSiteLabel(raw: string | undefined): string | null {
  const clean = raw?.trim();
  if (!clean) return null;
  return clean.replace(/^https?:\/\//i, "").replace(/\/+$/, "") || null;
}

export default function RolkaPage() {
  const siteLabel = formatSiteLabel(process.env.NEXT_PUBLIC_SITE_URL);
  return <RolkaClient siteLabel={siteLabel} />;
}
