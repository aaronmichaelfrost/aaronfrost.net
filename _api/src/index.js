// The storefronts' API.
// POST /hit  (navigator.sendBeacon, text/plain JSON {ev, src}): counts a visitor, view or Buy click for the site the
//            request came from (its Origin), per UTC day, in D1 storefront-ab. No cookies, no IPs. python _api/abtest.py
// GET  /geo: the visitor's country code from Cloudflare, for the regional prices (nothing stored)
// GET  /steamweek: games released on Steam in the last 7 full UTC days (Steam's store search, Games only), for the storefront
//            hero's background count; worked out at most every 6 hours and kept in KV steamweek
// GET  /pkg/version: the latest toolkit package's version {version, bytes, at} (public; the installers' update check)
// POST /pkg {key}: the toolkit package (zip) for a valid Polar license key (checked with Polar, remembered a day in KV
//            pkgkey:<key>) or the owner's token (secret PKG_OWNER). Published by python _api/release_kit.py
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

// Steam's store search lists games newest release first, so the week's count is the gap between two positions in that list:
// the first game released before today and the first released before 7 days ago. Each is found by halving, one game a look.
const SEARCH = "https://store.steampowered.com/search/results/?query=&count=1&category1=998&sort_by=Released_DESC&infinite=1&cc=us&l=english&start=";
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
async function releasedAt(i) {
  const r = await fetch(SEARCH + i, { headers: { "User-Agent": "Mozilla/5.0", "Cookie": "birthtime=470736001; mature_content=1; wants_mature_content=1" } });
  const html = (await r.json()).results_html || "";
  const m = /search_released[^>]*>\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4})\s*</.exec(html);
  return m && m[1] in MONTHS ? Date.UTC(+m[3], MONTHS[m[1]], +m[2]) : null;
}
async function firstBefore(t) {
  let lo = 0, hi = 8000;
  while (lo < hi) {
    const mid = (lo + hi) >> 1, d = await releasedAt(mid);
    if (d !== null && d < t) hi = mid; else lo = mid + 1;
  }
  return lo;
}
const POLAR_ORG = "986f66b7-2cf0-4ae1-a714-92be10ccd019";  // the store the license keys belong to
async function keyOk(env, key) {
  key = String(key || "").trim();
  if (env.PKG_OWNER && key === env.PKG_OWNER) return true;
  if (!/^[A-Za-z0-9-]{8,100}$/.test(key)) return false;
  if ((await env.SIGNUPS.get("pkgkey:" + key)) === "ok") return true;
  const r = await fetch("https://api.polar.sh/v1/customer-portal/license-keys/validate", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, organization_id: POLAR_ORG }) });
  if (r.status !== 200) return false;
  const j = await r.json();
  if (j.status !== "granted") return false;
  await env.SIGNUPS.put("pkgkey:" + key, "ok", { expirationTtl: 86400 });
  return true;
}
async function pkg(req, env, url) {
  if (url.pathname === "/pkg/version") {
    const v = (await env.SIGNUPS.get("pkg:version")) || "{}";
    return new Response(v, { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  let body = {};
  try { body = JSON.parse((await req.text()).slice(0, 500)); } catch {}
  if (!(await keyOk(env, body.key))) return json({ ok: false, error: "That license key isn't valid." }, 403, {});
  const zip = await env.SIGNUPS.get("pkg:zip", "arrayBuffer");
  if (!zip) return json({ ok: false, error: "No package published yet." }, 503, {});
  const v = JSON.parse((await env.SIGNUPS.get("pkg:version")) || "{}");
  return new Response(zip, { status: 200, headers: { "Content-Type": "application/zip", "X-Pkg-Version": v.version || "", "Cache-Control": "no-store" } });
}
async function steamWeek(req, env) {
  const origin = req.headers.get("Origin") || "";
  const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600",
                    "Access-Control-Allow-Origin": SITES[origin] ? origin : "https://aaronstools.dev", "Vary": "Origin" };
  let week = null;
  try { week = JSON.parse((await env.SIGNUPS.get("steamweek")) || "null"); } catch {}
  if (!week || Date.now() - week.at > 6 * 3600e3) {
    try {
      const today = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
      const a = await firstBefore(today), b = await firstBefore(today - 7 * 864e5);
      if (b > a) {
        week = { n: b - a, from: new Date(today - 7 * 864e5).toISOString().slice(0, 10),
                 to: new Date(today - 864e5).toISOString().slice(0, 10), at: Date.now() };
        await env.SIGNUPS.put("steamweek", JSON.stringify(week));
      }
    } catch {}
  }
  return new Response(JSON.stringify(week ? { n: week.n, from: week.from, to: week.to } : {}), { status: 200, headers });
}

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
    if (url.pathname === "/geo" && req.method === "GET") {
      // the visitor's country (from Cloudflare), for the storefronts' regional prices; nothing is stored
      const origin = req.headers.get("Origin") || "";
      return new Response(JSON.stringify({ country: (req.cf && req.cf.country) || "" }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store",
                   "Access-Control-Allow-Origin": SITES[origin] ? origin : "https://aaronstools.dev", "Vary": "Origin" },
      });
    }
    if (url.pathname === "/hit" && req.method === "POST") return hit(req, env);
    if (url.pathname === "/steamweek" && req.method === "GET") return steamWeek(req, env);
    if (url.pathname === "/pkg/version" && req.method === "GET") return pkg(req, env, url);
    if (url.pathname === "/pkg" && req.method === "POST") return pkg(req, env, url);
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
