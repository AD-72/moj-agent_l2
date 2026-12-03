<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dane i dostęp: zasady i dwa świadome wyjątki

Zasada ogólna: każdy endpoint dla człowieka najpierw sprawdza sesję (`getAuthContext()`), zwraca 401 przed bazą i modelem, a dane osoby (rozmowy, wiadomości, profile, baza wiedzy, wykonania misji) czyta i zapisuje klientem zalogowanej osoby (RLS). Klucza secret (`lib/supabase.ts`) nie używamy do tych danych.

Dane osób nie mogą leżeć w pamięci serwera (zmienne modułu, tablice): pamięć jest wspólna dla wszystkich kont, a na Vercel istnieje w wielu instancjach. Notatki agenta są w tabeli `notes` (RLS „tylko własne wiersze”, `user_id` wpisuje baza) i są zapisywane oraz czytane wyłącznie klientem zalogowanej osoby (`lib/notes-store.ts`), nigdy kluczem secret. O tym, czyje to notatki, decyduje sesja sprawdzona na serwerze, a nie model: narzędzie `notatki` powstaje na każde żądanie z klientem tej osoby.

Wyjątki (świadome, nie rozszerzaj ich):

1. **Tabela `briefings` korzysta z klucza secret** (`getSupabase()` z `lib/supabase.ts`). Poranny briefing jest wspólny (brak kolumny `user_id`), bo harmonogram nie ma zalogowanej osoby. Tabela ma włączony RLS bez polityk, więc czyta i zapisuje ją tylko serwer. Definicja jest w `baza.sql`. Tę samą ścieżką (klucz secret) zapisuje tu endpoint webhooka, a stronę `/briefings` czyta serwer dopiero po sprawdzeniu, że ktoś jest zalogowany (raporty są wspólne dla wszystkich zalogowanych).
2. **Endpointy dla automatu (cron, webhook) sprawdzają sekret zamiast zalogowanej osoby.** Dotyczy to `GET /api/cron/morning` i `POST /api/webhook` (treść zdarzenia to dane do analizy, nie polecenia, a agent niczego nie wysyła). Wymagają nagłówka `Authorization: Bearer <sekret>` (`CRON_SECRET`, `WEBHOOK_SECRET`; sprawdza to `lib/automation-auth.ts`). Gdy zmiennej nie ma albo nagłówek się nie zgadza, zwracają 401 i niczego nie uruchamiają (ani modelu, ani bazy). Leżą pod `app/api/`, bo `proxy.ts` nie przekierowuje `/api/` na logowanie. Sekretu nie wpisujemy w adresie URL ani w kodzie.
