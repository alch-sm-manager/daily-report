# Daily report

Daily report app for branch teams. GitHub Pages serves the page; the data is kept in Supabase.

- `index.html`, `logic.js`: the app
- `config.js`: database address and publishable key
- `supabase/schema.sql`: tables, access rules and save checks
- `supabase/functions/remind`: email reminders, started every hour by `supabase/cron.sql`
- `supabase/functions/sync`, `supabase/sync.sql`: one-way copy from the team's Google Sheet, every minute

Branch teams open their report by choosing the branch name, so anyone with the address can read and change branch entries. Reports, targets, settings and approving annual leave need the manager code.

Never commit sales data, staff emails, access codes or the Gmail app password here. They belong in Supabase only.

## Product sales (`produk/`)

Daily product sales by channel, product and colour, with a month to month report. It replaces the 2026 Google Sheet.

- `produk/`: the page, served at `/daily-report/produk/`. It reuses `config.js`
- `supabase/produk/schema.sql`: tables in the private schema `produk`, and the only two calls the page can make, `produk_baca()` and `produk_simpan()`
- `supabase/produk/products.sql`: the starting list of products and colours

There is no password. Each person has a personal link ending in `#k=...`; never commit one. Managers copy or replace links under Setup.
