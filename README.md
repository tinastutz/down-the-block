# Down the Block

Free email alerts when a land-use project near your address is on a Contra Costa County or city planning agenda.
Runs on Cloudflare Workers with a D1 database. Agendas are read every 3 hours, summarized with Claude,
placed on the map with the US Census geocoder, and matched to subscribers' addresses.

## What's here

- `src/sources/` — agenda readers: Legistar (county, Oakley), CivicClerk (San Ramon, El Cerrito), and cities that post one PDF per meeting (Antioch, Pittsburg)
- `src/summarize.ts` — plain-English summaries, addresses and parcel numbers via the Claude API
- `src/geocode.ts` — address lookup (Census geocoder, Contra Costa only)
- `src/pipeline.ts` — collect → summarize → geocode → alert, plus the weekly roundup
- `src/pages.ts`, `src/index.ts` — the public site, signup, Pro waitlist and the private dashboard at `/admin`
- `schema.sql` — database tables

## Safety switches

Until launch, `SITE_LIVE = "false"` keeps every page behind the preview key (and tells search engines to stay away),
and `SEND_EMAILS = "false"` stops all email. Emails also stay off until `MAILING_ADDRESS` is set, because US law requires
a postal address in every email.

## Setup (done once, in Cloudflare)

1. Workers & Pages → Create → Import a repository → pick `down-the-block`. Cloudflare builds and deploys on every push.
2. Storage & Databases → D1 → `down-the-block` (already created; its ID is in `wrangler.toml`). Tables are created automatically on first run.
3. Worker → Settings → Variables and Secrets → add secrets: `ANTHROPIC_API_KEY`, `RESEND_API_KEY`, `ADMIN_KEY`, `PREVIEW_KEY` (any long random text for the last two), `MAILING_ADDRESS` (postal address shown in every email) and, for testing, `TEST_EMAILS`.
4. Worker → Settings → Domains & Routes → add `downtheblockalerts.com`.

## Local development

```
npm install
npx wrangler d1 execute down-the-block --local --file=schema.sql
npx wrangler dev          # needs a .dev.vars file with the secrets above
npm test
```

## Agenda notice emails

Some cities turn away automated readers, so we follow them the way residents do: by subscribing to their
agenda notices. Cloudflare Email Routing sends `agendas@downtheblockalerts.com` to this Worker (`src/inbound.ts`),
which keeps notices from known city and agenda-vendor senders, reads the attached or linked agenda (or the
notice text) with Claude, and stores the land-use items. Every notice is also forwarded to the `FORWARD_EMAIL`
secret, so subscription confirmations reach a person. The dashboard lists recent notices.
