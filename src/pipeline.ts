import { coveredCities, VISIBLE } from "./coverage";
import { runProjectLists } from "./projectLists";
import { geocode } from "./geocode";
import { emailLayout, emailsEnabled, sendEmail } from "./email";
import { collectCeqanet, field, htmlToText } from "./sources/ceqanet";
import { collectors, JURISDICTION_NAMES, SOURCES } from "./sources/registry";
import { unsupportedClaims } from "./summarize";
import { analyzeAgenda, analyzeItem, type AgendaSource, worthAnalyzing, type AgendaAnalysis, type ItemAnalysis } from "./summarize";
import type { CollectedMeeting, Env, SourceConfig } from "./types";
import { escapeHtml, formatMeetingTime, milesBetween, nowIso, slugify } from "./util";

const LOOKAHEAD_DAYS = 45;
const LOOKBACK_DAYS = 3;
/** First day of the one-time backfill, so the site opens with recent projects already on it. */
export const BACKFILL_FROM = "2026-10-01";
const MAX_ANALYSES_PER_RUN = 40;

export interface RunLog {
  lines: string[];
  add(s: string): void;
}
function newLog(): RunLog {
  const lines: string[] = [];
  return { lines, add: (s) => lines.push(`${new Date().toISOString().slice(11, 19)} ${s}`) };
}

async function startRun(env: Env, kind: string): Promise<number> {
  const r = await env.DB.prepare("INSERT INTO runs (kind, started_at) VALUES (?, ?) RETURNING id").bind(kind, nowIso()).first<{ id: number }>();
  return r!.id;
}
async function finishRun(env: Env, id: number, log: RunLog) {
  await env.DB.prepare("UPDATE runs SET finished_at = ?, log = ? WHERE id = ?").bind(nowIso(), log.lines.join("\n"), id).run();
}

export function itemSlug(jurisdiction: string, date: string, title: string, id: string): string {
  const short = id.split(":").pop()!.replace(/[^a-z0-9]/gi, "").slice(-6);
  return `${jurisdiction}/${date}-${slugify(title, 60)}-${short}`;
}

/** A search-friendly URL from what the item is and where, e.g. concord/2350-clayton-rd-48-townhomes-2027-01-13-a1b2c3. */
export function readableSlug(jurisdiction: string, date: string, headline: string | null, addressesJson: string | null, rawTitle: string, id: string): string {
  let street = "";
  try { street = String((JSON.parse(addressesJson || "[]") as string[])[0] ?? "").split(",")[0]; } catch { /* keep empty */ }
  const what = slugify(headline || rawTitle, 50);
  const where = slugify(street, 30);
  const text = where && !what.startsWith(where) ? `${where}-${what}` : what;
  const short = id.split(":").pop()!.replace(/[^a-z0-9]/gi, "").slice(-6).toLowerCase() || "x";
  return `${jurisdiction}/${slugify(text, 70)}-${date}-${short}`;
}

