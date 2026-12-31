import { JURISDICTION_NAMES, NOTICE_CITIES } from "./sources/registry";
import type { Env } from "./types";

/** Cities we actually cover: agendas or project lists read in the last four months, or notice emails coming in. County-wide state notices don't count. */
export async function coveredCities(env: Env): Promise<string[]> {
  const since = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const rows = await env.DB.prepare("SELECT DISTINCT jurisdiction FROM meetings WHERE source != 'ceqanet' AND starts_at >= ?").bind(since).all<{ jurisdiction: string }>();
  const set = new Set([...rows.results.map((r) => r.jurisdiction), ...NOTICE_CITIES]);
  const short = (n: string) => n.replace(/^City of |^Town of /, "");
  return Object.entries(JURISDICTION_NAMES).filter(([slug]) => set.has(slug)).sort((a, b) => short(a[1]).localeCompare(short(b[1]))).map(([slug]) => slug);
}

/** Items shown to the public: land use, and not hidden as flagged, duplicate or outside our cities. */
export const VISIBLE = "i.is_land_use = 1 AND COALESCE(i.review, '') NOT LIKE 'flagged%' AND COALESCE(i.review, '') NOT LIKE 'duplicate%' AND COALESCE(i.review, '') NOT LIKE 'hidden%'";
