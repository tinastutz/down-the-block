import schema from "../schema.sql";
import type { Env } from "./types";

let ready = false;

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
  ready = true;
}