/** Gives summarized items readable URLs, and keeps the old URL as a redirect. Runs before alerts go out. */
export async function readableSlugs(env: Env, log?: RunLog): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT i.id, i.slug, i.headline, i.addresses, i.raw_title, m.jurisdiction, m.starts_at FROM items i JOIN meetings m ON m.id = i.meeting_id
     WHERE i.is_land_use = 1 AND i.summarized_at IS NOT NULL LIMIT 2000`,
  ).all<{ id: string; slug: string; headline: string | null; addresses: string | null; raw_title: string; jurisdiction: string; starts_at: string }>();
  let n = 0;
  for (const r of rows.results) {
    const next = readableSlug(r.jurisdiction, r.starts_at.slice(0, 10), r.headline, r.addresses, r.raw_title, r.id);
    if (next === r.slug) continue;
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE items SET slug = ? WHERE id = ?").bind(next, r.id),
        env.DB.prepare("INSERT OR REPLACE INTO slug_redirects (old_slug, new_slug, created_at) VALUES (?, ?, ?)").bind(r.slug, next, nowIso()),
        env.DB.prepare("UPDATE slug_redirects SET new_slug = ? WHERE new_slug = ?").bind(next, r.slug),
      ]);
      n++;
    } catch { /* another item already has that URL; keep the old one */ }
  }
  if (n && log) log.add(`gave ${n} item(s) readable page addresses`);
  return n;
}

async function runOnce(env: Env, key: string, fn: () => Promise<void>) {
  if (await env.DB.prepare("SELECT 1 FROM once_done WHERE key = ?").bind(key).first()) return;
  await fn();
  await env.DB.prepare("INSERT OR IGNORE INTO once_done (key, done_at) VALUES (?, ?)").bind(key, nowIso()).run();
}

/** Fixes from the Dec 31 independent accuracy review. Runs once. */
async function accuracyFixes(env: Env, log: RunLog) {
  const now = nowIso();
  // Two Danville summaries that misstated the number or kind of homes, corrected by hand from the town's page.
  await env.DB.prepare("UPDATE items SET headline = ?, summary = ?, units = 68, review = 'corrected by hand' WHERE id = 'list:danville:222-west-el-pintado'")
    .bind("Community Presbyterian Church expansion with 68 homes approved",
      "The church's plan adds a new youth and ministry building and 68 homes: 49 three-story townhomes with 19 ADUs (small second units) built into them. The Planning Commission approved it on May 26, 2026, and the Town Council denied an appeal on July 21, 2026.").run();
  await env.DB.prepare("UPDATE items SET headline = ?, summary = ?, units = 70, review = 'corrected by hand' WHERE id = 'list:danville:315-diablo-road'")
    .bind("70 homes proposed at 315 and 319 Diablo Road (Grand Oak Estates)",
      "The plan is 70 three-story units, 57 townhomes and 13 ADUs (small second units), on a 2.28-acre site now used as offices. A formal application was filed on November 12, 2026, and the town is reviewing it.").run();
  // Citywide plans that were pinned to City Hall.
  await env.DB.prepare("UPDATE items SET citywide = 1, addresses = '[]', lat = NULL, lon = NULL, geocode_match = NULL WHERE addresses LIKE '%Civic Center%' AND project_type IN ('policy', 'rezoning_or_plan')").run();
  // State notices: replace the scraped text after the document type with the lead agency, and summarize again with the new rules.
  const ceqa = await env.DB.prepare("SELECT m.id, i.raw_text FROM meetings m JOIN items i ON i.meeting_id = m.id WHERE m.source = 'ceqanet'").all<{ id: string; raw_text: string | null }>();
  for (const r of ceqa.results) {
    const text = r.raw_text ?? "";
    await env.DB.prepare("UPDATE meetings SET body = ? WHERE id = ?").bind(ceqaBody(field(text, "Document Type"), field(text, "Lead Agency") ?? field(text, "Public Agency")), r.id).run();
  }
  await env.DB.prepare("UPDATE items SET status = 'new' WHERE meeting_id LIKE 'ceqanet:%' AND COALESCE(review, '') NOT LIKE 'corrected%'").run();
  // City lists: read again with the new rules (keeps the hand corrections).
  await env.DB.prepare("UPDATE list_reads SET content_hash = '', read_on = ''").run();
  log.add(`accuracy fixes applied: ${ceqa.results.length} state notices queued to summarize again, city lists queued to read again`);
  void now;
}

const STOP = new Set("the a an of and for at on in to project projects phase new single family home homes residence residential addition additions conditional use permit design review application preliminary sb330 sb 330 development major minor tentative map subdivision sfr adu".split(" "));

function nameKey(title: string): string {
  return (title.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).slice(0, 2).join(" ");
}

function apnKeys(json: string | null): string[] {
  try { return (JSON.parse(json || "[]") as string[]).map((a) => a.replace(/\D/g, "").slice(0, 9)).filter((a) => a.length >= 8); } catch { return []; }
}

/** Hides state notices from cities we don't cover, folds duplicates of one project together, and places list projects on the map. */
export async function tidyItems(env: Env, log: RunLog) {
  const covered = await coveredCities(env);
  if (covered.length) {
    const r = await env.DB.prepare(
      `UPDATE items SET review = 'hidden: city not covered' WHERE COALESCE(review, '') NOT LIKE 'hidden%' AND meeting_id IN
         (SELECT id FROM meetings WHERE source = 'ceqanet' AND jurisdiction NOT IN (${covered.map(() => "?").join(",")}))`,
    ).bind(...covered).run();
    if (r.meta.changes) log.add(`hid ${r.meta.changes} state notice(s) from cities we don't cover`);
  }
  // Duplicates: same city, and the same parcel, or the same project name at the same (or no) address.
  const rows = await env.DB.prepare(
    `SELECT i.id, i.raw_title, i.apns, i.addresses, i.significance, i.first_seen, m.jurisdiction, m.source, m.starts_at FROM items i JOIN meetings m ON m.id = i.meeting_id
      WHERE i.is_land_use = 1 AND COALESCE(i.review, '') NOT LIKE 'hidden%' AND COALESCE(i.review, '') NOT LIKE 'duplicate%'`,
  ).all<{ id: string; raw_title: string; apns: string | null; addresses: string | null; significance: number | null; first_seen: string; jurisdiction: string; source: string; starts_at: string }>();
  const rank = (x: (typeof rows.results)[number]) => [(x.significance ?? 0), x.source === "ceqanet" ? 1 : 0, x.starts_at];
  const better = (a: (typeof rows.results)[number], b: (typeof rows.results)[number]) => { const ra = rank(a), rb = rank(b); for (let i = 0; i < 3; i++) { if (ra[i] !== rb[i]) return ra[i] > rb[i]; } return a.id < b.id; };
  const street = (j: string | null) => { try { return ((JSON.parse(j || "[]") as string[])[0] ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/^\d+[a-z]?\s+/, "").trim(); } catch { return ""; } };
  const hidden = new Set<string>();
  let n = 0;
  for (const a of rows.results) {
    for (const b of rows.results) {
      if (a.id >= b.id || a.jurisdiction !== b.jurisdiction || hidden.has(a.id) || hidden.has(b.id)) continue;
      const sameApn = apnKeys(a.apns).some((k) => apnKeys(b.apns).includes(k));
      const ka = nameKey(a.raw_title), kb = nameKey(b.raw_title);
      const sa = street(a.addresses), sb = street(b.addresses);
      const sameName = ka.includes(" ") && ka === kb && (!sa || !sb || sa === sb);
      if (!sameApn && !sameName) continue;
      const [keep, drop] = better(a, b) ? [a, b] : [b, a];
      hidden.add(drop.id);
      await env.DB.prepare("UPDATE items SET review = ? WHERE id = ?").bind(`duplicate of ${keep.id}`, drop.id).run();
      n++;
    }
  }
  if (n) log.add(`folded ${n} duplicate item(s) into one page each`);
  // Place list projects that were stored without a location, a few per run.
  const unplaced = await env.DB.prepare(
    `SELECT i.id, i.addresses, m.jurisdiction FROM items i JOIN meetings m ON m.id = i.meeting_id
      WHERE ${"i.is_land_use = 1"} AND i.lat IS NULL AND i.geocode_match IS NULL AND COALESCE(i.citywide, 0) = 0 AND i.addresses != '[]' LIMIT 15`,
  ).all<{ id: string; addresses: string; jurisdiction: string }>();
  let placed = 0;
  for (const u of unplaced.results) {
    let hit: Awaited<ReturnType<typeof geocode>> = null;
    try {
      for (const addr of JSON.parse(u.addresses || "[]") as string[]) { hit = await geocode(addr, cityFor(u.jurisdiction)); if (hit) break; }
    } catch (e) { log.add(`map placement paused: ${(e as Error).message.slice(0, 120)}`); break; }
    await env.DB.prepare("UPDATE items SET lat = ?, lon = ?, geocode_match = ? WHERE id = ?").bind(hit?.lat ?? null, hit?.lon ?? null, hit?.matched ?? "not found", u.id).run();
    if (hit) placed++;
  }
  if (unplaced.results.length) log.add(`placed ${placed} of ${unplaced.results.length} project(s) on the map`);
}

