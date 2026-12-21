import nodemailer from 'nodemailer';
import { getSetting } from './db.js';

// Email goes out through Gmail using an App Password (https://myaccount.google.com/apppasswords).
// The address and app password come from the admin Settings page, or from the
// GMAIL_USER / GMAIL_APP_PASSWORD / CONTACT_EMAIL environment variables.
export async function mailConfig() {
  const user = process.env.GMAIL_USER || (await getSetting('gmail_user')) || '';
  const pass = (process.env.GMAIL_APP_PASSWORD || (await getSetting('gmail_app_password')) || '').replace(/\s+/g, '');
  const to = process.env.CONTACT_EMAIL || (await getSetting('contact_email')) || user;
  return { user, pass, to, ready: Boolean(user && pass && to), canSend: Boolean(user && pass) };
}

let cached;
function transport(user, pass) {
  const key = `${user}:${pass}`;
  if (!cached || cached.key !== key) {
    cached = { key, t: nodemailer.createTransport({ service: 'gmail', auth: { user, pass } }) };
  }
  return cached.t;
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  const cfg = await mailConfig();
  if (!cfg.canSend) return { sent: false, reason: 'Email is not set up yet.' };
  try {
    await transport(cfg.user, cfg.pass).sendMail({
      from: `CodeNoJutsu <${cfg.user}>`,
      to: to || cfg.to,
      subject,
      text,
      html,
      replyTo,
    });
    return { sent: true };
  } catch (err) {
    const msg = /Invalid login|BadCredentials|535/.test(String(err.message))
      ? 'Gmail rejected the login. Check the Gmail address and the 16-letter app password.'
      : `Gmail could not send: ${String(err.message).slice(0, 160)}`;
    return { sent: false, reason: msg };
  }
}

export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
