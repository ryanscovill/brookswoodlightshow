// Cloudflare Worker: relay for the "Play on the Outside Speakers" button on brookswoodlightshow.com.
//
// The page posts here; this Worker posts to a Home Assistant webhook, which switches the speakers on
// for 10 minutes. The Home Assistant address is the secret HA_WEBHOOK_URL, so it never appears in the page.
// Home Assistant checks the hours again and that the show is playing, so this Worker is not the only guard.
//
//   GET  /  -> { open: true|false }                 is the button usable right now?
//   POST /  -> { ok: true, minutes: 10 }            speakers switched on
//              { ok: false, reason: "closed" | "slow_down" | "error" }
//
// Deploy: see README.md ("Outside speakers button").

const ALLOWED_ORIGINS = ["https://brookswoodlightshow.com", "https://www.brookswoodlightshow.com"];
const TIME_ZONE = "America/Vancouver";
const OPEN_MINUTE = 17 * 60 + 30;   // 5:30 PM  (keep in step with index.html and the Home Assistant automation)
const CLOSE_MINUTE = 21 * 60;       // 9:00 PM
const ON_MINUTES = 10;
const PRESS_GAP_MS = 10 * 1000;     // one press per visitor every 10 s

const lastPress = new Map();        // per Worker instance; a light brake, not a hard limit

function isOpen(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  const minute = get("hour") * 60 + get("minute");
  return minute >= OPEN_MINUTE && minute < CLOSE_MINUTE;
}

function reply(body, status, origin) {
  const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "Vary": "Origin" };
  if (ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";

    if (request.method === "OPTIONS") return reply(null, 204, origin);
    if (request.method === "GET") return reply({ open: isOpen() }, 200, origin);
    if (request.method !== "POST") return reply({ ok: false, reason: "error" }, 405, origin);

    if (!ALLOWED_ORIGINS.includes(origin)) return reply({ ok: false, reason: "error" }, 403, origin);
    if (!isOpen()) return reply({ ok: false, reason: "closed" }, 200, origin);

    const who = request.headers.get("CF-Connecting-IP") || "unknown";
    const now = Date.now();
    if (now - (lastPress.get(who) || 0) < PRESS_GAP_MS) return reply({ ok: false, reason: "slow_down" }, 429, origin);
    if (lastPress.size > 5000) lastPress.clear();
    lastPress.set(who, now);

    if (!env.HA_WEBHOOK_URL) return reply({ ok: false, reason: "error" }, 500, origin);
    try {
      const res = await fetch(env.HA_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "brookswood-speakers-worker" },
        body: "{}",
      });
      if (!res.ok) return reply({ ok: false, reason: "error" }, 502, origin);
    } catch (err) {
      return reply({ ok: false, reason: "error" }, 502, origin);
    }
    return reply({ ok: true, minutes: ON_MINUTES }, 200, origin);
  },
};
