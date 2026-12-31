import { JURISDICTION_NAMES } from "./sources/registry";
import type { Env } from "./types";
import { escapeHtml as h, formatMeetingTime } from "./util";

/** Shared look: warm paper background, deep street-tree green, amber for dates. System fonts only, so pages stay fast. */
export const CSS = `:root{--ink:#1c2321;--muted:#56605b;--paper:#faf7f0;--card:#fff;--line:#e7e1d4;--green:#1d5b47;--green-dark:#144235;--green-soft:#e6f0ea;--amber:#b4610f;--amber-soft:#fdf0dc;
--serif:"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif;--sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;font-family:var(--sans);color:var(--ink);background:var(--paper);line-height:1.6;font-size:17px}
a{color:var(--green);text-underline-offset:2px}a:hover{color:var(--green-dark)}
:focus-visible{outline:3px solid #f2b33d;outline-offset:2px;border-radius:4px}
.wrap{max-width:920px;margin:0 auto;padding:0 20px}
.site-head{border-bottom:1px solid var(--line);background:var(--paper)}.site-head .wrap{display:flex;justify-content:space-between;align-items:center;min-height:64px;gap:12px}
.logo{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font-family:var(--serif);font-weight:700;font-size:21px;letter-spacing:-.01em}
.logo svg{flex:none}nav{display:flex;gap:18px;font-size:15px}nav a{color:var(--ink);text-decoration:none;font-weight:500}nav a:hover{color:var(--green)}
main{padding:8px 0 48px}h1,h2,h3{font-family:var(--serif);letter-spacing:-.01em;line-height:1.2}
h1{font-size:clamp(30px,6vw,46px);margin:28px 0 14px}h2{font-size:24px;margin:0 0 6px}h3{font-size:19px;margin:0 0 6px}
.lede{font-size:19px;color:var(--muted);max-width:640px;margin:0 0 24px}
.hero{padding:20px 0 8px}.eyebrow{display:inline-block;font-size:13px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--green);background:var(--green-soft);border-radius:999px;padding:4px 12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin:14px 0}
.signup{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:22px;box-shadow:0 10px 30px -18px rgba(20,66,53,.45)}
.signup h2{font-size:21px;margin-bottom:12px}
.fields{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:720px){.fields{grid-template-columns:2fr 1.3fr 1fr}.fields .full{grid-column:1/-1}}
label.f{display:block;font-size:14px;font-weight:600;margin-bottom:4px}
input[type=text],input[type=email],select{width:100%;padding:12px 14px;border:1.5px solid #cfc7b6;border-radius:10px;font-size:16px;background:#fff;color:var(--ink);font-family:inherit}
input:focus,select:focus{border-color:var(--green);outline:none;box-shadow:0 0 0 3px rgba(29,91,71,.18)}
.check{display:flex;gap:8px;align-items:flex-start;font-size:15px;color:var(--muted)}.check input{margin-top:5px;width:18px;height:18px;accent-color:var(--green)}
button,.btn{display:inline-block;background:var(--green);color:#fff;border:0;border-radius:10px;padding:13px 22px;font-size:17px;font-weight:600;cursor:pointer;font-family:inherit;text-decoration:none}
button:hover,.btn:hover{background:var(--green-dark);color:#fff}
.fine{font-size:14px;color:var(--muted);margin:10px 0 0}
.steps{display:grid;gap:14px;margin:34px 0 10px;grid-template-columns:1fr}@media(min-width:720px){.steps{grid-template-columns:repeat(3,1fr)}}
.step{padding:4px 0}.step b{display:flex;align-items:center;gap:10px;font-family:var(--serif);font-size:18px}.step p{margin:6px 0 0;color:var(--muted);font-size:16px}
.num{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--green-soft);color:var(--green);font-family:var(--sans);font-size:15px;font-weight:700}
.section{margin-top:40px}.section-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:6px}.section-head p{margin:0;color:var(--muted);font-size:15px}
.grid{display:grid;gap:14px;grid-template-columns:1fr;margin-top:12px}@media(min-width:760px){.grid{grid-template-columns:1fr 1fr}}
.item{display:flex;gap:16px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;text-decoration:none;color:var(--ink);transition:border-color .15s,box-shadow .15s}
.item:hover{border-color:#bfb6a3;box-shadow:0 8px 24px -18px rgba(0,0,0,.4);color:var(--ink)}
.date{flex:none;width:58px;text-align:center;border-radius:12px;background:var(--amber-soft);color:var(--amber);padding:8px 0;line-height:1.1;align-self:flex-start}
.date .m{display:block;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}.date .d{display:block;font-family:var(--serif);font-size:26px;font-weight:700;color:#7a3f06}
.date.past{background:#efece4;color:var(--muted)}.date.past .d{color:var(--muted)}
.item h3{font-size:18px}.meta{color:var(--muted);font-size:14px}
.item .sum{margin:8px 0 0;font-size:15px;color:#33403b;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tags{margin:8px 0 0;display:flex;flex-wrap:wrap;gap:6px}.tag{display:inline-block;background:var(--green-soft);color:var(--green-dark);border-radius:999px;padding:2px 10px;font-size:13px;font-weight:600;text-transform:capitalize}
.empty{color:var(--muted)}.tag.status{background:var(--amber-soft);color:#7a3f06;text-transform:none}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}.chip{display:inline-block;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:6px 14px;font-size:15px;text-decoration:none;color:var(--ink)}
.chip:hover{border-color:var(--green);color:var(--green)}.chip.soon{color:var(--muted);border-style:dashed}
.crumb{font-size:14px;margin:22px 0 0}.crumb a{text-decoration:none}
.detail h1{font-size:clamp(28px,5vw,38px);margin:12px 0 10px}.facts{display:grid;gap:10px;grid-template-columns:1fr;margin:18px 0;padding:16px;background:var(--paper);border-radius:12px}
@media(min-width:640px){.facts{grid-template-columns:1fr 1fr}}.facts div{font-size:15px}.facts b{display:block;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
.callout{border-left:4px solid var(--green);background:var(--green-soft);padding:12px 16px;border-radius:0 10px 10px 0;font-size:15px;margin:16px 0}
.ai{font-size:13px;color:var(--muted)}.links a{margin-right:14px;white-space:nowrap}
.site-foot{border-top:1px solid var(--line);color:var(--muted);font-size:14px;padding:28px 0 48px}.site-foot a{color:var(--muted)}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--line);padding:6px;text-align:left;font-size:14px;vertical-align:top}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
ul{padding-left:20px}`;

