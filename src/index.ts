import { ensureSchema } from "./db";
import { emailLayout, emailsEnabled, sendEmail } from "./email";
import { geocode } from "./geocode";
import { handleEmail } from "./inbound";
import { aboutPage, comingSoonPage, homePage, itemPage, message, placePage, placesIndex, privacyPage, proPage, type ItemRow } from "./pages";
import { PROJECT_LISTS, runProjectLists } from "./projectLists";
import { backfillDone, runBackfill, runCollection, runDigest } from "./pipeline";
import { JURISDICTION_NAMES, NOTICE_CITIES, SOURCES } from "./sources/registry";
import type { Env } from "./types";
import { escapeHtml as h, nowIso, randomToken } from "./util";

const ITEM_SELECT = `SELECT i.slug, i.headline, i.summary, i.raw_title, i.project_type, i.units, i.addresses, i.file_number, i.agenda_number, i.documents,
  m.starts_at, m.body, m.jurisdiction, m.location, m.agenda_url, m.meeting_url, st.status AS list_status, st.note AS list_note
  FROM items i JOIN meetings m ON m.id = i.meeting_id LEFT JOIN item_status st ON st.item_id = i.id`;

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...extra } });
}

function cookie(req: Request, name: string): string | undefined {
  const m = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m?.[1];
}

/** Before launch, every page needs the preview key (once via ?preview=KEY, then a cookie). */
function previewGate(req: Request, env: Env, url: URL): Response | null {
  if (env.SITE_LIVE === "true") return null;
  if (url.pathname === "/robots.txt") return null;
  // Links inside emails must work for anyone who got one, preview cookie or not.
  if (["/confirm", "/unsubscribe", "/privacy"].includes(url.pathname)) return null;
  const q = url.searchParams.get("preview");
  if (env.PREVIEW_KEY && q === env.PREVIEW_KEY) {
    url.searchParams.delete("preview");
    return new Response(null, {
      status: 302,
      headers: { location: url.pathname + url.search, "set-cookie": `preview=${env.PREVIEW_KEY}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` },
    });
  }
  if (env.PREVIEW_KEY && cookie(req, "preview") === env.PREVIEW_KEY) return null;
  return comingSoon(env, url.searchParams.get("joined") === "1");
}

function comingSoon(env: Env, joined: boolean): Response {
  return html(comingSoonPage(env, joined));
}

async function earlySignup(req: Request, env: Env): Promise<Response> {
  const f = await req.formData();
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  if (!String(f.get("website") ?? "") && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    await env.DB.prepare("INSERT OR IGNORE INTO early_signups (email, created_at) VALUES (?, ?)").bind(email, nowIso()).run();
  }
  return new Response(null, { status: 303, headers: { location: "/?joined=1" } });
}

function isAdmin(req: Request, env: Env, url: URL): boolean {
  if (!env.ADMIN_KEY) return false;
  return url.searchParams.get("key") === env.ADMIN_KEY || cookie(req, "admin") === env.ADMIN_KEY;
}

/** Where a signup came from: the utm_source/utm_campaign of the first link they arrived by, else the site that sent them, else "direct". */
function signupSource(req: Request, f: FormData): string {
  const tagged = String(f.get("src") ?? "").toLowerCase().replace(/[^a-z0-9_/-]/g, "").slice(0, 81);
  if (tagged && !tagged.startsWith("/")) return tagged.replace(/\/$/, "");
  try {
    const host = new URL(req.headers.get("referer") ?? "").hostname.replace(/^www\./, "");
    if (host && host !== "downtheblockalerts.com") return `ref:${host}`;
  } catch { /* no referrer */ }
  return "direct";
}

