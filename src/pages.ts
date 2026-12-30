import { JURISDICTION_NAMES } from "./sources/registry";
import type { Env } from "./types";
import { escapeHtml as h, formatMeetingTime } from "./util";

const CSS = `*{box-sizing:border-box}body{margin:0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2328;background:#f6f5f1;line-height:1.55}
a{color:#1d4ed8}header,main,footer{max-width:760px;margin:0 auto;padding:16px 20px}
header{display:flex;justify-content:space-between;align-items:center}header a.logo{font-weight:800;font-size:20px;color:#1f2328;text-decoration:none}
nav a{margin-left:16px;font-size:15px}.card{background:#fff;border-radius:12px;padding:18px 20px;margin:14px 0;box-shadow:0 1px 2px rgba(0,0,0,.05)}
.meta{color:#6b7280;font-size:14px}.tag{display:inline-block;background:#eef2ff;color:#3730a3;border-radius:999px;padding:2px 10px;font-size:12px;margin-right:6px}
form.sub{display:flex;flex-wrap:wrap;gap:8px}form.sub input,form.sub select{padding:10px 12px;border:1px solid #d1d5db;border-radius:8px;font-size:16px;flex:1 1 200px}
button{background:#1f2328;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:16px;cursor:pointer}
h1{font-size:28px;line-height:1.2;margin:8px 0 12px}h2{font-size:20px;margin:6px 0}.note{font-size:13px;color:#6b7280}
footer{color:#6b7280;font-size:13px;padding-bottom:40px}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e5e7eb;padding:6px;text-align:left;font-size:14px;vertical-align:top}`;

export function layout(env: Env, opts: { title: string; description?: string; body: string; canonical?: string; noindex?: boolean }): string {
  const noindex = opts.noindex || env.SITE_LIVE !== "true";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(opts.title)}</title>${opts.description ? `<meta name="description" content="${h(opts.description)}">` : ""}
${opts.canonical ? `<link rel="canonical" href="${h(opts.canonical)}">` : ""}${noindex ? `<meta name="robots" content="noindex">` : ""}
<style>${CSS}</style></head><body>
<header><a class="logo" href="/">${h(env.SITE_NAME)}</a><nav><a href="/places">Cities</a><a href="/pro">Pro</a></nav></header>
<main>${opts.body}</main>
<footer>${h(env.SITE_NAME)} reads public agendas from Contra Costa County and its cities and summarizes land-use items with AI. Summaries can contain mistakes, so always check the official agenda before you rely on one. Not affiliated with any government.
<br><a href="/about">About</a> · <a href="/privacy">Privacy</a></footer></body></html>`;
}

export function subscribeForm(prefill = ""): string {
  return `<form class="sub" method="post" action="/subscribe">
<input name="address" required placeholder="Your street address, e.g. 1950 Parkside Dr, Concord" value="${h(prefill)}">
<input name="email" type="email" required placeholder="Email">
<select name="radius"><option value="0.25">Within ¼ mile</option><option value="0.5" selected>Within ½ mile</option><option value="1">Within 1 mile</option></select>
<label class="note" style="flex-basis:100%"><input type="checkbox" name="weekly" value="1" checked> Also send me the weekly roundup of the biggest hearings in the county</label>
<input type="text" name="website" style="display:none" tabindex="-1" autocomplete="off">
<button type="submit">Get free alerts</button></form>`;
}

export interface ItemRow {
  slug: string; headline: string | null; summary: string | null; raw_title: string; project_type: string | null; units: number | null;
  addresses: string | null; file_number: string | null; agenda_number: string | null; documents: string | null;
  starts_at: string; body: string; jurisdiction: string; location: string | null; agenda_url: string | null; meeting_url: string | null;
}

export function itemCard(it: ItemRow): string {
  return `<div class="card"><a href="/item/${h(it.slug)}"><h2>${h(it.headline || it.raw_title)}</h2></a>
