import type { CollectedMeeting, Collector, SourceConfig } from "../types";

/**
 * Cities that post one PDF per meeting at a predictable address
 * (for example Antioch: /fc/government/agendas/PC/MMDDYY.pdf).
 * We try each meeting weekday in the window and keep the PDFs that exist.
 * The model reads the PDF and splits it into items later.
 */
export function urlFor(template: string, y: number, m: number, d: number): string {
  const p2 = (n: number) => String(n).padStart(2, "0");
  return template
    .replace("{YYYY}", String(y))
    .replace("{YY}", p2(y % 100))
    .replace("{MM}", p2(m))
    .replace("{DD}", p2(d))
    .replace("{M}", String(m))
    .replace("{D}", String(d));
}

export const pdfPattern: Collector = {
  async collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]> {
    const out: CollectedMeeting[] = [];
    const weekdays = new Set(src.pdfWeekdays ?? [1, 2, 3, 4]);
    for (let t = from.getTime(); t < to.getTime(); t += 86400000) {
      const d = new Date(t);
      const local = new Date(d.toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
      if (!weekdays.has(local.getDay())) continue;
      const y = local.getFullYear(), m = local.getMonth() + 1, day = local.getDate();
      const url = urlFor(src.pdfUrlTemplate!, y, m, day);
      // GET rather than HEAD: some city servers refuse HEAD. The body is dropped unread.
      const res = await fetch(url, { headers: { "user-agent": "DownTheBlock/0.1 (+https://downtheblockalerts.com/about)" } });
      const isPdf = res.ok && (res.headers.get("content-type") ?? "").includes("pdf");
      await res.body?.cancel();
      if (!isPdf) continue;
      const date = `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      out.push({
        externalId: date,
        body: src.pdfBody ?? "Planning Commission",
        startsAt: `${date}T${src.pdfTime ?? "19:00"}:00`,
        agendaUrl: url,
        items: [],
        agendaPdfOnly: true,
      });
    }
    return out;
  },
};
