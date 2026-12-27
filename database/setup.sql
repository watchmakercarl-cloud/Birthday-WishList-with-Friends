-- Little Wishes: complete database setup.
--
-- Run once on a new Supabase project: SQL Editor > New query > paste > Run.
--
-- Access model
--   * Every table has row level security, and starts with no privileges.
--   * Members of a group can see each other's profile and ACTIVE wishes.
--   * People can only write their own profile and wishes.
--   * A reservation row can only be read by the person who made it. Everyone
--     else learns at most "reserved", through get_group_wishes(). The person
--     whose wish it is learns nothing, so gifts stay a surprise.

begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  display_name  text not null check (char_length(btrim(display_name)) between 1 and 40),
  avatar        text not null default '🎈' check (char_length(avatar) between 1 and 8),
  birth_month   smallint not null,
  birth_day     smallint not null,
  -- For February 29 birthdays: the day to celebrate on in ordinary years.
  leap_day_on   text not null default 'feb28' check (leap_day_on in ('feb28', 'mar1')),
  created_at    timestamptz not null default now(),
  constraint profiles_real_date check (
    birth_month between 1 and 12
    and birth_day between 1 and
      case
        when birth_month = 2 then 29
        when birth_month in (4, 6, 9, 11) then 30
        else 31
      end
  )
);

create table public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(btrim(name)) between 1 and 50),
  invite_code  text not null unique,
  color        text check (color ~ '^#[0-9a-f]{6}$'), -- null: the app's own violet
  created_at   timestamptz not null default now()
);

