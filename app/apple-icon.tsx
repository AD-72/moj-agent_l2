import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(145deg, #1e3a8a 0%, #172d6e 100%)",
          borderRadius: 36,
        }}
      >
        <div
          style={{
            width: 112,
            height: 112,
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div style={{ width: 51, height: 51, background: "#f8f6f2", borderRadius: 10 }} />
          <div style={{ width: 51, height: 51, background: "#f59e0b", borderRadius: 10 }} />
          <div style={{ width: 51, height: 51, background: "#dbeafe", borderRadius: 10 }} />
          <div style={{ width: 51, height: 51, background: "#f8f6f2", borderRadius: 10 }} />
        </div>
      </div>
    ),
    { ...size },
  );
}
