export interface Env {
  DB: D1Database;
  SITE_NAME: string;
  SITE_URL: string;
  FROM_EMAIL: string;
  SUMMARY_MODEL: string;
  SITE_LIVE: string;
  SEND_EMAILS: string;
  MAILING_ADDRESS?: string;
  TEST_EMAILS?: string;
  /** Verified Email Routing destination that gets a copy of every agenda notice */
  FORWARD_EMAIL?: string;
  ANTHROPIC_API_KEY?: string;
  RESEND_API_KEY?: string;
  ADMIN_KEY?: string;
  PREVIEW_KEY?: string;
}

export interface SourceDoc {
  name: string;
  url: string;
}

/** One agenda item as collected from a source, before any AI work. */
export interface CollectedItem {
  externalId: string;
  agendaNumber?: string;
  fileNumber?: string;
  title: string;
  text?: string;
  documents: SourceDoc[];
}

export interface CollectedMeeting {
  externalId: string;
  body: string;
  startsAt: string; // local Pacific time, ISO without offset
  location?: string;
  agendaUrl?: string;
  meetingUrl?: string;
  items: CollectedItem[];
  /** For sources that only publish a PDF agenda: items are read from it by the model. */
  agendaPdfOnly?: boolean;
}

export interface SourceConfig {
  id: string; // e.g. legistar:contra-costa
  jurisdiction: string; // slug
  jurisdictionName: string;
  kind: "legistar" | "civicclerk" | "pdf-pattern" | "rss" | "onbase";
  /** rss only: feed URL */
  feedUrl?: string;
  /** onbase only: site root (https://host) and meeting type id -> body name. */
  onbaseBase?: string;
  onbaseTypes?: Record<string, string>;
  /** Legistar / CivicClerk client name */
  client?: string;
  /** Body names (or CivicClerk category names) to keep. Matching is case-insensitive substring. */
  bodies: string[];
  /** pdf-pattern only: URL template with {MM} {DD} {YY} {YYYY} {M} {D}, and weekdays meetings fall on (0=Sun). */
  pdfUrlTemplate?: string;
  pdfBody?: string;
  pdfWeekdays?: number[];
  pdfTime?: string; // HH:MM local
  enabled: boolean;
  note?: string;
}

export interface Collector {
  collect(src: SourceConfig, from: Date, to: Date): Promise<CollectedMeeting[]>;
}