<div class="meta">${h(JURISDICTION_NAMES[it.jurisdiction] ?? it.jurisdiction)} · ${h(it.body)} · ${h(formatMeetingTime(it.starts_at))}</div>
${it.summary ? `<p>${h(it.summary)}</p>` : ""}</div>`;
}

export function itemPage(env: Env, it: ItemRow): string {
  const docs: { name: string; url: string }[] = JSON.parse(it.documents || "[]");
  const addrs: string[] = JSON.parse(it.addresses || "[]");
  const jname = JURISDICTION_NAMES[it.jurisdiction] ?? it.jurisdiction;
  const title = it.headline || it.raw_title;
  const body = `<div class="card">
${it.project_type ? `<span class="tag">${h(it.project_type.replace(/_/g, " "))}</span>` : ""}${it.units ? `<span class="tag">${it.units} homes</span>` : ""}
<h1>${h(title)}</h1>
<div class="meta">${h(jname)} · ${h(it.body)}<br>${h(formatMeetingTime(it.starts_at))}${it.location ? ` · ${h(it.location)}` : ""}</div>
${it.summary ? `<p>${h(it.summary)}</p><p class="note">Summary written by AI from the public agenda.</p>` : ""}
${addrs.length ? `<p><b>Location:</b> ${addrs.map(h).join("; ")}</p>` : ""}
${it.file_number ? `<p><b>File number:</b> ${h(it.file_number)}</p>` : ""}
<p><b>As listed on the agenda${it.agenda_number ? ` (item ${h(it.agenda_number)})` : ""}:</b><br>${h(it.raw_title)}</p>
<p>${it.agenda_url ? `<a href="${h(it.agenda_url)}" rel="nofollow">Official agenda</a>` : ""}${it.meeting_url ? ` · <a href="${h(it.meeting_url)}" rel="nofollow">Meeting page</a>` : ""}
${docs.filter((d) => d.url !== it.agenda_url).slice(0, 6).map((d) => ` · <a href="${h(d.url)}" rel="nofollow">${h(d.name)}</a>`).join("")}</p>
${it.body.startsWith("State environmental notice") ? `<p class="note">This is a notice filed with the state under CEQA, California's environmental review law. Some projects are approved without a public hearing, so this may be the only public notice.</p>` : `<p class="note">You can usually speak at the hearing or send written comments to the ${h(it.body)} before it meets. The official agenda says how.</p>`}</div>
<div class="card"><h2>Get an email when something like this comes up near you</h2>${subscribeForm()}</div>`;
  return layout(env, { title: `${title} | ${jname} | ${env.SITE_NAME}`, description: it.summary ?? undefined, body, canonical: `${env.SITE_URL}/item/${it.slug}` });
}

export function homePage(env: Env, upcoming: ItemRow[], recent: ItemRow[] = []): string {
  const body = `<h1>Know what's being built down the block.</h1>
<p>Free email alerts when a project near your address is on a Contra Costa planning agenda: new homes, stores, rezonings, cell towers and more. We read the county's and cities' agendas so you don't have to.</p>
<div class="card">${subscribeForm()}<p class="note">Free. One email per nearby hearing, plus an optional weekly roundup. Unsubscribe any time.</p></div>
<h2 style="margin-top:28px">Coming up</h2>
${upcoming.length ? upcoming.map(itemCard).join("") : `<div class="card">New agendas are being read now. Check back soon.</div>`}
${recent.length ? `<h2 style="margin-top:28px">Recently on agendas</h2><p class="note">Projects heard or filed in the last three months.</p>${recent.map(itemCard).join("")}` : ""}`;
  return layout(env, { title: `${env.SITE_NAME}: Contra Costa land-use hearing alerts`, description: "Free email alerts when a project near your address is on a Contra Costa County or city planning agenda.", body, canonical: env.SITE_URL });
}

export function placePage(env: Env, slug: string, items: ItemRow[]): string {
  const name = JURISDICTION_NAMES[slug] ?? slug;
  const body = `<h1>Land-use hearings in ${h(name)}</h1>
