import schema from "../schema.sql";
import type { Env } from "./types";

let ready = false;

const COLUMN_ADDS = [
  "ALTER TABLE items ADD COLUMN citywide INTEGER",
  "ALTER TABLE item_status ADD COLUMN event_date TEXT",
  "ALTER TABLE item_status ADD COLUMN list_date TEXT",
];

/** Creates any missing tables. Safe to run often: every statement is CREATE ... IF NOT EXISTS. */
export async function ensureSchema(env: Env): Promise<void> {
  if (ready) return;
  const statements = schema
    .split("\n")
    .filter((l) => !l.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
  // Columns added after the first release. Each fails harmlessly once the column exists.
  for (const sql of COLUMN_ADDS) {
    try { await env.DB.prepare(sql).run(); } catch { /* already there */ }
  }
  ready = true;
}
