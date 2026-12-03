// Supabase Edge Function: create / reset / deactivate logins from the admin console.
// Needs the service-role key, which only exists on the server (Supabase injects it as SUPABASE_SERVICE_ROLE_KEY).
// Deploy:  supabase functions deploy admin-users
// Callers: the head admin (any organisation) or a shop owner (own organisation only).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Not signed in" }, 401);

    // who is calling? (uses the caller's own token, so database rules apply)
    const asCaller = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: u, error: ue } = await asCaller.auth.getUser();
    if (ue || !u?.user) return json({ error: "Not signed in" }, 401);
    const { data: isSuper } = await asCaller.rpc("is_super");
    const { data: st } = await asCaller.rpc("my_status");
    const mine = Array.isArray(st) && st[0] ? st[0] : null;

    const body = await req.json();
    const admin = createClient(url, service, { auth: { persistSession: false } });
    const action = String(body.action ?? "");

    // which organisation is the target, and is the caller allowed to touch it?
    let orgId: string | null = body.org_id ?? null;
    if (action === "create") {
      if (!isSuper) { // shop owners may only add people to their own shop
        if (!mine || mine.role !== "owner" || !mine.live) return json({ error: "Not allowed" }, 403);
        orgId = mine.org_id;
      }
      if (!orgId) return json({ error: "org_id required" }, 400);
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Enter a valid email" }, 400);
      if (password.length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
      const role = isSuper ? String(body.role ?? "staff") : (body.role === "manager" ? "manager" : "staff"); // owners cannot mint owners
      const { data: cu, error: ce } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (ce || !cu?.user) return json({ error: ce?.message ?? "Could not create login" }, 400);
      const { error: ae } = await admin.rpc("service_attach_member", {
        p_user: cu.user.id, p_org: orgId, p_email: email, p_name: body.full_name ?? null, p_role: role, p_access: body.access ?? {},
      });
      if (ae) { await admin.auth.admin.deleteUser(cu.user.id); return json({ error: ae.message }, 400); }
      return json({ ok: true, user_id: cu.user.id });
    }

    if (action === "delete_org") {
      if (!isSuper) return json({ error: "Not allowed" }, 403);
      if (!orgId) return json({ error: "org_id required" }, 400);
      const { data: ms } = await admin.from("members").select("user_id").eq("org_id", orgId);
      const { data: sa } = await admin.from("super_admins").select("user_id");
      const keep = new Set((sa ?? []).map((x: { user_id: string }) => x.user_id));
      for (const m of ms ?? []) {
        if (keep.has(m.user_id)) continue; // never delete a head admin login
        await admin.auth.admin.deleteUser(m.user_id);
      }
      const { error: de } = await admin.from("organisations").delete().eq("id", orgId);
      if (de) return json({ error: de.message }, 400);
      return json({ ok: true });
    }

    if (action === "reset_password" || action === "deactivate" || action === "activate") {
      const target = String(body.user_id ?? "");
      const { data: tm } = await admin.from("members").select("user_id, org_id, role").eq("user_id", target).maybeSingle();
      if (!tm) return json({ error: "Unknown user" }, 404);
      const okOwner = mine && mine.role === "owner" && mine.live && mine.org_id === tm.org_id && tm.role !== "owner";
      if (!isSuper && !okOwner) return json({ error: "Not allowed" }, 403);
      if (action === "reset_password") {
        const pw = String(body.password ?? "");
        if (pw.length < 8) return json({ error: "Password needs at least 8 characters" }, 400);
        const { error } = await admin.auth.admin.updateUserById(target, { password: pw });
        if (error) return json({ error: error.message }, 400);
      } else {
        await admin.from("members").update({ active: action === "activate" }).eq("user_id", target);
      }
      return json({ ok: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
