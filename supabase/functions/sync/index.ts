// Copies the team's Google Sheet into the app, one way. The database calls this every minute.
// The sheet must be readable by anyone with the link. {secret, test: true} reads and compares without saving.
import "./convert.js";
// deno-lint-ignore no-explicit-any
const C = (globalThis as any).Convert, env = (k: string) => Deno.env.get(k) ?? "";
const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
async function rpc(fn: string, body: unknown) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? "RPC");
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
Deno.serve(async (q) => {
  try {
    const req = await q.json(), secret = String(req.secret ?? ""), test = req.test === true;
    const d = await rpc("sync_read", { secret, bulan: test ? String(req.month ?? "") : null });
    // deno-lint-ignore no-explicit-any
    const out = await Promise.all(d.tabs.map(async (t: any) => {
      try {
        const r = await fetch(`https://docs.google.com/spreadsheets/d/${t.file}/export?format=csv&gid=${t.gid}`, { signal: AbortSignal.timeout(25000) });
        const text = await r.text();
        if (!r.ok || !(r.headers.get("content-type") ?? "").includes("text/csv")) throw new Error(r.status === 429 ? "Google asked us to slow down" : "The sheet can't be read (" + r.status + ")");
        return { branch: t.branch, month: t.month, ...C.convert(text, t.branch, t.month, d.cfg) };
      } catch (e) { return { branch: t.branch, month: t.month, error: String((e as Error).message).slice(0, 200) }; }
    }));
    return reply(await rpc("sync_save", { secret, tabs: out, test }));
  } catch (e) { return reply({ message: (e as Error).message }, 400); }
});
