"use client";

import { useActionState } from "react";
import { setBlockedAction } from "./actions";
import type { BlockState } from "./block-state";
import styles from "../admin.module.css";

// Przycisk „Zablokuj” / „Odblokuj” z pytaniem o potwierdzenie. Przeglądarka wysyła tylko identyfikator konta;
// czy wolno to zrobić, rozstrzyga serwer (akcja sprawdza ADMIN_EMAILS i konto docelowe).
export default function BlockButton({ userId, email, blocked }: { userId: string; email: string; blocked: boolean }) {
  const [state, action, pending] = useActionState<BlockState, FormData>(setBlockedAction, null);
  const question = blocked
    ? `Odblokować konto ${email}? Osoba znów będzie mogła korzystać z agenta.`
    : `Zablokować konto ${email}? Osoba nie zaloguje się ponownie, a agent przestanie jej odpowiadać od razu.`;
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(question)) event.preventDefault();
      }}
    >
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="block" value={blocked ? "0" : "1"} />
      <button type="submit" disabled={pending} className={`${styles.button} ${styles.buttonSmall} ${blocked ? "" : styles.buttonDanger}`}>
        {pending ? "Chwileczkę…" : blocked ? "Odblokuj" : "Zablokuj"}
      </button>
      {state && (
        <p className={`${styles.status} ${state.ok ? "" : styles.statusError}`} role="status">
          {state.message}
        </p>
      )}
    </form>
  );
}
