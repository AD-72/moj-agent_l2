import { ImageResponse } from "next/og";
import { HERO } from "./_welcome/content";
import { PRODUCT_NAME } from "@/lib/landing-content";

// Obraz podglądu linku (1200×630) w stylu strony powitalnej: granat, żółty akcent, nazwa i główne hasło.
export const alt = `${PRODUCT_NAME}: ${HERO.line1} ${HERO.line2}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 80px", background: "#0a1630", color: "#eef2fb" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 72, height: 72, borderRadius: 20, background: "#f5c542" }}>
            <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#0a1630" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </div>
          <div style={{ display: "flex", marginLeft: 24, fontSize: 44, fontWeight: 700, letterSpacing: 1 }}>{PRODUCT_NAME}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 78, fontWeight: 700, lineHeight: 1.12 }}>
          <div style={{ display: "flex" }}>{HERO.line1}</div>
          <div style={{ display: "flex", color: "#f5c542" }}>{HERO.line2}</div>
        </div>
        <div style={{ display: "flex", width: 160, height: 8, borderRadius: 4, background: "#f5c542" }} />
      </div>
    ),
    { ...size },
  );
}
