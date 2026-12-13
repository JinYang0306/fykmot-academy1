import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  const size = Math.max(left.length, right.length);
  for (let i = 0; i < size; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const hostPassword = Deno.env.get("HOST_ACCESS_PASSWORD");
  if (!url || !anonKey || !serviceKey || !hostPassword) {
    return json({ error: "Host authentication is not configured. Ask the project owner to set the Edge Function secrets." }, 503);
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json({ error: "Sign in is required." }, 401);

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "Your session is invalid. Refresh and try again." }, 401);

  let password = "";
  try {
    const body = await req.json();
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (!password || password.length > 256) return json({ error: "Enter the Host password." }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const userId = userData.user.id;
  const { data: attempt } = await admin.from("host_access_attempts")
    .select("failed_attempts,locked_until").eq("user_id", userId).maybeSingle();
  if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
    return json({ error: "Too many incorrect attempts. Try again in 15 minutes." }, 429);
  }

  if (!constantTimeEqual(password, hostPassword)) {
    const failures = (attempt?.failed_attempts ?? 0) + 1;
    await admin.from("host_access_attempts").upsert({
      user_id: userId,
      failed_attempts: failures >= 5 ? 0 : failures,
      locked_until: failures >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
      updated_at: new Date().toISOString(),
    });
    return json({ error: failures >= 5 ? "Too many incorrect attempts. Try again in 15 minutes." : "Incorrect Host password." }, 401);
  }

  const { error: sessionError } = await admin.from("host_access_sessions").upsert({
    user_id: userId,
    expires_at: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(),
  });
  if (sessionError) return json({ error: "Could not create Host session. Please try again." }, 500);

  await admin.from("host_access_attempts").upsert({
    user_id: userId, failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
  });
  return json({ success: true, expires_in: 43200 });
});
