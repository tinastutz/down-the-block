import type { Env } from "./types";
import { escapeHtml } from "./util";

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string;
}

export function emailsEnabled(env: Env): boolean {
  return env.SEND_EMAILS === "true" && !!env.RESEND_API_KEY && !!env.MAILING_ADDRESS?.trim();
}

/** Sends through Resend. Does nothing unless SEND_EMAILS is "true" and a mailing address is set. */
export async function sendEmail(env: Env, msg: OutgoingEmail): Promise<{ sent: boolean; reason?: string }> {
  if (!emailsEnabled(env)) return { sent: false, reason: "emails are switched off" };
  const headers: Record<string, string> = {};
  if (msg.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${msg.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: env.FROM_EMAIL, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, headers }),
  });
  if (!res.ok) return { sent: false, reason: `resend ${res.status}: ${await res.text()}` };
  return { sent: true };
}

export function emailLayout(env: Env, bodyHtml: string, unsubscribeUrl?: string): string {
  return `<!doctype html><html><body style="margin:0;background:#f6f5f1;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f2328">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="font-weight:700;font-size:18px;margin-bottom:16px">${escapeHtml(env.SITE_NAME)}</div>
<div style="background:#fff;border-radius:10px;padding:20px;line-height:1.5">${bodyHtml}</div>
<p style="font-size:12px;color:#6b7280;margin-top:16px">Summaries are written by AI from public agendas and can contain mistakes. Always check the official agenda.<br>
${escapeHtml(env.MAILING_ADDRESS)}${unsubscribeUrl ? `<br><a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280">Unsubscribe</a>` : ""}</p>
</div></body></html>`;
}
