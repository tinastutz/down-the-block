import type { Collector, SourceConfig } from "../types";
import { civicclerk } from "./civicclerk";
import { legistar } from "./legistar";
import { pdfPattern } from "./pdfPattern";
import { rss } from "./rss";

export const collectors: Record<SourceConfig["kind"], Collector> = {
  legistar,
  civicclerk,
  "pdf-pattern": pdfPattern,
  rss,
};

// Where each jurisdiction posts agendas (mapped Dec 30, 2026). Cities not listed
// here or disabled still need an adapter; see /admin/sources.
export const SOURCES: SourceConfig[] = [
  {
    id: "legistar:contra-costa",
    jurisdiction: "contra-costa-county",
    jurisdictionName: "Unincorporated Contra Costa County",
    kind: "legistar",
    client: "contra-costa",
    bodies: [
      "Planning Commission",
      "Zoning Administrator",
      "Municipal Advisory Council",
      "Town Advisory Council",
      "MAC",
      "Airport Land Use Commission",
      "Board of Supervisors",
    ],
    enabled: true,
  },
  {
    id: "civicclerk:sanramonca",
    jurisdiction: "san-ramon",
    jurisdictionName: "San Ramon",
    kind: "civicclerk",
    client: "sanramonca",
    bodies: ["Planning Commission", "Zoning Administrator", "Design Review", "City Council"],
    // San Ramon's clerk said on Dec 30, 2026 that the city does not permit API connections from outside systems.
    // Use only its public agenda-notice emails (agendas@). Do not re-enable.
    enabled: false,
  },
  {
    id: "civicclerk:elcerritoca",
    jurisdiction: "el-cerrito",
    jurisdictionName: "El Cerrito",
    kind: "civicclerk",
    client: "elcerritoca",
    bodies: ["Planning Commission", "Design Review", "City Council"],
    enabled: true,
  },
  {
    id: "legistar:oakley",
    jurisdiction: "oakley",
    jurisdictionName: "Oakley",
    kind: "legistar",
    client: "oakley",
    bodies: ["Planning Commission", "City Council"],
    enabled: true,
    note: "Legistar client name not verified yet",
  },
  {
    id: "pdf:antioch",
    jurisdiction: "antioch",
    jurisdictionName: "Antioch",
    kind: "pdf-pattern",
    bodies: ["Planning Commission"],
    pdfUrlTemplate: "https://www.antiochca.gov/fc/government/agendas/PC/{MM}{DD}{YY}.pdf",
    pdfBody: "Planning Commission",
    pdfWeekdays: [3],
    pdfTime: "18:30",
    enabled: true,
  },
  {
    id: "pdf:pittsburg",
    jurisdiction: "pittsburg",
    jurisdictionName: "Pittsburg",
    kind: "pdf-pattern",
    bodies: ["Planning Commission"],
    pdfUrlTemplate: "https://apps.pittsburgca.gov/citywebsite/agenda/pc{M}{DD}{YY}.pdf",
    pdfBody: "Planning Commission",
    pdfWeekdays: [2],
    pdfTime: "19:00",
    enabled: true,
  },
  {
    id: "rss:concord",
    jurisdiction: "concord",
    jurisdictionName: "Concord",
    kind: "rss",
    feedUrl: "https://www.cityofconcord.org/RSSFeed.aspx?ModID=65&CID=All-0",
    bodies: ["Planning Commission", "Design Review", "Zoning Administrator"],
    pdfTime: "18:30",
    enabled: true,
    note: "CivicPlus Agenda Center feed (module 65); verify on first run",
  },
  {
    id: "rss:danville",
    jurisdiction: "danville",
    jurisdictionName: "Danville",
    kind: "rss",
    feedUrl: "https://www.danville.ca.gov/RSSFeed.aspx?ModID=65&CID=All-0",
    bodies: ["Planning Commission", "Design Review"],
    pdfTime: "17:30",
    enabled: true,
    note: "CivicPlus Agenda Center feed (module 65); verify on first run",
  },
  {
    id: "rss:richmond",
    jurisdiction: "richmond",
    jurisdictionName: "Richmond",
    kind: "rss",
    feedUrl: "https://richmond.granicus.com/ViewPublisherRSS.php?view_id=3&mode=agendas",
    bodies: ["Planning Commission", "Design Review"],
    pdfTime: "18:30",
    enabled: true,
    note: "Granicus feed (view 3); verify on first run",
  },
];

export const JURISDICTION_NAMES: Record<string, string> = {
  "contra-costa-county": "Unincorporated Contra Costa County",
  antioch: "Antioch", brentwood: "Brentwood", clayton: "Clayton", concord: "Concord",
  danville: "Danville", "el-cerrito": "El Cerrito", hercules: "Hercules", lafayette: "Lafayette",
  martinez: "Martinez", moraga: "Moraga", oakley: "Oakley", orinda: "Orinda", pinole: "Pinole",
  pittsburg: "Pittsburg", "pleasant-hill": "Pleasant Hill", richmond: "Richmond",
  "san-pablo": "San Pablo", "san-ramon": "San Ramon", "walnut-creek": "Walnut Creek",
};
