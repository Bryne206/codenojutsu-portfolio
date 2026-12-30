// Single API entry point. vercel.json rewrites /api/* here; dev-server.mjs does the same locally.
import { query, one, getSetting, setSetting, deleteSetting } from '../lib/db.js';
import {
  currentUser, startSession, endSession, checkLogin, createLinkToken, findLinkToken, setPassword,
  passwordProblem, hashPassword, newRecoveryCode, sha256, normalizeCode, randomToken, revokeSessions,
} from '../lib/auth.js';
import { sendMail, mailConfig, escapeHtml } from '../lib/mail.js';

export const config = { api: { bodyParser: { sizeLimit: '6mb' } } };

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // Public site data is cached briefly at Vercel's edge so pages load fast; everything else is never cached.
  const publicData = res.getHeader && res.getHeader('X-Cache-Public') && status === 200;
  res.setHeader('Cache-Control', publicData ? 'public, max-age=0, s-maxage=10, stale-while-revalidate=86400' : 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') { try { return JSON.parse(req.body || '{}'); } catch { return {}; } }
    if (Buffer.isBuffer(req.body)) { try { return JSON.parse(req.body.toString() || '{}'); } catch { return {}; } }
    return req.body || {};
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 6 * 1024 * 1024) fail(413, 'That upload is too large.');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return {}; }
}

// The real client IP. On Vercel x-real-ip is set by the platform and cannot be spoofed by the
// caller; x-forwarded-for can be prepended by the caller, so trust the LAST hop (added by Vercel),
// never the first. This keeps rate limits and the activity log honest.
const ip = (req) => {
  const real = String(req.headers['x-real-ip'] || '').trim();
  if (real) return real;
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  return fwd.length ? fwd[fwd.length - 1] : (req.socket?.remoteAddress || '').trim();
};
const str = (v, max = 2000) => String(v ?? '').trim().slice(0, max);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const isUrl = (u) => !u || /^https?:\/\/[^\s]+$/i.test(u);

function siteOrigin(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

async function log(user, req, action, detail = '') {
  await query(
    'INSERT INTO activity (user_id, user_name, action, detail, ip) VALUES ($1, $2, $3, $4, $5)',
    [user?.id || null, user ? `${user.name} (${user.email})` : 'Visitor', action, str(detail, 500), ip(req)],
  );
}

// Blocks a network after too many failed sign-in, recovery or password attempts (any account).
const FAILED_ACTIONS = ['Failed sign-in', 'Failed recovery attempt', 'Failed setup attempt', 'Wrong current password'];
async function guardAttempts(req) {
  const r = await one(
    "SELECT count(*)::int AS n FROM activity WHERE ip = $1 AND action = ANY($2) AND created_at > now() - interval '15 minutes'",
    [ip(req), FAILED_ACTIONS],
  );
  if (r.n >= 10) fail(429, 'Too many tries from this network. Please wait 15 minutes and try again.');
}

async function requireUser(req, roles = ['admin']) {
  const user = await currentUser(req, req.cnjRes);
  if (!user) fail(401, 'Please sign in.');
  if (!roles.includes(user.role)) fail(403, 'Only the site owner can do that.');
  if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'cnj') fail(403, 'Bad request origin.');
  return user;
}

// ---------- images ----------
const MIME_OK = new Set(['image/jpeg', 'image/png', 'image/webp']);
async function saveImage(dataUrl) {
  const m = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl || '');
  if (!m || !MIME_OK.has(m[1].toLowerCase())) fail(400, 'Images must be JPG, PNG or WebP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4 * 1024 * 1024) fail(413, 'Image is larger than 4 MB.');
  // Check the file really is the image type it claims to be.
  const head = buf.subarray(0, 12);
  const real = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff ? 'image/jpeg'
    : head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'image/png'
      : head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null;
  if (real !== m[1].toLowerCase()) fail(400, 'That file is not a real JPG, PNG or WebP image.');
  const row = await one('INSERT INTO images (mime, data) VALUES ($1, $2) RETURNING id', [m[1].toLowerCase(), buf]);
  return row.id;
}
async function dropImage(id) {
  if (id) await query('DELETE FROM images WHERE id = $1', [id]);
}
const imgUrl = (id, path) => (id ? `/api/image/${id}` : path || '');

