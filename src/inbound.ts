import PostalMime from "postal-mime";
import { saveAgendaItems } from "./pipeline";
import { JURISDICTION_NAMES } from "./sources/registry";
import { findDate } from "./sources/rss";
import { analyzeAgenda, type AgendaSource } from "./summarize";
import type { Env } from "./types";
import { nowIso, slugify } from "./util";

/**
 * Reads agenda notices that cities email to agendas@ (Cloudflare Email Routing → this Worker).
 * Cities offer these notices to the public; subscribing is the approved way to follow agendas
 * from sites that turn away automated readers.
 *
 * Every message is also forwarded to FORWARD_EMAIL, so subscription confirmations reach a person.
 */

// Senders we accept. City domains name their city; vendor domains are matched by the text.
const CITY_DOMAINS: Record<string, string> = {
  "elcerrito.gov": "el-cerrito",
  "sanramon.ca.gov": "san-ramon",
  "cityoforinda.gov": "orinda",
  "walnutcreekca.gov": "walnut-creek",
  "lovelafayette.org": "lafayette",
  "oakleyca.gov": "oakley",
  "ci.oakley.ca.us": "oakley",
  "contracosta.ca.gov": "contra-costa-county",
  "cccounty.us": "contra-costa-county",
  "cityofconcord.org": "concord",
  "danville.ca.gov": "danville",
  "ci.richmond.ca.us": "richmond",
  "richmondca.gov": "richmond",
  "antiochca.gov": "antioch",
  "pittsburgca.gov": "pittsburg",
  "brentwoodca.gov": "brentwood",
  "claytonca.gov": "clayton",
  "herculesca.gov": "hercules",
  "cityofmartinez.org": "martinez",
  "moraga.ca.us": "moraga",
  "pinole.gov": "pinole",
  "pleasanthillca.org": "pleasant-hill",
  "phillca.gov": "pleasant-hill",
  "sanpabloca.gov": "san-pablo",
};
const VENDOR_DOMAINS = ["civicclerk.com", "escribemeetings.com", "civicplus.com", "granicus.com", "govdelivery.com", "govaccess.org", "legistar.com", "primegov.com"];

export function domainOf(addr: string): string {
  return addr.toLowerCase().split("@").pop()!.trim().replace(/>$/, "");
}

function matchesDomain(domain: string, base: string): boolean {
  return domain === base || domain.endsWith(`.${base}`);
}

/** Which jurisdiction a notice is about, or null if the sender isn't one we read. */
export function jurisdictionFor(fromAddr: string, subject: string, text: string): string | null {
  const domain = domainOf(fromAddr);
  for (const [base, j] of Object.entries(CITY_DOMAINS)) if (matchesDomain(domain, base)) return j;
  if (!VENDOR_DOMAINS.some((v) => matchesDomain(domain, v))) return null;
  const hay = `${subject}\n${text.slice(0, 3000)}`.toLowerCase();
  if (/contra costa county|county of contra costa/.test(hay)) return "contra-costa-county";
  for (const [slug, name] of Object.entries(JURISDICTION_NAMES)) {
    if (slug !== "contra-costa-county" && hay.includes(name.toLowerCase())) return slug;
  }
  return null;
}

const BODIES = ["Planning Commission", "Design Review Commission", "Design Review Board", "Architectural Review Board", "Zoning Administrator", "Board of Adjustment", "City Council", "Board of Supervisors"];
const PLANNING_BODY_COUNT = 6;

/** Cities that asked us not to connect to their systems: read their notice emails only, never open the agenda links in them. */
export const EMAIL_ONLY = new Set<string>();

const READER_UA = "DownTheBlock/0.1 (+https://downtheblockalerts.com/about; hello@downtheblockalerts.com)";

/**
 * Opens one agenda PDF linked from a public notice email: a single GET, honest user agent,
 * no retries, no crawling. Anything other than a PDF (a refusal, a login page, a bot check) is skipped.
 */
export async function fetchLinkedPdf(url: string): Promise<{ base64?: string; note: string }> {
  try {
    const res = await fetch(url, { headers: { "user-agent": READER_UA, accept: "application/pdf" }, redirect: "follow" });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/pdf/i.test(type)) {
      await res.body?.cancel();
      return { note: `link skipped (${res.status} ${type.split(";")[0] || "no type"})` };
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > 25_000_000) return { note: "linked PDF too large" };
    return { base64: toBase64(buf), note: "linked PDF" };
  } catch (e) {
    return { note: `link failed: ${(e as Error).message}` };
  }
}

export function bodyFor(subject: string, text: string): string | null {
  const hay = `${subject}\n${text.slice(0, 2000)}`;
  const planning = BODIES.slice(0, PLANNING_BODY_COUNT).find((b) => new RegExp(b, "i").test(hay));
  if (planning) return planning;
  // Councils only when the notice itself talks about land use.
  if (/zoning|rezon|general plan|subdivision|housing|development|land use|appeal/i.test(hay)) {
    return BODIES.slice(PLANNING_BODY_COUNT).find((b) => new RegExp(b, "i").test(hay)) ?? null;
  }
  return null;
}

/** Planning news that isn't a meeting agenda, from lists like Walnut Creek's Project Pipeline Report. */
export function isPlanningNotice(subject: string, text: string): boolean {
  return /project pipeline|development project|affordable housing|general plan|objective standards|sb ?9\b|housing element|planning update/i
    .test(`${subject}\n${text.slice(0, 1500)}`);
}