/** Store meetings and items; returns the number of new items. */
async function store(env: Env, src: SourceConfig, meetings: CollectedMeeting[]): Promise<number> {
  let added = 0;
  const now = nowIso();
  for (const m of meetings) {
    const meetingId = `${src.id}:${m.externalId}`;
    await env.DB.prepare(
      `INSERT INTO meetings (id, source, jurisdiction, body, starts_at, location, agenda_url, meeting_url, first_seen, last_seen)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
       ON CONFLICT(id) DO UPDATE SET body = ?4, starts_at = ?5, location = ?6, agenda_url = ?7, meeting_url = ?8, last_seen = ?9`,
    ).bind(meetingId, src.id, src.jurisdiction, m.body, m.startsAt, m.location ?? null, m.agendaUrl ?? null, m.meetingUrl ?? null, now).run();

    if (m.agendaPdfOnly) {
      // Marker row: the model splits the PDF into items later.
      const id = `${meetingId}:agenda`;
      const res = await env.DB.prepare(
        `INSERT OR IGNORE INTO items (id, meeting_id, slug, raw_title, documents, status, first_seen)
         VALUES (?, ?, ?, ?, ?, 'pdf_agenda', ?)`,
      ).bind(id, meetingId, `${src.jurisdiction}/${m.startsAt.slice(0, 10)}-agenda-${slugify(m.externalId, 12)}`, `${m.body} agenda`, JSON.stringify(m.agendaUrl ? [{ name: "Agenda", url: m.agendaUrl }] : []), now).run();
      added += res.meta.changes ?? 0;
      continue;
    }
    for (const it of m.items) {
      const id = `${src.id}:${it.externalId}`;
      const skip = !worthAnalyzing(m.body, it.title, it.text);
      const res = await env.DB.prepare(
        `INSERT INTO items (id, meeting_id, slug, agenda_number, file_number, raw_title, raw_text, documents, status, first_seen)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET agenda_number = ?4, raw_title = ?6, raw_text = ?7, documents = ?8`,
      ).bind(id, meetingId, itemSlug(src.jurisdiction, m.startsAt.slice(0, 10), it.title, id), it.agendaNumber ?? null, it.fileNumber ?? null, it.title, it.text ?? null, JSON.stringify(it.documents), skip ? "skipped" : "new", now).run();
      if ((res.meta.changes ?? 0) > 0 && res.meta.last_row_id) added += 1;
    }
  }
  return added;
}