const projectOut = (p) => ({
  id: p.id, title: p.title, category: p.category, summary: p.summary, url: p.url, tags: p.tags,
  specs: p.specs, featured: p.featured, sort: p.sort, image: imgUrl(p.image_id, p.image_path),
});
const teamOut = (t) => ({ id: t.id, name: t.name, role: t.role, bio: t.bio, link: t.link, sort: t.sort, image: imgUrl(t.image_id) });

function cleanProject(b) {
  const title = str(b.title, 120);
  if (!title) fail(400, 'Project title is required.');
  const url = str(b.url, 500);
  if (!isUrl(url)) fail(400, 'Project link must start with http:// or https://');
  const tags = (Array.isArray(b.tags) ? b.tags : String(b.tags || '').split(','))
    .map((t) => str(t, 40)).filter(Boolean).slice(0, 8);
  const specs = (Array.isArray(b.specs) ? b.specs : [])
    .map((s) => ({ label: str(s.label, 40), value: str(s.value, 120) })).filter((s) => s.label && s.value).slice(0, 6);
  return {
    title, url, tags, specs, category: str(b.category, 60), summary: str(b.summary, 1200),
    featured: Boolean(b.featured), sort: Number.parseInt(b.sort, 10) || 0,
  };
}

function cleanTeam(b) {
  const name = str(b.name, 100);
  if (!name) fail(400, 'Name is required.');
  const link = str(b.link, 500);
  if (!isUrl(link)) fail(400, 'Link must start with http:// or https://');
  return { name, link, role: str(b.role, 100), bio: str(b.bio, 600), sort: Number.parseInt(b.sort, 10) || 0 };
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, fn) => {
  const keys = [];
  const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}$`);
  routes.push({ method, re, keys, fn });
};

// Public site data
route('GET', 'public/site', async (req, res) => {
  res.setHeader('X-Cache-Public', '1');
  const [projects, team, profile, gallery] = await Promise.all([
    query('SELECT * FROM projects ORDER BY featured DESC, sort, id'),
    query('SELECT * FROM team_members ORDER BY sort, id'),
    getSetting('profile_image_id'),
    query(`SELECT g.id, g.image_id, g.caption, g.person FROM gallery_photos g
           LEFT JOIN team_members t ON t.id = g.member_id WHERE g.status = 'approved' ORDER BY g.created_at DESC LIMIT 60`),
  ]);
  return {
    projects: projects.map(projectOut),
    team: team.map(teamOut),
    gallery: gallery.map((g) => ({ id: g.id, image: `/api/image/${g.image_id}`, caption: g.caption, person: g.person })),
    profile: { image: profile ? `/api/image/${profile}` : '' },
  };
});

route('GET', 'image/:id', async (req, res, { id }) => {
  const img = await one('SELECT mime, data FROM images WHERE id = $1', [Number.parseInt(id, 10) || 0]);
  if (!img) fail(404, 'Not found');
  res.statusCode = 200;
  res.setHeader('Content-Type', img.mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  res.end(img.data);
  return undefined;
});

route('POST', 'contact', async (req) => {
  const b = await readBody(req);
  if (b.website) return { ok: true }; // honeypot: bots fill hidden fields
  const name = str(b.name, 100);
  const email = str(b.email, 200);
  const subject = str(b.subject, 150);
  const message = str(b.message, 5000);
  if (!name || !message) fail(400, 'Please fill in your name and message.');
  if (!isEmail(email)) fail(400, 'Please enter a valid email address.');
  const recent = await one(
    "SELECT count(*)::int AS n FROM activity WHERE action = 'Contact form sent' AND ip = $1 AND created_at > now() - interval '1 hour'",
    [ip(req)],
  );
  if (recent.n >= 5) fail(429, 'You have sent a few messages already. Please try again later.');
  const row = await one(
    'INSERT INTO messages (name, email, subject, body) VALUES ($1, $2, $3, $4) RETURNING id',
    [name, email, subject, message],
  );
  await log(null, req, 'Contact form sent', `${name} <${email}>`);
  const cfg = await mailConfig();
  if (cfg.ready) {
    const r = await sendMail({
      to: cfg.to,
      replyTo: email,
      subject: `New message from ${name}${subject ? `: ${subject}` : ''}`,
      text: `${message}\n\nFrom: ${name} <${email}>`,
      html: `<p style="font:15px/1.6 sans-serif;white-space:pre-wrap">${escapeHtml(message)}</p>
             <p style="font:13px sans-serif;color:#666">From ${escapeHtml(name)} &lt;${escapeHtml(email)}&gt;</p>`,
    });
    if (r.sent) await query('UPDATE messages SET emailed = true WHERE id = $1', [row.id]);
  }
  return { ok: true };
});

// Auth
route('GET', 'auth/status', async (req) => {
  const admins = await one("SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND status = 'active'");
  const user = await currentUser(req);
  return { setupRequired: admins.n === 0, user: user && { id: user.id, name: user.name, email: user.email, role: user.role } };
});

route('POST', 'auth/setup', async (req, res) => {
  const b = await readBody(req);
  const admins = await one("SELECT count(*)::int AS n FROM users WHERE role = 'admin'");
  if (admins.n > 0) fail(400, 'The owner account already exists. Please sign in.');
  const expected = process.env.SETUP_CODE ? sha256(normalizeCode(process.env.SETUP_CODE)) : await getSetting('setup_code_hash');
  await guardAttempts(req);
  if (!expected || sha256(normalizeCode(b.code)) !== expected) {
    await log(null, req, 'Failed setup attempt');
    fail(403, 'That setup code is not right.');
  }
  const name = str(b.name, 100);
  const email = str(b.email, 200).toLowerCase();
  if (!name) fail(400, 'Please enter your name.');
  if (!isEmail(email)) fail(400, 'Please enter a valid email address.');
  const problem = passwordProblem(b.password);
  if (problem) fail(400, problem);
  const hash = await hashPassword(b.password);
  const user = await one(
    `INSERT INTO users (email, name, role, status, password_hash) VALUES ($1, $2, 'admin', 'active', $3)
     RETURNING id, email, name, role, status, token_version`,
    [email, name, hash],
  );
  await deleteSetting('setup_code_hash');
  const recoveryCode = await newRecoveryCode();
  await startSession(req, res, user);
  await log(user, req, 'Created owner account');
  return { ok: true, recoveryCode };
});

route('POST', 'auth/login', async (req, res) => {
  const b = await readBody(req);
  await guardAttempts(req);
  const result = await checkLogin(b.email, b.password);
  if (result.error) {
    await log(null, req, 'Failed sign-in', str(b.email, 200));
    fail(401, result.error);
  }
  await startSession(req, res, result.user);
  await log(result.user, req, 'Signed in');
  return { ok: true };
});

route('POST', 'auth/logout-all', async (req, res) => {
  const user = await requireUser(req, ['admin', 'staff']);
  await revokeSessions(user.id);
  endSession(req, res);
  await log(user, req, 'Signed out on all devices');
  return { ok: true };
});

route('POST', 'auth/logout', async (req, res) => {
  const user = await currentUser(req);
  endSession(req, res);
  if (user) await log(user, req, 'Signed out');
  return { ok: true };
});

route('POST', 'auth/forgot', async (req) => {
  const b = await readBody(req);
  const email = str(b.email, 200);
  const user = await one("SELECT * FROM users WHERE lower(email) = lower($1) AND status = 'active'", [email]);
  const cfg = await mailConfig();
  if (user && cfg.canSend) {
    const token = await createLinkToken(user.id, 'reset', 1);
    const link = `${siteOrigin(req)}/admin/account.html?token=${token}`;
    await sendMail({
      to: user.email,
      subject: 'Reset your CodeNoJutsu password',
      text: `Open this link within 1 hour to choose a new password:\n${link}\n\nIf you did not ask for this, ignore this email.`,
      html: `<p style="font:15px/1.6 sans-serif">Open this link within 1 hour to choose a new password:</p>
             <p><a href="${link}">${link}</a></p><p style="font:13px sans-serif;color:#666">If you did not ask for this, ignore this email.</p>`,
    });
    await log(user, req, 'Requested password reset email');
  }
  return { ok: true, emailReady: cfg.canSend };
});

route('POST', 'auth/recover', async (req, res) => {
  const b = await readBody(req);
  await guardAttempts(req);
  const expected = await getSetting('recovery_code_hash');
  const user = await one("SELECT * FROM users WHERE lower(email) = lower($1) AND role = 'admin'", [str(b.email, 200)]);
  if (!expected || !user || sha256(normalizeCode(b.code)) !== expected) {
    await log(null, req, 'Failed recovery attempt', str(b.email, 200));
    fail(403, 'That email and recovery code do not match.');
  }
  const problem = passwordProblem(b.password);
  if (problem) fail(400, problem);
  const updated = await setPassword(user.id, b.password);
  const recoveryCode = await newRecoveryCode();
  await startSession(req, res, updated);
  await log(updated, req, 'Reset own password with recovery code');
  return { ok: true, recoveryCode };
});

route('GET', 'auth/token', async (req) => {
  const t = await findLinkToken(new URL(req.url, 'http://x').searchParams.get('token'));
  if (!t) fail(404, 'This link has expired or was already used. Ask the site owner for a new one.');
  return { kind: t.kind, email: t.email, name: t.name };
});

route('POST', 'auth/accept', async (req, res) => {
  const b = await readBody(req);
  const t = await findLinkToken(b.token);
  if (!t) fail(404, 'This link has expired or was already used. Ask the site owner for a new one.');
  const problem = passwordProblem(b.password);
  if (problem) fail(400, problem);
  await query('UPDATE tokens SET used_at = now() WHERE id = $1', [t.id]);
  if (t.kind === 'invite' && str(b.name, 100)) await query('UPDATE users SET name = $2 WHERE id = $1', [t.user_id, str(b.name, 100)]);
  const user = await setPassword(t.user_id, b.password);
  await startSession(req, res, user);
  await log(user, req, t.kind === 'invite' ? 'Accepted invite' : 'Reset password from link');
  return { ok: true };
});

route('POST', 'auth/password', async (req, res) => {
  const user = await requireUser(req, ['admin', 'staff']);
  const b = await readBody(req);
  await guardAttempts(req);
  const full = await one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  const bcrypt = (await import('bcryptjs')).default;
  if (!(await bcrypt.compare(String(b.current || ''), full.password_hash))) {
    await log(user, req, 'Wrong current password');
    fail(400, 'Your current password is not right.');
  }
  const problem = passwordProblem(b.password);
  if (problem) fail(400, problem);
  const updated = await setPassword(user.id, b.password);
  await startSession(req, res, updated);
  await log(user, req, 'Changed own password');
  return { ok: true };
});

// Projects (owner only)
route('GET', 'admin/projects', async (req) => {
  await requireUser(req, ['admin']);
  return (await query('SELECT * FROM projects ORDER BY featured DESC, sort, id')).map(projectOut);
});
route('POST', 'admin/projects', async (req) => {
  const user = await requireUser(req, ['admin']);
  const b = await readBody(req);
  const p = cleanProject(b);
  const imageId = b.image ? await saveImage(b.image) : null;
  if (p.featured) await query('UPDATE projects SET featured = false');
  const row = await one(
    `INSERT INTO projects (title, category, summary, url, tags, specs, featured, sort, image_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [p.title, p.category, p.summary, p.url, p.tags, JSON.stringify(p.specs), p.featured, p.sort, imageId],
  );
  await log(user, req, 'Added project', p.title);
  return projectOut(row);
});
route('PUT', 'admin/projects/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  const b = await readBody(req);
  const old = await one('SELECT * FROM projects WHERE id = $1', [id]);
  if (!old) fail(404, 'Project not found.');
  const p = cleanProject(b);
  let imageId = old.image_id;
  let imagePath = old.image_path;
  if (b.image) { imageId = await saveImage(b.image); imagePath = ''; }
  if (p.featured) await query('UPDATE projects SET featured = false WHERE id <> $1', [id]);
  const row = await one(
    `UPDATE projects SET title=$2, category=$3, summary=$4, url=$5, tags=$6, specs=$7, featured=$8, sort=$9,
       image_id=$10, image_path=$11, updated_at=now() WHERE id=$1 RETURNING *`,
    [id, p.title, p.category, p.summary, p.url, p.tags, JSON.stringify(p.specs), p.featured, p.sort, imageId, imagePath],
  );
  if (b.image && old.image_id) await dropImage(old.image_id);
  await log(user, req, 'Edited project', p.title);
  return projectOut(row);
});
route('DELETE', 'admin/projects/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  const old = await one('DELETE FROM projects WHERE id = $1 RETURNING *', [id]);
  if (!old) fail(404, 'Project not found.');
  await dropImage(old.image_id);
  await log(user, req, 'Deleted project', old.title);
  return { ok: true };
});

