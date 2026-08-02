-- ctf_progress.level was an integer column left over from the old CTF, which
-- only ever wrote 0/1/2. The rewritten challenges use text ids (web1, crypto2,
-- pwn1, ...), so every submit failed with:
--   invalid input syntax for type integer: "web2"
-- ... while still reporting "correct" to the player, since submit.js didn't
-- check the write's result at the time. Run this once in the Supabase SQL
-- editor.
--
-- USING level::text converts existing 0/1/2 rows to '0'/'1'/'2' rather than
-- dropping them — harmless, since no current challenge id collides with those.

ALTER TABLE public.ctf_progress
  ALTER COLUMN level TYPE text USING level::text;