export function agendaLinks(html: string | undefined, text: string): string[] {
  const urls = new Set<string>();
  for (const m of `${html ?? ""}\n${text}`.matchAll(/https:\/\/[^\s"'<>)]+/g)) {
    const u = m[0].replace(/&amp;/g, "&");
    if (/\.pdf(\?|$)|agenda|ViewFile|GetMeetingFile|AgendaViewer/i.test(u)) urls.add(u);
  }
  return [...urls].slice(0, 5);
}

function toBase64(content: ArrayBuffer | Uint8Array | string): string {
  if (typeof content === "string") return content;
  const bytes = content instanceof Uint8Array ? content : new Uint8Array(content);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function logInbox(env: Env, from: string, subject: string, jurisdiction: string | null, status: string, note = "") {
  await env.DB.prepare("INSERT INTO inbox (received_at, from_addr, subject, jurisdiction, status, note) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(nowIso(), from.slice(0, 200), subject.slice(0, 300), jurisdiction, status, note.slice(0, 500)).run();
}

export async function handleEmail(message: ForwardableEmailMessage, env: Env): Promise<void> {
  // A person sees every notice too, including "confirm your subscription" emails.
  if (env.FORWARD_EMAIL) {
    try { await message.forward(env.FORWARD_EMAIL); } catch { /* the destination must be verified in Email Routing */ }
  }
  const raw = await new Response(message.raw).arrayBuffer();
  const email = await PostalMime.parse(raw, { attachmentEncoding: "base64" });
  const from = email.from?.address ?? message.from;
  const subject = email.subject ?? "";
  const text = email.text ?? (email.html ?? "").replace(/<[^>]+>/g, " ");

  const auth = message.headers.get("authentication-results") ?? "";
  if (auth && !/dkim=pass|spf=pass/i.test(auth)) return logInbox(env, from, subject, null, "ignored", "failed sender checks");

  const jurisdiction = jurisdictionFor(from, subject, text);
  if (!jurisdiction) return logInbox(env, from, subject, null, "ignored", "sender not on the list");
  const meetingBody = bodyFor(subject, text);
  // Planning updates that aren't a meeting (a project pipeline report, a new development project,
  // a housing update) go on the site as notices, but never trigger alerts.
  const isNotice = !meetingBody && isPlanningNotice(subject, text);
  const body = meetingBody ?? (isNotice ? "Planning notice" : null);
  if (!body) return logInbox(env, from, subject, jurisdiction, "not_planning");
  if (!env.ANTHROPIC_API_KEY) return logInbox(env, from, subject, jurisdiction, "error", "no ANTHROPIC_API_KEY");

  const date = isNotice ? nowIso().slice(0, 10) : findDate(subject, text) ?? nowIso().slice(0, 10);
  const startsAt = `${date}T00:00:00`;
  const meetingId = isNotice
    ? `email:${jurisdiction}:${date}:notice-${slugify(subject, 40)}`
    : `email:${jurisdiction}:${date}:${slugify(body, 30)}`;
  const links = agendaLinks(email.html, text);
  const pdf = email.attachments.find((a) => /pdf/i.test(a.mimeType) && (typeof a.content === "string" ? a.content.length : (a.content as ArrayBuffer).byteLength) < 25_000_000);

  await env.DB.prepare(
    `INSERT INTO meetings (id, source, jurisdiction, body, starts_at, location, agenda_url, meeting_url, first_seen, last_seen)
     VALUES (?1, 'email', ?2, ?3, ?4, NULL, ?5, ?5, ?6, ?6)
     ON CONFLICT(id) DO UPDATE SET agenda_url = COALESCE(?5, agenda_url), last_seen = ?6`,
  ).bind(meetingId, jurisdiction, body, startsAt, links[0] ?? null, nowIso()).run();

  const ctx = { jurisdiction: JURISDICTION_NAMES[jurisdiction] ?? jurisdiction, body, meetingDate: date };
  const sources: AgendaSource[] = [];
  if (pdf) sources.push({ kind: "pdf", base64: toBase64(pdf.content) });
  let linkNote = "";
  if (!pdf && links[0] && !EMAIL_ONLY.has(jurisdiction)) {
    const linked = await fetchLinkedPdf(links[0]);
    linkNote = linked.note;
    if (linked.base64) sources.push({ kind: "pdf", base64: linked.base64 });
  }
  sources.push({ kind: "text", text: `Subject: ${subject}\n\n${text}` });

  let lastError = "";
  for (const source of sources) {
    try {
      const agenda = await analyzeAgenda(env, { ...ctx, source });
      const n = await saveAgendaItems(env, meetingId, jurisdiction, startsAt, agenda, links.map((url) => ({ name: isNotice ? "Notice" : "Agenda", url })));
      if (isNotice) await env.DB.prepare("UPDATE items SET alerted_at = 'notice' WHERE meeting_id = ? AND alerted_at IS NULL").bind(meetingId).run();
      return logInbox(env, from, subject, jurisdiction, "read", `${n} land-use items from ${source.kind}${linkNote ? `; ${linkNote}` : ""}`);
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  return logInbox(env, from, subject, jurisdiction, "error", `${lastError}${linkNote ? `; ${linkNote}` : ""}`);
}
