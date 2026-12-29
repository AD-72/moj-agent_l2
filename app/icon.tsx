import { ImageResponse } from "next/og";

export const size = {
  width: 32,
  height: 32,
};
export const contentType = "image/png";

// Ikona aplikacji w motywie czterodzielnego okna Pracowni z Oknem na Świat.
export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1e3a8a",
          borderRadius: 8,
        }}
      >
        <div
          style={{
            width: 20,
            height: 20,
            display: "flex",
            flexWrap: "wrap",
            gap: 2,
          }}
        >
          <div style={{ width: 9, height: 9, background: "#f8f6f2", borderRadius: 2 }} />
          <div style={{ width: 9, height: 9, background: "#f59e0b", borderRadius: 2 }} />
          <div style={{ width: 9, height: 9, background: "#dbeafe", borderRadius: 2 }} />
          <div style={{ width: 9, height: 9, background: "#f8f6f2", borderRadius: 2 }} />
        </div>
      </div>
    ),
    { ...size },
  );
}
