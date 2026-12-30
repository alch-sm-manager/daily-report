// Email reminders. The database calls this every hour; the Settings page calls it for a sample.
// Secrets needed: GMAIL_USER, GMAIL_APP_PASSWORD.
import nodemailer from "npm:nodemailer@6.9.16";
import "./logic.js";
// deno-lint-ignore no-explicit-any
const L = (globalThis as any).Logic, env = (k: string) => Deno.env.get(k) ?? "";
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, apikey, authorization" };
const reply = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "content-type": "application/json" } });
async function rpc(fn: string, body: unknown) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? "RPC");
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
Deno.serve(async (q) => {
  if (q.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const req = await q.json(), sample = typeof req.kod === "string";
    const d = await rpc("remind_read", sample ? { kod: req.kod } : { secret: String(req.secret ?? "") });
    const today = L.today(), hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
    const cfg = d.cfg, r = cfg.reminder ?? {}, M = Object.fromEntries(d.entries.map((e: { date: string; branch: string }) => [L.key(e.date, e.branch), e]));
    if (!sample && (!r.on || hour < r.hour)) return reply("Not now");
    if (!sample && r.from && r.from > cfg.start) cfg.start = r.from;
    const list = L.reminders(cfg, d.emails, (x: string, b: string) => M[L.key(x, b)], today, env("APP_URL") || "https://alch-sm-manager.github.io/daily-report/");
    const mail = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: env("GMAIL_USER"), pass: env("GMAIL_APP_PASSWORD").replace(/\s/g, "") } });
    const send = (to: string, subject: string, text: string) => mail.sendMail({ from: { name: "Daily report", address: env("GMAIL_USER") }, to, subject, text });
    if (sample) {
      if (!list.length) return reply("No empty boxes to use as a sample");
      await send(env("GMAIL_USER"), "[Sample] " + list[0].subject, list[0].body);
      return reply("Sample sent to your email");
    }
    let sent = d.sent; if (sent.d !== today) sent = { d: today, ids: [] };
    if (sent.all) return reply("Already sent today");
    let fail = false;
    for (const x of list) {
      if (sent.ids.includes(x.id)) continue;
      let st = "No email address";
      if (x.to) try { await send(x.to, x.subject, x.body); st = `Sent, ${x.count} boxes`; } catch (e) { st = "Failed: " + String((e as Error).message).slice(0, 200); fail = true; }
      if (!st.startsWith("Failed")) sent.ids.push(x.id);
      await rpc("remind_done", { sent, who: x.name, status: st });
    }
    if (!fail) await rpc("remind_done", { sent: { ...sent, all: true } });
    return reply("Done");
  } catch (e) { return reply({ message: (e as Error).message }, 400); }
});
