# Brookswood Light Show

Landing page for [brookswoodlightshow.com](https://brookswoodlightshow.com), a musical Christmas light show in Langley, BC.

It's one static file, `index.html`, hosted on GitHub Pages. To change the page, edit `index.html` and push to `main`. The site updates within a minute or two.

## Outside speakers button

"Play on the Outside Speakers" posts to a Cloudflare Worker (`_worker/speakers.js`), which posts to a Home Assistant webhook. Home Assistant switches the speakers on for 10 minutes, between 5:30 and 9 PM and only while the show is playing. The hours are set in three places that must agree: `index.html`, the Worker, and the Home Assistant automation.

To deploy or update the Worker (needs a Cloudflare login):

1. `cd _worker`, then `npx wrangler deploy`. It prints the Worker's address.
2. Once, set the secret `HA_WEBHOOK_URL` (the Home Assistant webhook address): `npx wrangler secret bulk <file with HA_WEBHOOK_URL=...>`.
3. Put the Worker's address in `SPEAKER_API` in `index.html`. While it is empty the button stays hidden.

## Links

- Song requests: [Remote Falcon](https://brookswoodlightshow.remotefalcon.com/remote-falcon)
- Phone audio: [PulseMesh](https://player.pulsemesh.io/)
