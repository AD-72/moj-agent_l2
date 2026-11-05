import { destroySession, isSameOrigin, textResponse } from "@/lib/session";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return textResponse("Niedozwolone żądanie.", 403);
  await destroySession();
  return Response.json({ ok: true });
}
