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

## Links

- Song requests: [Remote Falcon](https://brookswoodlightshow.remotefalcon.com/remote-falcon)
- Phone audio: [PulseMesh](https://player.pulsemesh.io/)
