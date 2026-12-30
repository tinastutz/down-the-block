import type { CollectedMeeting, Collector, SourceConfig } from "../types";
import { fetchJson } from "../util";
import { bodyMatches } from "./legistar";

// CivicClerk public portal API, as used by {tenant}.portal.civicclerk.com.
// Endpoint shapes follow the public portal; verify field names on first deploy (see /admin/sources).
interface CCEvent {
  id: number;
  eventName: string;
  categoryName?: string;
  startDateTime: string; // "2027-01-13T18:30:00" (local) or with Z
  eventLocation?: { address1?: string; city?: string } | null;
  agendaId?: number | null;
  publishedFiles?: { fileId: number; type: string; name: string }[];
}

interface CCItem {
  id: number;
  agendaObjectItemName?: string;
  agendaObjectItemOutlineNumber?: string;
  agendaObjectItemDescription?: string;
  attachmentsList?: { id: number; fileName: string; pdfVersionFullPath?: string }[];
  childItems?: CCItem[];
}

function stripHtml(s?: string): string | undefined {
  if (!s) return undefined;
  const t = s.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  return t || undefined;
}

function flatten(items: CCItem[]): CCItem[] {
  return items.flatMap((i) => [i, ...flatten(i.childItems ?? [])]);
}

export const civicclerk: Collector = {
  async collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]> {
    const base = `https://${src.client}.api.civicclerk.com/v1`;
    const filter = `startDateTime ge ${from.toISOString()} and startDateTime lt ${to.toISOString()}`;
    const res = await fetchJson<{ value: CCEvent[] }>(
      `${base}/Events?$filter=${encodeURIComponent(filter)}&$orderby=startDateTime`,
    );
    const out: CollectedMeeting[] = [];
    for (const ev of res.value ?? []) {
      const label = `${ev.categoryName ?? ""} ${ev.eventName}`;
      if (!bodyMatches(label, src.bodies)) continue;
      const portal = `https://${src.client}.portal.civicclerk.com/event/${ev.id}/files`;
      const agendaFile = ev.publishedFiles?.find((f) => /agenda/i.test(f.type));
      const agendaUrl = agendaFile
        ? `${base}/Meetings/GetMeetingFileStream(fileId=${agendaFile.fileId},plainText=false)`
        : undefined;
      let items: CCItem[] = [];
      if (ev.agendaId) {
        try {
          const m = await fetchJson<{ items?: CCItem[] }>(`${base}/Meetings/${ev.agendaId}`);
          items = flatten(m.items ?? []);
        } catch {
          items = [];
        }
      }
      const collected = items
        .filter((i) => (i.agendaObjectItemName ?? "").trim())
        .map((i) => ({
          externalId: String(i.id),
          agendaNumber: i.agendaObjectItemOutlineNumber,
          title: i.agendaObjectItemName!.trim(),
          text: stripHtml(i.agendaObjectItemDescription),
          documents: (i.attachmentsList ?? [])
            .filter((a) => a.pdfVersionFullPath)
            .map((a) => ({ name: a.fileName, url: a.pdfVersionFullPath! })),
        }));
      out.push({
        externalId: String(ev.id),
        body: ev.categoryName || ev.eventName,
        startsAt: ev.startDateTime.replace(/Z$/, "").slice(0, 19),
        location: [ev.eventLocation?.address1, ev.eventLocation?.city].filter(Boolean).join(", ") || undefined,
        agendaUrl,
        meetingUrl: portal,
        items: collected,
        agendaPdfOnly: collected.length === 0 && !!agendaUrl,
      });
    }
    return out;
  },
};
