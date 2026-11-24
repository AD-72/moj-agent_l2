// Bezpieczny adres powrotu po zalogowaniu: tylko ścieżki wewnątrz aplikacji.
// Odrzuca adresy zewnętrzne (https://…, //host, /\host), znaki sterujące, /login i /api.
const BASE = "http://wewnatrz.invalid";

export function safeNextPath(raw: string | null | undefined): string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 500) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  if (/[\u0000-\u001f\u007f]/.test(raw)) return "/";
  try {
    const url = new URL(raw, BASE);
    if (url.origin !== BASE) return "/";
    const path = url.pathname;
    if (path === "/login" || path.startsWith("/login/") || path === "/api" || path.startsWith("/api/")) return "/";
    return path + url.search + url.hash;
  } catch {
    return "/";
  }
}
