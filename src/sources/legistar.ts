import type { CollectedMeeting, Collector, SourceConfig } from "../types";
import { fetchJson, pacificDate } from "../util";

// Legistar Web API (public, no key): https://webapi.legistar.com/Home/Examples
const API = "https://webapi.legistar.com/v1";

interface LegistarEvent {
  EventId: number;
  EventBodyName: string;
  EventDate: string; // "2027-01-13T00:00:00"
  EventTime: string | null; // "6:30 PM"
  EventLocation: string | null;
  EventAgendaFile: string | null;
  EventAgendaStatusName?: string | null;
  EventInSiteURL: string | null;
}

interface LegistarEventItem {
  EventItemId: number;
  EventItemAgendaNumber: string | null;
  EventItemTitle: string | null;
  EventItemMatterFile: string | null;
  EventItemMatterName: string | null;
  EventItemMatterType: string | null;
  EventItemAgendaNote: string | null;
  EventItemMatterAttachments?: { MatterAttachmentName: string; MatterAttachmentHyperlink: string }[];
}

/** "6:30 PM" -> "18:30:00" */
export function to24h(t: string | null | undefined): string {
  if (!t) return "00:00:00";
  const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*([AP])\.?M\.?$/i);
  if (!m) return "00:00:00";
  let h = Number(m[1]) % 12;
  if (m[3].toUpperCase() === "P") h += 12;
  return `${String(h).padStart(2, "0")}:${m[2]}:00`;
}

export function bodyMatches(body: string, wanted: string[]): boolean {
  const b = body.toLowerCase();
  return wanted.some((w) => b.includes(w.toLowerCase()));
}

export const legistar: Collector = {
  async collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]> {
    const client = src.client!;
    const filter = `EventDate ge datetime'${pacificDate(from)}' and EventDate lt datetime'${pacificDate(to)}'`;
    const events = await fetchJson<LegistarEvent[]>(
      `${API}/${client}/events?$filter=${encodeURIComponent(filter)}&$orderby=EventDate`,
    );
    const out: CollectedMeeting[] = [];
    for (const ev of events) {
      if (!bodyMatches(ev.EventBodyName, src.bodies)) continue;
      if (ev.EventAgendaStatusName && /cancel/i.test(ev.EventAgendaStatusName)) continue;
      const items = await fetchJson<LegistarEventItem[]>(
        `${API}/${client}/events/${ev.EventId}/eventitems?AgendaNote=1&MinutesNote=0&Attachments=1`,
      );
      out.push({
        externalId: String(ev.EventId),
        body: ev.EventBodyName,
        startsAt: `${ev.EventDate.slice(0, 10)}T${to24h(ev.EventTime)}`,
        location: ev.EventLocation ?? undefined,
        agendaUrl: ev.EventAgendaFile ?? undefined,
        meetingUrl: ev.EventInSiteURL ?? undefined,
        items: items
          .filter((it) => (it.EventItemTitle ?? "").trim().length > 0)
          .map((it) => ({
            externalId: String(it.EventItemId),
            agendaNumber: it.EventItemAgendaNumber ?? undefined,
            fileNumber: it.EventItemMatterFile ?? undefined,
            title: (it.EventItemTitle ?? "").trim(),
            text: [it.EventItemMatterName, it.EventItemAgendaNote].filter(Boolean).join("\n\n") || undefined,
            documents: (it.EventItemMatterAttachments ?? []).map((a) => ({
              name: a.MatterAttachmentName,
              url: a.MatterAttachmentHyperlink,
            })),
          })),
      });
    }
    return out;
  },
};