// Team (owner and invited staff)
route('GET', 'admin/team', async (req) => {
  await requireUser(req);
  const rows = await query(`SELECT t.*, u.id AS login_id, u.email AS login_email, u.status AS login_status, u.last_login
    FROM team_members t LEFT JOIN users u ON u.member_id = t.id AND u.role = 'staff' ORDER BY t.sort, t.id`);
  return rows.map((t) => ({
    ...teamOut(t),
    login: t.login_id ? { id: t.login_id, email: t.login_email, status: t.login_status, last_login: t.last_login } : null,
  }));
});
route('POST', 'admin/team', async (req) => {
  const user = await requireUser(req);
  const b = await readBody(req);
  const t = cleanTeam(b);
  const imageId = b.image ? await saveImage(b.image) : null;
  const row = await one(
    'INSERT INTO team_members (name, role, bio, link, sort, image_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
    [t.name, t.role, t.bio, t.link, t.sort, imageId],
  );
  await log(user, req, 'Added team member', t.name);
  return teamOut(row);
});
route('PUT', 'admin/team/:id', async (req, res, { id }) => {
  const user = await requireUser(req);
  const b = await readBody(req);
  const old = await one('SELECT * FROM team_members WHERE id = $1', [id]);
  if (!old) fail(404, 'Team member not found.');
  const t = cleanTeam(b);
  const imageId = b.image ? await saveImage(b.image) : old.image_id;
  const row = await one(
    'UPDATE team_members SET name=$2, role=$3, bio=$4, link=$5, sort=$6, image_id=$7 WHERE id=$1 RETURNING *',
    [id, t.name, t.role, t.bio, t.link, t.sort, imageId],
  );
  if (b.image && old.image_id) await dropImage(old.image_id);
  await log(user, req, 'Edited team member', t.name);
  return teamOut(row);
});
route('DELETE', 'admin/team/:id', async (req, res, { id }) => {
  const user = await requireUser(req);
  const photos = await query('SELECT image_id FROM gallery_photos WHERE member_id = $1', [id]);
  await query("DELETE FROM users WHERE member_id = $1 AND role = 'staff'", [id]);
  const old = await one('DELETE FROM team_members WHERE id = $1 RETURNING *', [id]);
  if (!old) fail(404, 'Team member not found.');
  await dropImage(old.image_id);
  for (const p of photos) await dropImage(p.image_id);
  await log(user, req, 'Removed team member', old.name);
  return { ok: true };
});

