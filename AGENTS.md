<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Wyjątki bezpieczeństwa dla automatyzacji (Lekcja 9)

1. Tabela `public.briefings` korzysta z serwerowego połączenia z kluczem secret (`lib/supabase.ts`), ponieważ harmonogram (cron) i webhook nie mają zalogowanej osoby. Nadal nie wolno używać klucza secret do czytania ani zapisywania prywatnych tabel użytkowników (`conversations`, `messages`, `user_profiles`, `mission_runs`, `notes`).
2. Endpointy dla automatu (`/api/cron/*`, `/api/webhook`) weryfikują sekret z nagłówka `Authorization: Bearer <sekret>` zamiast sesji zalogowanej osoby i zwracają `401` przy braku lub niezgodności sekretu, zanim wywołają model lub zapiszą dane w bazie.

## Zasady prywatnych danych użytkowników (Lekcja 10)

1. Nie wolno trzymać prywatnych danych użytkowników (w tym notatek agenta) w pamięci serwera (`globalThis` / tablice RAM).
2. Prywatne notatki są zapisywane i czytane wyłącznie w tabeli `public.notes` w Supabase (z włączonym RLS `tylko wlasne notatki`), połączeniem zalogowanej osoby (`lib/supabase/server.ts`) — nigdy kluczem secret. O tym, czyje to notatki, decyduje wyłącznie sesja zweryfikowana po stronie serwera.
3. Tabele `public.api_usage` i `public.security_events` korzystają z serwerowego połączenia z kluczem secret (`lib/supabase.ts`) wyłącznie po wcześniejszym zweryfikowaniu sesji zalogowanej osoby (lub uprawnień administratora `ADMIN_EMAILS` w panelu `/admin/security` i `/api/admin/security`). W `security_events` nigdy nie wolno zapisywać treści rozmów ani odrzuconych wiadomości użytkownika.
4. Panel administratora (`/admin/dashboard`, `/admin/users` i powiązane endpointy `/api/admin/*`) — wyłącznie po weryfikacji sesji i listy `ADMIN_EMAILS` — może pobierać kluczem secret zanonimizowane metadane `id, user_id, created_at` z `public.conversations` do agregacji liczb (nigdy `title` ani `messages`) oraz zarządzać blokadą kont przez Supabase Auth Admin API (`listUsers`, `getUserById`, `updateUserById`), bez usuwania kont i bez podglądu treści rozmów.