export async function collectAll(env: Env, log: RunLog, only?: string) {
  const from = new Date(Date.now() - LOOKBACK_DAYS * 86400000);
  const to = new Date(Date.now() + LOOKAHEAD_DAYS * 86400000);
  for (const src of SOURCES) {
    if (!src.enabled || (only && src.id !== only)) continue;
    try {
      const meetings = await collectors[src.kind].collect(src, from, to);
      const n = await store(env, src, meetings);
      const note = (meetings as { note?: string }).note;
      log.add(`${src.id}: ${meetings.length} meetings, ${n} new rows${note ? ` (${note})` : ""}`);
    } catch (e) {
      log.add(`${src.id}: ERROR ${(e as Error).message}`);
    }
  }
  if (!only || only === "ceqanet") {
    try {
      await storeCeqa(env, await collectCeqanet(env, log.add));
    } catch (e) {
      log.add(`ceqanet: ERROR ${(e as Error).message}`);
    }
  }
}

/** Each Contra Costa CEQA notice becomes one item under a pseudo-meeting dated the day it was posted. */
async function storeCeqa(env: Env, notices: Awaited<ReturnType<typeof collectCeqanet>>) {
  const now = nowIso();
  for (const n of notices) {
    const meetingId = `ceqanet:${n.sch}`;
    const jurisdiction = jurisdictionFromCity(n.city);
    const date = n.posted ?? now.slice(0, 10);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO meetings (id, source, jurisdiction, body, starts_at, location, agenda_url, meeting_url, first_seen, last_seen)
       VALUES (?, 'ceqanet', ?, ?, ?, NULL, NULL, ?, ?, ?)`,
    ).bind(meetingId, jurisdiction, ceqaBody(n.docType, n.agency), `${date}T00:00:00`, n.url, now, now).run();
    const id = `ceqanet:${n.url.replace(/^.*ceqanet\.lci\.ca\.gov\//, "")}`;
    await env.DB.prepare(
      `INSERT OR IGNORE INTO items (id, meeting_id, slug, file_number, raw_title, raw_text, documents, status, first_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
    ).bind(id, meetingId, itemSlug(jurisdiction, date, n.title, id), `SCH ${n.sch}`, n.title, n.text, JSON.stringify([{ name: "CEQAnet notice", url: n.url }]), now).run();
    if (/\bNOE\b|exempt/i.test(n.docType ?? "")) {
      await env.DB.prepare("INSERT OR IGNORE INTO item_status (item_id, status, note, updated_at) VALUES (?, 'exempt_notice', ?, ?)")
        .bind(id, "Filed with the state as exempt from environmental review.", now).run();
    }
  }
}

export function ceqaBody(docType?: string, agency?: string): string {
  return `State environmental notice${docType ? ` (${docType})` : ""}${agency ? `, filed by ${agency}` : ""}`;
}

export function jurisdictionFromCity(city?: string): string {
  if (!city) return "contra-costa-county";
  const c = city.toLowerCase();
  for (const [slug, name] of Object.entries(JURISDICTION_NAMES)) {
    if (slug !== "contra-costa-county" && c.includes(name.toLowerCase())) return slug;
  }
  return "contra-costa-county";
}

export async function saveAnalysis(env: Env, itemId: string, a: ItemAnalysis, city: string | undefined, geocodeIt = true, sourceText?: string) {
  let lat: number | null = null, lon: number | null = null, match: string | null = null;
  const addresses = a.citywide ? [] : a.addresses;
  if (a.is_land_use && geocodeIt) {
    for (const addr of addresses) {
      const g = await geocode(addr, city);
      if (g) { lat = g.lat; lon = g.lon; match = g.matched; break; }
    }
    if (!lat && addresses.length) match = "not found";
  }
  // Hold back anything whose headline or summary names something the source never mentions.
  const unsupported = a.is_land_use && sourceText && sourceText.length > 80 ? unsupportedClaims(`${a.headline}. ${a.summary}`, sourceText) : [];
  await env.DB.prepare(
    `UPDATE items SET status = 'summarized', is_land_use = ?, headline = ?, summary = ?, project_type = ?, units = ?, significance = ?,
       addresses = ?, apns = ?, lat = CASE WHEN ? THEN ? ELSE lat END, lon = CASE WHEN ? THEN ? ELSE lon END, geocode_match = CASE WHEN ? THEN ? ELSE geocode_match END,
       model = ?, summarized_at = ?, error = NULL, citywide = ?,
       review = CASE WHEN ? != '' THEN ? WHEN review LIKE 'flagged%' THEN NULL ELSE review END WHERE id = ?`,
  ).bind(a.is_land_use ? 1 : 0, a.headline, a.summary, a.project_type, a.units, a.significance, JSON.stringify(addresses), JSON.stringify(a.apns),
    geocodeIt ? 1 : 0, lat, geocodeIt ? 1 : 0, lon, geocodeIt ? 1 : 0, match,
    env.SUMMARY_MODEL, nowIso(), a.citywide ? 1 : 0, unsupported.join(", "), `flagged: not in the source: ${unsupported.join(", ")}`, itemId).run();
}

/** Stores each land-use item that the model found in one agenda; returns how many. */
export async function saveAgendaItems(
  env: Env,
  meetingId: string,
  jurisdiction: string,
  startsAt: string,
  agenda: AgendaAnalysis,
  documents: { name: string; url: string }[],
): Promise<number> {
  let n = 0;
  for (const [i, a] of agenda.items.entries()) {
    if (!a.is_land_use) continue;
    const childId = `${meetingId}:pdf:${a.agenda_number || i}`;
    await env.DB.prepare(
      `INSERT OR IGNORE INTO items (id, meeting_id, slug, agenda_number, raw_title, raw_text, documents, status, first_seen)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
    ).bind(childId, meetingId, itemSlug(jurisdiction, startsAt.slice(0, 10), a.title, childId), a.agenda_number || null, a.title, a.source_excerpt || null, JSON.stringify(documents), nowIso()).run();
    await saveAnalysis(env, childId, a, cityFor(jurisdiction), true, `${a.title}\n${a.source_excerpt}`);
    n++;
  }
  return n;
}

function cityFor(jurisdiction: string): string | undefined {
  return jurisdiction === "contra-costa-county" ? undefined : JURISDICTION_NAMES[jurisdiction];
}

/**
 * Downloads an agenda once and hands it to the model as a PDF, or as text when the city
 * publishes agendas as web pages (Granicus). Anything else (a refusal, a bot check) is an error.
 */
export async function loadAgenda(url: string): Promise<AgendaSource> {
  const res = await fetch(url, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" }, redirect: "follow" });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok) { await res.body?.cancel(); throw new Error(`agenda ${res.status} for ${url}`); }
  if (/pdf/i.test(type)) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > 30_000_000) throw new Error("agenda PDF too large");
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { kind: "pdf", base64: btoa(bin) };
  }
  if (/html|text/i.test(type)) {
    const text = htmlToText(await res.text());
    if (/verify you are (a )?human|access denied|just a moment/i.test(text.slice(0, 2000))) throw new Error(`agenda page refused: ${url}`);
    return { kind: "text", text };
  }
  await res.body?.cancel();
  throw new Error(`agenda has unexpected type ${type || "none"}`);
}

export async function analyzePending(env: Env, log: RunLog, limit = MAX_ANALYSES_PER_RUN) {
  if (!env.ANTHROPIC_API_KEY) { log.add("analyze: no ANTHROPIC_API_KEY yet, skipping"); return; }
  const rows = await env.DB.prepare(
    `SELECT i.id, i.raw_title, i.raw_text, i.documents, i.status, i.meeting_id, m.body, m.starts_at, m.jurisdiction, m.agenda_url
       FROM items i JOIN meetings m ON m.id = i.meeting_id
      WHERE i.status IN ('new', 'pdf_agenda') ORDER BY m.starts_at LIMIT ?`,
  ).bind(limit).all<{ id: string; raw_title: string; raw_text: string | null; documents: string; status: string; meeting_id: string; body: string; starts_at: string; jurisdiction: string; agenda_url: string | null }>();

  const covered = await coveredCities(env);
  for (const r of rows.results) {
    const jname = JURISDICTION_NAMES[r.jurisdiction] ?? r.jurisdiction;
    try {
      if (r.status === "pdf_agenda") {
        if (!r.agenda_url) { await env.DB.prepare("UPDATE items SET status = 'skipped' WHERE id = ?").bind(r.id).run(); continue; }
        const source = await loadAgenda(r.agenda_url);
        const agenda = await analyzeAgenda(env, { jurisdiction: jname, body: r.body, meetingDate: r.starts_at.slice(0, 10), source });
        const n = await saveAgendaItems(env, r.meeting_id, r.jurisdiction, r.starts_at, agenda, [{ name: "Agenda", url: r.agenda_url }]);
        await env.DB.prepare("UPDATE items SET status = 'skipped', summarized_at = ? WHERE id = ?").bind(nowIso(), r.id).run();
        log.add(`${r.id}: read agenda PDF, ${n} land-use items`);
        continue;
      }
      if (r.meeting_id.startsWith("ceqanet:") && !covered.includes(r.jurisdiction)) {
        await env.DB.prepare("UPDATE items SET status = 'skipped', review = 'hidden: city not covered' WHERE id = ?").bind(r.id).run();
        continue;
      }
      const docs = JSON.parse(r.documents || "[]");
      const ctx = { jurisdiction: jname, body: r.body, meetingDate: r.starts_at.slice(0, 10), title: r.raw_title, text: r.raw_text ?? undefined, documents: docs };
      let { analysis, usedDocument } = await analyzeItem(env, ctx, false);
      // Land use but no address in the agenda text: read the staff report once.
      if (analysis.is_land_use && analysis.addresses.length === 0 && docs.length > 0 && !r.meeting_id.startsWith("ceqanet:")) {
        ({ analysis, usedDocument } = await analyzeItem(env, ctx, true));
      }
      await saveAnalysis(env, r.id, analysis, cityFor(r.jurisdiction), true, usedDocument ? undefined : `${r.raw_title}\n${r.raw_text ?? ""}`);
      log.add(`${r.id}: ${analysis.is_land_use ? `land use, ${analysis.addresses.length} address(es)` : "not land use"}`);
    } catch (e) {
      await env.DB.prepare("UPDATE items SET status = 'error', error = ? WHERE id = ?").bind((e as Error).message.slice(0, 500), r.id).run();
      log.add(`${r.id}: ERROR ${(e as Error).message}`);
    }
  }
}

interface AlertRow { source: string; id: string; slug: string; headline: string; summary: string; lat: number; lon: number; starts_at: string; body: string; jurisdiction: string; }

export async function sendAlerts(env: Env, log: RunLog) {
  const items = await env.DB.prepare(
    `SELECT m.source, i.id, i.slug, i.headline, i.summary, i.lat, i.lon, m.starts_at, m.body, m.jurisdiction
       FROM items i JOIN meetings m ON m.id = i.meeting_id
      WHERE ${VISIBLE} AND i.lat IS NOT NULL AND i.alerted_at IS NULL
        AND (m.starts_at >= ? OR ((m.source = 'ceqanet' OR m.source LIKE 'list:%') AND i.first_seen >= ? AND m.starts_at >= ?))`,
  ).bind(new Date().toISOString().slice(0, 10), new Date(Date.now() - 14 * 86400000).toISOString(), new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10)).all<AlertRow>();
  if (items.results.length === 0) return;
  if (!emailsEnabled(env)) { log.add(`alerts: ${items.results.length} items ready, emails switched off`); return; }
  const subs = await env.DB.prepare(
    "SELECT id, email, address, lat, lon, radius_miles, token FROM subscribers WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL",
  ).all<{ id: number; email: string; address: string; lat: number; lon: number; radius_miles: number; token: string }>();
  let sent = 0;
  for (const it of items.results) {
    for (const s of subs.results) {
      const miles = milesBetween(s.lat, s.lon, it.lat, it.lon);
      if (miles > s.radius_miles) continue;
      const already = await env.DB.prepare("SELECT 1 FROM alerts_sent WHERE subscriber_id = ? AND item_id = ?").bind(s.id, it.id).first();
      if (already) continue;
      const itemUrl = `${env.SITE_URL}/item/${it.slug}`;
      const shareUrl = `${itemUrl}?utm_source=share&utm_campaign=alert`;
      const unsub = `${env.SITE_URL}/unsubscribe?t=${s.token}`;
      const dist = miles < 0.1 ? "right by" : `${miles.toFixed(1)} miles from`;
      const isList = it.source.startsWith("list:");
      const isNotice = it.source === "ceqanet" || isList;
      const when = isList ? `Listed by the city ${formatMeetingTime(it.starts_at)}` : isNotice ? `Filed ${formatMeetingTime(it.starts_at)}` : formatMeetingTime(it.starts_at);
      const lead = isList ? `The city listed a new project ${dist}` : isNotice ? `A new environmental notice was filed for a project ${dist}` : `A hearing is coming up ${dist}`;
      const html = emailLayout(env, `<p style="margin-top:0">${lead} ${escapeHtml(s.address)}.</p>
<h2 style="font-size:18px;margin:12px 0">${escapeHtml(it.headline)}</h2>
<p>${escapeHtml(it.summary)}</p>
<p><b>${escapeHtml(it.body)}</b><br>${escapeHtml(when)}</p>
<p><a href="${escapeHtml(itemUrl)}">See the details and the official agenda</a></p>
<p style="font-size:14px;color:#56605b">Know a neighbor on this street? Share this project: <a href="${escapeHtml(shareUrl)}">${escapeHtml(shareUrl)}</a></p>`, unsub);
      const text = `${lead} ${s.address}.\n\n${it.headline}\n\n${it.summary}\n\n${it.body}, ${when}\n\nDetails: ${itemUrl}\n\nKnow a neighbor on this street? Share this project: ${shareUrl}\n\nUnsubscribe: ${unsub}\n${env.MAILING_ADDRESS ?? ""}`;
      const r = await sendEmail(env, { to: s.email, subject: `Near you: ${it.headline}`, html, text, unsubscribeUrl: unsub });
      if (r.sent) {
        await env.DB.prepare("INSERT INTO alerts_sent (subscriber_id, item_id, sent_at) VALUES (?, ?, ?)").bind(s.id, it.id, nowIso()).run();
        sent++;
      } else log.add(`alert to subscriber ${s.id} failed: ${r.reason}`);
    }
    await env.DB.prepare("UPDATE items SET alerted_at = ? WHERE id = ?").bind(nowIso(), it.id).run();
  }
  log.add(`alerts: ${sent} sent`);
}

