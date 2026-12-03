// Cloudflare Worker: relay for the "Play on the Outside Speakers" button on brookswoodlightshow.com.
//
// The page posts here; this Worker posts to a Home Assistant webhook, which switches the speakers on
// for 10 minutes. The Home Assistant address is the secret HA_WEBHOOK_URL, so it never appears in the page.
// Home Assistant checks the hours again and that the show is playing, so this Worker is not the only guard.
//
// The time the speakers switch off is kept in the SPEAKER_STATE store, so every visitor sees the same countdown.
// Times go out as "milliseconds left", not clock times, so a phone with a wrong clock still counts down right.
//
// The speakers are for people standing at the show. A press is checked in three steps, and the first that
// passes starts the speakers:
//   1. The page asks the phone for its location and sends it with the press. Within RANGE_M of the show
//      (secrets SHOW_LAT / SHOW_LON) is enough. The location is only measured here, never stored.
//   2. Location refused, unknown or too far: Home Assistant takes one picture from the camera in front of the
//      house and starts the speakers only if it sees someone; it reports what it saw to /result.
//   3. Nobody seen (or no answer in time): the page asks the visitor to confirm they are at the show, and the
//      confirmed press starts the speakers without another look.
//
//   GET  /        -> { open: true|false, remaining_ms: N }          N = 0 when the speakers are off
//   POST /        -> body {} or { lat, lon, acc } (acc = accuracy in metres), or { confirmed: true }
//                    { ok: true, minutes: 10, remaining_ms: N }      speakers switched on
//                    { ok: false, reason: "confirm" }                nobody seen: ask, then POST { confirmed: true }
//                    { ok: false, reason: "closed" | "slow_down" | "error" }
//   POST /result  -> from Home Assistant only (Authorization: Bearer RESULT_KEY): { id, people: true|false }
//
// Deploy: see README.md ("Outside speakers button").

const ALLOWED_ORIGINS = ["https://brookswoodlightshow.com", "https://www.brookswoodlightshow.com"];
const TIME_ZONE = "America/Vancouver";
const OPEN_MINUTE = 17 * 60 + 30;   // 5:30 PM  (keep in step with index.html and the Home Assistant automation)
const CLOSE_MINUTE = 21 * 60;       // 9:00 PM: Home Assistant switches the speakers off then, whatever is left
const ON_MINUTES = 10;
const PRESS_GAP_MS = 10 * 1000;     // one press per visitor every 10 s
const STATE_KEY = "on_until";
const CHECK_WAIT_MS = 20 * 1000;    // how long a press waits for the camera check (a look takes 4-9 s, at times far longer)
const RANGE_M = 150;                // a phone this close to the show is "at the show"
const MAX_ACC_M = 100;              // how much of a phone's stated inaccuracy is given the benefit of the doubt

// Is the phone's reported position within range of the show? False when anything is missing or odd.
function isNear(env, body) {
  const lat0 = Number(env.SHOW_LAT), lon0 = Number(env.SHOW_LON);
  const lat = body && body.lat, lon = body && body.lon;
  if (!env.SHOW_LAT || !env.SHOW_LON || !Number.isFinite(lat0) || !Number.isFinite(lon0)) return false;
  if (typeof lat !== "number" || typeof lon !== "number" || Math.abs(lat) > 90 || Math.abs(lon) > 180) return false;
  const acc = typeof body.acc === "number" && body.acc > 0 ? Math.min(body.acc, MAX_ACC_M) : 0;
  const rad = Math.PI / 180;
  const a = Math.sin((lat - lat0) * rad / 2) ** 2
    + Math.cos(lat0 * rad) * Math.cos(lat * rad) * Math.sin((lon - lon0) * rad / 2) ** 2;
  const metres = 2 * 6371000 * Math.asin(Math.sqrt(a));
  return metres - acc <= RANGE_M;
}

const lastPress = new Map();        // per Worker instance; a light brake, not a hard limit
const lastConfirm = new Map();      // "yes, I'm at the show" answers have their own brake: one follows a press at once

// Holds each press that is waiting for its camera result. One object for the whole site, so the press and
// Home Assistant's /result call meet in the same memory wherever they arrive.
export class SpeakerRoom {
  constructor() {
    this.waiting = new Map();       // press id -> function that answers the waiting press
    this.early = new Map();         // results that arrived before their press started waiting
  }

  async fetch(request) {
    const url = new URL(request.url);
    const id = url.searchParams.get("id") || "";
    if (url.pathname === "/result") {
      const people = url.searchParams.get("people") === "1";
      const answer = this.waiting.get(id);
      if (answer) answer(people);
      else {
        if (this.early.size > 100) this.early.clear();
        this.early.set(id, people);
      }
      return Response.json({ ok: true });
    }
    let people = null;              // null = no answer in time
    if (this.early.has(id)) {
      people = this.early.get(id);
      this.early.delete(id);
    } else {
      people = await new Promise((resolve) => {
        this.waiting.set(id, resolve);
        setTimeout(() => resolve(null), CHECK_WAIT_MS);
      });
      this.waiting.delete(id);
    }
    return Response.json({ people });
  }
}

