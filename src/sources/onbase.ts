import type { CollectedMeeting, Collector, SourceConfig } from "../types";

/**
 * Hyland OnBase Agenda Online (Concord). The public meeting search page lists each meeting
 * with a direct agenda PDF link whose file name carries the date, for example
 * /Documents/DownloadFile/Regular_Meeting_1384_Agenda_12_16_2026_6_30_00_PM.pdf?documentType=1&meetingId=1384
 * dropid: 4 = recent and upcoming, 7 = this calendar year, 1 = last calendar year.
 */
export interface OnBaseRow { meetingId: string; date: string; time: string; url: string; }

export function parseOnBase(html: string, base: string): OnBaseRow[] {
  const out: OnBaseRow[] = [];
  const seen = new Set<string>();
  const re = /href="([^"]*\/Documents\/DownloadFile\/[^"]*?_Agenda_(\d{1,2})_(\d{1,2})_(\d{4})_(\d{1,2})_(\d{2})_\d{2}_(AM|PM)\.pdf\?documentType=1&(?:amp;)?meetingId=(\d+))"/gi;
  for (const m of html.matchAll(re)) {
    const id = m[8];
    if (seen.has(id)) continue;
    seen.add(id);
    let hour = Number(m[5]) % 12;
    if (m[7].toUpperCase() === "PM") hour += 12;
    const href = m[1].replace(/&amp;/g, "&");
    out.push({
      meetingId: id,
      date: `${m[4]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`,
      time: `${String(hour).padStart(2, "0")}:${m[6]}`,
      url: href.startsWith("http") ? href : `${base}${href}`,
    });
  }
  return out;
}

export const onbase: Collector = {
  async collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]> {
    const base = src.onbaseBase!;
    const fromDay = from.toISOString().slice(0, 10), toDay = to.toISOString().slice(0, 10);
    const now = new Date();
    const dropids = [4];
    if (from.getTime() < now.getTime() - 20 * 86400000) {
      dropids.push(7);
      if (from.getUTCFullYear() < now.getUTCFullYear()) dropids.push(1);
    }
    const out: CollectedMeeting[] = [];
    const seen = new Set<string>();
    for (const [typeId, body] of Object.entries(src.onbaseTypes ?? {})) {
      for (const dropid of dropids) {
        const res = await fetch(`${base}/OnBaseAgendaOnline/Meetings/Search?dropid=${dropid}&mtids=${typeId}`, {
          headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" },
        });
        if (!res.ok) throw new Error(`${res.status} for OnBase search ${typeId}`);
        for (const r of parseOnBase(await res.text(), base)) {
          if (seen.has(r.meetingId) || r.date < fromDay || r.date >= toDay) continue;
          seen.add(r.meetingId);
          out.push({
            externalId: r.meetingId,
            body,
            startsAt: `${r.date}T${r.time}:00`,
            agendaUrl: r.url,
            meetingUrl: `${base}/OnBaseAgendaOnline/Meetings/ViewMeeting?id=${r.meetingId}&doctype=1`,
            items: [],
            agendaPdfOnly: true,
          });
        }
      }
    }
    return out;
  },
};