// Team logins: owner gives a team member a limited login (own photo, own password, gallery only)
route('POST', 'admin/team/:id/login', async (req, res, { id }) => {
  const user = await requireUser(req);
  const b = await readBody(req);
  const email = str(b.email, 200).toLowerCase();
  if (!isEmail(email)) fail(400, 'Please enter a valid email address.');
  const member = await one('SELECT id, name FROM team_members WHERE id = $1', [id]);
  if (!member) fail(404, 'Team member not found.');
  if (await one('SELECT 1 FROM users WHERE member_id = $1', [id])) fail(400, `${member.name} already has a login.`);
  if (await one('SELECT 1 FROM users WHERE lower(email) = $1', [email])) fail(400, 'That email is already used by another login.');
  const row = await one(
    "INSERT INTO users (email, name, role, status, member_id) VALUES ($1, $2, 'staff', 'invited', $3) RETURNING id",
    [email, member.name, member.id],
  );
  const token = await createLinkToken(row.id, 'invite', 72);
  const link = `${siteOrigin(req)}/admin/account.html?token=${token}`;
  const mail = await sendMail({
    to: email,
    subject: `${user.name} added you to the CodeNoJutsu team`,
    text: `Open this link within 3 days to set your password:\n${link}`,
    html: `<p style="font:15px/1.6 sans-serif">${escapeHtml(user.name)} added you to the CodeNoJutsu team. You can update your photo and post to the team gallery.</p>
           <p><a href="${link}">Set your password</a> (link works for 3 days)</p>`,
  });
  await log(user, req, 'Gave team login', `${member.name} <${email}>`);
  return { ok: true, link, emailed: mail.sent };
});

