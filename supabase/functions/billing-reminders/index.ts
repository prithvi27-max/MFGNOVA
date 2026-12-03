// Supabase Edge Function: emails YOU a bill reminder 3 days before each customer's due date.
// Triggered daily by pg_cron (header x-cron-secret) or manually by the head admin from the app.
// Secrets needed (Edge Functions > Secrets): RESEND_API_KEY, CRON_SECRET.  Optional: FROM_EMAIL, ADMIN_EMAIL.
// Turn OFF "Verify JWT" for this function (cron cannot send a user token); the function checks the secret itself.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const inr = (n: number) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));

    // who is calling?
    const cron = Deno.env.get("CRON_SECRET");
    let allowed = !!cron && req.headers.get("x-cron-secret") === cron;
    if (!allowed) {
      const auth = req.headers.get("Authorization") ?? "";
      if (auth.startsWith("Bearer ")) {
        const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
        const { data: isSuper } = await asCaller.rpc("is_super");
        allowed = isSuper === true;
      }
    }
    if (!allowed) return json({ error: "Not allowed" }, 403);

    const { data: settings } = await admin.rpc("service_get_settings");
    const to = (settings?.admin_email as string) || Deno.env.get("ADMIN_EMAIL") || "";
    if (!to) return json({ error: "Set your reminder email in Admin > Settings first" }, 400);
    const key = Deno.env.get("RESEND_API_KEY");
    if (!key) return json({ error: "RESEND_API_KEY secret is missing" }, 400);
    const gstPct = Number(settings?.gst_pct ?? 0) || 0;

    // which customers?
    let targets: { org_id: string; org_name: string; paid_until: string }[] = [];
    if (body.org_id) {
      const { data: o } = await admin.from("organisations").select("id,name,paid_until").eq("id", body.org_id).maybeSingle();
      if (!o) return json({ error: "Unknown customer" }, 404);
      targets = [{ org_id: o.id, org_name: o.name, paid_until: o.paid_until }];
    } else {
      const { data } = await admin.rpc("service_due_orgs", { p_days: Number(body.days ?? 3) });
      targets = data ?? [];
    }

    const sent: string[] = [];
    for (const t of targets) {
      let billId = (await admin.rpc("service_unpaid_bill", { p_org: t.org_id, p_due: t.paid_until })).data as string | null;
      if (!billId) {
        const mk = await admin.rpc("make_bill", { p_org: t.org_id, p_months: 1, p_gst: gstPct });
        if (mk.error) { sent.push(`${t.org_name}: ${mk.error.message}`); continue; }
        billId = mk.data as string;
      }
      const { data: b } = await admin.from("bills").select("*").eq("id", billId).single();
      const lines = (b.lines as { name: string; price_month: number; months: number; amount: number }[])
        .map((l) => `<tr><td style="padding:4px 10px;border-bottom:1px solid #eee">${esc(l.name)}</td><td style="padding:4px 10px;border-bottom:1px solid #eee;text-align:right">${inr(l.amount)}</td></tr>`).join("");
      const days = Math.round((new Date(b.due_date).getTime() - Date.now()) / 86400000);
      const html = `<div style="font-family:Arial,sans-serif;max-width:560px">
        <h2 style="color:#0b1f4d;margin:0 0 6px">Bill due ${days <= 0 ? "now" : "in " + days + " day(s)"}: ${esc(t.org_name)}</h2>
        <p style="color:#555;margin:0 0 12px">${esc(b.bill_no)} · period ${esc(b.period_from)} to ${esc(b.period_to)} · due <b>${esc(b.due_date)}</b></p>
        <table style="border-collapse:collapse;width:100%">${lines}
        <tr><td style="padding:6px 10px;text-align:right">Subtotal</td><td style="padding:6px 10px;text-align:right">${inr(b.subtotal)}</td></tr>
        ${Number(b.gst) > 0 ? `<tr><td style="padding:6px 10px;text-align:right">GST ${b.gst_pct}%</td><td style="padding:6px 10px;text-align:right">${inr(b.gst)}</td></tr>` : ""}
        <tr><td style="padding:6px 10px;text-align:right"><b>Total</b></td><td style="padding:6px 10px;text-align:right"><b>${inr(b.total)}</b></td></tr></table>
        <p style="color:#555">Open MFGNOVA &gt; Admin &gt; ${esc(t.org_name)} &gt; Bills to print the bill or mark it paid.</p></div>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: Deno.env.get("FROM_EMAIL") ?? "MFGNOVA <onboarding@resend.dev>", to: [to], subject: `Bill due ${b.due_date}: ${t.org_name} ${inr(b.total)}`, html }),
      });
      if (!r.ok) { sent.push(`${t.org_name}: email failed (${r.status} ${(await r.text()).slice(0, 120)})`); continue; }
      await admin.rpc("service_mark_reminded", { p_bill: billId });
      sent.push(`${t.org_name}: reminder sent`);
    }
    return json({ ok: true, checked: targets.length, results: sent });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
