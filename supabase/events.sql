-- =========================================================
-- Події для адмін-панелі: «увійшов», «зареєструвався», «скасував вхід», «тестував лаунчер».
-- ТІЛЬКИ ФАЙЛ. На живу базу не застосовано — це робить власник (Supabase → SQL Editor → Run) після перевірки.
-- Виконувати після schema.sql, schema-part2.sql і minecraft.sql (потрібна функція _launcher_uid).
--
-- Приватність:
--  * Подія записується лише коли людина дала згоду (банер на сайті / перемикач у «Налаштування → Приватність»).
--    Для користувача згоду перевіряє сама база (profiles.events_consent); для гостя без акаунта
--    («скасував вхід») згоду перевіряє сайт у браузері, база приймає лише цей один тип.
--  * Зберігаємо: час, тип, джерело (site / launcher), ідентифікатор. Ідентифікатор — id акаунта
--    або випадковий анонімний id браузера для гостя. НЕ зберігаємо паролі, токени, IP, User-Agent, пошту.
--  * Події старші за 90 днів видаляються самі. Видалення акаунта видаляє його події.
-- =========================================================

alter table public.profiles add column if not exists events_consent boolean not null default false;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  type text not null check (type in ('login', 'signup', 'login_cancel', 'launcher_test')),
  source text not null check (source in ('site', 'launcher')),
  actor text not null check (actor ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  user_id uuid references auth.users(id) on delete cascade   -- null = гість без акаунта
);
create index if not exists events_at_idx on public.events (at desc);
create index if not exists events_type_idx on public.events (type, at desc);

alter table public.events enable row level security;
drop policy if exists events_read on public.events;
create policy events_read on public.events for select using (public.is_admin());
-- insert/update/delete політик немає: писати можна лише через функції нижче

-- Подія з сайту (також зі сторінки link.html: source = 'launcher').
-- 'login' стає 'signup', якщо це перша подія входу акаунта, створеного менше доби тому.
create or replace function public.log_event(p_type text, p_source text default 'site', p_anon text default null)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v uuid := auth.uid();
  a text;
  t text := p_type;
  src text := case when p_source = 'launcher' then 'launcher' else 'site' end;
begin
  if t not in ('login', 'login_cancel') then return false; end if;
  delete from public.events where at < now() - interval '90 days';

  if v is not null then
    if t = 'login_cancel' then return false; end if;
    if not coalesce((select events_consent from public.profiles where id = v), false) then return false; end if;
    a := v::text;
    if exists (select 1 from public.events where user_id = v and type = t and at > now() - interval '30 seconds') then return false; end if;
    if t = 'login'
       and not exists (select 1 from public.events where user_id = v and type in ('login', 'signup'))
       and exists (select 1 from public.profiles where id = v and created_at > now() - interval '1 day') then
      t := 'signup';
    end if;
    insert into public.events (type, source, actor, user_id) values (t, src, a, v);
  else
    -- гість: лише «скасував вхід», анонімний id має бути UUID, не частіше ніж раз на 30 с і не більше 300 за хвилину
    if t <> 'login_cancel' or p_anon is null or p_anon !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
    if exists (select 1 from public.events where actor = p_anon and type = t and at > now() - interval '30 seconds') then return false; end if;
    if (select count(*) from public.events where user_id is null and at > now() - interval '1 minute') > 300 then return false; end if;
    insert into public.events (type, source, actor, user_id) values (t, src, p_anon, null);
  end if;
  return true;
end $$;
revoke all on function public.log_event(text, text, text) from public;
grant execute on function public.log_event(text, text, text) to anon, authenticated;

-- «Тестував лаунчер»: лаунчер викликає після запуску, передаючи свій ключ (той самий, що для інших launcher_* функцій).
create or replace function public.launcher_log_event(p_token text, p_type text default 'launcher_test')
returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare v uuid := public._launcher_uid(p_token);
begin
  if v is null or p_type <> 'launcher_test' then return false; end if;
  if not coalesce((select events_consent from public.profiles where id = v), false) then return false; end if;
  if exists (select 1 from public.events where user_id = v and type = 'launcher_test' and at > now() - interval '10 minutes') then return false; end if;
  insert into public.events (type, source, actor, user_id) values ('launcher_test', 'launcher', v::text, v);
  return true;
end $$;
revoke all on function public.launcher_log_event(text, text) from public;
grant execute on function public.launcher_log_event(text, text) to anon, authenticated;
