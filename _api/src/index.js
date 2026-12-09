// The storefronts' API.
// POST /hit  (navigator.sendBeacon, text/plain JSON {ev, src}): counts a visitor, view or Buy click for the site the
//            request came from (its Origin), per UTC day, in D1 storefront-ab. No cookies, no IPs. python _api/abtest.py
// POST /signup {email, website (honeypot), page}: the old early-access list, KV signup:<email>. python _api/signups.py
const ORIGINS = ["https://aaronfrost.net", "https://www.aaronfrost.net"];
const SITES = { "https://aaronstools.dev": "aaronstools.dev", "https://www.aaronstools.dev": "aaronstools.dev",
                "https://sigmalabs.tools": "sigmalabs.tools", "https://www.sigmalabs.tools": "sigmalabs.tools" };
const EVENTS = ["visitor", "view", "buy"];

async function hit(req, env) {
  const site = SITES[req.headers.get("Origin") || ""];
  if (!site) return new Response(null, { status: 204 });
  let body = {};
  try { body = JSON.parse((await req.text()).slice(0, 500)); } catch {}
  const ev = EVENTS.includes(body.ev) ? body.ev : "";
  if (!ev) return new Response(null, { status: 204 });
  let src = String(body.src || "direct").toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9.-]/g, "").slice(0, 60) || "direct";
  if (src === site) src = "direct";  // moving around inside the site
  const day = new Date().toISOString().slice(0, 10);
  await env.AB.prepare("INSERT INTO hits (day, site, ev, src, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT (day, site, ev, src) DO UPDATE SET n = n + 1")
    .bind(day, site, ev, src).run();
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": req.headers.get("Origin") } });
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cors(req) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(origin) ? origin : ORIGINS[0],
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

export default {
  async fetch(req, env) {
    const h = cors(req);
    const url = new URL(req.url);
    if (url.pathname === "/hit" && req.method === "POST") return hit(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (url.pathname !== "/signup" || req.method !== "POST") return json({ ok: false, error: "Not found" }, 404, h);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ ok: false, error: "Bad request" }, 400, h);
    }
    if (body && body.website) return json({ ok: true }, 200, h); // a bot filled the hidden field

    const email = String((body && body.email) || "").trim().toLowerCase();
    if (email.length > 254 || !EMAIL.test(email)) {
      return json({ ok: false, error: "That email doesn't look right." }, 400, h);
    }

    const key = "signup:" + email;
    if (!(await env.SIGNUPS.get(key))) {
      await env.SIGNUPS.put(key, JSON.stringify({
        at: new Date().toISOString(),
        page: String((body && body.page) || "tools").slice(0, 40),
        country: (req.cf && req.cf.country) || "",
      }));
    }
    return json({ ok: true }, 200, h);
  },
};
