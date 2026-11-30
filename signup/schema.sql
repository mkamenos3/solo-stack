-- Supabase schema for the email-verified lead-magnet sign-ups (signup/functions/api/*.js).
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- The table is closed to the public (anon/publishable) key; only the two functions below can be called with it.

create table if not exists public.signups (
  id           bigserial primary key,
  name         text        not null,
  email        text        not null,
  kit          text        not null,
  consent      boolean     not null default false,
  token_hash   text,                       -- sha256 of the confirm link token (the token itself is never stored)
  token_sent   timestamptz,
  created_at   timestamptz not null default now(),
  verified_at  timestamptz,
  unique (email, kit)
);

alter table public.signups enable row level security;   -- no policies = no direct access with the public key
revoke all on public.signups from anon, authenticated;

-- Start (or restart) a sign-up. Returns 'wait' if a link was sent for this email + kit less than a minute ago.
create or replace function public.signup_start(p_name text, p_email text, p_kit text, p_consent boolean, p_token_hash text)
returns text language plpgsql security definer set search_path = public as $$
declare last timestamptz;
begin
  select token_sent into last from signups where email = lower(p_email) and kit = p_kit;
  if last is not null and last > now() - interval '1 minute' then
    return 'wait';
  end if;
  insert into signups (name, email, kit, consent, token_hash, token_sent)
  values (left(p_name, 80), lower(left(p_email, 254)), left(p_kit, 64), p_consent, p_token_hash, now())
  on conflict (email, kit) do update
    set name = excluded.name, consent = excluded.consent, token_hash = excluded.token_hash, token_sent = now();
  return 'sent';
end $$;

-- Confirm a link. Returns the kit slug, or null if the link is unknown or older than 7 days.
create or replace function public.signup_verify(p_token_hash text)
returns text language plpgsql security definer set search_path = public as $$
declare k text;
begin
  update signups set verified_at = coalesce(verified_at, now())
   where token_hash = p_token_hash and token_sent > now() - interval '7 days'
  returning kit into k;
  return k;
end $$;

revoke all on function public.signup_start(text, text, text, boolean, text) from public;
revoke all on function public.signup_verify(text) from public;
grant execute on function public.signup_start(text, text, text, boolean, text) to anon;
grant execute on function public.signup_verify(text) to anon;