export async function sendWeeklyDigest(env: Env, log: RunLog) {
  if (!emailsEnabled(env)) { log.add("digest: emails switched off"); return; }
  const today = new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
  const top = await env.DB.prepare(
    `SELECT i.slug, i.headline, i.summary, m.starts_at, m.body, m.jurisdiction FROM items i JOIN meetings m ON m.id = i.meeting_id
      WHERE ${VISIBLE} AND m.starts_at >= ? AND m.starts_at < ? ORDER BY i.significance DESC, m.starts_at LIMIT 8`,
  ).bind(today, nextWeek).all<{ slug: string; headline: string; summary: string; starts_at: string; body: string; jurisdiction: string }>();
  if (top.results.length === 0) { log.add("digest: nothing this week"); return; }
  const subs = await env.DB.prepare(
    "SELECT email, token FROM subscribers WHERE weekly = 1 AND confirmed_at IS NOT NULL AND unsubscribed_at IS NULL GROUP BY email",
  ).all<{ email: string; token: string }>();
  const listHtml = top.results.map((t) => `<li style="margin-bottom:14px"><a href="${escapeHtml(`${env.SITE_URL}/item/${t.slug}`)}"><b>${escapeHtml(t.headline)}</b></a><br>
<span style="color:#6b7280">${escapeHtml(JURISDICTION_NAMES[t.jurisdiction] ?? t.jurisdiction)} · ${escapeHtml(t.body)} · ${escapeHtml(formatMeetingTime(t.starts_at))}</span><br>${escapeHtml(t.summary)}</li>`).join("");
  const listText = top.results.map((t) => `- ${t.headline} (${JURISDICTION_NAMES[t.jurisdiction] ?? t.jurisdiction}, ${formatMeetingTime(t.starts_at)})\n  ${env.SITE_URL}/item/${t.slug}`).join("\n");
  let sent = 0;
  for (const s of subs.results) {
    const unsub = `${env.SITE_URL}/unsubscribe?t=${s.token}&all=1`;
    const r = await sendEmail(env, {
      to: s.email,
      subject: `This week in Contra Costa land use: ${top.results[0].headline}`,
      html: emailLayout(env, `<p style="margin-top:0">The biggest land-use hearings in Contra Costa this week:</p><ul style="padding-left:18px">${listHtml}</ul>`, unsub),
      text: `The biggest land-use hearings in Contra Costa this week:\n\n${listText}\n\nUnsubscribe: ${unsub}\n${env.MAILING_ADDRESS ?? ""}`,
      unsubscribeUrl: unsub,
    });
    if (r.sent) sent++;
  }
  log.add(`digest: ${sent} sent`);
}

