-- =========================================================
-- Частина 2: видалення свого акаунта і вхід у лаунчер.
-- Виконується після schema.sql (SQL Editor → Run).
-- =========================================================

-- ---------- Видалити свій акаунт (Supabase не дозволяє цього з браузера) ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if public.is_owner() then raise exception 'owner cannot be deleted'; end if;
  delete from auth.users where id = auth.uid();  -- профіль, фото, права адміна, ключі лаунчера — каскадом
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- Вхід у лаунчер ----------
-- Лаунчер не отримує ні пароль, ні сесію сайту (токени сесії ротуються, спільна сесія зламалась би).
-- Замість цього сайт видає лаунчеру окремий довгий ключ; у базі лежить лише його хеш.
create table public.launcher_tokens (
  hash text primary key,
  uid uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
alter table public.launcher_tokens enable row level security;  -- політик немає: напряму не читає ніхто

create or replace function public.create_launcher_token() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  t := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.launcher_tokens (hash, uid) values (encode(digest(t, 'sha256'), 'hex'), auth.uid());
  -- не більше 5 ключів на людину: старі видаляються
  delete from public.launcher_tokens
   where uid = auth.uid()
     and hash not in (select hash from public.launcher_tokens where uid = auth.uid() order by created_at desc limit 5);
  return t;
end $$;
revoke all on function public.create_launcher_token() from public, anon;
grant execute on function public.create_launcher_token() to authenticated;

-- Профіль для лаунчера за його ключем (викликається без входу — ключ і є доказом)
create or replace function public.launcher_profile(p_token text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare h text := encode(digest(p_token, 'sha256'), 'hex'); r jsonb;
begin
  update public.launcher_tokens set last_used_at = now() where hash = h;
  select jsonb_build_object(
      'uid', p.id,
      'email', p.email,
      'name', p.name,
      'banned', p.banned_at is not null,
      'settings', p.settings,
      'avatar', (select a.data from public.avatars a where a.uid = p.id),
      'owner', (lower(u.email) = 'secondvisuals2@gmail.com' and u.email_confirmed_at is not null
                and coalesce(u.raw_app_meta_data ->> 'provider', 'email') in ('email', 'google'))
    )
    into r
    from public.launcher_tokens t
    join public.profiles p on p.id = t.uid
    join auth.users u on u.id = t.uid
   where t.hash = h;
  return r;  -- null, якщо ключ недійсний
end $$;
revoke all on function public.launcher_profile(text) from public;
grant execute on function public.launcher_profile(text) to anon, authenticated;

-- Вийти в лаунчері: ключ перестає діяти
create or replace function public.revoke_launcher_token(p_token text) returns void
language sql security definer set search_path = public, extensions as $$
  delete from public.launcher_tokens where hash = encode(digest(p_token, 'sha256'), 'hex');
$$;
revoke all on function public.revoke_launcher_token(text) from public;
grant execute on function public.revoke_launcher_token(text) to anon, authenticated;

-- Вийти в лаунчері на всіх комп'ютерах: усі ключі лаунчера цієї людини скасовуються
create or replace function public.revoke_all_launcher_tokens() returns void
language sql security definer set search_path = public as $$
  delete from public.launcher_tokens where uid = auth.uid();
$$;
revoke all on function public.revoke_all_launcher_tokens() from public, anon;
grant execute on function public.revoke_all_launcher_tokens() to authenticated;
