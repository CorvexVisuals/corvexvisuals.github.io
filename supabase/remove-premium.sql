-- =========================================================
-- Прибрати преміум з бази (рішення власника 2026-12-18: усе безкоштовне).
-- ТІЛЬКИ ФАЙЛ. На живу базу не застосовано — виконує власник (SQL Editor → Run).
-- ПОРЯДОК: спершу events.sql (потрібен стовпець events_consent), потім цей файл.
-- Спершу функції (щоб вони більше не згадували стовпці), потім самі стовпці.
-- Лаунчер читає launcher_profile: поля premium_* зникають з відповіді (їх відсутність = «немає»).
-- =========================================================

create or replace function public.guard_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;  -- запити з сервера/панелі Supabase

  if auth.uid() = old.id then
    -- Людина міняє лише свої технічні поля; блокування — тільки адміни
    new.banned_by := old.banned_by;
    new.banned_at := old.banned_at;
    new.created_at := old.created_at;
    new.email := lower(coalesce(auth.jwt() ->> 'email', old.email));
    new.last_login_at := now();
  elsif public.is_admin() then
    -- Адмін чіпає лише блокування; профіль власника — тільки сам власник
    if old.email = 'secondvisuals2@gmail.com' and not public.is_owner() then
      raise exception 'owner profile is protected';
    end if;
    new.email := old.email; new.name := old.name; new.provider := old.provider;
    new.created_at := old.created_at; new.last_login_at := old.last_login_at;
    new.settings := old.settings;
    new.events_consent := old.events_consent;
  else
    raise exception 'not allowed';
  end if;
  return new;
end $$;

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
  return r;
end $$;

alter table public.profiles drop column if exists premium_forever;
alter table public.profiles drop column if exists premium_until;
