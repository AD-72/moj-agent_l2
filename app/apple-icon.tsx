import { ImageResponse } from "next/og";

// Ikona na ekran główny telefonu (PNG 180×180): granatowe tło i żółty znak „zrobione”, jak favicon.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0a1630" }}>
        <svg width="110" height="110" viewBox="0 0 24 24" fill="none" stroke="#f5c542" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