async function subscribe(req: Request, env: Env): Promise<Response> {
  const f = await req.formData();
  if (String(f.get("website") ?? "")) return html(message(env, "Thanks", "Check your email to confirm."));
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const address = String(f.get("address") ?? "").trim().slice(0, 200);
  const radius = Math.min(Math.max(Number(f.get("radius") ?? 0.5) || 0.5, 0.25), 1);
  const weekly = f.get("weekly") ? 1 : 0;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || address.length < 5) {
    return html(message(env, "Please check your details", "We need a valid email and a street address."), 400);
  }
  const g = await geocode(address);
  if (!g) {
    return html(message(env, "We couldn't find that address", `We couldn't place "${h(address)}" in Contra Costa County. Try adding the city or ZIP code, like "1950 Parkside Dr, Concord, CA 94519". <a href="/">Try again</a>`), 400);
  }
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM subscribers WHERE email = ? AND unsubscribed_at IS NULL").bind(email).first<{ n: number }>();
  if ((count?.n ?? 0) >= 3) {
    return html(message(env, "You're already signed up", "The free plan covers up to 3 addresses. Pro will cover more; <a href=\"/pro\">join the waitlist</a>."));
  }
  const token = randomToken();
  await env.DB.prepare(
    "INSERT INTO subscribers (email, address, lat, lon, radius_miles, weekly, token, created_at, referrer) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).bind(email, g.matched, g.lat, g.lon, radius, weekly, token, nowIso(), signupSource(req, f)).run();
  const confirmUrl = `${env.SITE_URL}/confirm?t=${token}`;
  const r = await sendEmail(env, {
    to: email,
    subject: `Confirm your ${env.SITE_NAME} alerts`,
    html: emailLayout(env, `<p style="margin-top:0">Confirm that you want an email when a land-use hearing is coming up within ${radius} mile of ${h(g.matched)}.</p><p><a href="${h(confirmUrl)}" style="display:inline-block;background:#1f2328;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Confirm my alerts</a></p><p>If you didn't sign up, ignore this email.</p>`),
    text: `Confirm your alerts for ${g.matched}: ${confirmUrl}\n\nIf you didn't sign up, ignore this email.\n${env.MAILING_ADDRESS ?? ""}`,
  });
  const why = env.SITE_LIVE === "true" ? "" : ` Reason: ${h(r.reason ?? "unknown")}.`;
  const note = r.sent ? "" : ` <span class="note">(No email was sent.${why} <a href="/confirm?t=${token}">Confirm here instead</a>.)</span>`;
  return html(message(env, "Check your email", `We sent a link to ${h(email)} to confirm alerts for ${h(g.matched)}.${note}`));
}

async function confirm(env: Env, token: string): Promise<Response> {
  const s = await env.DB.prepare("SELECT id, address FROM subscribers WHERE token = ?").bind(token).first<{ id: number; address: string }>();
  if (!s) return html(message(env, "Link not found", "That confirmation link isn't valid. Try signing up again."), 404);
  await env.DB.prepare("UPDATE subscribers SET confirmed_at = COALESCE(confirmed_at, ?), unsubscribed_at = NULL WHERE id = ?").bind(nowIso(), s.id).run();
  return html(message(env, "You're all set", `We'll email you when a land-use hearing is coming up near ${h(s.address)}. Know a neighbor who'd want this? Send them to ${h(env.SITE_URL)}.`));
}

/** GET shows a button (so link scanners can't unsubscribe anyone); POST unsubscribes, which is also what mail apps' one-click button sends. */
async function unsubscribe(req: Request, env: Env, url: URL): Promise<Response> {
  const token = url.searchParams.get("t") ?? "";
  const all = url.searchParams.get("all") === "1";
  const s = await env.DB.prepare("SELECT id, email, address, unsubscribed_at FROM subscribers WHERE token = ?").bind(token)
    .first<{ id: number; email: string; address: string; unsubscribed_at: string | null }>();
  if (!s) return html(message(env, "Link not found", "That unsubscribe link isn't valid. Reply to any of our emails and we'll take you off by hand."), 404);
  if (req.method === "POST") {
    if (all) await env.DB.prepare("UPDATE subscribers SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE email = ?").bind(nowIso(), s.email).run();
    else await env.DB.prepare("UPDATE subscribers SET unsubscribed_at = COALESCE(unsubscribed_at, ?) WHERE id = ?").bind(nowIso(), s.id).run();
    return html(message(env, "You're unsubscribed", all ? "You won't get any more emails from us." : `You won't get any more emails about ${h(s.address)}. <a href="/unsubscribe?t=${h(token)}&all=1">Stop all our emails instead</a>.`));
  }
  const what = all ? "all emails from Down the Block" : `alerts for ${h(s.address)}`;
  return html(message(env, "Unsubscribe?", `${s.unsubscribed_at && !all ? "You're already unsubscribed from these alerts." : `This stops ${what}.`}
<form method="post" action="/unsubscribe?t=${h(token)}${all ? "&all=1" : ""}" style="margin-top:14px"><button type="submit">Unsubscribe</button></form>`));
}

