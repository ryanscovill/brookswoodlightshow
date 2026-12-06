# Brookswood Light Show

Landing page for [brookswoodlightshow.com](https://brookswoodlightshow.com), a musical Christmas light show in Langley, BC.

It's one static file, `index.html`, hosted on GitHub Pages. To change the page, edit `index.html` and push to `main`. The site updates within a minute or two.

## Outside speakers button

"Play on the Outside Speakers" posts to a Cloudflare Worker (`_worker/speakers.js`), which posts to a Home Assistant webhook. Home Assistant switches the speakers on for 10 minutes, between 5:30 and 9 PM and only while the show is playing. The hours are set in three places that must agree: `index.html`, the Worker, and the Home Assistant automation.

The speakers are for people standing at the show, so a press is checked in three steps and the first that passes starts them. (1) The tap asks the phone for its location; within 150 m of the show (Worker secrets `SHOW_LAT` / `SHOW_LON`) is enough. (2) Location refused, unknown or too far: Home Assistant takes one picture from the camera in front of the house and reports what it saw to the Worker (`POST /result`, checked with the secret `RESULT_KEY`). (3) Nobody seen, or no answer within 20 seconds: the page asks "Are you at the show?" and only a Yes starts the speakers. A press waits for the camera report in the `SpeakerRoom` Durable Object (`wrangler.toml`).

To deploy or update the Worker (needs a Cloudflare login):

1. `cd _worker`, then `npx wrangler deploy`. It prints the Worker's address.
2. Set the secrets `HA_WEBHOOK_URL` (the Home Assistant webhook address), `RESULT_KEY`, `SHOW_LAT` and `SHOW_LON`: `npx wrangler secret bulk <file with those four lines>`.
3. Put the Worker's address in `SPEAKER_API` in `index.html`. While it is empty the button stays hidden.

## QR code: bwlight.show

The QR code on the signs points at the short address bwlight.show. A Cloudflare Worker (`_qr/qr.js`) counts each scan and sends the visitor on to brookswoodlightshow.com. Link-preview robots are sent on but not counted.

- **Several signs:** give each QR code its own path, like `bwlight.show/driveway` or `bwlight.show/street`. The stats count each one separately. `bwlight.show` alone counts as "main".
- **Stats:** `https://bwlight.show/stats?key=<STATS_KEY>` shows people and scans by night, by sign, by hour and by country. "People" means different phones on one night.
- **What is stored:** time, path, country, and a visitor code that changes every day. No IP addresses.

To set it up (once):

1. In Cloudflare, add the site `bwlight.show` (Free plan). Cloudflare shows two nameservers.
2. At Porkbun, on bwlight.show, replace the nameservers with Cloudflare's two. It can take a few hours to switch. brookswoodlightshow.com stays as it is.
3. `cd _qr`, then `npx wrangler deploy`. This attaches the Worker to bwlight.show and www.bwlight.show.
4. `npx wrangler secret put STATS_KEY` and type a long random key. Bookmark the stats address with that key.

## Links

- Song requests: [Remote Falcon](https://brookswoodlightshow.remotefalcon.com/remote-falcon)
- Phone audio: [PulseMesh](https://player.pulsemesh.io/)
