import { getSetting } from './db.js';

// Email is sent through Resend (https://resend.com). The key and addresses come from the
// admin Settings page, or from RESEND_API_KEY / CONTACT_EMAIL / MAIL_FROM env vars.
export async function mailConfig() {
  const apiKey = process.env.RESEND_API_KEY || (await getSetting('resend_api_key')) || '';
  const to = process.env.CONTACT_EMAIL || (await getSetting('contact_email')) || '';
  const from = process.env.MAIL_FROM || (await getSetting('mail_from')) || 'CodeNoJutsu <onboarding@resend.dev>';
  return { apiKey, to, from, ready: Boolean(apiKey && to) };
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  const cfg = await mailConfig();
  if (!cfg.apiKey) return { sent: false, reason: 'Email is not set up' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: cfg.from, to: [to || cfg.to], subject, text, html, reply_to: replyTo }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { sent: false, reason: `Email service said ${res.status}: ${body.slice(0, 200)}` };
  }
  return { sent: true };
}

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
