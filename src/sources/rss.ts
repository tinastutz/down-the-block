import type { CollectedMeeting, Collector, SourceConfig } from "../types";
import { bodyMatches } from "./legistar";

/**
 * Agenda feeds that list one entry per posted agenda, each linking to a PDF:
 * CivicPlus AgendaCenter (/RSSFeed.aspx?ModID=65&CID=All-0; module 58 is the events calendar) and
 * Granicus (/ViewPublisherRSS.php?view_id=N&mode=agendas).
 * The model reads each PDF and lists its land-use items.
 */
export interface RssEntry { title: string; link: string; pubDate?: string; description?: string; }

export function parseRss(xml: string): RssEntry[] {
  const out: RssEntry[] = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const get = (tag: string) => {
      const r = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
      return r ? r[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").trim() : undefined;
    };
    const title = get("title"), link = get("link");
    if (title && link) out.push({ title, link, pubDate: get("pubDate"), description: get("description") });
  }
  return out;
}

const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];

/** Finds a meeting date in text like "January 13, 2027", "1/13/2027" or "_01132027-". */
export function findDate(...texts: (string | undefined)[]): string | undefined {
  for (const t of texts) {
    if (!t) continue;
    let m = t.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})/i);
    if (m) return `${m[3]}-${String(MONTHS.indexOf(m[1].toLowerCase()) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
    m = t.match(/_(\d{2})(\d{2})(\d{4})-/);
    if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  }
  return undefined;
}

export const rss: Collector = {
  async collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]> {
    const res = await fetch(src.feedUrl!, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" } });
    if (!res.ok) throw new Error(`${res.status} for ${src.feedUrl}`);
    const entries = parseRss(await res.text());
    const fromDay = from.toISOString().slice(0, 10), toDay = to.toISOString().slice(0, 10);
    const out: CollectedMeeting[] = [];
    let bodyMatched = 0, dated = 0, latest = "";
    for (const e of entries) {
      if (!bodyMatches(`${e.title} ${e.description ?? ""}`, src.bodies)) continue;
      if (/minutes|cancel/i.test(e.title)) continue;
      bodyMatched++;
      const date = findDate(e.title, e.link, e.description);
      if (date) { dated++; if (date > latest) latest = date; }
      if (!date || date < fromDay || date >= toDay) continue;
      const body = src.bodies.find((b) => new RegExp(b, "i").test(`${e.title} ${e.description ?? ""}`)) ?? src.bodies[0];
      out.push({
        externalId: `${date}-${body}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        body,
        startsAt: `${date}T${src.pdfTime ?? "00:00"}:00`,
        agendaUrl: e.link,
        meetingUrl: e.link,
        items: [],
        agendaPdfOnly: true,
      });
    }
    // Surfaces in the run log, so an empty result can be told apart from a feed we can't read.
    const sample = entries.slice(0, 3).map((e) => e.title.slice(0, 60)).join(" | ");
    (out as CollectedMeeting[] & { note?: string }).note =
      `feed has ${entries.length} entries, ${bodyMatched} for these boards, ${dated} with a date, latest ${latest || "none"}; first titles: ${sample}`;
    return out;
  },
};
