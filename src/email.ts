import type { Env } from "./types";
import { escapeHtml } from "./util";

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string;
}

/** Live mode needs a postal address in every email (US law). Test mode only mails your own test addresses, so it doesn't. */
export function emailsEnabled(env: Env): boolean {
  if (!env.RESEND_API_KEY) return false;
  if (env.SEND_EMAILS === "test") return true;
  return env.SEND_EMAILS === "true" && !!env.MAILING_ADDRESS?.trim();
}

export function testRecipients(env: Env): Set<string> {
  return new Set((env.TEST_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
}

/** Who may get email right now: everyone when live, only TEST_EMAILS in test mode, nobody otherwise. */
export function mayEmail(env: Env, to: string): boolean {
  if (!emailsEnabled(env)) return false;
  return env.SEND_EMAILS === "true" || testRecipients(env).has(to.trim().toLowerCase());
}

/** Sends through Resend. Does nothing unless emails are on (or in test mode for a test address) and a mailing address is set. */
export async function sendEmail(env: Env, msg: OutgoingEmail): Promise<{ sent: boolean; reason?: string }> {
  const r = await trySend(env, msg);
  if (!r.sent) console.log(`email to ${msg.to} not sent: ${r.reason}`);
  try {
    await env.DB.prepare("INSERT INTO email_log (sent_at, to_addr, subject, ok, reason) VALUES (?, ?, ?, ?, ?)")
      .bind(new Date().toISOString(), msg.to, msg.subject.slice(0, 200), r.sent ? 1 : 0, (r.reason ?? "").slice(0, 500)).run();
  } catch (e) {
    console.log(`email_log write failed: ${e}`);
  }
  return r;
}

async function trySend(env: Env, msg: OutgoingEmail): Promise<{ sent: boolean; reason?: string }> {
  if (!env.RESEND_API_KEY) return { sent: false, reason: "RESEND_API_KEY secret is missing" };
  if (!emailsEnabled(env)) return { sent: false, reason: `emails are switched off (SEND_EMAILS=${env.SEND_EMAILS ?? "unset"}${env.SEND_EMAILS === "true" ? ", MAILING_ADDRESS missing" : ""})` };
  if (!mayEmail(env, msg.to)) return { sent: false, reason: `test mode: ${msg.to} is not in TEST_EMAILS (${testRecipients(env).size} address(es) set)` };
  const headers: Record<string, string> = {};
  if (msg.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${msg.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.FROM_EMAIL, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, headers }),
    });
  } catch (e) {
    return { sent: false, reason: `resend request failed: ${e}` };
  }
  if (!res.ok) return { sent: false, reason: `resend ${res.status}: ${await res.text()}` };
  return { sent: true };
}

export function emailLayout(env: Env, bodyHtml: string, unsubscribeUrl?: string): string {
  return `<!doctype html><html><body style="margin:0;background:#faf7f0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c2321">
<div style="max-width:560px;margin:0 auto;padding:24px 16px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom:16px"><tr>
<td style="background:#1d5b47;border-radius:8px;width:30px;height:30px;text-align:center;color:#fff;font-weight:700;font-size:15px;font-family:Georgia,serif">D</td>
<td style="padding-left:10px;font-family:Georgia,'Palatino Linotype',serif;font-weight:700;font-size:19px;color:#1c2321">${escapeHtml(env.SITE_NAME)}</td></tr></table>
<div style="background:#fff;border:1px solid #e7e1d4;border-top:4px solid #1d5b47;border-radius:12px;padding:22px;line-height:1.6;font-size:16px">${bodyHtml}</div>
<p style="font-size:12px;color:#56605b;margin-top:16px;line-height:1.5">Summaries are written by AI from public agendas and can contain mistakes. Always check the official agenda.<br>
${escapeHtml(env.MAILING_ADDRESS ?? "")}${unsubscribeUrl ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:#56605b">Unsubscribe</a>` : ""}</p>
</div></body></html>`;
}
