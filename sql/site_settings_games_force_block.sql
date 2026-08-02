-- New site_settings key backing the owner-panel "force block games" toggle.
-- toggleSetting() in owner/script.js only UPDATEs existing rows, so the row
-- has to be created once. Run this once in the Supabase SQL editor.

INSERT INTO public.site_settings (key, value)
VALUES ('games_force_block', 'false')
ON CONFLICT (key) DO NOTHING;