// Team member's own profile (staff)
async function myMember(user) {
  if (user.role !== 'staff') fail(403, 'This is only for team members.');
  const m = await one('SELECT t.* FROM team_members t JOIN users u ON u.member_id = t.id WHERE u.id = $1', [user.id]);
  if (!m) fail(404, 'Your team profile was removed. Ask the site owner.');
  return m;
}
route('GET', 'me/profile', async (req) => {
  const user = await requireUser(req, ['staff']);
  return teamOut(await myMember(user));
});
route('POST', 'me/photo', async (req) => {
  const user = await requireUser(req, ['staff']);
  const m = await myMember(user);
  const b = await readBody(req);
  const imageId = await saveImage(b.image);
  await query('UPDATE team_members SET image_id = $2 WHERE id = $1', [m.id, imageId]);
  if (m.image_id) await dropImage(m.image_id);
  await log(user, req, 'Updated own profile photo');
  return { image: `/api/image/${imageId}` };
});

// Team gallery: owner and team members post; owner can delete any, members only their own
route('GET', 'gallery', async (req) => {
  const user = await requireUser(req, ['admin', 'staff']);
  const rows = await query(`SELECT g.id, g.image_id, g.caption, g.person, g.user_id, g.created_at, COALESCE(NULLIF(g.by_name, ''), t.name, '') AS by
    FROM gallery_photos g LEFT JOIN team_members t ON t.id = g.member_id WHERE g.status = 'approved' ORDER BY g.created_at DESC LIMIT 300`);
  return rows.map((g) => ({
    id: g.id, image: `/api/image/${g.image_id}`, caption: g.caption, person: g.person, by: g.by, created_at: g.created_at,
    canDelete: user.role === 'admin' || g.user_id === user.id,
  }));
});
route('POST', 'gallery', async (req) => {
  const user = await requireUser(req, ['admin', 'staff']);
  const b = await readBody(req);
  const recent = await one("SELECT count(*)::int AS n FROM gallery_photos WHERE user_id = $1 AND created_at > now() - interval '1 day'", [user.id]);
  if (recent.n >= 60) fail(429, 'That is a lot of photos for one day. Please try again tomorrow.');
  const member = user.role === 'staff' ? await myMember(user) : null;
  const imageId = await saveImage(b.image);
  await query(
    "INSERT INTO gallery_photos (member_id, user_id, by_name, image_id, caption, person, status, ip) VALUES ($1, $2, $3, $4, $5, $6, 'approved', $7)",
    [member ? member.id : null, user.id, member ? member.name : user.name, imageId, str(b.caption, 200), str(b.person, 80), ip(req)],
  );
  await log(user, req, 'Posted a gallery photo', str(b.caption, 200));
  return { ok: true };
});
route('PUT', 'gallery/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin', 'staff']);
  const b = await readBody(req);
  const row = user.role === 'admin'
    ? await one('UPDATE gallery_photos SET person = $2, caption = $3 WHERE id = $1 RETURNING id', [id, str(b.person, 80), str(b.caption, 200)])
    : await one('UPDATE gallery_photos SET person = $3, caption = $4 WHERE id = $1 AND user_id = $2 RETURNING id', [id, user.id, str(b.person, 80), str(b.caption, 200)]);
  if (!row) fail(404, 'Photo not found, or it is not yours to edit.');
  await log(user, req, 'Edited a gallery photo', str(b.person, 80));
  return { ok: true };
});
route('DELETE', 'gallery/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin', 'staff']);
  const row = user.role === 'admin'
    ? await one('DELETE FROM gallery_photos WHERE id = $1 RETURNING image_id', [id])
    : await one('DELETE FROM gallery_photos WHERE id = $1 AND user_id = $2 RETURNING image_id', [id, user.id]);
  if (!row) fail(404, 'Photo not found, or it is not yours to delete.');
  await dropImage(row.image_id);
  await log(user, req, 'Deleted a gallery photo');
  return { ok: true };
});