${items.length ? items.map(itemCard).join("") : `<div class="card">No land-use items found yet. ${h(name)} may not be covered yet; we're adding cities through January.</div>`}
<div class="card"><h2>Get alerts for your address</h2>${subscribeForm()}</div>`;
  return layout(env, { title: `${name} planning and zoning hearings | ${env.SITE_NAME}`, body, canonical: `${env.SITE_URL}/places/${slug}` });
}

export function placesIndex(env: Env, covered: Set<string>): string {
  const rows = Object.entries(JURISDICTION_NAMES)
    .map(([slug, name]) => `<li><a href="/places/${slug}">${h(name)}</a>${covered.has(slug) ? "" : ` <span class="note">(coming soon)</span>`}</li>`).join("");
  return layout(env, { title: `Cities covered | ${env.SITE_NAME}`, body: `<h1>Places we cover</h1><div class="card"><ul>${rows}</ul></div>` });
}

export function message(env: Env, title: string, text: string): string {
  return layout(env, { title: `${title} | ${env.SITE_NAME}`, body: `<div class="card"><h1>${h(title)}</h1><p>${text}</p><p><a href="/">Back to the home page</a></p></div>`, noindex: true });
}

export function proPage(env: Env): string {
  const body = `<h1>${h(env.SITE_NAME)} Pro</h1>
<p>For realtors, builders, investors and anyone who tracks more than one address. We're planning:</p>
<div class="card"><ul>
<li>Alerts for many addresses, a whole city or a custom area on a map</li>
<li>Filters by project type and size, such as 10 or more homes</li>
<li>Same-day alerts when an agenda is posted, plus a calendar feed</li>
<li>Outcome tracking: approved, denied or continued</li>
<li>A spreadsheet export of every item</li></ul>
<p><b>$29 a month</b> when it opens. Nobody is charged during the test, and joining the waitlist costs nothing.</p></div>
<div class="card"><h2>Join the waitlist</h2><form class="sub" method="post" action="/pro">
<input name="email" type="email" required placeholder="Email">
<select name="role"><option value="">I'm a...</option><option>Homeowner or renter</option><option>Realtor</option><option>Builder or developer</option><option>Investor</option><option>Architect, engineer or consultant</option><option>Journalist</option><option>Neighborhood group</option><option>Other</option></select>
<input name="note" placeholder="What would you use it for? (optional)" style="flex-basis:100%">
<input type="text" name="website" style="display:none" tabindex="-1" autocomplete="off">
<button type="submit">Join the waitlist</button></form></div>`;
  return layout(env, { title: `${env.SITE_NAME} Pro waitlist`, body, canonical: `${env.SITE_URL}/pro` });
}

export function aboutPage(env: Env): string {
  return layout(env, { title: `About | ${env.SITE_NAME}`, body: `<div class="card"><h1>About ${h(env.SITE_NAME)}</h1>
<p>California law requires cities and counties to post meeting agendas ahead of time, but they're spread across dozens of websites and written in planning language. ${h(env.SITE_NAME)} reads the public agendas of Contra Costa County and its cities several times a day, picks out land-use items, and writes a short plain-English summary of each one.</p>
<p>When an item's address is near yours, we email you. Each page links to the official agenda, which is always the final word. AI summaries can contain mistakes; if you spot one, reply to any of our emails.</p>
<p>Some projects, such as certain affordable housing and backyard homes, are approved without a public hearing under state law, so they may never appear on an agenda.</p></div>` });
}

export function privacyPage(env: Env): string {
  return layout(env, { title: `Privacy | ${env.SITE_NAME}`, body: `<div class="card"><h1>Privacy</h1>
<p>We keep your email address, the address you want alerts for, and your alert settings, only to send you the emails you asked for. We don't sell or share them. We use Resend to send email and Cloudflare to run the site. You can unsubscribe from any email, and we'll delete your details if you reply asking us to.</p></div>` });
}
