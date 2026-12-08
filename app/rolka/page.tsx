import type { Metadata } from "next";
import Reel from "./reel";
import { siteAddress } from "./content";

// Rolka: publiczna strona bez danych, bez bazy i bez modelu. Nie ma do niej linku w menu, a wyszukiwarki mają jej nie indeksować.
export const metadata: Metadata = {
  title: { absolute: "Pomocnik biura: rolka" },
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Reel address={siteAddress(process.env.NEXT_PUBLIC_SITE_URL)} />;
}
