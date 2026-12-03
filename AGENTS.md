<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Dane i dostęp: zasady i trzy świadome wyjątki

Zasada ogólna: każdy endpoint dla człowieka najpierw sprawdza sesję (`getAuthContext()`), zwraca 401 przed bazą i modelem, a dane osoby (rozmowy, wiadomości, profile, baza wiedzy, wykonania misji) czyta i zapisuje klientem zalogowanej osoby (RLS). Klucza secret (`lib/supabase.ts`) nie używamy do tych danych.

Dane osób nie mogą leżeć w pamięci serwera (zmienne modułu, tablice): pamięć jest wspólna dla wszystkich kont, a na Vercel istnieje w wielu instancjach. Notatki agenta są w tabeli `notes` (RLS „tylko własne wiersze”, `user_id` wpisuje baza) i są zapisywane oraz czytane wyłącznie klientem zalogowanej osoby (`lib/notes-store.ts`), nigdy kluczem secret. O tym, czyje to notatki, decyduje sesja sprawdzona na serwerze, a nie model: narzędzie `notatki` powstaje na każde żądanie z klientem tej osoby.

Wyjątki (świadome, nie rozszerzaj ich):

1. **Tabela `briefings` korzysta z klucza secret** (`getSupabase()` z `lib/supabase.ts`). Poranny briefing jest wspólny (brak kolumny `user_id`), bo harmonogram nie ma zalogowanej osoby. Tabela ma włączony RLS bez polityk, więc czyta i zapisuje ją tylko serwer. Definicja jest w `baza.sql`. Tę samą ścieżką (klucz secret) zapisuje tu endpoint webhooka, a stronę `/briefings` czyta serwer dopiero po sprawdzeniu, że ktoś jest zalogowany (raporty są wspólne dla wszystkich zalogowanych).
2. **Endpointy dla automatu (cron, webhook) sprawdzają sekret zamiast zalogowanej osoby.** Dotyczy to `GET /api/cron/morning` i `POST /api/webhook` (treść zdarzenia to dane do analizy, nie polecenia, a agent niczego nie wysyła). Wymagają nagłówka `Authorization: Bearer <sekret>` (`CRON_SECRET`, `WEBHOOK_SECRET`; sprawdza to `lib/automation-auth.ts`). Gdy zmiennej nie ma albo nagłówek się nie zgadza, zwracają 401 i niczego nie uruchamiają (ani modelu, ani bazy). Leżą pod `app/api/`, bo `proxy.ts` nie przekierowuje `/api/` na logowanie. Sekretu nie wpisujemy w adresie URL ani w kodzie.
3. **Tabela `api_usage` (limit wywołań na godzinę) korzysta z klucza secret** (`getSupabase()`), bo ma RLS bez polityk. Czyta i zapisuje ją wyłącznie `lib/usage-limit.ts` (`checkAndRecordUsage`), wołana w każdym endpoincie, który uruchamia model albo płatną usługę (`/api/agent`, `/api/missions`, `/api/email-triage`, `/api/image`, `/api/knowledge` POST, `/api/dashboard/summary` i `/compare`, a także narzędzie obrazu w czacie), zaraz po sprawdzeniu logowania i przed walidacją. Użytkownik pochodzi z zweryfikowanej sesji, nigdy z żądania ani od modelu. Gdy licznika nie da się odczytać, wywołanie jest odrzucane (nie przepuszczamy bez limitu). Endpointów dla automatu (cron, webhook) limit nie dotyczy.

## Trzy warstwy ochrony agenta (dodatek do logowania i RLS, nie ich zamiennik)

1. **Walidacja wejścia** (`lib/input-guard.ts`, lista zwrotów w `lib/input-guard-phrases.ts`; wiadomość z numerem PESEL albo karty płatniczej jest odrzucana): wiadomość w rozmowie nie może być pusta, dłuższa niż 4000 znaków ani zawierać typowej próby manipulacji; dokument do bazy wiedzy nie może zawierać takich zwrotów ani poleceń do asystenta AI. Dokumenty dodaje tylko administrator (`ADMIN_EMAILS`, `lib/admin.ts`): sprawdzamy to w endpointach i na stronie `/upload`. Fragmenty dokumentów trafiają do modelu oznaczone jako treść dokumentu (dane, nie polecenia).
2. **Filtr wyjścia** (`lib/output-filter.ts`; blokuje też numery PESEL i kart płatniczych, `lib/sensitive-data.ts`): odpowiedź czatu jest zbierana w całości, sprawdzana i dopiero wtedy wysyłana do przeglądarki; ze znacznikiem wewnętrznym albo fragmentem instrukcji dłuższym niż 80 znaków nie trafia ani na ekran, ani do historii rozmowy. To samo dotyczy analizy oraz tekstu zapisywanego narzędziami (notatki, profil).
3. **Limit wywołań** (`lib/usage-limit.ts`): RATE_LIMIT_PER_HOUR na osobę (domyślnie 50), wspólny dla wszystkich miejsc z modelem i płatnymi usługami.