create table public.group_members (
  group_id   uuid not null references public.groups (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user on public.group_members (user_id);

create table public.wishes (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid not null,
  owner_id     uuid not null,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  -- Optional. Only web links: blocks javascript: and similar.
  url          text check (url ~* '^https?://[^[:space:]]+$' and char_length(url) <= 2000),
  notes        text check (char_length(notes) <= 500),
  -- Null while the wish is active.
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  -- Leaving a group removes the wishes made in it.
  foreign key (group_id, owner_id)
    references public.group_members (group_id, user_id) on delete cascade
);
create index wishes_by_owner on public.wishes (group_id, owner_id);

create table public.reservations (
  id           uuid primary key default gen_random_uuid(),
  -- The unique constraint is what makes double reservations impossible.
  -- It becomes null if the wish is deleted, so the buyer still finds out.
  wish_id      uuid unique references public.wishes (id) on delete set null,
  group_id     uuid not null,
  reserver_id  uuid not null,
  wish_owner   uuid references public.profiles (id) on delete set null,
  wish_title   text not null,
  created_at   timestamptz not null default now(),
  -- Leaving a group releases the gifts reserved in it.
  foreign key (group_id, reserver_id)
    references public.group_members (group_id, user_id) on delete cascade
);
create index reservations_by_reserver on public.reservations (group_id, reserver_id);

-- ---------------------------------------------------------------------------
-- Helpers used by the policies (security definer avoids recursive policies)
-- ---------------------------------------------------------------------------

create function private.is_member(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = (select auth.uid())
  );
$$;

create function private.is_group_owner(gid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.group_members
    where group_id = gid and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

create function private.shares_group_with(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.group_members mine
    join public.group_members theirs using (group_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = other
  );
$$;

-- Eight characters from an alphabet without look-alikes (no 0/O, 1/I/L).
create function private.new_invite_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  code text := '';
  b int;
begin
  while char_length(code) < 8 loop
    b := get_byte(extensions.gen_random_bytes(1), 0);
    -- 248 = 8 * 31: skip the rest so every character is equally likely.
    if b < 248 then
      code := code || substr(alphabet, b % 31 + 1, 1);
    end if;
  end loop;
  return code;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rules enforced by triggers
-- ---------------------------------------------------------------------------

-- At most five active wishes per person per group. Locking the membership row
-- makes simultaneous adds from two devices queue up rather than both pass.
create function private.enforce_wish_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.archived_at is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.archived_at is null then
    return new;
  end if;

  perform 1 from public.group_members
  where group_id = new.group_id and user_id = new.owner_id
  for no key update;

  if (
    select count(*) from public.wishes
    where group_id = new.group_id and owner_id = new.owner_id
      and archived_at is null and id <> new.id
  ) >= 5 then
    raise exception 'wish_limit_reached' using errcode = 'P0001';
  end if;

  -- A wish restored long after it was archived is a fresh wish, so an old
  -- reservation is dropped. A quick undo keeps it, so nobody double-buys.
  if tg_op = 'UPDATE' and old.archived_at < now() - interval '14 days' then
    delete from public.reservations where wish_id = new.id;
  end if;
  return new;
end;
$$;

create trigger wishes_limit before insert or update of archived_at on public.wishes
for each row execute function private.enforce_wish_limit();

-- When someone leaves: delete an empty group, and never leave one ownerless.
create function private.after_member_left() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.groups where id = old.group_id for update;
  if not found then
    return null;
  end if;
  if not exists (select 1 from public.group_members where group_id = old.group_id) then
    delete from public.groups where id = old.group_id;
  elsif not exists (
    select 1 from public.group_members where group_id = old.group_id and role = 'owner'
  ) then
    update public.group_members set role = 'owner'
    where group_id = old.group_id and user_id = (
      select user_id from public.group_members
      where group_id = old.group_id order by joined_at, user_id limit 1
    );
  end if;
  return null;
end;
$$;

create trigger group_members_left after delete on public.group_members
for each row execute function private.after_member_left();

-- ---------------------------------------------------------------------------
-- Privileges and row level security
-- ---------------------------------------------------------------------------

alter table public.profiles      enable row level security;
alter table public.groups        enable row level security;
alter table public.group_members enable row level security;
alter table public.wishes        enable row level security;
alter table public.reservations  enable row level security;

revoke all on public.profiles, public.groups, public.group_members,
  public.wishes, public.reservations from public, anon, authenticated;

grant select (id, display_name, avatar, birth_month, birth_day, leap_day_on, created_at),
      insert (id, display_name, avatar, birth_month, birth_day, leap_day_on),
      update (display_name, avatar, birth_month, birth_day, leap_day_on)
  on public.profiles to authenticated;
grant select (id, name, invite_code, color, created_at), update (name, color)
  on public.groups to authenticated;
grant select (group_id, user_id, role, joined_at), delete
  on public.group_members to authenticated;
-- Column grants (not table grants) also keep Postgres's hidden row-lock
-- columns unreadable: they could hint to an owner that a wish was reserved.
grant select (id, group_id, owner_id, title, url, notes, archived_at, created_at),
      insert (group_id, owner_id, title, url, notes),
      update (title, url, notes, archived_at),
      delete
  on public.wishes to authenticated;
-- reservations: no direct access at all; only the functions below touch it.

create policy "see yourself and people in your groups" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or private.shares_group_with(id));
create policy "create your own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "edit your own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members see their groups" on public.groups
  for select to authenticated using (private.is_member(id));
create policy "owners rename their group" on public.groups
  for update to authenticated
  using (private.is_group_owner(id)) with check (private.is_group_owner(id));

create policy "members see who is in the group" on public.group_members
  for select to authenticated using (private.is_member(group_id));
create policy "leave, or be removed by the owner" on public.group_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.is_group_owner(group_id));

create policy "own wishes, and active wishes in your groups" on public.wishes
  for select to authenticated
  using (
    owner_id = (select auth.uid())
    or (archived_at is null and private.is_member(group_id))
  );
create policy "add your own wishes" on public.wishes
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and private.is_member(group_id));
create policy "edit your own wishes" on public.wishes
  for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "delete your own wishes" on public.wishes
  for delete to authenticated using (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------

create function public.create_group(group_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'profile_required';
  end if;
  insert into public.groups (name, invite_code)
  values (btrim(group_name), private.new_invite_code())
  returning id into gid;
  insert into public.group_members (group_id, user_id, role)
  values (gid, auth.uid(), 'owner');
  return gid;
end;
$$;

-- Lets the invitation page name the group before sign-in. Needs the exact code.
create function public.preview_invite(code text)
returns table (group_name text, member_count bigint)
language sql stable security definer set search_path = '' as $$
  select g.name, (select count(*) from public.group_members m where m.group_id = g.id)
  from public.groups g
  where g.invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
$$;

create function public.join_group(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  gid uuid;
begin
  if not exists (select 1 from public.profiles where id = auth.uid()) then
    raise exception 'profile_required';
  end if;
  select id into gid from public.groups
  where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))
  for update;
  if gid is null then
    raise exception 'invite_not_found';
  end if;
  if exists (select 1 from public.group_members where group_id = gid and user_id = auth.uid()) then
    return gid;
  end if;
  if (select count(*) from public.group_members where group_id = gid) >= 50 then
    raise exception 'group_full';
  end if;
  insert into public.group_members (group_id, user_id) values (gid, auth.uid());
  return gid;
end;
$$;

create function public.reset_invite_code(gid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  code text;
begin
  if not private.is_group_owner(gid) then
    raise exception 'not_allowed';
  end if;
  update public.groups set invite_code = private.new_invite_code()
  where id = gid returning invite_code into code;
  return code;
end;
$$;

-- Active wishes in a group. status is 'available', 'reserved' or 'mine'
-- (reserved by the caller), and always null on the caller's own wishes.
create function public.get_group_wishes(gid uuid)
returns table (
  id uuid, group_id uuid, owner_id uuid, title text, url text, notes text,
  archived_at timestamptz, created_at timestamptz, status text
)
language sql stable security definer set search_path = '' as $$
  select w.id, w.group_id, w.owner_id, w.title, w.url, w.notes,
    w.archived_at, w.created_at,
    case
      when w.owner_id = auth.uid() then null
      when r.id is null then 'available'
      when r.reserver_id = auth.uid() then 'mine'
      else 'reserved'
    end
  from public.wishes w
  left join public.reservations r on r.wish_id = w.id
  where w.group_id = gid and w.archived_at is null and private.is_member(gid)
  order by w.created_at, w.id;
$$;

create function public.reserve_wish(wid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  w public.wishes;
begin
  select * into w from public.wishes where id = wid for key share;
  if w.id is null or w.archived_at is not null or not private.is_member(w.group_id) then
    raise exception 'wish_unavailable';
  end if;
  if w.owner_id = auth.uid() then
    raise exception 'own_wish';
  end if;
  insert into public.reservations (wish_id, group_id, reserver_id, wish_owner, wish_title)
  values (w.id, w.group_id, auth.uid(), w.owner_id, w.title)
  on conflict (wish_id) do nothing;
  if not exists (
    select 1 from public.reservations where wish_id = wid and reserver_id = auth.uid()
  ) then
    raise exception 'already_reserved';
  end if;
end;
$$;

-- Only ever touches the caller's own reservation.
create function public.release_wish(wid uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.reservations where wish_id = wid and reserver_id = auth.uid();
$$;

create function public.release_reservation(rid uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.reservations where id = rid and reserver_id = auth.uid();
$$;

-- The caller's own reservations, including wishes since archived or deleted.
create function public.my_reservations(gid uuid)
returns table (
  id uuid, wish_id uuid, wish_owner uuid, reserved_title text,
  title text, url text, notes text, wish_state text
)
language sql stable security definer set search_path = '' as $$
  select r.id, r.wish_id, r.wish_owner, r.wish_title, w.title, w.url, w.notes,
    case
      when w.id is null then 'deleted'
      when w.archived_at is not null then 'archived'
      else 'active'
    end
  from public.reservations r
  left join public.wishes w on w.id = r.wish_id
  where r.group_id = gid and r.reserver_id = auth.uid()
  order by r.created_at;
$$;

create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

-- Functions are callable by everyone unless this is taken away first.
revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_member(uuid), private.is_group_owner(uuid),
  private.shares_group_with(uuid) to authenticated;

revoke execute on function
  public.create_group(text), public.preview_invite(text), public.join_group(text),
  public.reset_invite_code(uuid), public.get_group_wishes(uuid), public.reserve_wish(uuid),
  public.release_wish(uuid), public.release_reservation(uuid),
  public.my_reservations(uuid), public.delete_my_account()
  from public, anon, authenticated;
grant execute on function
  public.create_group(text), public.preview_invite(text), public.join_group(text),
  public.reset_invite_code(uuid), public.get_group_wishes(uuid), public.reserve_wish(uuid),
  public.release_wish(uuid), public.release_reservation(uuid),
  public.my_reservations(uuid), public.delete_my_account()
  to authenticated;
grant execute on function public.preview_invite(text) to anon;

commit;