function room(env) {
  return env.SPEAKER_ROOM.get(env.SPEAKER_ROOM.idFromName("speakers"));
}

function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Home Assistant's report of one camera check.
async function takeResult(request, env) {
  const given = request.headers.get("Authorization") || "";
  if (!env.RESULT_KEY || !env.SPEAKER_ROOM || !sameText(given, "Bearer " + env.RESULT_KEY)) {
    return new Response(null, { status: 403 });
  }
  let body;
  try { body = await request.json(); } catch (err) { return new Response(null, { status: 400 }); }
  const id = String(body.id || "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response(null, { status: 400 });
  await room(env).fetch("https://room/result?id=" + id + "&people=" + (body.people === true ? "1" : "0"));
  return Response.json({ ok: true });
}

async function tellHomeAssistant(env, body) {
  try {
    const res = await fetch(env.HA_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "brookswood-speakers-worker" },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

// Milliseconds since local midnight at the show.
function msOfDay(now) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const get = (type) => Number(parts.find((p) => p.type === type).value);
  return ((get("hour") * 60 + get("minute")) * 60 + get("second")) * 1000;
}

function isOpen(now) {
  const ms = msOfDay(now);
  return ms >= OPEN_MINUTE * 60000 && ms < CLOSE_MINUTE * 60000;
}

async function remainingMs(env, now) {
  if (!env.SPEAKER_STATE || !isOpen(now)) return 0;
  const until = Number(await env.SPEAKER_STATE.get(STATE_KEY)) || 0;
  return Math.max(0, until - now.getTime());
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
    const now = new Date();
    const path = new URL(request.url).pathname;

    if (path === "/result") {
      return request.method === "POST" ? takeResult(request, env) : new Response(null, { status: 405 });
    }

    if (request.method === "OPTIONS") return reply(null, 204, origin);
    if (request.method === "GET") {
      return reply({ open: isOpen(now), remaining_ms: await remainingMs(env, now) }, 200, origin);
    }
    if (request.method !== "POST") return reply({ ok: false, reason: "error" }, 405, origin);

    if (!ALLOWED_ORIGINS.includes(origin)) return reply({ ok: false, reason: "error" }, 403, origin);
    if (!isOpen(now)) return reply({ ok: false, reason: "closed" }, 200, origin);

    let body = {};
    try { body = (await request.json()) || {}; } catch (err) { /* an empty body is a plain press */ }
    const confirmed = body.confirmed === true;
    const near = !confirmed && isNear(env, body);

    const who = request.headers.get("CF-Connecting-IP") || "unknown";
    const brake = confirmed ? lastConfirm : lastPress;
    if (now.getTime() - (brake.get(who) || 0) < PRESS_GAP_MS) {
      return reply({ ok: false, reason: "slow_down" }, 429, origin);
    }
    if (brake.size > 5000) brake.clear();
    brake.set(who, now.getTime());

    if (!env.HA_WEBHOOK_URL) return reply({ ok: false, reason: "error" }, 500, origin);
    if (confirmed || near) {            // Home Assistant starts the speakers without looking at the camera
      if (!(await tellHomeAssistant(env, { confirmed: true }))) return reply({ ok: false, reason: "error" }, 502, origin);
    } else {
      // Without the room or the key no camera result can reach us: ask the visitor straight away.
      if (!env.SPEAKER_ROOM || !env.RESULT_KEY) return reply({ ok: false, reason: "confirm" }, 200, origin);
      const id = crypto.randomUUID();
      const verdict = room(env).fetch("https://room/wait?id=" + id);   // start waiting before Home Assistant can answer
      if (!(await tellHomeAssistant(env, { id }))) {
        await room(env).fetch("https://room/result?id=" + id + "&people=0");   // let the waiting call go
        await verdict;
        return reply({ ok: false, reason: "error" }, 502, origin);
      }
      let people = null;
      try { people = (await (await verdict).json()).people; } catch (err) { /* treated as not seen */ }
      if (people !== true) return reply({ ok: false, reason: "confirm" }, 200, origin);
    }

    // On for ON_MINUTES from now, but never past closing time.
    const untilClose = CLOSE_MINUTE * 60000 - msOfDay(now);
    const remaining = Math.min(ON_MINUTES * 60000, untilClose);
    if (env.SPEAKER_STATE) {
      try {
        await env.SPEAKER_STATE.put(STATE_KEY, String(now.getTime() + remaining), { expirationTtl: 3600 });
      } catch (err) { /* the speakers are on; only the shared countdown is lost */ }
    }
    return reply({ ok: true, minutes: ON_MINUTES, remaining_ms: remaining }, 200, origin);
  },
};
