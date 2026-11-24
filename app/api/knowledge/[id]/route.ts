import { deleteDocument } from "@/lib/knowledge-store";
import { getAuthContext } from "@/lib/auth";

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

  const { id } = await ctx.params;
  if (!ID.test(id)) return text("Nieprawidłowy identyfikator dokumentu.", 400);

  const result = await deleteDocument(auth.db, id);
  if (!result.ok) return text(result.error, result.status);
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