// Owner photo
route('POST', 'admin/profile-image', async (req) => {
  const user = await requireUser(req, ['admin']);
  const b = await readBody(req);
  const id = await saveImage(b.image);
  const old = await getSetting('profile_image_id');
  await setSetting('profile_image_id', String(id));
  if (old) await dropImage(Number(old));
  await log(user, req, 'Updated profile photo');
  return { image: `/api/image/${id}` };
});
route('DELETE', 'admin/profile-image', async (req) => {
  const user = await requireUser(req, ['admin']);
  const old = await getSetting('profile_image_id');
  await deleteSetting('profile_image_id');
  if (old) await dropImage(Number(old));
  await log(user, req, 'Removed profile photo');
  return { ok: true };
});

// Users
route('GET', 'admin/users', async (req) => {
  await requireUser(req, ['admin']);
  return query('SELECT id, email, name, role, status, last_login, created_at FROM users ORDER BY role, created_at');
});
route('POST', 'admin/users/:id/reset', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  const target = await one('SELECT * FROM users WHERE id = $1', [id]);
  if (!target) fail(404, 'User not found.');
  const kind = target.status === 'invited' ? 'invite' : 'reset';
  const token = await createLinkToken(target.id, kind, kind === 'invite' ? 72 : 24);
  if (kind === 'reset') await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [target.id]);
  const link = `${siteOrigin(req)}/admin/account.html?token=${token}`;
  const mail = await sendMail({
    to: target.email,
    subject: kind === 'invite' ? 'Your CodeNoJutsu invite link' : 'Reset your CodeNoJutsu password',
    text: `Open this link to set your password:\n${link}`,
    html: `<p style="font:15px/1.6 sans-serif"><a href="${link}">Set your password</a></p>`,
  });
  await log(user, req, kind === 'invite' ? 'Re-sent invite' : 'Reset team member password', `${target.name} <${target.email}>`);
  return { ok: true, link, emailed: mail.sent };
});
route('POST', 'admin/users/:id/status', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  const b = await readBody(req);
  if (Number(id) === user.id) fail(400, 'You cannot disable your own account.');
  const status = b.disabled ? 'disabled' : 'active';
  const target = await one(
    `UPDATE users SET status = CASE WHEN $2 = 'active' AND password_hash IS NULL THEN 'invited' ELSE $2 END,
       token_version = token_version + 1 WHERE id = $1 AND role = 'staff' RETURNING name, email, status`,
    [id, status],
  );
  if (!target) fail(404, 'User not found.');
  await log(user, req, b.disabled ? 'Disabled team login' : 'Enabled team login', `${target.name} <${target.email}>`);
  return { ok: true };
});
route('DELETE', 'admin/users/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  if (Number(id) === user.id) fail(400, 'You cannot remove your own account.');
  const target = await one("DELETE FROM users WHERE id = $1 AND role = 'staff' RETURNING name, email", [id]);
  if (!target) fail(404, 'User not found.');
  await log(user, req, 'Removed team login', `${target.name} <${target.email}>`);
  return { ok: true };
});

