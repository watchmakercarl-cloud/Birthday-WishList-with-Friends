-- Lets each group's organizer pick a color. Only for databases created before
-- this date; setup.sql already includes it. null means the app's own violet.
alter table public.groups add column color text check (color ~ '^#[0-9a-f]{6}$');
grant select (color), update (color) on public.groups to authenticated;
