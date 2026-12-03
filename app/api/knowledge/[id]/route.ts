import { deleteDocument } from "@/lib/knowledge-store";
import { ADMIN_ONLY_TEXT, isAdmin } from "@/lib/admin";
import { getAuthContext } from "@/lib/auth";
import { logSecurityEvent } from "@/lib/security-log";

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

// Identyfikator dokumentu z adresu: tylko litery, cyfry i myślniki (uuid albo liczba).
const ID = /^[A-Za-z0-9-]{1,64}$/;

// Usunięcie dokumentu razem z jego fragmentami (przycisk „Usuń” na stronie /upload).
export async function DELETE(_req: Request, ctx: RouteContext<"/api/knowledge/[id]">) {
  // Sesja jest sprawdzana PRZED wszystkim innym, w tym przed odczytem parametrów i dotknięciem bazy.
  const auth = await getAuthContext();
  if (!auth) {
    return text("Brak dostępu lub sesja wygasła. Zaloguj się ponownie.", 401);
  }
  // Dokumenty zarządza tylko administrator (ADMIN_EMAILS): sprawdza to serwer na podstawie zweryfikowanej sesji.
  if (!isAdmin(auth.user)) {
    await logSecurityEvent(auth.user, "brak dostępu", "DELETE /api/knowledge/[id] bez uprawnień administratora");
    return text(ADMIN_ONLY_TEXT, 403);
  }

  const { id } = await ctx.params;
  if (!ID.test(id)) return text("Nieprawidłowy identyfikator dokumentu.", 400);

  const result = await deleteDocument(auth.db, id);
  if (!result.ok) return text(result.error, result.status);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