// Activity
route('GET', 'admin/activity', async (req) => {
  await requireUser(req, ['admin']);
  const before = Number.parseInt(new URL(req.url, 'http://x').searchParams.get('before'), 10) || 2147483647;
  return query(
    'SELECT id, user_name, action, detail, ip, created_at FROM activity WHERE id < $1 ORDER BY id DESC LIMIT 100',
    [before],
  );
});

// Messages
route('GET', 'admin/messages', async (req) => {
  await requireUser(req, ['admin']);
  return query('SELECT * FROM messages ORDER BY created_at DESC LIMIT 200');
});
route('PUT', 'admin/messages/:id', async (req, res, { id }) => {
  await requireUser(req, ['admin']);
  const b = await readBody(req);
  await query('UPDATE messages SET is_read = $2 WHERE id = $1', [id, Boolean(b.read)]);
  return { ok: true };
});
route('DELETE', 'admin/messages/:id', async (req, res, { id }) => {
  const user = await requireUser(req, ['admin']);
  const m = await one('DELETE FROM messages WHERE id = $1 RETURNING name', [id]);
  if (m) await log(user, req, 'Deleted message', `from ${m.name}`);
  return { ok: true };
});

// Settings
route('GET', 'admin/settings', async (req) => {
  await requireUser(req, ['admin']);
  return {
    contact_email: (await getSetting('contact_email')) || '',
    gmail_user: process.env.GMAIL_USER || (await getSetting('gmail_user')) || '',
    gmail_pass_set: Boolean(process.env.GMAIL_APP_PASSWORD || (await getSetting('gmail_app_password'))),
  };
});
route('PUT', 'admin/settings', async (req) => {
  const user = await requireUser(req, ['admin']);
  const b = await readBody(req);
  const gmail = str(b.gmail_user, 200);
  if (gmail && !isEmail(gmail)) fail(400, 'Gmail address is not valid.');
  const inbox = str(b.contact_email, 200);
  if (inbox && !isEmail(inbox)) fail(400, 'Inbox email is not valid.');
  if (gmail) await setSetting('gmail_user', gmail); else await deleteSetting('gmail_user');
  if (inbox) await setSetting('contact_email', inbox); else await deleteSetting('contact_email');
  const pass = str(b.gmail_app_password, 100).replace(/\s+/g, '');
  if (pass) {
    if (!/^[a-z]{16}$/i.test(pass)) fail(400, 'A Gmail app password is 16 letters. Copy it from your Google account.');
    await setSetting('gmail_app_password', pass);
  }
  if (b.clear_gmail_password) await deleteSetting('gmail_app_password');
  await log(user, req, 'Updated email settings');
  return { ok: true };
});
route('POST', 'admin/settings/test-email', async (req) => {
  const user = await requireUser(req, ['admin']);
  const cfg = await mailConfig();
  if (!cfg.ready) fail(400, 'Add your Gmail address and app password first.');
  const r = await sendMail({ to: cfg.to, subject: 'CodeNoJutsu test email', text: 'Your contact form email is working.' });
  if (!r.sent) fail(502, r.reason);
  await log(user, req, 'Sent test email');
  return { ok: true };
});
route('POST', 'admin/recovery-code', async (req) => {
  const user = await requireUser(req, ['admin']);
  const code = await newRecoveryCode();
  await log(user, req, 'Created new recovery code');
  return { recoveryCode: code };
});

