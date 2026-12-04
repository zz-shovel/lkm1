const sha = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

const SV = {
  threads: {
    list: (t) => `https://graph.threads.com/v1.0/me/threads?fields=permalink,media_type&limit=10&access_token=${t}`,
    refresh: (t) => `https://graph.threads.com/refresh_access_token?grant_type=th_refresh_token&access_token=${t}`,
  },
  instagram: {
    list: (t) => `https://graph.instagram.com/v26.0/me/media?fields=permalink,media_type&limit=5&access_token=${t}`,
    refresh: (t) => `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${t}`,
  },
};

const json = (o) =>
  new Response(JSON.stringify(o), { headers: { "content-type": "application/json", "cache-control": "no-store" } });

async function latest(kv, s) {
  const cfg = SV[s];
  if (!cfg) return {};
  const cached = JSON.parse((await kv.get("latest:" + s)) || "null");
  if (cached && Date.now() - cached.t < 180000) return { permalink: cached.permalink };
  const tk = JSON.parse((await kv.get("token:" + s)) || "null");
  if (!tk) return cached ? { permalink: cached.permalink } : {};
  try {
    if (Date.now() - tk.issued > 30 * 86400000) {
      const r = await fetch(cfg.refresh(tk.token));
      if (r.ok) {
        const d = await r.json();
        if (d.access_token) {
          tk.token = d.access_token;
          tk.issued = Date.now();
          await kv.put("token:" + s, JSON.stringify(tk));
        }
      }
    }
    const r = await fetch(cfg.list(tk.token));
    if (!r.ok) throw new Error("api");
    const d = await r.json();
    const p = (d.data || []).find((x) => x.permalink && x.media_type !== "REPOST_FACADE");
    if (!p) throw new Error("none");
    await kv.put("latest:" + s, JSON.stringify({ t: Date.now(), permalink: p.permalink }));
    return { permalink: p.permalink };
  } catch (e) {
    return cached ? { permalink: cached.permalink } : {};
  }
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/")) return next();
  const kv = env.PAGE_KV;
  if (!kv) return new Response("KV is not set", { status: 500 });

  if (path === "/api/page" && request.method === "GET") {
    const data = await kv.get("page");
    return new Response(data || "{}", {
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  if (path === "/api/latest" && request.method === "GET") {
    return json(await latest(kv, url.searchParams.get("s")));
  }
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });

  const pw = request.headers.get("x-pw") || "";
  const saved = await kv.get("auth");
  const ok = saved ? (await sha(pw)) === saved : pw === (env.EDIT_PASSWORD || "changeme");
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800));
    return new Response("unauthorized", { status: 401 });
  }
  if (path === "/api/login") return new Response("ok");

  let body;
  try { body = await request.json(); } catch { return new Response("bad json", { status: 400 }); }

  if (path === "/api/page") {
    if (!body || !Array.isArray(body.blocks)) return new Response("bad data", { status: 400 });
    delete body.pw;
    await kv.put("page", JSON.stringify(body));
    return new Response("ok");
  }
  if (path === "/api/password") {
    if (typeof body.pw !== "string" || body.pw.length < 6) return new Response("too short", { status: 400 });
    await kv.put("auth", await sha(body.pw));
    return new Response("ok");
  }
  if (path === "/api/token") {
    if (!SV[body.s] || typeof body.token !== "string" || body.token.length < 20) return new Response("bad token", { status: 400 });
    await kv.put("token:" + body.s, JSON.stringify({ token: body.token, issued: Date.now() }));
    await kv.delete("latest:" + body.s);
    return new Response("ok");
  }
  return new Response("Not Found", { status: 404 });
}
