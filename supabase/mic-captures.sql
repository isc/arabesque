-- Mic-mode captures: a private Storage bucket the capture page uploads into.
--
-- public/dev/mic-capture.html records, on one clock, a microphone take of a
-- piano that also sends MIDI — the sound mic mode works from, and the notes it
-- should have found. scripts/mic-captures.mjs fetches them and replays the
-- sound through the detector. Same shape as the feedback table
-- (feedback.sql): the browser can write and nothing else; reading back goes
-- through the Management API's keys, outside the app.
--
-- ⚠ No migration system: applied by hand (this file through the Management
-- API's database/query, or psql), and this file is the canonical record.
-- Idempotent.
--
-- Signed-in players only, each into a folder named after their own id, so
-- the anonymous key ships no way to fill the bucket. 50 MB is a little under
-- five minutes of 48 kHz 16-bit mono.
--
-- A device set to it also sends minutes of the sessions played on it, into a
-- sessions/ folder of that same folder (public/js/sessionCapture.js), far
-- more sound than takes ever were. `scripts/mic-captures.mjs harvest` takes
-- them out as it fetches them — but nothing makes anybody run it, and the
-- plan's storage is the whole project's: over it, Supabase restricts the
-- project, and that is sign-in, sync and feedback going down for every
-- player. So the bucket refuses an upload once it holds 500 MB (six days of
-- one device's minutes), and a recorder left to itself stops there; the
-- capture page shows the refusal.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mic-captures', 'mic-captures', false, 52428800, array['audio/wav'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- What the bucket holds. Security definer: the players have no right to read
-- the bucket, so the policy's own query would count nothing.
create or replace function public.mic_captures_bytes() returns bigint
  language sql stable security definer set search_path = ''
  as $$ select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects where bucket_id = 'mic-captures' $$;
revoke all on function public.mic_captures_bytes() from public, anon;
grant execute on function public.mic_captures_bytes() to authenticated;

drop policy if exists "mic captures: players upload into their own folder" on storage.objects;
create policy "mic captures: players upload into their own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'mic-captures'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (select public.mic_captures_bytes()) < 524288000
  );
