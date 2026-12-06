// Cloudflare Worker for bwlight.show, the short address printed in the QR code on the signs.
//
// Every visit is sent on to brookswoodlightshow.com and counted first. The count lives in one Durable Object
// (QrLog, SQLite), so scans from many phones at once are never lost.
//
// A path names the sign the scan came from: bwlight.show/driveway counts under "driveway", bwlight.show alone
// under "main". So each printed QR code can carry its own path and the stats tell them apart.
//
//   GET /<tag>             -> 302 to https://brookswoodlightshow.com/?utm_source=qr&utm_medium=qr&utm_campaign=<tag>
//   GET /stats?key=KEY     -> the scan counts as a page (KEY is the secret STATS_KEY)
//
// What a scan stores: the time, the tag, the visitor's country, and a visitor code that changes every day
// (a hash of the day, IP address and browser). The code lets the stats count different people per night;
// it cannot be turned back into an IP address, and no visitor can be followed from one day to the next.
// Link-preview robots (Messages, Facebook, Slack...) are sent on but not counted.
//
// Deploy: see README.md ("QR code: bwlight.show").

const TARGET = "https://brookswoodlightshow.com/";
const TIME_ZONE = "America/Vancouver";
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|discord|slack|skype|embedly|curl|wget|python|headless|monitor|uptime/i;

const dayHour = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

function localDayHour(ms) {
  const p = Object.fromEntries(dayHour.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

function tagOf(pathname) {
  const first = decodeURIComponent(pathname.split("/")[1] || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  return first.slice(0, 32) || "main";
}

async function visitorCode(day, ip, ua) {
  const bytes = new TextEncoder().encode(`${day}|${ip}|${ua}`);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export class QrLog {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS scans (
      ts INTEGER NOT NULL, day TEXT NOT NULL, hour INTEGER NOT NULL,
      tag TEXT NOT NULL, visitor TEXT NOT NULL, country TEXT NOT NULL)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS scans_day ON scans(day)`);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "POST" && url.pathname === "/add") {
      const s = await request.json();
      this.sql.exec("INSERT INTO scans VALUES (?, ?, ?, ?, ?, ?)", s.ts, s.day, s.hour, s.tag, s.visitor, s.country);
      return new Response("ok");
    }
    if (url.pathname === "/stats") {
      const all = (q) => this.sql.exec(q).toArray();
      return Response.json({
        total: all("SELECT COUNT(*) AS scans, COUNT(DISTINCT day || visitor) AS people FROM scans")[0],
        days: all(`SELECT day, COUNT(*) AS scans, COUNT(DISTINCT visitor) AS people
                   FROM scans GROUP BY day ORDER BY day DESC`),
        hours: all(`SELECT hour, COUNT(*) AS scans FROM scans GROUP BY hour ORDER BY hour`),
        tags: all(`SELECT tag, COUNT(*) AS scans, COUNT(DISTINCT day || visitor) AS people
                   FROM scans GROUP BY tag ORDER BY scans DESC`),
        countries: all(`SELECT country, COUNT(DISTINCT day || visitor) AS people
                        FROM scans GROUP BY country ORDER BY people DESC LIMIT 10`),
      });
    }
    return new Response("not found", { status: 404 });
  }
}

function hourLabel(h) {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${h < 12 ? "AM" : "PM"}`;
}

function table(headers, rows) {
  if (!rows.length) return "<p>No scans yet.</p>";
  return `<table><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${rows
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
}

function statsPage(s) {
  const weekday = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "short", timeZone: "UTC" });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>QR scans · bwlight.show</title>
<style>
  body { font: 16px/1.4 system-ui, sans-serif; margin: 1.5rem auto; max-width: 40rem; padding: 0 1rem; color: #222; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.1rem; margin-top: 2rem; }
  .big { font-size: 2rem; font-weight: 600; } .big span { font-size: 1rem; font-weight: 400; color: #666; }
  table { border-collapse: collapse; width: 100%; } th, td { text-align: left; padding: .35rem .5rem; border-bottom: 1px solid #ddd; }
  th { font-weight: 600; } td:not(:first-child), th:not(:first-child) { text-align: right; font-variant-numeric: tabular-nums; }
  p.note { color: #666; font-size: .9rem; }
</style></head><body>
<h1>QR code scans: bwlight.show</h1>
<p class="big">${s.total.people} <span>people</span> &nbsp; ${s.total.scans} <span>scans</span></p>
<p class="note">People: different phones on the same night (one phone on two nights counts twice). Times are Langley time.</p>
<h2>By night</h2>
${table(["Night", "People", "Scans"], s.days.map((d) => [`${weekday(d.day)} ${d.day}`, d.people, d.scans]))}
<h2>By sign</h2>
${table(["Path", "People", "Scans"], s.tags.map((t) => [t.tag === "main" ? "bwlight.show" : `bwlight.show/${t.tag}`, t.people, t.scans]))}
<h2>By hour (all nights)</h2>
${table(["Hour", "Scans"], s.hours.map((h) => [hourLabel(h.hour), h.scans]))}
<h2>Top countries</h2>
${table(["Country", "People"], s.countries.map((c) => [c.country, c.people]))}
</body></html>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const log = env.QR_LOG.get(env.QR_LOG.idFromName("all"));

    if (url.pathname === "/stats") {
      if (!env.STATS_KEY || !sameText(url.searchParams.get("key"), env.STATS_KEY)) {
        return new Response("Not found", { status: 404 });
      }
      const stats = await (await log.fetch("https://log/stats")).json();
      return new Response(statsPage(stats), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      });
    }

    if (url.pathname === "/favicon.ico" || url.pathname === "/robots.txt") {
      return Response.redirect(new URL(url.pathname, TARGET).toString(), 302);
    }

    const tag = tagOf(url.pathname);
    const ua = request.headers.get("user-agent") || "";
    if (request.method === "GET" && !BOT_UA.test(ua)) {
      const ts = Date.now();
      const { day, hour } = localDayHour(ts);
      const ip = request.headers.get("cf-connecting-ip") || "";
      const scan = { ts, day, hour, tag, visitor: await visitorCode(day, ip, ua), country: request.cf?.country || "??" };
      ctx.waitUntil(log.fetch("https://log/add", { method: "POST", body: JSON.stringify(scan) }).catch(() => {}));
    }

    const to = new URL(TARGET);
    to.searchParams.set("utm_source", "qr");
    to.searchParams.set("utm_medium", "qr");
    to.searchParams.set("utm_campaign", tag);
    // 302 and no-store: a phone that scans twice comes back here and is counted, rather than remembering the redirect.
    return new Response(null, { status: 302, headers: { location: to.toString(), "cache-control": "no-store" } });
  },
};
