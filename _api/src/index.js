// Early-access sign-ups for aaronfrost.net/tools. POST /signup {email, website (honeypot), page}.
// Stored in KV as signup:<email> = {at, page, country}. List them: python _api/signups.py
const ORIGINS = ["https://aaronfrost.net", "https://www.aaronfrost.net"];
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
