import { ImageResponse } from "next/og";

export const alt = "Asystent Pracowni z Oknem na Świat — spokojne biuro edukacyjne";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

// Obraz podglądu linku (Open Graph 1200×630) spójny ze stroną powitalną z PRODUKT.md.
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#f8f6f2",
          backgroundImage:
            "radial-gradient(circle at 12% 16%, rgba(180,83,9,0.12), transparent 44%), radial-gradient(circle at 88% 82%, rgba(30,58,138,0.12), transparent 46%)",
          padding: "56px 72px 52px",
          fontFamily: "system-ui, sans-serif",
          color: "#161a24",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 12,
            background: "linear-gradient(90deg, #1e3a8a 0%, #b45309 100%)",
          }}
        />

        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 14,
              background: "#1e3a8a",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div style={{ width: 34, height: 34, display: "flex", flexWrap: "wrap", gap: 4 }}>
              <div style={{ width: 15, height: 15, background: "#f8f6f2", borderRadius: 3 }} />
              <div style={{ width: 15, height: 15, background: "#f59e0b", borderRadius: 3 }} />
              <div style={{ width: 15, height: 15, background: "#dbeafe", borderRadius: 3 }} />
              <div style={{ width: 15, height: 15, background: "#f8f6f2", borderRadius: 3 }} />
            </div>
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: "0.06em",
              color: "#b45309",
            }}
          >
            PRACOWNIA Z OKNEM NA ŚWIAT
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 980 }}>
          <div
            style={{
              display: "flex",
              fontSize: 70,
              fontWeight: 800,
              lineHeight: 1.06,
              letterSpacing: "-0.025em",
              color: "#1e3a8a",
            }}
          >
            Spokojne biuro edukacyjne.
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 32,
              lineHeight: 1.38,
              color: "#434c60",
              maxWidth: 900,
            }}
          >
            Odpowiedzi ze źródłem, plan tygodnia z Kalendarza Google i poranny briefing w jednym miejscu.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {["Baza wiedzy ze źródłami", "Plan tygodnia", "Poranny briefing"].map((label) => (
            <div
              key={label}
              style={{
                display: "flex",
                padding: "12px 22px",
                borderRadius: 999,
                background: "#ffffff",
                border: "2px solid #d7d1c6",
                fontSize: 22,
                fontWeight: 600,
                color: "#161a24",
              }}
            >
              {label}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size },
  );
}
