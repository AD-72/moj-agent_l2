import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Asystent Pracowni z Oknem na Świat",
    short_name: "Pracownia",
    description:
      "Gotowe szkice odpowiedzi ze źródłami, plan tygodnia z Kalendarza Google i poranny briefing edukacyjny.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8f6f2",
    theme_color: "#1e3a8a",
    icons: [
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
      {
        src: "/logo-pracownia.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
