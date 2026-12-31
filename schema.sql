-- Down the Block database (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS meetings (
  id TEXT PRIMARY KEY,               -- source:externalId
  source TEXT NOT NULL,              -- e.g. legistar:contra-costa
  jurisdiction TEXT NOT NULL,        -- slug, e.g. contra-costa-county, san-ramon
  body TEXT NOT NULL,                -- e.g. Planning Commission
  starts_at TEXT NOT NULL,           -- ISO local time (America/Los_Angeles), e.g. 2027-01-13T18:30:00
  location TEXT,
  agenda_url TEXT,
  meeting_url TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,               -- source:externalItemId
  meeting_id TEXT NOT NULL REFERENCES meetings(id),
  slug TEXT NOT NULL UNIQUE,         -- URL slug for the public page
  agenda_number TEXT,
  file_number TEXT,                  -- e.g. CDLP24-02019
  raw_title TEXT NOT NULL,
  raw_text TEXT,                     -- agenda note / description as posted
  documents TEXT,                    -- JSON [{name,url}]
  status TEXT NOT NULL DEFAULT 'new', -- new | summarized | skipped | error
  is_land_use INTEGER,
  headline TEXT,
  summary TEXT,
  project_type TEXT,
  units INTEGER,
  significance INTEGER,              -- 1..5
  addresses TEXT,                    -- JSON [string]
  apns TEXT,                         -- JSON [string]
  lat REAL,
  lon REAL,
  geocode_match TEXT,
  model TEXT,
  error TEXT,
  review TEXT,                       -- admin accuracy check: ok | wrong_address | wrong_date | wrong_summary
  first_seen TEXT NOT NULL,
  summarized_at TEXT,
  alerted_at TEXT
);
CREATE INDEX IF NOT EXISTS items_meeting ON items(meeting_id);
CREATE INDEX IF NOT EXISTS items_status ON items(status);
CREATE INDEX IF NOT EXISTS items_latlon ON items(lat, lon);

CREATE TABLE IF NOT EXISTS subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  address TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  radius_miles REAL NOT NULL DEFAULT 0.5,
  weekly INTEGER NOT NULL DEFAULT 1,
  token TEXT NOT NULL UNIQUE,
  confirmed_at TEXT,
  unsubscribed_at TEXT,
  created_at TEXT NOT NULL,
  referrer TEXT
);
CREATE INDEX IF NOT EXISTS subscribers_email ON subscribers(email);

CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  role TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alerts_sent (
  subscriber_id INTEGER NOT NULL,
  item_id TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  PRIMARY KEY (subscriber_id, item_id)
);

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  log TEXT
);

CREATE TABLE IF NOT EXISTS ceqa_seen (
  url TEXT PRIMARY KEY,
  seen_at TEXT NOT NULL,
  contra_costa INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS early_signups (
  email TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  received_at TEXT NOT NULL,
  from_addr TEXT NOT NULL,
  subject TEXT,
  jurisdiction TEXT,
  status TEXT NOT NULL,      -- ignored | not_planning | read | error
  note TEXT
);

CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sent_at TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  subject TEXT,
  ok INTEGER NOT NULL,
  reason TEXT
);

-- Old item URLs that moved to readable ones; old links redirect here.
CREATE TABLE IF NOT EXISTS slug_redirects (
  old_slug TEXT PRIMARY KEY,
  new_slug TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Where a project stands, from a city's project list or a state exemption notice.
CREATE TABLE IF NOT EXISTS item_status (
  item_id TEXT PRIMARY KEY,
  status TEXT NOT NULL,              -- in_review | approved_no_hearing | approved | hearing_scheduled | denied_or_withdrawn | under_construction | exempt_notice
  note TEXT,
  updated_at TEXT NOT NULL
);

-- When each city project list was last read, so it's read at most once a day.
CREATE TABLE IF NOT EXISTS list_reads (
  list_id TEXT PRIMARY KEY,
  read_on TEXT,
  content_hash TEXT,
  baseline_done INTEGER NOT NULL DEFAULT 0,
  note TEXT
);

-- One-time data fixes that have already run.
CREATE TABLE IF NOT EXISTS once_done (
  key TEXT PRIMARY KEY,
  done_at TEXT NOT NULL
);
