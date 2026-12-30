# Daily report

Daily report app for branch teams. GitHub Pages serves the page; the data is kept in Supabase.

- `index.html`, `logic.js`: the app
- `config.js`: database address and publishable key
- `supabase/schema.sql`: tables, access rules and save checks
- `supabase/functions/remind`: email reminders, started every hour by `supabase/cron.sql`

Never commit sales data, staff emails, access codes or the Gmail app password here. They belong in Supabase only.