route('GET', 'admin/overview', async (req) => {
  await requireUser(req, ['admin']);
  const [counts, weeks, cats, mail] = await Promise.all([
    one(`SELECT
      (SELECT count(*) FROM projects)::int AS projects,
      (SELECT count(*) FROM projects WHERE featured)::int AS featured,
      (SELECT count(*) FROM team_members)::int AS team,
      (SELECT count(*) FROM messages)::int AS messages,
      (SELECT count(*) FROM messages WHERE NOT is_read)::int AS unread,
      (SELECT count(*) FROM gallery_photos WHERE status = 'approved')::int AS photos,
      (SELECT count(*) FROM users WHERE role = 'staff')::int AS logins,
      (SELECT count(*) FROM users WHERE role = 'staff' AND status = 'active')::int AS active_logins,
      (SELECT count(*) FROM users WHERE role = 'staff' AND last_login > now() - interval '30 days')::int AS recent_logins`),
    // Last 12 weeks, oldest first: contact messages and dashboard actions per week.
    query(`SELECT w.start::date AS week,
        (SELECT count(*) FROM messages m WHERE m.created_at >= w.start AND m.created_at < w.start + interval '7 days')::int AS messages,
        (SELECT count(*) FROM activity a WHERE a.created_at >= w.start AND a.created_at < w.start + interval '7 days'
           AND a.action NOT IN ('Failed sign-in', 'Failed recovery attempt', 'Failed setup attempt', 'Wrong current password'))::int AS actions
      FROM generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '7 days') AS w(start)
      ORDER BY w.start`),
    query("SELECT COALESCE(NULLIF(category, ''), 'Other') AS category, count(*)::int AS n FROM projects GROUP BY 1 ORDER BY 2 DESC, 1"),
    mailConfig(),
  ]);
  return { ...counts, weeks, categories: cats, emailReady: Boolean(mail.ready) };
});

export default async function handler(req, res) {
  req.cnjRes = res;
  const url = new URL(req.url, 'http://x');
  const path = (url.searchParams.get('route') || url.pathname.replace(/^\/api\/?/, '')).replace(/^\/|\/$/g, '');
  try {
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.re.exec(path);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      if (params.id !== undefined && !/^\d{1,9}$/.test(params.id)) fail(404, 'Not found');
      const data = await r.fn(req, res, params);
      if (data !== undefined) send(res, 200, data);
      return;
    }
    fail(404, 'Not found');
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    console.error(err);
    if (/DATABASE_URL is not set/.test(err.message)) return send(res, 503, { error: 'The database is not connected yet (DATABASE_URL is missing on the server).' });
    return send(res, 500, { error: 'Something went wrong on our side. Please try again.' });
  }
}
