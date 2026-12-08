"use server";

import { revalidatePath } from "next/cache";
import { requireAdminForAction } from "@/lib/admin-access";
import { setAccountBlocked } from "@/lib/account-block";
import type { BlockState } from "./block-state";

// Akcja panelu: zablokuj albo odblokuj konto. To Server Function, więc można ją wywołać bezpośrednim żądaniem POST,
// nie tylko przyciskiem. Dlatego przy KAŻDYM wywołaniu: (1) sesja i ADMIN_EMAILS sprawdzane na serwerze,
// (2) identyfikator konta z przeglądarki jest walidowany jako UUID i weryfikowany w Supabase Auth,
// (3) blokada nie dotyczy siebie ani adresów z ADMIN_EMAILS (lib/account-block.ts).
export async function setBlockedAction(_previous: BlockState, formData: FormData): Promise<BlockState> {
  const session = await requireAdminForAction("blokada konta");
  if (!session) return { ok: false, message: "Brak dostępu." };

  const result = await setAccountBlocked(session, formData.get("userId"), formData.get("block") === "1");
  if (!result.ok) return { ok: false, message: result.message };

  revalidatePath("/admin/users");
  return { ok: true, message: result.blocked ? "Konto zablokowane." : "Konto odblokowane." };
}