export async function runCollection(env: Env, only?: string, analyzeLimit = MAX_ANALYSES_PER_RUN, withLists = true): Promise<string[]> {
  const log = newLog();
  const id = await startRun(env, "collect");
  await collectAll(env, log, only);
  // One city project list per run at most; big lists are too heavy to read alongside everything else.
  if (!only && withLists) await runProjectLists(env, log, 1);
  await runOnce(env, "accuracy-fixes-2026-12-31", () => accuracyFixes(env, log));
  await analyzePending(env, log, analyzeLimit);
  try { await tidyItems(env, log); } catch (e) { log.add(`tidy step failed: ${(e as Error).message.slice(0, 200)}`); }
  await readableSlugs(env, log);
  await sendAlerts(env, log);
  await finishRun(env, id, log);
  return log.lines;
}

/**
 * One-time load of agendas back to BACKFILL_FROM, from the sources that answer us openly
 * (agenda feeds and predictable PDF addresses). Past meetings never trigger alerts, because
 * alerts only go out for meetings from today on. The scheduled runs then read the PDFs.
 */
export async function runBackfill(env: Env): Promise<string[]> {
  const log = newLog();
  const id = await startRun(env, "backfill");
  const from = new Date(`${BACKFILL_FROM}T00:00:00Z`);
  const to = new Date(Date.now() + LOOKAHEAD_DAYS * 86400000);
  for (const src of SOURCES) {
    if (!src.enabled || !["rss", "pdf-pattern", "onbase"].includes(src.kind)) continue;
    try {
      const meetings = await collectors[src.kind].collect(src, from, to);
      const n = await store(env, src, meetings);
      log.add(`backfill ${src.id}: ${meetings.length} meetings since ${BACKFILL_FROM}, ${n} new rows`);
    } catch (e) {
      log.add(`backfill ${src.id}: ERROR ${(e as Error).message}`);
    }
  }
  await finishRun(env, id, log);
  return log.lines;
}

export async function backfillDone(env: Env): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 FROM runs WHERE kind = 'backfill' LIMIT 1").first());
}

export async function runDigest(env: Env): Promise<string[]> {
  const log = newLog();
  const id = await startRun(env, "digest");
  await sendWeeklyDigest(env, log);
  await finishRun(env, id, log);
  return log.lines;
}