/** The mark: a rooftop over a street line, in a rounded green tile. */
export const LOGO = `<svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true"><rect width="34" height="34" rx="9" fill="#1d5b47"/><path d="M8 17.5 17 10l9 7.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M11.5 16v7.5h11V16" fill="none" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/><path d="M6 27h22" stroke="#f2b33d" stroke-width="2.6" stroke-linecap="round"/></svg>`;

function head(title: string, extra = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${h(title)}</title><meta name="theme-color" content="#1d5b47">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(LOGO.replace('aria-hidden="true"', 'xmlns="http://www.w3.org/2000/svg"'))}">${extra}
<style>${CSS}</style></head>`;
}

export function layout(env: Env, opts: { title: string; description?: string; body: string; canonical?: string; noindex?: boolean; jsonLd?: object[] }): string {
  const noindex = opts.noindex || env.SITE_LIVE !== "true";
  const extra = `${opts.description ? `<meta name="description" content="${h(opts.description)}">` : ""}
${opts.canonical ? `<link rel="canonical" href="${h(opts.canonical)}">` : ""}${noindex ? `<meta name="robots" content="noindex">` : ""}
<meta property="og:site_name" content="${h(env.SITE_NAME)}"><meta property="og:title" content="${h(opts.title)}">${opts.description ? `<meta property="og:description" content="${h(opts.description)}">` : ""}${opts.canonical ? `<meta property="og:url" content="${h(opts.canonical)}">` : ""}<meta name="twitter:card" content="summary">
${(opts.jsonLd ?? []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("")}`;
  return `${head(opts.title, extra)}<body>
<header class="site-head"><div class="wrap"><a class="logo" href="/">${LOGO}<span>${h(env.SITE_NAME)}</span></a>
<nav aria-label="Main"><a href="/places">Cities</a><a href="/pro">Pro</a><a href="/about">About</a></nav></div></header>
<main class="wrap">${opts.body}</main>
<footer class="site-foot"><div class="wrap">${h(env.SITE_NAME)} reads public agendas from Contra Costa County and its cities and summarizes land-use items with AI. Summaries can contain mistakes, so check the official agenda before you rely on one. Not affiliated with any government.
<br><a href="/about">About</a> · <a href="/privacy">Privacy</a> · <a href="mailto:hello@downtheblockalerts.com">hello@downtheblockalerts.com</a></div></footer>
<script>(function(){try{var q=new URLSearchParams(location.search),c=function(v){return (v||"").toLowerCase().replace(/[^a-z0-9_-]/g,"").slice(0,40)};var s=c(q.get("utm_source"));if(s&&!localStorage.getItem("dtb_src"))localStorage.setItem("dtb_src",s+"/"+c(q.get("utm_campaign")));var v=localStorage.getItem("dtb_src");if(v)document.querySelectorAll('input[name="src"]').forEach(function(i){i.value=v})}catch(e){}})()</script></body></html>`;
}

export function subscribeForm(prefill = "", heading = "Want a heads-up about your street?"): string {
  return `<form class="signup" method="post" action="/subscribe">
${heading ? `<h2>${h(heading)}</h2>` : ""}<div class="fields">
<div><label class="f" for="addr">Your address</label><input type="text" id="addr" name="address" required autocomplete="street-address" placeholder="1950 Parkside Dr, Concord" value="${h(prefill)}"></div>
<div><label class="f" for="em">Email</label><input type="email" id="em" name="email" required autocomplete="email" placeholder="you@example.com"></div>
<div><label class="f" for="rad">How far away</label><select id="rad" name="radius"><option value="0.25">¼ mile</option><option value="0.5" selected>½ mile</option><option value="1">1 mile</option></select></div>
<label class="check full"><input type="checkbox" name="weekly" value="1" checked> Also send me a weekly email with the biggest projects around the county</label>
<input type="text" name="website" class="sr" tabindex="-1" autocomplete="off" aria-hidden="true"><input type="hidden" name="src" value="">
<div class="full"><button type="submit">Sign me up</button></div></div>
<p class="fine">It's free. You'll only hear from us when something near you is on an agenda, and you can stop any time. <a href="/privacy">How we handle your email</a>.</p></form>`;
}

export interface ItemRow {
  slug: string; headline: string | null; summary: string | null; raw_title: string; project_type: string | null; units: number | null;
  addresses: string | null; file_number: string | null; agenda_number: string | null; documents: string | null;
  starts_at: string; body: string; jurisdiction: string; location: string | null; agenda_url: string | null; meeting_url: string | null;
  list_status?: string | null; list_note?: string | null; event_date?: string | null; list_date?: string | null; citywide?: number | null;
}

/** The status to show today: a scheduled hearing whose date has passed reads as held. */
export function shownStatus(it: ItemRow, today: string): string | null {
  if (it.list_status === "hearing_scheduled" && it.event_date && it.event_date < today) return "heard";
  return it.list_status ?? null;
}

function longDate(d: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, day)));
}

/** How a project's standing reads to a neighbor, from a city project list or a state exemption notice. */
export const STATUS_LABEL: Record<string, string> = {
  in_review: "In review",
  approved_no_hearing: "Approved without a hearing",
  approved: "Approved",
  hearing_scheduled: "Hearing scheduled",
  denied_or_withdrawn: "Denied or withdrawn",
  under_construction: "Being built",
  exempt_notice: "Exempt from environmental review",
  heard: "Hearing held",
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dateBadge(startsAt: string, today: string): string {
  const [y, m, d] = startsAt.slice(0, 10).split("-").map(Number);
  const past = startsAt.slice(0, 10) < today;
  return `<div class="date${past ? " past" : ""}" aria-hidden="true"><span class="m">${MON[m - 1] ?? ""}</span><span class="d">${d || ""}</span><span class="m" style="font-size:10px">${y}</span></div>`;
}

function tags(it: ItemRow): string {
  const t = [it.project_type ? it.project_type.replace(/_/g, " ") : "", it.units ? `${it.units} homes` : ""].filter(Boolean);
  const st = shownStatus(it, todayPacific());
  const label = st ? STATUS_LABEL[st] : "";
  if (it.citywide) t.unshift("citywide");
  if (!t.length && !label) return "";
  return `<div class="tags">${label ? `<span class="tag status">${h(label)}</span>` : ""}${t.map((x) => `<span class="tag">${h(x)}</span>`).join("")}</div>`;
}

function todayPacific(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
}

export function itemCard(it: ItemRow): string {
  return `<a class="item" href="/item/${h(it.slug)}">${dateBadge(it.starts_at, todayPacific())}<div>
<h3>${h(it.headline || it.raw_title)}</h3>
<div class="meta">${h(JURISDICTION_NAMES[it.jurisdiction] ?? it.jurisdiction)} · ${h(it.body)}</div>
${it.summary ? `<p class="sum">${h(it.summary)}</p>` : ""}${tags(it)}</div></a>`;
}

function firstStreet(addrs: string[]): string {
  return (addrs[0] ?? "").split(",")[0].trim();
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
}

export function itemPage(env: Env, it: ItemRow, related: ItemRow[] = []): string {
  const docs: { name: string; url: string }[] = JSON.parse(it.documents || "[]");
  const addrs: string[] = JSON.parse(it.addresses || "[]");
  const jname = JURISDICTION_NAMES[it.jurisdiction] ?? it.jurisdiction;
  const cityShort = jname.replace(/^City of |^Town of /, "");
  const title = it.headline || it.raw_title;
  const street = firstStreet(addrs);
  const isCeqa = it.body.startsWith("State environmental notice");
  const isList = it.body === "City project list";
  const date = it.starts_at.slice(0, 10);
  const past = date < todayPacific();
  const when = formatMeetingTime(it.starts_at);
  const url = `${env.SITE_URL}/item/${it.slug}`;
  const lead = street && !title.includes(street) ? `${street}, ${cityShort}: ${title}` : `${title}, ${cityShort}`;
  const pageTitle = clip(lead, 72);
  const description = clip(`${isList ? `${STATUS_LABEL[shownStatus(it, todayPacific()) ?? ""] ?? "Listed"} in ${cityShort}.` : isCeqa ? `Filed ${when}.` : `${past ? "Heard" : "Public hearing"} ${when} before the ${jname} ${it.body}.`} ${it.summary ?? it.raw_title}`, 158);
  const links = [
    it.agenda_url && !isList ? `<a href="${h(it.agenda_url)}" rel="nofollow">Official agenda</a>` : "",
    it.meeting_url ? `<a href="${h(it.meeting_url)}" rel="nofollow">Meeting page</a>` : "",
    ...docs.filter((d) => isList || d.url !== it.agenda_url).slice(0, 6).map((d) => `<a href="${h(d.url)}" rel="nofollow">${h(d.name)}</a>`),
  ].filter(Boolean).join("");
  const prefill = street ? `${street}, ${cityShort}` : "";
  const how = isList
    ? shownStatus(it, todayPacific()) === "approved_no_hearing"
      ? `The city approved this without a public hearing, which state law allows for some projects, such as backyard homes, lot splits under SB 9 and some affordable housing. There's usually no comment period, but you can ask the city's planning department about it.`
      : ["in_review", "hearing_scheduled", "heard"].includes(shownStatus(it, todayPacific()) ?? "")
        ? `This is on ${h(cityShort)}'s list of projects under review. If it's set for a public hearing, we'll send an alert to anyone signed up nearby. You can also contact the city's planning department to ask about it or send comments.`
        : `This comes from ${h(cityShort)}'s list of development projects. The city's planning department can tell you more.`
    : isCeqa
    ? `This is a notice filed with the state under CEQA, California's environmental review law.${it.list_status === "exempt_notice" ? " An exemption notice usually means the project was approved, and some are approved without a public hearing." : " Some projects are approved without a public hearing, so this may be the only public notice."} The notice lists who to contact.`
    : past
      ? `This hearing has happened. The ${h(it.body)} may have approved, denied or continued it; the meeting minutes and video on the city's site say which. Projects often come back for more hearings, and alerts will tell you if this one does.`
      : `You can speak at the hearing or send written comments to the ${h(it.body)} before it meets. The official agenda says how and by when.`;
  const body = `<p class="crumb"><a href="/places/${h(it.jurisdiction)}">← ${h(jname)}</a></p>
<article class="card detail">${tags(it)}
<h1>${h(title)}</h1>
<div class="meta">${street ? `${h(street)} · ` : ""}${h(jname)} · ${h(it.body)}</div>
${it.summary ? `<p style="font-size:18px;margin:16px 0 4px">${h(it.summary)}</p><p class="ai">Summary written by AI from the ${isList ? "city's project list" : isCeqa ? "state notice" : "public agenda"}${past && !isList && !isCeqa ? ", before the meeting took place" : ""}.</p>` : ""}
<div class="facts">
${isList ? `<div><b>Where it stands</b>${h(STATUS_LABEL[shownStatus(it, todayPacific()) ?? ""] ?? "Listed")}${it.list_note ? `<br>${h(it.list_note)}` : ""}${it.list_date ? `<br><span class="ai">As of the city's list dated ${h(longDate(it.list_date))}</span>` : ""}</div><div><b>First seen on the city's list</b>${h(when)}</div>` : `<div><b>${isCeqa ? "Filed with the state" : past ? "Heard" : "Hearing"}</b>${h(when)}${it.location ? `<br>${h(it.location)}` : ""}</div>`}
${it.citywide ? `<div><b>Location</b>Citywide</div>` : addrs.length ? `<div><b>Location</b>${addrs.map(h).join("<br>")}</div>` : ""}
${it.file_number ? `<div><b>File number</b>${h(it.file_number)}</div>` : ""}
<div><b>${isList ? "Listed as" : isCeqa ? "Filed as" : `On the agenda as${it.agenda_number ? ` item ${h(it.agenda_number)}` : ""}`}</b>${h(it.raw_title)}</div>
</div>
${links ? `<p class="links">${links}</p>` : ""}
<h2 style="font-size:20px;margin-top:22px">${isList || isCeqa ? "About this project" : past ? "What happens next" : "How to have your say"}</h2>
<p style="margin-top:4px">${how}</p>
</article>
<div class="section">${subscribeForm(prefill, street ? `Get alerts for the blocks around ${street}` : `Get alerts for your block in ${cityShort}`)}</div>
${related.length ? `<section class="section"><div class="section-head"><h2>More in ${h(cityShort)}</h2><p><a href="/places/${h(it.jurisdiction)}">See all</a></p></div><div class="grid">${related.map(itemCard).join("")}</div></section>` : ""}`;
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: env.SITE_NAME, item: env.SITE_URL },
    { "@type": "ListItem", position: 2, name: jname, item: `${env.SITE_URL}/places/${it.jurisdiction}` },
    { "@type": "ListItem", position: 3, name: title, item: url },
  ] };
  const event = isCeqa || isList ? null : {
    "@context": "https://schema.org", "@type": "Event", name: `${title} (${jname} ${it.body})`, description: it.summary ?? it.raw_title,
    startDate: it.starts_at.includes("T00:00") ? date : it.starts_at, eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode", url,
    location: { "@type": "Place", name: it.location || `${jname} ${it.body}`, address: { "@type": "PostalAddress", addressLocality: cityShort, addressRegion: "CA", addressCountry: "US", ...(street ? { streetAddress: street } : {}) } },
    organizer: { "@type": "GovernmentOrganization", name: `${jname} ${it.body}` },
    isAccessibleForFree: true,
  };
  return layout(env, { title: `${pageTitle} | ${env.SITE_NAME}`, description, body, canonical: url, jsonLd: event ? [crumbs, event] : [crumbs] });
}

const STEPS = `<div class="steps">
<div class="step"><b><span class="num">1</span>Tell us where you live</b><p>And how close counts: your street, or the whole neighborhood.</p></div>
<div class="step"><b><span class="num">2</span>We watch City Hall for you</b><p>Planning agendas get posted on a dozen different city websites. We check them all, several times a day.</p></div>
<div class="step"><b><span class="num">3</span>You get a heads-up</b><p>A short email: what's proposed, when it's up for a vote, and how to have your say.</p></div></div>`;

function cityChips(cities: string[]): string {
  return `<div class="chips">${cities.map((slug) => `<a class="chip" href="/places/${slug}">${h((JURISDICTION_NAMES[slug] ?? slug).replace(/^City of |^Town of /, ""))}</a>`).join("")}</div>`;
}

export function homePage(env: Env, upcoming: ItemRow[], recent: ItemRow[] = [], cities: string[] = []): string {
  const body = `<section class="hero"><span class="eyebrow">For neighbors in Contra Costa County</span>
<h1>Know what's being built down the block.</h1>
<p class="lede">Before a new building, store or cell tower gets approved, it goes in front of a city board at a public meeting. Most people find out after. We'll email you when something near your home is on the schedule.</p>
${subscribeForm()}</section>
${STEPS}<p class="fine">Some homes are approved without a hearing. We include them when the city lists them, but we may not catch every one.</p>
<section class="section"><div class="section-head"><h2>Coming up</h2><p>On upcoming agendas</p></div>
${upcoming.length ? `<div class="grid">${upcoming.map(itemCard).join("")}</div>` : `<div class="card empty">Nothing new on the calendar yet. Cities usually post agendas about a week before each meeting.</div>`}</section>
${recent.length ? `<section class="section"><div class="section-head"><h2>Recently on agendas</h2><p>From the last three months</p></div><div class="grid">${recent.map(itemCard).join("")}</div></section>` : ""}
${cities.length ? `<section class="section"><h2>Cities we cover</h2>${cityChips(cities)}<p class="fine">More cities are on the way.</p></section>` : ""}`;
  return layout(env, { title: `${env.SITE_NAME}: Contra Costa land-use hearing alerts`, description: "Free email alerts when a project near your address is on a Contra Costa County or city planning agenda.", body, canonical: env.SITE_URL });
}

export function placePage(env: Env, slug: string, items: ItemRow[]): string {
  const name = JURISDICTION_NAMES[slug] ?? slug;
  const short = name.replace(/^City of |^Town of /, "");
  const today = todayPacific();
  const upcoming = items.filter((i) => i.starts_at.slice(0, 10) >= today).reverse();
  const past = items.filter((i) => i.starts_at.slice(0, 10) < today);
  const list = (rows: ItemRow[]) => `<div class="grid">${rows.map(itemCard).join("")}</div>`;
  const body = `<p class="crumb"><a href="/places">← All cities</a></p><h1>New projects and planning hearings in ${h(short)}</h1>
<p class="lede">Housing, stores, rezonings and other land-use items from ${h(name)}'s public agendas and project lists, written so you don't need a planning degree to follow them.</p>
<p class="fine">Some homes are approved without a hearing. We include them when the city lists them, but we may not catch every one.</p>
${subscribeForm("", `Get alerts for your address in ${short}`)}
<section class="section"><div class="section-head"><h2>Coming up</h2></div>${upcoming.length ? list(upcoming) : `<div class="card empty">Nothing on upcoming agendas yet. New agendas are usually posted a week before each meeting.</div>`}</section>
${past.length ? `<section class="section"><div class="section-head"><h2>Recently heard or filed</h2></div>${list(past)}</section>` : ""}`;
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: env.SITE_NAME, item: env.SITE_URL },
    { "@type": "ListItem", position: 2, name, item: `${env.SITE_URL}/places/${slug}` },
  ] };
  return layout(env, { title: `${short} planning hearings and new projects | ${env.SITE_NAME}`, description: `Upcoming planning commission and zoning hearings in ${short}, CA, with a short summary of each project and free email alerts for your address.`, body, canonical: `${env.SITE_URL}/places/${slug}`, jsonLd: [crumbs] });
}

export function placesIndex(env: Env, cities: string[]): string {
  return layout(env, { title: `Cities we cover | ${env.SITE_NAME}`, body: `<h1>Cities we cover</h1><p class="lede">We're adding more cities in Contra Costa County. If yours isn't here yet, sign up anyway and we'll start sending alerts once it is.</p>${cityChips(cities)}<div class="section">${subscribeForm()}</div>` });
}