async function joinWaitlist(req: Request, env: Env): Promise<Response> {
  const f = await req.formData();
  if (String(f.get("website") ?? "")) return html(message(env, "Thanks", "You're on the list."));
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return html(message(env, "Please check your email", "That email doesn't look right."), 400);
  await env.DB.prepare("INSERT OR IGNORE INTO waitlist (email, role, note, created_at) VALUES (?, ?, ?, ?)")
    .bind(email, String(f.get("role") ?? "").slice(0, 60), String(f.get("note") ?? "").slice(0, 500), nowIso()).run();
  return html(message(env, "You're on the Pro waitlist", "We'll email you before Pro opens. Nobody is charged during the test."));
}

async function adminPage(env: Env): Promise<Response> {
  const q = async <T>(sql: string) => (await env.DB.prepare(sql).first<T>())!;
  const subs = await q<{ total: number; confirmed: number }>("SELECT COUNT(*) AS total, SUM(confirmed_at IS NOT NULL AND unsubscribed_at IS NULL) AS confirmed FROM subscribers");
  const wl = await q<{ n: number }>("SELECT COUNT(*) AS n FROM waitlist");
  const early = await q<{ n: number }>("SELECT COUNT(*) AS n FROM early_signups");
  const items = await env.DB.prepare("SELECT status, COUNT(*) AS n FROM items GROUP BY status").all<{ status: string; n: number }>();
  const lu = await q<{ n: number; located: number; reviewed: number; ok: number }>("SELECT COUNT(*) AS n, SUM(lat IS NOT NULL) AS located, SUM(review IS NOT NULL) AS reviewed, SUM(review = 'ok') AS ok FROM items WHERE is_land_use = 1");
  const run = await env.DB.prepare("SELECT kind, started_at, finished_at, log FROM runs ORDER BY id DESC LIMIT 1").first<{ kind: string; started_at: string; finished_at: string | null; log: string | null }>();
  const recent = await env.DB.prepare(`SELECT i.id, i.headline, i.raw_title, i.addresses, i.geocode_match, i.review, m.starts_at, m.jurisdiction, m.agenda_url
    FROM items i JOIN meetings m ON m.id = i.meeting_id WHERE i.is_land_use = 1 ORDER BY i.review IS NOT NULL, m.starts_at LIMIT 40`).all<{ id: string; headline: string; raw_title: string; addresses: string; geocode_match: string | null; review: string | null; starts_at: string; jurisdiction: string; agenda_url: string | null }>();
  const errors = await env.DB.prepare("SELECT id, error FROM items WHERE status = 'error' ORDER BY first_seen DESC LIMIT 10").all<{ id: string; error: string }>();
  const mail = await env.DB.prepare("SELECT sent_at, to_addr, subject, ok, reason FROM email_log ORDER BY id DESC LIMIT 10").all<{ sent_at: string; to_addr: string; subject: string; ok: number; reason: string | null }>();
  const inbox = await env.DB.prepare("SELECT received_at, from_addr, subject, jurisdiction, status, note FROM inbox ORDER BY id DESC LIMIT 15").all<{ received_at: string; from_addr: string; subject: string; jurisdiction: string | null; status: string; note: string }>();
  const lists = await env.DB.prepare("SELECT list_id, read_on, note FROM list_reads").all<{ list_id: string; read_on: string | null; note: string | null }>();
  const sources = await env.DB.prepare(
    `SELECT CASE WHEN referrer IS NULL OR referrer = '' OR referrer LIKE 'http%' THEN 'direct' ELSE referrer END AS src, COUNT(*) AS n, SUM(confirmed_at IS NOT NULL) AS confirmed
       FROM subscribers GROUP BY src ORDER BY n DESC LIMIT 30`,
  ).all<{ src: string; n: number; confirmed: number }>();
  const listCounts = await env.DB.prepare("SELECT m.source, COUNT(*) AS n FROM items i JOIN meetings m ON m.id = i.meeting_id WHERE m.source LIKE 'list:%' GROUP BY m.source").all<{ source: string; n: number }>();
  const accuracy = lu.reviewed ? `${Math.round((100 * lu.ok) / lu.reviewed)}% of ${lu.reviewed} checked` : "none checked yet";
  const reviewForm = (id: string) => ["ok", "wrong_address", "wrong_date", "wrong_summary", "not_land_use"]
    .map((v) => `<form method="post" action="/admin/review" style="display:inline"><input type="hidden" name="id" value="${h(id)}"><input type="hidden" name="review" value="${v}"><button style="padding:2px 6px;font-size:12px">${v.replace("_", " ")}</button></form>`).join(" ");
  const body = `<h1>Dashboard</h1>
<div class="card"><b>Confirmed subscribers:</b> ${subs.confirmed ?? 0} of ${subs.total} signups (goal 300)<br><b>Pro waitlist:</b> ${wl.n} (goal 25)<br><b>Coming-soon signups:</b> ${early.n}<br>
<b>Accuracy:</b> ${accuracy} (goal 95%)<br><b>Land-use items:</b> ${lu.n}, ${lu.located ?? 0} placed on the map<br>
<b>Items by status:</b> ${items.results.map((r) => `${h(r.status)} ${r.n}`).join(", ")}<br>
<b>Emails:</b> ${!emailsEnabled(env) ? `off${env.SEND_EMAILS !== "false" && !env.MAILING_ADDRESS ? " (mailing address missing)" : ""}` : env.SEND_EMAILS === "test" ? "test addresses only" : "on"} · <b>Site:</b> ${env.SITE_LIVE === "true" ? "public" : "preview only"} · <b>Summary model:</b> ${h(env.SUMMARY_MODEL)}</div>
<div class="card"><form method="post" action="/admin/run" style="display:inline"><button>Read agendas now</button></form> <form method="post" action="/admin/backfill" style="display:inline"><button>Load agendas since Oct 1</button></form> <form method="post" action="/admin/list" style="display:inline"><button>Read one city project list</button></form> <a href="/admin/export.json">Download summaries for review</a>
<p class="note">Last run: ${run ? `${h(run.kind)} ${h(run.started_at)}` : "never"}</p><pre style="white-space:pre-wrap;font-size:12px">${h(run?.log ?? "")}</pre></div>
<div class="card"><h2>Check accuracy</h2><p class="note">Open the official agenda and mark each item. Unchecked items are first.</p><table>
${recent.results.map((r) => `<tr><td>${h(r.starts_at.slice(0, 10))}<br>${h(JURISDICTION_NAMES[r.jurisdiction] ?? r.jurisdiction)}</td><td><b>${h(r.headline)}</b><br><span class="note">${h(r.raw_title.slice(0, 200))}</span><br>Address: ${h(JSON.parse(r.addresses || "[]").join("; ") || "none")} → ${h(r.geocode_match ?? "not placed")}
${r.agenda_url ? `<br><a href="${h(r.agenda_url)}">agenda</a>` : ""}</td><td>${r.review ? h(r.review) : reviewForm(r.id)}</td></tr>`).join("")}</table></div>
<div class="card"><h2>Sources</h2><ul>${SOURCES.map((s) => `<li>${h(s.jurisdictionName)}: ${h(s.kind)} ${s.enabled ? "" : "(off)"} ${s.note ? `<span class="note">${h(s.note)}</span>` : ""}</li>`).join("")}</ul>
<h2>City project lists</h2><ul>${PROJECT_LISTS.map((l) => { const r = lists.results.find((x) => x.list_id === l.id); const n = listCounts.results.find((x) => x.source === l.id)?.n ?? 0; return `<li>${h(l.city)}: ${l.enabled ? `${n} project(s) stored · ${r?.read_on ? `last read ${h(r.read_on)}` : "not read yet"}${r?.note ? ` <span class="note">last error: ${h(r.note)}</span>` : ""}` : `off <span class="note">${h(l.note ?? "")}</span>`}</li>`; }).join("")}</ul>
<h2>Where signups came from</h2>${sources.results.length ? `<table>${sources.results.map((r) => `<tr><td>${h(r.src)}</td><td>${r.n} signed up</td><td>${r.confirmed} confirmed</td></tr>`).join("")}</table>` : `<p class="note">No signups yet.</p>`}
<p class="note">Tag links you share like ?utm_source=nextdoor&amp;utm_campaign=orinda-altarinda.</p>
<h2>Emails sent</h2>${mail.results.length ? `<table>${mail.results.map((m) => `<tr><td>${h(m.sent_at.slice(0, 16))}</td><td>${h(m.to_addr)}<br><span class="note">${h(m.subject)}</span></td><td>${m.ok ? "sent" : `not sent <span class="note">${h(m.reason ?? "")}</span>`}</td></tr>`).join("")}</table>` : `<p class="note">No emails tried yet.</p>`}
<h2>Agenda notice emails</h2>${inbox.results.length ? `<table>${inbox.results.map((m) => `<tr><td>${h(m.received_at.slice(0, 16))}</td><td>${h(m.from_addr)}<br><span class="note">${h(m.subject)}</span></td><td>${h(m.jurisdiction ?? "")}</td><td>${h(m.status)} <span class="note">${h(m.note)}</span></td></tr>`).join("")}</table>` : `<p class="note">None received yet.</p>`}
${errors.results.length ? `<h2>Recent errors</h2><ul>${errors.results.map((e) => `<li><code>${h(e.id)}</code> ${h(e.error)}</li>`).join("")}</ul>` : ""}</div>`;
  return html(`<!doctype html><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Dashboard</title><style>body{font-family:sans-serif;max-width:960px;margin:0 auto;padding:16px;background:#f6f5f1}.card{background:#fff;border-radius:10px;padding:14px;margin:12px 0}.note{color:#6b7280;font-size:13px}td{border-bottom:1px solid #eee;padding:6px;vertical-align:top;font-size:14px}</style>${body}`);
}

