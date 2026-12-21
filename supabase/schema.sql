-- =========================================================
-- Схема бази Supabase для Corvex Visuals.
-- Замінює Firestore. Виконується один раз: Supabase → SQL Editor → вставити → Run.
-- Захист — це RLS-правила нижче (аналог firestore.rules), а не код сайту.
-- Власник сайту: secondvisuals2@gmail.com (змінюй у функції is_owner()).
-- Потрібно, щоб у Authentication → Providers → Email було ввімкнено «Confirm email»:
-- тоді email у токені гарантовано підтверджений.
-- =========================================================

-- ---------- Хто є хто ----------
-- Власник визначається за підтвердженою поштою І способом входу: лише пошта+пароль або Google.
-- Через Microsoft (Azure) email у токені може підробити чужий tenant (вразливість nOAuth), тому там права власника не дають.
create or replace function public.is_owner() returns boolean
language sql stable as $$
  select auth.uid() is not null
     and lower(coalesce(auth.jwt() ->> 'email', '')) = 'secondvisuals2@gmail.com'
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', 'email') in ('email', 'google')
$$;

create table public.admins (
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  added_by uuid not null,
  added_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_owner()
      or exists (select 1 from public.admins a where a.uid = auth.uid())
$$;

-- ---------- Профілі ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '' check (char_length(name) <= 40),
  provider text not null default 'email',
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  banned_by uuid,
  banned_at timestamptz,
  events_consent boolean not null default false,   -- згода записувати події входу (див. events.sql)
  settings jsonb check (
    settings is null or (
      settings ->> 'theme' in ('dark', 'light', 'system')
      and (settings ->> 'accent') ~ '^#[0-9A-Fa-f]{6}$'
    )
  )
);
create index profiles_email_idx on public.profiles (lower(email));
create index profiles_created_idx on public.profiles (created_at desc);

create or replace function public.is_banned() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and not public.is_owner()
     and exists (select 1 from public.profiles p where p.id = auth.uid() and p.banned_at is not null)
$$;

-- Профіль створюється сам при реєстрації
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, provider)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    left(coalesce(new.raw_user_meta_data ->> 'name', new.raw_user_meta_data ->> 'full_name', ''), 40),
    coalesce(new.raw_app_meta_data ->> 'provider', 'email')
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Які поля хто може міняти (RLS цього не вміє, тому тригер)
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

create trigger guard_profile before update on public.profiles
  for each row execute function public.guard_profile();

alter table public.profiles enable row level security;
create policy profiles_read on public.profiles for select
  using (public.is_admin() or auth.uid() = id);
create policy profiles_update on public.profiles for update
  using (public.is_admin() or auth.uid() = id);
create policy profiles_delete on public.profiles for delete
  using (auth.uid() = id and not public.is_owner());

-- ---------- Аватари (окремо, щоб список користувачів не тягнув картинки) ----------
create table public.avatars (
  uid uuid primary key references auth.users(id) on delete cascade,
  data text not null check (
    char_length(data) <= 60000
    and data ~ '^data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$'
  ),
  updated_at timestamptz not null default now()
);
alter table public.avatars enable row level security;
create policy avatars_read on public.avatars for select
  using (auth.uid() = uid or public.is_admin());
create policy avatars_write on public.avatars for insert with check (auth.uid() = uid);
create policy avatars_update on public.avatars for update
  using (auth.uid() = uid) with check (auth.uid() = uid);
create policy avatars_delete on public.avatars for delete
  using (auth.uid() = uid or public.is_admin());

-- ---------- Адміни: додає й видаляє лише власник ----------
alter table public.admins enable row level security;
create policy admins_read on public.admins for select
  using (public.is_admin() or auth.uid() = uid);
create policy admins_add on public.admins for insert
  with check (public.is_owner() and added_by = auth.uid());
create policy admins_remove on public.admins for delete using (public.is_owner());

-- ---------- Підтримка ----------
create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  uid uuid references auth.users(id) on delete set null,   -- null = гість
  email text not null check (char_length(email) between 3 and 120),
  name text not null check (char_length(name) between 2 and 60),
  message text not null check (char_length(message) between 10 and 2000),
  status text not null default 'new' check (status in ('new', 'open', 'closed')),
  last_from text not null default 'user' check (last_from in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tickets_updated_idx on public.tickets (updated_at desc);
create index tickets_uid_idx on public.tickets (uid);

alter table public.tickets enable row level security;
create policy tickets_read on public.tickets for select
  using (public.is_admin() or (auth.uid() is not null and uid = auth.uid()));
-- Звернення може надіслати будь-хто, навіть гість, але тільки «нове» і від імені користувача
create policy tickets_create on public.tickets for insert
  with check (
    not public.is_banned()
    and status = 'new' and last_from = 'user'
    and (uid is null or uid = auth.uid())
  );
create policy tickets_update on public.tickets for update
  using (public.is_admin() or (auth.uid() is not null and uid = auth.uid()))
  with check (public.is_admin() or (uid = auth.uid() and status = 'new' and last_from = 'user'));

-- У зверненні змінюються лише статус / автор останньої відповіді / час
create or replace function public.guard_ticket() returns trigger
language plpgsql as $$
begin
  new.uid := old.uid; new.email := old.email; new.name := old.name;
  new.message := old.message; new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
create trigger guard_ticket before update on public.tickets
  for each row execute function public.guard_ticket();

create table public.ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.tickets(id) on delete cascade,
  sender text not null check (sender in ('user', 'admin')),
  uid uuid not null,
  name text not null default '',
  text text not null check (char_length(text) between 1 and 2000),
  at timestamptz not null default now()
);
create index ticket_messages_idx on public.ticket_messages (ticket_id, at);

alter table public.ticket_messages enable row level security;
create policy tmsg_read on public.ticket_messages for select
  using (
    public.is_admin()
    or exists (select 1 from public.tickets t where t.id = ticket_id and t.uid = auth.uid())
  );
create policy tmsg_create on public.ticket_messages for insert
  with check (
    uid = auth.uid()
    and (
      (public.is_admin() and sender = 'admin')
      or (
        not public.is_banned() and sender = 'user'
        and exists (select 1 from public.tickets t where t.id = ticket_id and t.uid = auth.uid())
      )
    )
  );

-- ---------- Журнал дій адмінів: тільки додавання ----------
create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  by uuid not null,
  by_email text,
  action text not null,
  target text,
  details text,
  at timestamptz not null default now()
);
create index audit_log_idx on public.audit_log (at desc);
alter table public.audit_log enable row level security;
create policy audit_read on public.audit_log for select using (public.is_admin());
create policy audit_add on public.audit_log for insert
  with check (public.is_admin() and by = auth.uid());
-- update і delete політик немає — отже заборонені

-- Назва ролі адміна (напр. «Головний розробник»), показується в інтерфейсі
alter table public.admins add column if not exists title text;