export function message(env: Env, title: string, text: string): string {
  return layout(env, { title: `${title} | ${env.SITE_NAME}`, body: `<div class="card" style="max-width:620px;margin:40px auto"><h1 style="font-size:30px;margin-top:0">${h(title)}</h1><p>${text}</p><p><a class="btn" href="/">Back to the home page</a></p></div>`, noindex: true });
}

/** The only public page before launch. Hidden from search engines; the signup stores emails and sends nothing. */
export function comingSoonPage(env: Env, joined: boolean): string {
  const form = joined
    ? `<p class="callout" style="font-weight:600">Thanks, you're on the list. We'll email you when it opens.</p>`
    : `<form class="signup" method="post" action="/early"><h2>Be first to know when it opens</h2><div class="fields" style="grid-template-columns:1fr">
<div><label class="f" for="em">Email</label><input type="email" id="em" name="email" required autocomplete="email" placeholder="you@example.com"></div>
<input type="text" name="website" class="sr" tabindex="-1" autocomplete="off" aria-hidden="true"><input type="hidden" name="src" value="">
<div><button type="submit">Tell me when it opens</button></div></div><p class="fine">One email at launch. Nothing else. <a href="/privacy">Privacy</a>.</p></form>`;
  return `${head(`${env.SITE_NAME}: coming soon`, `<meta name="robots" content="noindex">`)}<body>
<header class="site-head"><div class="wrap"><span class="logo">${LOGO}<span>${h(env.SITE_NAME)}</span></span></div></header>
<main class="wrap" style="max-width:680px"><section class="hero"><span class="eyebrow">Launching January 2027</span>
<h1>Know what's being built down the block.</h1>
<p class="lede">Free email alerts when a project near your address comes up at a planning hearing in Contra Costa County or one of its cities. We read the city agendas so you don't have to.</p>
${form}</section>${STEPS}</main>
<footer class="site-foot"><div class="wrap" style="max-width:680px">Questions? Email <a href="mailto:hello@downtheblockalerts.com">hello@downtheblockalerts.com</a>.</div></footer>
<script>(function(){try{var q=new URLSearchParams(location.search),c=function(v){return (v||"").toLowerCase().replace(/[^a-z0-9_-]/g,"").slice(0,40)};var s=c(q.get("utm_source"));if(s&&!localStorage.getItem("dtb_src"))localStorage.setItem("dtb_src",s+"/"+c(q.get("utm_campaign")));var v=localStorage.getItem("dtb_src");if(v)document.querySelectorAll('input[name="src"]').forEach(function(i){i.value=v})}catch(e){}})()</script></body></html>`;
}

