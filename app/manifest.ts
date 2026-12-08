import type { MetadataRoute } from "next";
import { PRODUCT_NAME } from "@/lib/landing-content";
import { SITE_DESCRIPTION } from "@/lib/site";

// Manifest aplikacji: nazwa, kolory i ikony, żeby dało się dodać stronę do ekranu głównego telefonu. Bez trybu offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: PRODUCT_NAME,
    short_name: PRODUCT_NAME,
    description: SITE_DESCRIPTION,
    lang: "pl",
    start_url: "/",
    display: "standalone",
    background_color: "#0a1630",
    theme_color: "#0a1630",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
