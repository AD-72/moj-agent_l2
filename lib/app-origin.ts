// Adres, pod którym aplikacja właśnie działa (np. http://localhost:3000 albo adres z Vercel), ustalany z samego żądania,
// a nie wpisany na sztywno. Za proxy (Vercel) prawdziwy adres jest w nagłówkach x-forwarded-host i x-forwarded-proto.
// Nagłówki sprawdzamy (tylko poprawna nazwa hosta i http/https), a Supabase i tak przyjmie wyłącznie adresy z listy
// Redirect URLs w swoim panelu, więc podstawiony nagłówek nie otwiera przekierowania na obcą stronę.

const HOST = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i;

export function appOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = request.headers.get("host")?.trim();
  const chosenHost = [forwardedHost, host].find((h) => h && HOST.test(h)) ?? url.host;

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const proto = forwardedProto === "http" || forwardedProto === "https" ? forwardedProto : url.protocol.replace(":", "");
  return `${proto === "https" ? "https" : "http"}://${chosenHost}`;
}