export function proPage(env: Env): string {
  const body = `<span class="eyebrow" style="margin-top:28px">$29 a month when it opens</span><h1>${h(env.SITE_NAME)} Pro</h1>
<p class="lede">For realtors, builders, investors and anyone who tracks more than one address. We're planning:</p>
<div class="card"><ul>
<li>Alerts for many addresses, a whole city or a custom area on a map</li>
<li>Filters by project type and size, such as 10 or more homes</li>
<li>Same-day alerts when an agenda is posted, plus a calendar feed</li>
<li>Outcome tracking: approved, denied or continued</li>
<li>A spreadsheet export of every item</li></ul>
<p><b>$29 a month</b> when it opens. Nobody is charged during the test, and joining the waitlist costs nothing.</p></div>
<form class="signup" method="post" action="/pro"><h2>Join the waitlist</h2><div class="fields" style="grid-template-columns:1fr">
<div><label class="f" for="pem">Email</label><input type="email" id="pem" name="email" required autocomplete="email" placeholder="you@example.com"></div>
<div><label class="f" for="role">I'm a...</label><select id="role" name="role"><option value="">Choose one</option><option>Homeowner or renter</option><option>Realtor</option><option>Builder or developer</option><option>Investor</option><option>Architect, engineer or consultant</option><option>Journalist</option><option>Neighborhood group</option><option>Other</option></select></div>
<div><label class="f" for="note">What would you use it for? (optional)</label><input type="text" id="note" name="note"></div>
<input type="text" name="website" class="sr" tabindex="-1" autocomplete="off" aria-hidden="true">
<div><button type="submit">Join the waitlist</button></div></div></form>`;
  return layout(env, { title: `${env.SITE_NAME} Pro waitlist`, body, canonical: `${env.SITE_URL}/pro` });
}

