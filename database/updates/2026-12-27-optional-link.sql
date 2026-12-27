-- Makes a wish's shopping link optional. Only for databases created before
-- this date; setup.sql already includes it.
alter table public.wishes alter column url drop not null;