/** Cities we actually cover: agendas read in the last four months, or notice emails coming in. County-wide state notices don't count. */
async function coveredCities(env: Env): Promise<string[]> {
  const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const rows = await env.DB.prepare("SELECT DISTINCT jurisdiction FROM meetings WHERE source != 'ceqanet' AND starts_at >= ?").bind(since).all<{ jurisdiction: string }>();
  const set = new Set([...rows.results.map((r) => r.jurisdiction), ...NOTICE_CITIES]);
  return Object.entries(JURISDICTION_NAMES).filter(([slug]) => set.has(slug)).sort((a, b) => a[1].replace(/^City of |^Town of /, "").localeCompare(b[1].replace(/^City of |^Town of /, ""))).map(([slug]) => slug);
}

async function sitemap(env: Env): Promise<Response> {
  const rows = await env.DB.prepare("SELECT slug, summarized_at FROM items WHERE is_land_use = 1 AND summarized_at IS NOT NULL ORDER BY first_seen DESC LIMIT 5000").all<{ slug: string; summarized_at: string }>();
  const urls: [string, string?][] = [[env.SITE_URL], [`${env.SITE_URL}/places`], [`${env.SITE_URL}/pro`], ...(await coveredCities(env)).map((j): [string] => [`${env.SITE_URL}/places/${j}`]), ...rows.results.map((r): [string, string] => [`${env.SITE_URL}/item/${r.slug}`, r.summarized_at.slice(0, 10)])];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(([u, d]) => `<url><loc>${h(u)}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("")}</urlset>`, { headers: { "content-type": "application/xml" } });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    await ensureSchema(env);
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/robots.txt") {
      return new Response(env.SITE_LIVE === "true" ? `User-agent: *\nDisallow: /admin\nSitemap: ${env.SITE_URL}/sitemap.xml\n` : "User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain" } });
    }
    if (path.startsWith("/admin")) {
      if (!isAdmin(req, env, url)) return new Response("Not found", { status: 404 });
      const setCookie = url.searchParams.get("key") ? { "set-cookie": `admin=${env.ADMIN_KEY}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000` } : {};
      if (path === "/admin" && req.method === "GET") { const r = await adminPage(env); Object.entries(setCookie).forEach(([k, v]) => r.headers.set(k, v)); return r; }
      if (path === "/admin/run" && req.method === "POST") {
        // Runs while the page waits (a background task would be cut off after 30 seconds).
        // Summaries are capped at 8 here; the 3-hourly scheduled run does the rest.
        await runCollection(env, undefined, 8, false);
        return new Response(null, { status: 303, headers: { location: "/admin" } });
      }
      if (path === "/admin/export.json" && req.method === "GET") {
        // Every summarized land-use item with its source, for an independent accuracy review.
        const rows = await env.DB.prepare(
          `SELECT i.id, m.jurisdiction, m.source, m.body, m.starts_at, m.location, m.agenda_url, m.meeting_url, i.raw_title, i.raw_text, i.documents,
                  i.agenda_number, i.file_number, i.headline, i.summary, i.project_type, i.units, i.addresses, i.apns, i.geocode_match, i.slug,
                  st.status AS list_status, st.note AS list_note
             FROM items i JOIN meetings m ON m.id = i.meeting_id LEFT JOIN item_status st ON st.item_id = i.id
            WHERE i.is_land_use = 1 AND i.summarized_at IS NOT NULL ORDER BY m.jurisdiction, m.starts_at`,
        ).all<Record<string, string | number | null>>();
        const kind = (src: string) => src === "ceqanet" ? "state environmental notice (CEQAnet)" : src.startsWith("list:") ? "city project list" : src.startsWith("email") ? "agenda notice email" : "meeting agenda";
        const items = rows.results.map((r) => ({
          id: r.id, city: JURISDICTION_NAMES[String(r.jurisdiction)] ?? r.jurisdiction, source_type: kind(String(r.source)),
          source_url: r.agenda_url ?? r.meeting_url, other_documents: JSON.parse(String(r.documents ?? "[]")),
          page_url: `${env.SITE_URL}/item/${r.slug}`,
          source_title: r.raw_title, source_text: r.raw_text,
          extracted: {
            body: r.body, date: r.starts_at, location: r.location, agenda_number: r.agenda_number, file_number: r.file_number,
            addresses: JSON.parse(String(r.addresses ?? "[]")), parcel_numbers: JSON.parse(String(r.apns ?? "[]")), geocoded_as: r.geocode_match,
            project_type: r.project_type, units: r.units, status: r.list_status, status_note: r.list_note,
          },
          headline: r.headline, summary: r.summary,
        }));
        return new Response(JSON.stringify({ exported_at: nowIso(), count: items.length, items }, null, 2), {
          headers: { "content-type": "application/json", "content-disposition": "attachment; filename=summaries.json" },
        });
      }
      if (path === "/admin/list" && req.method === "POST") {
        // One city project list per press; the scheduled runs read the rest.
        const log = { lines: [] as string[], add(l: string) { this.lines.push(`${new Date().toISOString().slice(11, 19)} ${l}`); } };
        await runProjectLists(env, log, 1, true);
        await env.DB.prepare("INSERT INTO runs (kind, started_at, finished_at, log) VALUES ('lists', ?, ?, ?)").bind(nowIso(), nowIso(), log.lines.join("\n")).run();
        return new Response(null, { status: 303, headers: { location: "/admin" } });
      }
      if (path === "/admin/backfill" && req.method === "POST") {
        await runBackfill(env);
        return new Response(null, { status: 303, headers: { location: "/admin" } });
      }
      if (path === "/admin/review" && req.method === "POST") {
        const f = await req.formData();
        await env.DB.prepare("UPDATE items SET review = ? WHERE id = ?").bind(String(f.get("review")), String(f.get("id"))).run();
        return new Response(null, { status: 303, headers: { location: "/admin" } });
      }
      return new Response("Not found", { status: 404 });
    }

    if (path === "/early" && req.method === "POST" && env.SITE_LIVE !== "true") return earlySignup(req, env);
    const gate = previewGate(req, env, url);
    if (gate) return gate;

    if (path === "/" ) {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await env.DB.prepare(`${ITEM_SELECT} WHERE i.is_land_use = 1 AND m.starts_at >= ? ORDER BY i.significance DESC, m.starts_at LIMIT 12`).bind(today).all<ItemRow>();
      const since = new Date(Date.now() - 92 * 86400000).toISOString().slice(0, 10);
      const recent = await env.DB.prepare(`${ITEM_SELECT} WHERE i.is_land_use = 1 AND m.starts_at < ? AND m.starts_at >= ? ORDER BY i.significance DESC, m.starts_at DESC LIMIT 12`).bind(today, since).all<ItemRow>();
      return html(homePage(env, rows.results, recent.results, await coveredCities(env)));
    }
    if (path.startsWith("/item/")) {
      const slug = decodeURIComponent(path.slice(6));
      const it = await env.DB.prepare(`${ITEM_SELECT} WHERE i.slug = ? AND i.is_land_use = 1`).bind(slug).first<ItemRow>();
      if (!it) {
        const moved = await env.DB.prepare("SELECT new_slug FROM slug_redirects WHERE old_slug = ?").bind(slug).first<{ new_slug: string }>();
        if (moved) return new Response(null, { status: 301, headers: { location: `/item/${moved.new_slug}` } });
        return html(message(env, "Not found", "We couldn't find that item."), 404);
      }
      const related = await env.DB.prepare(`${ITEM_SELECT} WHERE i.is_land_use = 1 AND m.jurisdiction = ? AND i.slug != ? ORDER BY ABS(julianday(m.starts_at) - julianday(?)) LIMIT 4`).bind(it.jurisdiction, it.slug, it.starts_at).all<ItemRow>();
      return html(itemPage(env, it, related.results));
    }
    if (path === "/places") return html(placesIndex(env, await coveredCities(env)));
    if (path.startsWith("/places/")) {
      const slug = path.slice(8);
      if (!JURISDICTION_NAMES[slug] || !(await coveredCities(env)).includes(slug)) return html(message(env, "Not covered yet", "We don't cover that city yet. <a href=\"/places\">See the cities we cover</a>."), 404);
      const rows = await env.DB.prepare(`${ITEM_SELECT} WHERE i.is_land_use = 1 AND m.jurisdiction = ? ORDER BY m.starts_at DESC LIMIT 60`).bind(slug).all<ItemRow>();
      return html(placePage(env, slug, rows.results));
    }
    if (path === "/subscribe" && req.method === "POST") return subscribe(req, env);
    if (path === "/confirm") return confirm(env, url.searchParams.get("t") ?? "");
    if (path === "/unsubscribe") return unsubscribe(req, env, url);
    if (path === "/pro") return req.method === "POST" ? joinWaitlist(req, env) : html(proPage(env));
    if (path === "/about") return html(aboutPage(env));
    if (path === "/privacy") return html(privacyPage(env));
    if (path === "/sitemap.xml") return sitemap(env);
    return html(message(env, "Not found", "That page doesn't exist."), 404);
  },

  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    await ensureSchema(env);
    await handleEmail(message, env);
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    await ensureSchema(env);
    if (event.cron === "0 16 * * MON") ctx.waitUntil(runDigest(env).then(() => undefined));
    else ctx.waitUntil((async () => {
      if (!(await backfillDone(env))) await runBackfill(env);
      await runCollection(env);
    })());
  },
};
