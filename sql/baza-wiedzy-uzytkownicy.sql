-- Baza wiedzy per użytkownik: user_id, RLS i match_chunks tylko dla zalogowanej osoby.
-- Wklej w Supabase > SQL Editor i uruchom (Run). Skrypt można uruchomić ponownie.
-- Nie ruszamy kolumn danych, tylko dodajemy user_id, polityki i uprawnienia.

-- 1. Kolumna user_id (wypełnia ją baza: domyślnie auth.uid()). Stare wiersze zostają bez właściciela (NULL)
--    i przestają być widoczne dla kont (patrz uwaga na końcu).
alter table public.documents
  add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete cascade;
alter table public.chunks
  add column if not exists user_id uuid default auth.uid() references auth.users (id) on delete cascade;

create index if not exists documents_user_id_idx on public.documents (user_id);
create index if not exists chunks_user_id_idx on public.chunks (user_id);

-- 2. RLS: „tylko własne wiersze” dla roli authenticated (tak samo jak w conversations, messages, user_profiles).
alter table public.documents enable row level security;
alter table public.chunks enable row level security;

drop policy if exists "documents: tylko własne - odczyt" on public.documents;
drop policy if exists "documents: tylko własne - dodawanie" on public.documents;
drop policy if exists "documents: tylko własne - zmiana" on public.documents;
drop policy if exists "documents: tylko własne - usuwanie" on public.documents;
create policy "documents: tylko własne - odczyt" on public.documents
  for select to authenticated using (user_id = (select auth.uid()));
create policy "documents: tylko własne - dodawanie" on public.documents
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "documents: tylko własne - zmiana" on public.documents
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "documents: tylko własne - usuwanie" on public.documents
  for delete to authenticated using (user_id = (select auth.uid()));

-- Fragment można dodać tylko do własnego dokumentu (nie da się „podpiąć” fragmentu pod cudzy dokument).
drop policy if exists "chunks: tylko własne - odczyt" on public.chunks;
drop policy if exists "chunks: tylko własne - dodawanie" on public.chunks;
drop policy if exists "chunks: tylko własne - zmiana" on public.chunks;
drop policy if exists "chunks: tylko własne - usuwanie" on public.chunks;
create policy "chunks: tylko własne - odczyt" on public.chunks
  for select to authenticated using (user_id = (select auth.uid()));
create policy "chunks: tylko własne - dodawanie" on public.chunks
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.documents d
      where d.id = document_id and d.user_id = (select auth.uid())
    )
  );
create policy "chunks: tylko własne - zmiana" on public.chunks
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "chunks: tylko własne - usuwanie" on public.chunks
  for delete to authenticated using (user_id = (select auth.uid()));

-- 3. Uprawnienia do tabel dla roli authenticated (bez nich RLS nie ma czego chronić, a zapytania kończą się błędem).
grant select, insert, update, delete on public.documents to authenticated;
grant select, insert, update, delete on public.chunks to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- 4. match_chunks: tylko fragmenty zalogowanej osoby. Funkcja działa z uprawnieniami wołającego (security invoker),
--    więc RLS obowiązuje także w niej, a dodatkowo filtr user_id = auth.uid() jest w samym zapytaniu.
--    Zostaje ta sama nazwa, te same parametry (query_embedding, match_count) i te same kolumny wyniku.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.proname = 'match_chunks' and p.pronamespace = 'public'::regnamespace
  loop
    execute 'drop function ' || r.sig;
  end loop;
end $$;

create function public.match_chunks (
  query_embedding public.chunks.embedding%type,
  match_count int default 3
)
returns table (
  id public.chunks.id%type,
  document_id public.chunks.document_id%type,
  title text,
  content text,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select
    c.id,
    c.document_id,
    d.title::text,
    c.content::text,
    (1 - (c.embedding <=> query_embedding))::double precision as similarity
  from public.chunks c
  join public.documents d on d.id = c.document_id
  where c.embedding is not null
    and c.user_id = (select auth.uid())
    and d.user_id = (select auth.uid())
  order by c.embedding <=> query_embedding
  limit match_count;
$$;

-- Funkcję wołają tylko zalogowani (nie anon i nie „public”).
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    where p.proname = 'match_chunks' and p.pronamespace = 'public'::regnamespace
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;

-- 5. Kontrola: co zostało w tabelach i kto je widzi.
select 'documents' as tabela, count(*) as wierszy, count(*) filter (where user_id is null) as bez_wlasciciela from public.documents
union all
select 'chunks', count(*), count(*) filter (where user_id is null) from public.chunks;

-- UWAGA: dokumenty i fragmenty dodane przed kontami nie mają właściciela, więc żadne konto ich nie widzi.
-- Żeby przypisać je do jednego konta, uruchom osobno (podstaw UUID z Authentication > Users):
--   update public.documents set user_id = '00000000-0000-0000-0000-000000000000' where user_id is null;
--   update public.chunks    set user_id = '00000000-0000-0000-0000-000000000000' where user_id is null;
-- Albo usuń je w Table Editor i zaimportuj ponownie na stronie /upload.