export function aboutPage(env: Env): string {
  return layout(env, { title: `About | ${env.SITE_NAME}`, body: `<div class="card"><h1>About ${h(env.SITE_NAME)}</h1>
<p>California law requires cities and counties to post meeting agendas ahead of time, but they're spread across dozens of websites and written in planning language. ${h(env.SITE_NAME)} reads the public agendas of Contra Costa County and its cities several times a day, picks out land-use items, and writes a short summary anyone can follow.</p>
<p>When an item's address is near yours, we email you. Each page links to the official agenda, which is always the final word. AI summaries can contain mistakes; if you spot one, reply to any of our emails.</p>
<p>Some homes are approved without a hearing. We include them when the city lists them, but we may not catch every one. We read city project lists and state environmental notices to find them.</p></div>` });
}

export function privacyPage(env: Env): string {
  return layout(env, { title: `Privacy | ${env.SITE_NAME}`, body: `<div class="card" style="max-width:720px"><h1>Privacy</h1>
<p>We keep as little about you as we can.</p>
<h2>What we keep</h2><ul>
<li>Your email address.</li>
<li>The address you want alerts for, and the map location we look up for it, so we can tell what's nearby.</li>
<li>How far away counts for you, and whether you want the weekly email.</li>
<li>If you joined the Pro waitlist: your email, the role you picked and any note you wrote.</li></ul>
<h2>What we do with it</h2>
<p>Only send you the emails you asked for. We don't sell or share it, and we don't show ads. We use Resend to send email and Cloudflare to run the site and store this information. To find your address on a map we send it, without your email, to the U.S. Census Bureau's free address lookup.</p>
<h2>Stopping and deleting</h2>
<p>Every email has an unsubscribe link at the bottom, and one click stops it. If you'd like us to delete everything we have about you, email <a href="mailto:hello@downtheblockalerts.com">hello@downtheblockalerts.com</a> and we'll do it.</p>
<p class="fine">Project summaries on this site come from public agendas and are written with AI. Nothing you give us is used to write them.</p></div>` });
}
