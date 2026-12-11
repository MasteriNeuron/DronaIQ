-- 049: name faces for the school assistant.
--
-- Each school now picks its assistant from a curated set of names, each with its own robot face
-- (lib/aira/name-faces.ts). The pick is stored as avatar_key 'nf-<name>' (lower case letters only),
-- next to the name itself in assistant_name. The earlier keys (dronaiq, m01..c10, custom) stay valid,
-- so nothing a school saved before breaks. The default assistant becomes Vidya with her graduation cap.
-- The application checks that an 'nf-' key names a real face; the database only checks its shape.

alter table public.school_assistant_settings
  drop constraint if exists school_assistant_settings_avatar_key_check;

alter table public.school_assistant_settings
  add constraint school_assistant_settings_avatar_key_check
  check (avatar_key ~ '^(dronaiq|custom|[mfc](0[1-9]|10)|nf-[a-z]{2,12})$');

alter table public.school_assistant_settings alter column avatar_key set default 'nf-vidya';
alter table public.school_assistant_settings alter column assistant_name set default 'Vidya';
