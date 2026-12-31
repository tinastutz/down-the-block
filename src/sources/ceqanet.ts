import type { Env } from "../types";
import { nowIso } from "../util";

/**
 * California's CEQAnet lists environmental notices statewide. Some projects that skip a public
 * hearing (by-right housing, exemptions) still file a notice here. There's no feed, so we read
 * the monthly sitemap, fetch notices we haven't seen, and keep the ones in Contra Costa County.
 */
const BASE = "https://ceqanet.lci.ca.gov";
const MAX_FETCHES_PER_RUN = 500;

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d|\/dd|\/dt)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** True when the notice's county line names Contra Costa. */
export function isContraCosta(text: string): boolean {
  const m = text.match(/Count(?:y|ies)\s*\n?\s*([^\n]{0,200})/i);
  return m ? /contra costa/i.test(m[1]) : /contra costa county/i.test(text);
}

/** The value after a label that starts its own line, e.g. "Lead Agency" then "City of Richmond". Ignores the label inside running sentences. */
export function field(text: string, label: string): string | undefined {
  const m = text.match(new RegExp(`(?:^|\\n)\\s*${label}\\s*:?\\s*\\n?\\s*([^\\n]{1,300})`, "i"));
  const v = m?.[1].trim();
  if (!v || v.length > 150 || /contact information|listed above|accessibility/i.test(v)) return undefined;
  return v;
}

export interface CeqaNotice {
  url: string;
  sch: string;
  title: string;
  docType?: string;
  agency?: string;
  posted?: string; // YYYY-MM-DD
  city?: string;
  text: string;
}

function toIsoDate(us?: string): string | undefined {
  const m = us?.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : undefined;
}

export async function collectCeqanet(env: Env, log: (s: string) => void): Promise<CeqaNotice[]> {
  const now = new Date();
  // Current month plus every month back to October 2026, so recent notices are loaded once.
  // Seen notices are skipped, so after the first pass only new filings are fetched.
  const months: number[][] = [];
  for (let d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)); d >= new Date(Date.UTC(2026, 9, 1)); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))) {
    months.push([d.getUTCFullYear(), d.getUTCMonth() + 1]);
    if (months.length >= 4) break;
  }
  const urls: string[] = [];
  for (const [y, m] of months) {
    const res = await fetch(`${BASE}/sitemap/${y}/${m}`, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" } });
    if (!res.ok) { log(`ceqanet sitemap ${y}/${m}: ${res.status}`); continue; }
    const xml = await res.text();
    for (const mm of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) urls.push(mm[1].trim());
  }
  const seenRows = await env.DB.prepare("SELECT url FROM ceqa_seen").all<{ url: string }>();
  const seenSet = new Set(seenRows.results.map((r) => r.url));
  // Newest notices first (higher SCH numbers are later in the month), so fresh filings aren't stuck behind the backlog.
  urls.sort((a, b) => (b.match(/\d{10}/)?.[0] ?? "").localeCompare(a.match(/\d{10}/)?.[0] ?? ""));
  const notices: CeqaNotice[] = [];
  let fetched = 0;
  for (const url of urls) {
    if (fetched >= MAX_FETCHES_PER_RUN) break;
    if (seenSet.has(url)) continue;
    fetched++;
    const res = await fetch(url, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" } });
    if (!res.ok) continue; // try again next run
    const text = htmlToText(await res.text());
    const cc = isContraCosta(text);
    await env.DB.prepare("INSERT OR IGNORE INTO ceqa_seen (url, seen_at, contra_costa) VALUES (?, ?, ?)").bind(url, nowIso(), cc ? 1 : 0).run();
    if (!cc) continue;
    const sch = url.match(/(\d{10})/)?.[1] ?? url;
    notices.push({
      url,
      sch,
      title: field(text, "Document Title") ?? `CEQA notice ${sch}`,
      docType: field(text, "Document Type"),
      agency: field(text, "Lead Agency") ?? field(text, "Public Agency"),
      posted: toIsoDate(field(text, "Posted") ?? field(text, "Received")),
      city: field(text, "Cities"),
      text: text.slice(0, 6000),
    });
  }
  log(`ceqanet: ${urls.length} listed, ${fetched} fetched, ${notices.length} in Contra Costa`);
  return notices;
}
