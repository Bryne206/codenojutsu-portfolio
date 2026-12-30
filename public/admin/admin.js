// CodeNoJutsu admin dashboard (no framework). Talks to /api/*.
(() => {
  const app = document.getElementById('app');
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const when = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');

  // ---------- API ----------
  async function api(path, opts = {}) {
    const res = await fetch(`/api/${path}`, {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'cnj' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !opts.allow401) { state.user = null; renderAuth('login'); throw new Error(data.error || 'Please sign in.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  // ---------- small UI helpers ----------
  function toast(msg, err = false) {
    $$('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = `toast${err ? ' err' : ''}`;
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 3600);
  }

  function confirmBox(title, text, okLabel = 'Delete', danger = true) {
    return new Promise((resolve) => {
      const o = document.createElement('div');
      o.className = 'overlay center';
      o.innerHTML = `<div class="dialog" role="dialog" aria-modal="true"><h2>${esc(title)}</h2><p>${esc(text)}</p>
        <div class="btns"><button type="button" class="btn btn-ghost" data-v="0">Cancel</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-dark'}" data-v="1">${esc(okLabel)}</button></div></div>`;
      const close = (v) => { o.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') close(false); };
      o.addEventListener('click', (e) => {
        if (e.target === o) return close(false);
        const b = e.target.closest('button[data-v]');
        if (b) close(b.dataset.v === '1');
      });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(o);
      $('button[data-v="1"]', o).focus();
    });
  }

  function showDialog(html) {
    const o = document.createElement('div');
    o.className = 'overlay center';
    o.innerHTML = `<div class="dialog" role="dialog" aria-modal="true">${html}</div>`;
    o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-close]')) o.remove(); });
    document.body.appendChild(o);
    return o;
  }

  const EYE = `<svg class="on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
    <svg class="off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.7 0 3.2-.5 4.5-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>`;

  // Password field markup with a show/hide eye that never submits the form or loses the caret.
  const pwField = (id, label, auto = 'current-password', hint = '') => `
    <div class="field"><label for="${id}">${label}</label>
      <div class="pw"><input id="${id}" name="${id}" type="password" autocomplete="${auto}" required maxlength="200">
        <button type="button" class="eye" aria-label="Show password" aria-pressed="false" aria-controls="${id}">${EYE}</button></div>
      ${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;

  // One delegated handler for every eye button on the page.
  document.addEventListener('pointerdown', (e) => { if (e.target.closest('.pw .eye')) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    const eye = e.target.closest('.pw .eye');
    if (!eye) return;
    e.preventDefault();
    const input = eye.parentElement.querySelector('input');
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    input.focus({ preventScroll: true });
    try { if (start !== null) input.setSelectionRange(start, end); } catch (err) { /* some types disallow */ }
  });

  function bindForm(form, handler) {
    const err = $('.form-error', form);
    const btn = $('button[type=submit]', form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (err) err.classList.remove('show');
      const label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span> Working…';
      try {
        await handler(Object.fromEntries(new FormData(form).entries()), form);
      } catch (ex) {
        if (err) { err.textContent = ex.message; err.classList.add('show'); } else toast(ex.message, true);
      } finally {
        if (document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = label; }
      }
    });
  }

  // Shrink photos in the browser before upload so they stay small and fast.
  function readImage(file, maxSide = 1600) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error('Please choose a JPG, PNG or WebP image.'));
      if (file.size > 15 * 1024 * 1024) return reject(new Error('That image is over 15 MB. Please pick a smaller one.'));
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * scale);
        c.height = Math.round(im.height * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.86));
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read that image.')); };
      im.src = url;
    });
  }

  const uploadField = (label, current, round = false) => `
    <div class="field"><label>${label}</label>
      <div class="upload"><div class="prev"${round ? ' style="border-radius:50%;width:84px"' : ''}>${current ? `<img src="${esc(current)}" alt="">` : 'No image'}</div>
        <div><label class="mini">Choose image<input type="file" accept="image/jpeg,image/png,image/webp" data-upload></label>
        <span class="hint" style="display:block;margin-top:8px">JPG, PNG or WebP. Large photos are shrunk automatically.</span></div></div></div>`;

  function bindUpload(root, maxSide, onPick) {
    const input = $('[data-upload]', root);
    if (!input) return;
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      try {
        const data = await readImage(f, maxSide);
        $('.prev', root).innerHTML = `<img src="${data}" alt="">`;
        onPick(data);
      } catch (ex) { toast(ex.message, true); }
      input.value = '';
    });
  }

  function drawer(title, inner) {
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="drawer-head"><h2>${esc(title)}</h2><button type="button" class="x" aria-label="Close" data-close>×</button></div>${inner}</aside>`;
    const close = () => { o.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(o);
    const first = $('input:not([type=file]), textarea', o);
    if (first) first.focus();
    return { el: o, close };
  }

  function showRecoveryCode(code, then) {
    const o = showDialog(`<h2>Save your recovery code</h2>
      <p>If you ever forget your password, this code lets you reset it yourself. It is shown only once, so write it down or keep it in a password manager.</p>
      <div class="code-show">${esc(code)}</div>
      <div class="btns"><button type="button" class="btn btn-ghost" id="copy-code">Copy</button><button type="button" class="btn btn-dark" data-close>I've saved it</button></div>`);
    $('#copy-code', o).addEventListener('click', () => navigator.clipboard?.writeText(code).then(() => toast('Copied')).catch(() => toast('Select the code and copy it', true)));
    o.addEventListener('click', (e) => { if (e.target.closest('[data-close]') && then) then(); });
  }

  // ---------- state ----------
  const state = { user: null, view: 'overview', unread: 0 };

  // ---------- auth screens ----------
  // The small link buttons (forgot password etc.) share one row with "Back to the website" to keep the card short.
  const authWrap = (inner) => {
    let links = '';
    const body = inner.replace(/<div class="auth-links">([\s\S]*?)<\/div>\s*$/, (_, b) => { links = b; return ''; });
    return `<main class="auth"><div class="auth-card"><img class="logo" src="/assets/logo-dark.webp" alt="CodeNoJutsu">${body}
    <div class="auth-links">${links}<a class="mini back-site" href="/">Back to the website</a></div></div></main>`;
  };

  function renderAuth(mode, extra = {}) {
    if (mode === 'setup') {
      app.innerHTML = authWrap(`<h1>Set up your dashboard</h1><p>Create the owner account. You'll need the one-time setup code from Claude.</p>
        <form class="form" id="f" novalidate>
          <div class="field"><label for="code">Setup code</label><input id="code" name="code" autocomplete="one-time-code" required placeholder="XXXX-XXXX-XXXX-XXXX"></div>
          <div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" required value="Felix"></div>
          <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div>
          ${pwField('password', 'Password', 'new-password', 'At least 8 characters with a letter and a number.')}
          ${pwField('confirm', 'Confirm password', 'new-password')}
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">Create Account</button>
        </form>`);
      bindForm($('#f'), async (d) => {
        if (d.password !== d.confirm) throw new Error('The two passwords do not match.');
        const r = await api('auth/setup', { method: 'POST', body: d });
        showRecoveryCode(r.recoveryCode, boot);
      });
      return;
    }
    if (mode === 'forgot') {
      app.innerHTML = authWrap(`<h1>Forgot your password?</h1><p>Enter your email and we'll send you a link to choose a new one. Staff can also ask the site owner to reset it.</p>
        <form class="form" id="f" novalidate>
          <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required></div>
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">Send Reset Link</button>
        </form>
        <div class="auth-links"><button type="button" data-go="login">Back to sign in</button><button type="button" data-go="recover">Use my recovery code</button></div>`);
      bindForm($('#f'), async (d) => {
        const r = await api('auth/forgot', { method: 'POST', body: d });
        $('#f').outerHTML = r.emailReady
          ? '<div class="notice ok">If that email belongs to an account, a reset link is on its way. It works for 1 hour.</div>'
          : '<div class="notice">Email sending is not set up yet, so no link was sent. The site owner can use their recovery code, and staff can ask the owner to reset their password.</div>';
      });
    }
    if (mode === 'recover') {
      app.innerHTML = authWrap(`<h1>Reset with recovery code</h1><p>For the site owner. Use the recovery code you saved when you set up the dashboard.</p>
        <form class="form" id="f" novalidate>
          <div class="field"><label for="email">Owner email</label><input id="email" name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label for="code">Recovery code</label><input id="code" name="code" autocomplete="off" required placeholder="XXXX-XXXX-XXXX-XXXX"></div>
          ${pwField('password', 'New password', 'new-password', 'At least 8 characters with a letter and a number.')}
          ${pwField('confirm', 'Confirm new password', 'new-password')}
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">Reset Password</button>
        </form>
        <div class="auth-links"><button type="button" data-go="login">Back to sign in</button></div>`);
      bindForm($('#f'), async (d) => {
        if (d.password !== d.confirm) throw new Error('The two passwords do not match.');
        const r = await api('auth/recover', { method: 'POST', body: d });
        showRecoveryCode(r.recoveryCode, boot);
      });
    }
    if (mode === 'login') {
      app.innerHTML = authWrap(`<h1>Welcome back</h1><p>Sign in to manage your site.</p>
        ${extra.notice ? `<div class="notice ok">${esc(extra.notice)}</div>` : ''}
        <form class="form" id="f" novalidate>
          <div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required></div>
          ${pwField('password', 'Password')}
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">Sign In</button>
        </form>
        <div class="auth-links"><button type="button" data-go="forgot">Forgot password?</button></div>`);
      bindForm($('#f'), async (d) => {
        await api('auth/login', { method: 'POST', body: d, allow401: true });
        boot();
      });
    }
    $$('[data-go]').forEach((b) => b.addEventListener('click', () => renderAuth(b.dataset.go)));
    const first = $('#app input');
    if (first) first.focus();
  }

  // ---------- account page (invite + reset links) ----------
  async function renderAccountPage() {
    const token = new URLSearchParams(location.search).get('token');
    if (!token) { location.replace('/admin/'); return; }
    try {
      const t = await api(`auth/token?token=${encodeURIComponent(token)}`, { allow401: true });
      const invite = t.kind === 'invite';
      app.innerHTML = authWrap(`<h1>${invite ? 'Join the CodeNoJutsu team' : 'Choose a new password'}</h1>
        <p>${invite ? 'You were invited to help manage the team page.' : 'Pick a new password for'} <strong>${esc(t.email)}</strong>.</p>
        <form class="form" id="f" novalidate>
          ${invite ? `<div class="field"><label for="name">Your name</label><input id="name" name="name" autocomplete="name" value="${esc(t.name)}" required></div>` : ''}
          ${pwField('password', 'New password', 'new-password', 'At least 8 characters with a letter and a number.')}
          ${pwField('confirm', 'Confirm password', 'new-password')}
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">${invite ? 'Create My Account' : 'Save Password'}</button>
        </form>`);
      bindForm($('#f'), async (d) => {
        if (d.password !== d.confirm) throw new Error('The two passwords do not match.');
        await api('auth/accept', { method: 'POST', body: { ...d, token }, allow401: true });
        location.replace('/admin/');
      });
    } catch (ex) {
      app.innerHTML = authWrap(`<h1>Link not working</h1><p>${esc(ex.message)}</p><a class="btn btn-dark" href="/admin/">Go to sign in</a>`);
    }
  }

  // ---------- dashboard shell ----------
  const ICONS = {
    overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
    projects: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M3 9h18M8 21h8"/>',
    team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    photo: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
    messages: '<path d="M4 4h16v12H7l-3 3z"/>',
    profile: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    gallery: '<rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="8.5" cy="10" r="1.6"/><path d="M21 16l-5-5-8 9"/><path d="M7 3h10"/>',
    activity: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    account: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  };
  const VIEWS = {
    overview: { label: 'Overview', admin: true },
    projects: { label: 'Projects', admin: true },
    team: { label: 'Team', admin: true },
    profile: { label: 'My Profile', staff: true },
    gallery: { label: 'Team Gallery' },
    photo: { label: 'My Photo', admin: true },
    messages: { label: 'Messages', admin: true },
    activity: { label: 'Activity', admin: true },
    settings: { label: 'Settings', admin: true },
    account: { label: 'My Account', admin: false },
  };
  const allowed = (v) => VIEWS[v] && (!VIEWS[v].admin || state.user.role === 'admin') && (!VIEWS[v].staff || state.user.role === 'staff');
  const home = () => (state.user.role === 'admin' ? 'overview' : 'profile');

  const initialsOf = (n) => String(n || '?').trim().split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const svgIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const MOON = '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>';
  const SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>';
  const CAL = '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>';

  // Dashboard light/dark, remembered on this device (separate from the public site's switch).
  const adminTheme = () => localStorage.getItem('cnj-admin-theme') === 'dark' ? 'dark' : 'light';
  function applyAdminTheme(t) {
    document.body.dataset.neo = t;
    const m = document.querySelector('meta[name=theme-color]');
    if (m) m.content = t === 'dark' ? '#1d2025' : '#e9ebef';
    const b = $('#neo-theme');
    if (b) { b.innerHTML = svgIcon(t === 'dark' ? SUN : MOON); b.setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'); }
  }
  applyAdminTheme(adminTheme());

  function renderShell() {
    const nav = Object.entries(VIEWS).filter(([k]) => allowed(k)).map(([k, v]) => `
      <a href="#${k}" data-view="${k}" title="${v.label}">${svgIcon(ICONS[k])}<span class="lbl">${v.label}</span>${k === 'messages' ? '<span class="badge" id="unread" hidden></span>' : ''}</a>`).join('');
    const month = new Date().toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
    app.innerHTML = `<div class="shell">
      <aside class="side" id="side">
        <nav aria-label="Dashboard">${nav}</nav>
        <div class="side-foot">
          <a class="side-icon" href="/" target="_blank" rel="noopener" title="View site">${svgIcon('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>')}<span class="lbl">View site</span></a>
          <button type="button" class="side-icon" id="logout" title="Sign out">${svgIcon('<path d="M12 3v9M6.3 7a8 8 0 1 0 11.4 0"/>')}<span class="lbl">Sign out</span></button>
          <span class="avatar" title="${esc(state.user.name)} · ${state.user.role === 'admin' ? 'Owner' : 'Team'}">${esc(initialsOf(state.user.name))}</span>
        </div>
      </aside>
      <div class="side-scrim" id="scrim" aria-hidden="true"></div>
      <div class="main">
        <div class="topbar">
          <button type="button" class="menu-btn" id="menu" aria-label="Open menu">${svgIcon('<path d="M4 7h16M4 12h16M4 17h10"/>')}</button>
          <div class="head-text"><h1 id="title"></h1><p class="greet-sub" id="subtitle"></p><nav class="crumbs" id="crumbs" hidden></nav></div>
          <div class="actions" id="actions"></div>
          <div class="neo-tools"><span class="top-logo" aria-hidden="true"><img src="/assets/logo-dark.webp" alt=""></span><span class="date-pill">${svgIcon(CAL)}${esc(month)}</span><button type="button" class="round-btn" id="neo-theme"></button></div>
        </div>
        <div id="view"></div>
      </div>
    </div>`;
    applyAdminTheme(adminTheme());
    $('#neo-theme').addEventListener('click', () => { const t = adminTheme() === 'dark' ? 'light' : 'dark'; localStorage.setItem('cnj-admin-theme', t); applyAdminTheme(t); });
    $('#logout').addEventListener('click', async () => { await api('auth/logout', { method: 'POST' }).catch(() => {}); signedOut('You have signed out.'); });
    $('#menu').addEventListener('click', () => $('#side').classList.toggle('open'));
    $('#scrim').addEventListener('click', () => $('#side').classList.remove('open'));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#side')?.classList.remove('open'); });
    $('#side').addEventListener('click', (e) => { if (e.target.closest('a[data-view]')) $('#side').classList.remove('open'); });
  }

  function setHead(title, actions = '', subtitle = '') {
    $('#title').textContent = title;
    $('#subtitle').innerHTML = subtitle;
    $('#subtitle').hidden = !subtitle;
    $('#title').classList.toggle('greet', Boolean(subtitle));
    $('#actions').innerHTML = actions;
    document.title = `${title} | CodeNoJutsu Admin`;
  }

  // ---------- small charts (plain SVG, no libraries) ----------
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function countUp(root = document) {
    $$('[data-count]', root).forEach((el) => {
      const end = Number(el.dataset.count) || 0;
      const suffix = el.dataset.suffix || '';
      if (reduceMotion || !end) { el.textContent = end + suffix; return; }
      const t0 = performance.now();
      const dur = 1100;
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        el.textContent = Math.round(end * (1 - Math.pow(1 - k, 3))) + suffix;
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  // Radial tick gauge: ratio 0..1 of the ticks light up in the accent colour.
  function gauge(ratio, big, small) {
    const n = 44;
    const lit = Math.round(Math.max(0, Math.min(1, ratio)) * n);
    let ticks = '';
    for (let i = 0; i < n; i++) {
      const ang = (-220 + (i * 260) / (n - 1)) * (Math.PI / 180);
      const r1 = 78; const r2 = i < lit ? 94 : 90;
      const x1 = 110 + r1 * Math.cos(ang); const y1 = 110 + r1 * Math.sin(ang);
      const x2 = 110 + r2 * Math.cos(ang); const y2 = 110 + r2 * Math.sin(ang);
      ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="${i < lit ? 'tk on' : 'tk'}" style="--i:${i}"/>`;
    }
    return `<div class="gauge"><svg viewBox="0 0 220 220" aria-hidden="true">${ticks}</svg>
      <div class="gauge-core"><b>${big}</b><span>${small}</span></div></div>`;
  }

  // Smooth line chart with a soft area fill, dots and a hover read-out.
  function lineChart(points, labels, tipLabel) {
    const W = 640; const H = 190; const padX = 14; const padT = 16; const padB = 10;
    const max = Math.max(1, ...points);
    const xs = points.map((_, i) => padX + (i * (W - padX * 2)) / Math.max(1, points.length - 1));
    const ys = points.map((v) => padT + (1 - v / max) * (H - padT - padB));
    let d = `M${xs[0]},${ys[0]}`;
    for (let i = 0; i < xs.length - 1; i++) {
      const x0 = xs[i - 1] ?? xs[i]; const y0 = ys[i - 1] ?? ys[i];
      const x3 = xs[i + 2] ?? xs[i + 1]; const y3 = ys[i + 2] ?? ys[i + 1];
      const c1x = xs[i] + (xs[i + 1] - x0) / 6; const c1y = ys[i] + (ys[i + 1] - y0) / 6;
      const c2x = xs[i + 1] - (x3 - xs[i]) / 6; const c2y = ys[i + 1] - (y3 - ys[i]) / 6;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${xs[i + 1].toFixed(1)},${ys[i + 1].toFixed(1)}`;
    }
    const avg = points.reduce((a, v) => a + v, 0) / points.length;
    const ay = padT + (1 - avg / max) * (H - padT - padB);
    const area = `${d} L${xs[xs.length - 1]},${H - padB} L${xs[0]},${H - padB} Z`;
    const dots = xs.map((x, i) => `<circle cx="${x.toFixed(1)}" cy="${ys[i].toFixed(1)}" r="${i === xs.length - 1 ? 5 : 3.5}" class="dot${i === xs.length - 1 ? ' last' : ''}"/>`).join('');
    const lbls = labels.map((l) => `<span>${esc(l)}</span>`).join('');
    const hits = xs.map((x, i) => `<rect x="${(x - (W - padX * 2) / (points.length - 1) / 2).toFixed(1)}" y="0" width="${((W - padX * 2) / (points.length - 1)).toFixed(1)}" height="${H}" fill="transparent" data-i="${i}"/>`).join('');
    const id = `g${Math.random().toString(36).slice(2, 8)}`;
    return `<div class="line-wrap" data-tip="${esc(tipLabel)}"><svg viewBox="0 0 ${W} ${H}" class="line-chart" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
      <line x1="${padX}" x2="${W - padX}" y1="${ay.toFixed(1)}" y2="${ay.toFixed(1)}" class="avg"/>
      <path d="${area}" fill="url(#${id})" class="area"/>
      <path d="${d}" class="ln" pathLength="1"/>
      ${dots}${hits}</svg><div class="x-labels">${lbls}</div><div class="tip" hidden></div></div>`;
  }
  function bindLineTips(wrap, points, labels) {
    const tip = $('.tip', wrap);
    const unit = wrap.dataset.tip;
    wrap.addEventListener('pointermove', (e) => {
      const r = e.target.closest('rect[data-i]');
      if (!r) return;
      const i = Number(r.dataset.i);
      tip.hidden = false;
      tip.innerHTML = `<b>${points[i]}</b><span>${esc(unit)} · week of ${esc(labels[i])}</span>`;
      const box = wrap.getBoundingClientRect();
      const x = (i / (points.length - 1)) * box.width;
      tip.style.left = `${Math.min(Math.max(x, 70), box.width - 70)}px`;
      $$('.dot', wrap).forEach((d, j) => d.classList.toggle('hot', j === i));
    });
    wrap.addEventListener('pointerleave', () => { tip.hidden = true; $$('.dot', wrap).forEach((d) => d.classList.remove('hot')); });
  }

  // Jump bar: type a page name ("messages", "add project") and press Enter.
  function jumpBar() {
    return `<form class="jump" id="jump" autocomplete="off"><input id="jump-q" placeholder="Jump to… try “messages”, “add project” or “gallery”" aria-label="Jump to a page">
      <button type="submit" class="go" aria-label="Go">${svgIcon('<path d="M5 12h14M13 6l6 6-6 6"/>')}</button></form>`;
  }
  function bindJump() {
    $('#jump').addEventListener('submit', (e) => {
      e.preventDefault();
      const q = $('#jump-q').value.trim().toLowerCase();
      if (!q) return;
      if (/add|new/.test(q) && /project/.test(q)) { location.hash = '#projects'; setTimeout(() => editProject(null), 80); return; }
      if (/add|new/.test(q) && /member|team/.test(q)) { location.hash = '#team'; setTimeout(() => editMember(null), 80); return; }
      const hit = Object.entries(VIEWS).find(([k, v]) => allowed(k) && (k.startsWith(q) || v.label.toLowerCase().includes(q) || q.includes(k)))
        || (/password|account/.test(q) && ['account']) || (/photo|picture/.test(q) && ['gallery']) || (/inbox|mail/.test(q) && ['messages']);
      if (hit) { location.hash = `#${hit[0]}`; } else { toast('No page matches that. Try projects, team, messages or settings.', true); }
    });
  }

  async function refreshUnread() {
    if (state.user.role !== 'admin') return;
    try {
      const o = await api('admin/overview');
      const b = $('#unread');
      if (b) { b.hidden = !o.unread; b.textContent = o.unread; }
    } catch (e) { /* ignore */ }
  }

  function route() {
    if (!state.user) return;
    let v = location.hash.replace('#', '') || home();
    if (v === 'users') v = 'team';
    if (!allowed(v)) v = home();
    state.view = v;
    $$('.side nav a').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
    const view = $('#view');
    view.innerHTML = '<div class="loading">Loading…</div>';
    window.scrollTo(0, 0);
    VIEW_FN[v](view).catch((ex) => { view.innerHTML = `<div class="notice">${esc(ex.message)}</div>`; });
  }
  window.addEventListener('hashchange', route);

  // ---------- views ----------
  const VIEW_FN = {
    async overview(view) {
      const hr = new Date().getHours();
      const hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
      const first = String(state.user.name || '').split(/\s+/)[0];
      const [o, acts] = await Promise.all([api('admin/overview'), api('admin/activity')]);
      const sub = o.unread
        ? `You have <b>${o.unread} unread message${o.unread === 1 ? '' : 's'}</b> waiting`
        : `Your inbox is <b>all caught up</b>`;
      setHead(`${hello}, ${first}`, '', `${sub} · ${o.projects} projects live`);
      const labels = o.weeks.map((w) => new Date(w.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }));
      const series = { messages: o.weeks.map((w) => w.messages), actions: o.weeks.map((w) => w.actions) };
      const read = o.messages - o.unread;
      const readPct = o.messages ? Math.round((read / o.messages) * 100) : 100;
      const catMax = Math.max(1, ...o.categories.map((c) => c.n));
      const teamMeters = [
        ['Members', o.team], ['Logins', o.logins], ['Active', o.active_logins], ['Photos', o.photos],
      ];
      const meterMax = Math.max(1, ...teamMeters.map((m) => m[1]));
      view.innerHTML = `<div class="neo-grid">
        <div class="ncard c-gauge"><h2>Messages read</h2>
          ${gauge(readPct / 100, `<span data-count="${readPct}" data-suffix="%">0%</span>`, `${read} of ${o.messages} read`)}
          <a class="mini" href="#messages">Open inbox</a></div>
        <div class="ncard c-line">
          <div class="card-head"><div><h2 id="line-title">Messages, last 12 weeks</h2><p class="big"><span data-count="${series.messages.at(-1)}">0</span> <small>this week</small></p></div>
            <div class="seg" role="tablist"><button type="button" class="on" data-s="messages" role="tab" aria-selected="true">Messages</button><button type="button" data-s="actions" role="tab" aria-selected="false">Activity</button></div></div>
          <div id="line-box">${lineChart(series.messages, labels, 'messages')}</div></div>
        <div class="ncard c-bars"><div class="card-head"><h2>Projects by type</h2><a class="mini" href="#projects">Manage</a></div>
          <div class="hbars">${o.categories.map((c, i) => `<div class="hb"><span class="k">${esc(c.category)}</span><span class="track"><i style="--w:${(c.n / catMax) * 100}%;--d:${i * 90}ms" class="${i === 0 ? 'hot' : ''}"></i></span><b>${c.n}</b></div>`).join('') || '<p class="muted">No projects yet.</p>'}</div></div>
        <div class="ncard c-meters"><div class="card-head"><h2>Team</h2><a class="mini" href="#team">Manage</a></div>
          <div class="vmeters">${teamMeters.map(([k, v], i) => `<div class="vm"><b data-count="${v}">0</b><span class="vtrack"><i style="--h:${Math.max(14, (v / meterMax) * 100)}%;--d:${i * 110}ms" class="${i === teamMeters.length - 1 ? 'hot' : ''}"></i></span><span class="k">${k}</span></div>`).join('')}</div></div>
        <div class="c-stack">
          <div class="ncard c-stat"><div><h2>Unread</h2><p class="big"><span data-count="${o.unread}">0</span></p></div><span class="slim"><i style="--w:${o.messages ? (o.unread / o.messages) * 100 : 0}%"></i></span></div>
          <div class="ncard c-stat"><div><h2>Email alerts</h2><p class="big small">${o.emailReady ? 'On' : 'Off'}</p></div>
            <a href="#settings" class="toggle${o.emailReady ? ' on' : ''}" role="switch" aria-checked="${o.emailReady}" title="Change in Settings"><i></i></a></div>
        </div>
        <div class="ncard c-acts"><div class="card-head"><h2>Recent activity</h2><a class="mini" href="#activity">See all</a></div>${actTable(acts.slice(0, 6))}</div>
      </div>
      ${jumpBar()}`;
      countUp(view);
      bindLineTips($('.line-wrap', view), series.messages, labels);
      $('.seg', view).addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-s]');
        if (!btn) return;
        const k = btn.dataset.s;
        $$('.seg button', view).forEach((x) => { x.classList.toggle('on', x === btn); x.setAttribute('aria-selected', String(x === btn)); });
        $('#line-title').textContent = k === 'messages' ? 'Messages, last 12 weeks' : 'Dashboard activity, last 12 weeks';
        $('.c-line .big span').dataset.count = series[k].at(-1);
        countUp($('.c-line .big'));
        $('#line-box').innerHTML = lineChart(series[k], labels, k === 'messages' ? 'messages' : 'actions');
        bindLineTips($('.line-wrap', view), series[k], labels);
      });
      bindJump();
    },

    async projects(view) {
      setHead('Projects', '<button type="button" class="btn btn-dark" id="add">Add Project</button>');
      $('#add').addEventListener('click', () => editProject(null));
      const list = await api('admin/projects');
      state.projects = list;
      view.innerHTML = list.length ? `<div class="list">${list.map((p) => `
        <div class="row-item"><div class="thumb">${p.image ? `<img src="${esc(p.image)}" alt="">` : '—'}</div>
          <div><h3>${esc(p.title)} ${p.featured ? '<span class="pill dark">Featured</span>' : ''} ${p.category ? `<span class="pill">${esc(p.category)}</span>` : ''}</h3><p>${esc(p.summary)}</p></div>
          <div class="acts">${p.url ? `<a class="mini" href="${esc(p.url)}" target="_blank" rel="noopener">Open</a>` : ''}<button type="button" class="mini" data-edit="${p.id}">Edit</button><button type="button" class="mini danger" data-del="${p.id}">Delete</button></div>
        </div>`).join('')}</div>` : '<div class="empty">No projects yet. Add your first one.</div>';
      view.onclick = async (e) => {
        const ed = e.target.closest('[data-edit]');
        const del = e.target.closest('[data-del]');
        if (ed) editProject(list.find((p) => String(p.id) === ed.dataset.edit));
        if (del) {
          const p = list.find((x) => String(x.id) === del.dataset.del);
          if (await confirmBox(`Delete ${p.title}?`, 'It will be removed from your website straight away.')) {
            await api(`admin/projects/${p.id}`, { method: 'DELETE' }).then(() => { toast('Project deleted'); route(); }).catch((ex) => toast(ex.message, true));
          }
        }
      };
    },

    async team(view) {
      setHead('Team', '<button type="button" class="btn btn-dark" id="add">Add Member</button>');
      $('#add').addEventListener('click', () => editMember(null));
      const list = await api('admin/team');
      const badge = (l) => (!l ? '' : l.status === 'active' ? '<span class="pill green">Can sign in</span>' : l.status === 'invited' ? '<span class="pill amber">Invite sent</span>' : '<span class="pill red">Disabled</span>');
      view.innerHTML = `<p class="sub" style="color:var(--ink-65);margin-bottom:18px;font-size:14px">Everyone here shows on the <a class="linkish" href="/team" target="_blank">Team page</a>. Give a member a login and they can only change their own photo and password and post to the Team Gallery. Nothing else in the dashboard.</p>` + (list.length ? `<div class="list">${list.map((m) => `
        <div class="row-item"><div class="thumb round">${m.image ? `<img src="${esc(m.image)}" alt="">` : esc(m.name.slice(0, 1))}</div>
          <div><h3>${esc(m.name)} <span class="pill">${esc(m.role || 'No role')}</span> ${badge(m.login)}</h3><p>${m.login ? `${esc(m.login.email)} · Last sign-in: ${when(m.login.last_login)}` : esc(m.bio)}</p></div>
          <div class="acts">${m.login ? `
            <button type="button" class="mini" data-reset="${m.id}">${m.login.status === 'invited' ? 'New invite link' : 'Reset password'}</button>
            <button type="button" class="mini" data-toggle="${m.id}">${m.login.status === 'disabled' ? 'Enable' : 'Disable'}</button>` : `<button type="button" class="mini" data-login="${m.id}">Give Login</button>`}
            <button type="button" class="mini" data-edit="${m.id}">Edit</button><button type="button" class="mini danger" data-del="${m.id}">Remove</button></div>
        </div>`).join('')}</div>` : '<div class="empty">No team members yet.</div>');
      view.onclick = async (e) => {
        const t = (attr) => e.target.closest(`[${attr}]`);
        const find = (el, key) => list.find((m) => String(m.id) === el.dataset[key]);
        try {
          if (t('data-edit')) editMember(find(t('data-edit'), 'edit'));
          if (t('data-login')) giveLogin(find(t('data-login'), 'login'));
          if (t('data-reset')) {
            const m = find(t('data-reset'), 'reset');
            const invited = m.login.status === 'invited';
            if (!await confirmBox(invited ? `New invite link for ${m.name}?` : `Reset ${m.name}'s password?`, invited ? 'The old invite link stops working.' : 'They are signed out and need the new link to choose a password.', 'Create Link', false)) return;
            const r = await api(`admin/users/${m.login.id}/reset`, { method: 'POST' });
            showLink(`Link for ${m.name}`, r.link, r.emailed);
            route();
          }
          if (t('data-toggle')) {
            const m = find(t('data-toggle'), 'toggle');
            const disable = m.login.status !== 'disabled';
            if (disable && !await confirmBox(`Disable ${m.name}'s login?`, 'They are signed out and cannot sign in until you enable it again. Their profile stays on the Team page.', 'Disable')) return;
            await api(`admin/users/${m.login.id}/status`, { method: 'POST', body: { disabled: disable } });
            toast(disable ? 'Login disabled' : 'Login enabled');
            route();
          }
          if (t('data-del')) {
            const m = find(t('data-del'), 'del');
            if (await confirmBox(`Remove ${m.name}?`, 'They are removed from the Team page, their login is deleted and their gallery photos are removed.', 'Remove')) {
              await api(`admin/team/${m.id}`, { method: 'DELETE' }); toast('Team member removed'); route();
            }
          }
        } catch (ex) { toast(ex.message, true); }
      };
    },

    async gallery(view) {
      setHead('Team Gallery', '<label class="btn btn-dark" style="cursor:pointer">Post Photos<input type="file" accept="image/*" multiple id="g-file" hidden></label>');
      const photos = await api('gallery');
      view.innerHTML = `<p class="sub" style="color:var(--ink-65);margin-bottom:18px;font-size:14px">Photos here show in the Team Gallery under the team on the <a class="linkish" href="/team" target="_blank">Team page</a>. ${state.user.role === 'admin' ? 'You can delete any photo.' : 'You can delete the photos you posted.'}</p>
        <div class="row" style="max-width:640px;margin-bottom:20px">
          <div class="field"><label for="g-person">Who's in the photo (shown in colour)</label><input id="g-person" maxlength="80" placeholder="Mr Sammy"></div>
          <div class="field"><label for="g-cap">Caption (optional)</label><input id="g-cap" maxlength="200" placeholder="Our Esteemed PRO"></div>
        </div>
        ${photos.length ? `<div class="gal-admin">${photos.map((p) => `
          <figure class="gal-item"><img src="${esc(p.image)}" alt="" loading="lazy">
            <figcaption>${p.person ? `<b>${esc(p.person)}</b> ` : ''}${esc(p.caption)}<span>Posted by ${esc(p.by)} · ${when(p.created_at)}</span></figcaption>
            ${p.canDelete ? `<div class="acts"><button type="button" class="mini" data-pedit="${p.id}">Edit</button><button type="button" class="mini danger" data-pdel="${p.id}">Delete</button></div>` : ''}
          </figure>`).join('')}</div>` : '<div class="empty">No photos yet. Tap Post Photos to add the first one.</div>'}`;
      $('#g-file').addEventListener('change', async (e) => {
        const files = [...e.target.files].slice(0, 10);
        if (!files.length) return;
        const caption = $('#g-cap').value;
        const person = $('#g-person').value;
        let n = 0;
        try {
          for (const f of files) {
            toast(`Posting ${n + 1} of ${files.length}…`);
            await api('gallery', { method: 'POST', body: { image: await readImage(f, 1600), caption, person } });
            n += 1;
          }
          toast(n === 1 ? 'Photo posted' : `${n} photos posted`);
        } catch (ex) { toast(n ? `${n} posted, then: ${ex.message}` : ex.message, true); }
        route();
      });
      view.onclick = async (e) => {
        const ed = e.target.closest('[data-pedit]');
        if (ed) {
          const ph = photos.find((x) => String(x.id) === ed.dataset.pedit);
          const dr = drawer('Edit photo', `<form class="form" id="pe" novalidate>
              <img src="${esc(ph.image)}" alt="" style="width:100%;max-height:260px;object-fit:contain;background:var(--gray);border-radius:8px;margin-bottom:18px">
              <div class="field"><label for="pe-person">Who's in the photo (shown in colour)</label><input id="pe-person" name="person" maxlength="80" value="${esc(ph.person)}"></div>
              <div class="field"><label for="pe-cap">Caption</label><input id="pe-cap" name="caption" maxlength="200" value="${esc(ph.caption)}"></div>
              <div class="form-error" role="alert"></div>
              <button class="btn btn-dark" type="submit">Save</button></form>`);
          bindForm($('#pe', dr.el), async (f) => {
            await api(`gallery/${ph.id}`, { method: 'PUT', body: f });
            dr.close(); toast('Photo updated'); route();
          });
          return;
        }
        const d = e.target.closest('[data-pdel]');
        if (d && await confirmBox('Delete this photo?', 'It is removed from the Team page. This cannot be undone.')) {
          await api(`gallery/${d.dataset.pdel}`, { method: 'DELETE' }).then(() => { toast('Photo deleted'); route(); }).catch((ex) => toast(ex.message, true));
        }
      };
    },

    async profile(view) {
      setHead('My Profile');
      const me = await api('me/profile');
      view.innerHTML = `<div class="panel"><h2>${esc(me.name)}</h2><p class="sub">${esc(me.role || 'Team member')} · This is how you appear on the <a class="linkish" href="/team" target="_blank">Team page</a>. A clear photo of your face works best.</p>
        <div class="photo-edit">
          <figure class="portrait">${me.image ? `<img src="${esc(me.image)}" alt="Your photo">` : '<div class="ph"><img src="/assets/logo-dark.webp" alt=""></div>'}</figure>
          <div><label class="mini" style="padding:12px 18px">${me.image ? 'Change photo' : 'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" id="me-file" hidden></label>
            <p class="hint" style="margin-top:12px;font-size:13px;color:var(--ink-45)">To change your name, role or bio, ask Felix.</p>
            <p style="margin-top:18px;display:flex;gap:8px;flex-wrap:wrap"><a class="mini" href="#gallery">Post to Team Gallery</a><a class="mini" href="#account">Change my password</a></p></div>
        </div></div>`;
      $('#me-file').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          toast('Uploading…');
          await api('me/photo', { method: 'POST', body: { image: await readImage(f, 900) } });
          toast('Photo updated');
          route();
        } catch (ex) { toast(ex.message, true); }
      });
    },

    async photo(view) {
      setHead('My Photo');
      const site = await fetch('/api/public/site').then((r) => r.json());
      const current = site.profile.image;
      view.innerHTML = `<div class="panel"><h2>Your photo</h2><p class="sub">This is the first thing people see on your <a class="linkish" href="/about" target="_blank">About page</a>. A portrait photo works best.</p>
        <div class="photo-edit">
          <figure class="portrait">${current ? `<img src="${esc(current)}" alt="Your photo">` : '<div class="ph"><img src="/assets/logo-dark.webp" alt=""></div>'}</figure>
          <div><div class="upload" style="grid-template-columns:1fr"><div>
            <label class="mini" style="padding:12px 18px">${current ? 'Replace photo' : 'Upload photo'}<input type="file" accept="image/jpeg,image/png,image/webp" id="ph-file"></label>
            ${current ? '<button type="button" class="mini danger" id="ph-del" style="margin-left:8px;padding:12px 18px">Remove photo</button>' : ''}
            <p class="hint" style="margin-top:12px;font-size:13px;color:var(--ink-45)">JPG, PNG or WebP. Big photos are shrunk automatically before upload.</p>
          </div></div></div>
        </div></div>`;
      $('#ph-file').addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const data = await readImage(f, 1400);
          toast('Uploading…');
          await api('admin/profile-image', { method: 'POST', body: { image: data } });
          toast('Photo updated');
          route();
        } catch (ex) { toast(ex.message, true); }
      });
      const del = $('#ph-del');
      if (del) del.addEventListener('click', async () => {
        if (await confirmBox('Remove your photo?', 'The About page will show your logo instead.', 'Remove')) {
          await api('admin/profile-image', { method: 'DELETE' }).then(() => { toast('Photo removed'); route(); }).catch((ex) => toast(ex.message, true));
        }
      });
    },

    async messages(view) {
      setHead('Messages');
      const [list, settings] = await Promise.all([api('admin/messages'), api('admin/settings')]);
      const warn = !(settings.gmail_pass_set && settings.gmail_user)
        ? '<div class="notice">Messages are saved here, but not emailed to you yet. Add your Gmail and app password in <a class="linkish" href="#settings">Settings</a>.</div>' : '';
      view.innerHTML = warn + (list.length ? `<div class="list">${list.map((m) => `
        <details class="msg" data-id="${m.id}"><summary><span class="from${m.is_read ? '' : ' unread'}">${esc(m.name)} · ${esc(m.email)}</span><span class="when">${when(m.created_at)}</span><span class="subj">${esc(m.subject || 'No subject')}${m.emailed ? ' · emailed to you' : ''}</span></summary>
          <div class="body"><p>${esc(m.body)}</p><div class="acts">
            <a class="mini" href="mailto:${esc(m.email)}?subject=${encodeURIComponent(`Re: ${m.subject || 'your message'}`)}">Reply by email</a>
            <button type="button" class="mini" data-read="${m.id}" data-v="${m.is_read ? 0 : 1}">Mark as ${m.is_read ? 'unread' : 'read'}</button>
            <button type="button" class="mini danger" data-del="${m.id}">Delete</button></div></div></details>`).join('')}</div>` : '<div class="empty">No messages yet. They will appear here when someone uses your contact form.</div>');
      $$('details.msg', view).forEach((d) => d.addEventListener('toggle', async () => {
        const m = list.find((x) => String(x.id) === d.dataset.id);
        if (d.open && !m.is_read) {
          m.is_read = true;
          $('.from', d).classList.remove('unread');
          await api(`admin/messages/${m.id}`, { method: 'PUT', body: { read: true } }).catch(() => {});
          refreshUnread();
        }
      }));
      view.onclick = async (e) => {
        const rd = e.target.closest('[data-read]');
        const del = e.target.closest('[data-del]');
        if (rd) { await api(`admin/messages/${rd.dataset.read}`, { method: 'PUT', body: { read: rd.dataset.v === '1' } }); refreshUnread(); route(); }
        if (del && await confirmBox('Delete this message?', 'This cannot be undone.')) {
          await api(`admin/messages/${del.dataset.del}`, { method: 'DELETE' }); toast('Message deleted'); refreshUnread(); route();
        }
      };
    },

    async activity(view) {
      setHead('Activity');
      const rows = await api('admin/activity');
      view.innerHTML = `<div class="panel"><h2>Who did what</h2><p class="sub">Every sign-in, change and message, newest first.</p><div id="log">${actTable(rows)}</div>
        ${rows.length === 100 ? '<button type="button" class="mini" id="more" style="margin-top:16px">Load older</button>' : ''}</div>`;
      let last = rows.length ? rows[rows.length - 1].id : 0;
      const more = $('#more');
      if (more) more.addEventListener('click', async () => {
        const older = await api(`admin/activity?before=${last}`);
        if (older.length) { $('#log tbody').insertAdjacentHTML('beforeend', older.map(actRow).join('')); last = older[older.length - 1].id; }
        if (older.length < 100) more.remove();
      });
    },

    async settings(view) {
      setHead('Settings');
      const s = await api('admin/settings');
      view.innerHTML = `<div class="panel"><h2>Contact form email (Gmail)</h2>
        <p class="sub">Messages from your contact form are always saved under Messages. To also get them in your Gmail, turn on 2-Step Verification, then create an app password at <a class="linkish" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">myaccount.google.com/apppasswords</a> (name it "CodeNoJutsu") and paste the 16 letters here. Your normal Gmail password will not work.</p>
        <form class="form" id="f" novalidate>
          <div class="field"><label for="gmail_user">Gmail address (sends the emails)</label><input id="gmail_user" name="gmail_user" type="email" autocomplete="email" placeholder="you@gmail.com" value="${esc(s.gmail_user)}"></div>
          ${pwField('gmail_app_password', `Gmail app password ${s.gmail_pass_set ? '(saved, leave empty to keep it)' : ''}`, 'off', '16 letters, spaces are fine.')}
          <div class="field"><label for="contact_email">Send messages to (optional)</label><input id="contact_email" name="contact_email" type="email" placeholder="Same as your Gmail" value="${esc(s.contact_email)}"></div>
          <div class="form-error" role="alert"></div>
          <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn btn-dark" type="submit">Save</button><button class="btn btn-ghost" type="button" id="test">Send Test Email</button></div>
        </form></div>
        <div class="panel"><h2>Recovery code</h2><p class="sub">If you forget your password, your recovery code lets you reset it from the sign-in page. Making a new one cancels the old one.</p>
          <button type="button" class="btn btn-ghost" id="newcode">Make New Recovery Code</button></div>`;
      $('#gmail_app_password').required = false;
      bindForm($('#f'), async (d) => {
        await api('admin/settings', { method: 'PUT', body: d });
        toast('Settings saved');
        route();
      });
      $('#test').addEventListener('click', async () => {
        try { await api('admin/settings/test-email', { method: 'POST' }); toast('Test email sent. Check your inbox.'); } catch (ex) { toast(ex.message, true); }
      });
      $('#newcode').addEventListener('click', async () => {
        if (!await confirmBox('Make a new recovery code?', 'Your old code will stop working.', 'Make new code', false)) return;
        const r = await api('admin/recovery-code', { method: 'POST' });
        showRecoveryCode(r.recoveryCode);
      });
    },

    async account(view) {
      setHead('My Account');
      view.innerHTML = `<div class="panel"><h2>Change your password</h2><p class="sub">Signed in as ${esc(state.user.email)}.</p>
        <form class="form" id="f" novalidate>
          ${pwField('current', 'Current password')}
          ${pwField('password', 'New password', 'new-password', 'At least 8 characters with a letter and a number.')}
          ${pwField('confirm', 'Confirm new password', 'new-password')}
          <div class="form-error" role="alert"></div>
          <button class="btn btn-dark" type="submit">Update Password</button>
        </form></div>`;
      bindForm($('#f'), async (d, form) => {
        if (d.password !== d.confirm) throw new Error('The two new passwords do not match.');
        await api('auth/password', { method: 'POST', body: d });
        form.reset();
        toast('Password updated');
      });
      view.insertAdjacentHTML('beforeend', `<div class="panel" style="margin-top:20px"><h2>Signed in somewhere else?</h2>
        <p class="sub">If you used a shared or lost phone or computer, this signs you out on every device, including this one.</p>
        <button class="btn btn-ghost" type="button" id="out-all">Sign Out Everywhere</button></div>`);
      $('#out-all').addEventListener('click', async () => {
        if (!await confirmBox('Sign out everywhere?', 'You will need to sign in again on every device.', 'Sign Out Everywhere', false)) return;
        await api('auth/logout-all', { method: 'POST' });
        signedOut('You have been signed out on all devices.');
      });
    },
  };

  const actRow = (a) => `<tr><td class="when">${when(a.created_at)}</td><td class="who">${esc(a.user_name)}</td><td>${esc(a.action)}${a.detail ? `<br><span style="color:var(--ink-45)">${esc(a.detail)}</span>` : ''}</td><td class="ip">${esc(a.ip)}</td></tr>`;
  const actTable = (rows) => (rows.length
    ? `<div class="table-wrap"><table class="log"><thead><tr><th>When</th><th>Who</th><th>What</th><th>IP</th></tr></thead><tbody>${rows.map(actRow).join('')}</tbody></table></div>`
    : '<div class="empty">Nothing yet.</div>');

  function showLink(title, link, emailed) {
    const o = showDialog(`<h2>${esc(title)}</h2>
      <p>${emailed ? 'We emailed this link to them. You can also send it yourself on WhatsApp or anywhere else.' : 'Send this link to them on WhatsApp or by email. It works once.'}</p>
      <div class="linkbox field"><input readonly value="${esc(link)}" id="lnk"><button type="button" class="mini" id="cp">Copy</button></div>
      <div class="btns" style="margin-top:20px"><button type="button" class="btn btn-dark" data-close>Done</button></div>`);
    $('#cp', o).addEventListener('click', () => {
      const i = $('#lnk', o);
      i.select();
      (navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject()).then(() => toast('Link copied')).catch(() => toast('Press and hold to copy the link', true));
    });
  }

  function giveLogin(m) {
    const d = drawer(`Give ${m.name} a login`, `<p style="color:var(--ink-65);font-size:14px;line-height:1.6;margin-bottom:22px">They can only change their own photo and password and post to the Team Gallery. You can reset, disable or remove their login at any time.</p>
      <form class="form" id="gl" novalidate>
        <div class="field"><label for="gl-email">Their email</label><input id="gl-email" name="email" type="email" required autocomplete="off"></div>
        <div class="form-error" role="alert"></div>
        <button class="btn btn-dark" type="submit">Create Invite Link</button>
      </form>`);
    bindForm($('#gl', d.el), async (data) => {
      const r = await api(`admin/team/${m.id}/login`, { method: 'POST', body: data });
      d.close();
      showLink(`Invite for ${m.name}`, r.link, r.emailed);
      route();
    });
  }

  function editProject(p) {
    let image = null;
    const specs = p ? [...p.specs] : [];
    while (specs.length < 3) specs.push({ label: '', value: '' });
    const d = drawer(p ? `Edit ${p.title}` : 'Add a project', `<form class="form" id="pf" novalidate>
        ${uploadField('Screenshot', p && p.image)}
        <div class="field"><label for="p-title">Project name</label><input id="p-title" name="title" required maxlength="120" value="${esc(p?.title)}"></div>
        <div class="row">
          <div class="field"><label for="p-cat">Type</label><input id="p-cat" name="category" maxlength="60" placeholder="E-commerce, Non-profit…" value="${esc(p?.category)}"></div>
          <div class="field"><label for="p-sort">Order</label><input id="p-sort" name="sort" type="number" inputmode="numeric" value="${esc(p?.sort ?? 0)}"></div>
        </div>
        <div class="field"><label for="p-url">Live link</label><input id="p-url" name="url" type="url" placeholder="https://…" value="${esc(p?.url)}"></div>
        <div class="field"><label for="p-sum">Short description</label><textarea id="p-sum" name="summary" maxlength="1200">${esc(p?.summary)}</textarea></div>
        <div class="field"><label for="p-tags">Tags</label><input id="p-tags" name="tags" placeholder="Next.js, Paystack, E-commerce" value="${esc((p?.tags || []).join(', '))}"><span class="hint">Separate with commas.</span></div>
        <div class="field"><label>Key facts (shown when featured)</label><div class="spec-rows">${specs.map((s, i) => `<div class="r"><input name="sl${i}" placeholder="Label" value="${esc(s.label)}"><input name="sv${i}" placeholder="Detail" value="${esc(s.value)}"><span></span></div>`).join('')}</div></div>
        <label class="check"><input type="checkbox" name="featured" ${p?.featured ? 'checked' : ''}> Feature this project at the top of the home page</label>
        <div class="form-error" role="alert"></div>
        <button class="btn btn-dark" type="submit">${p ? 'Save Changes' : 'Add Project'}</button>
      </form>`);
    bindUpload(d.el, 1600, (data) => { image = data; });
    bindForm($('#pf', d.el), async (f) => {
      const body = {
        title: f.title, category: f.category, url: f.url, summary: f.summary, sort: f.sort,
        tags: f.tags, featured: Boolean(f.featured), image,
        specs: [0, 1, 2].map((i) => ({ label: f[`sl${i}`], value: f[`sv${i}`] })),
      };
      await api(p ? `admin/projects/${p.id}` : 'admin/projects', { method: p ? 'PUT' : 'POST', body });
      d.close();
      toast(p ? 'Project saved' : 'Project added to your site');
      if (state.view === 'projects') route(); else location.hash = 'projects';
    });
  }

  function editMember(m) {
    let image = null;
    const d = drawer(m ? `Edit ${m.name}` : 'Add a team member', `<form class="form" id="mf" novalidate>
        ${uploadField('Photo', m && m.image, true)}
        <div class="field"><label for="m-name">Name</label><input id="m-name" name="name" required maxlength="100" value="${esc(m?.name)}"></div>
        <div class="row">
          <div class="field"><label for="m-role">Role</label><input id="m-role" name="role" maxlength="100" placeholder="Designer, Developer…" value="${esc(m?.role)}"></div>
          <div class="field"><label for="m-sort">Order</label><input id="m-sort" name="sort" type="number" inputmode="numeric" value="${esc(m?.sort ?? 0)}"></div>
        </div>
        <div class="field"><label for="m-bio">Short bio</label><textarea id="m-bio" name="bio" maxlength="600">${esc(m?.bio)}</textarea></div>
        <div class="field"><label for="m-link">Profile link (optional)</label><input id="m-link" name="link" type="url" placeholder="https://linkedin.com/in/…" value="${esc(m?.link)}"></div>
        <div class="form-error" role="alert"></div>
        <button class="btn btn-dark" type="submit">${m ? 'Save Changes' : 'Add Member'}</button>
      </form>`);
    bindUpload(d.el, 900, (data) => { image = data; });
    bindForm($('#mf', d.el), async (f) => {
      await api(m ? `admin/team/${m.id}` : 'admin/team', { method: m ? 'PUT' : 'POST', body: { ...f, image } });
      d.close();
      toast(m ? 'Team member saved' : 'Team member added');
      route();
    });
  }

  // ---------- auto sign-out ----------
  // The dashboard never stays open unattended: leaving the page signs out at once, switching to
  // another app or tab for more than AWAY_MS signs out, and so does IDLE_MS with no activity.
  const AWAY_MS = 60 * 1000;
  const IDLE_MS = 15 * 60 * 1000;
  let hiddenAt = 0;
  let picking = false;
  let idleTimer = 0;

  function signedOut(notice) {
    state.user = null;
    clearTimeout(idleTimer);
    $$('.overlay').forEach((el) => el.remove());
    renderAuth('login', { notice });
  }
  function autoSignOut(notice) {
    if (!state.user) return;
    fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'X-Requested-With': 'cnj' } }).catch(() => {});
    signedOut(notice);
  }
  function resetIdle() {
    clearTimeout(idleTimer);
    if (state.user) idleTimer = setTimeout(() => autoSignOut('You were inactive for a while, so we signed you out.'), IDLE_MS);
  }
  if (document.body.dataset.page !== 'account') {
    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((ev) => addEventListener(ev, resetIdle, { passive: true, capture: true }));
    // Choosing a photo opens the phone's picker, which hides the page. That must not sign out.
    document.addEventListener('click', (e) => { if (e.target.matches('input[type=file]')) picking = true; }, true);
    document.addEventListener('change', (e) => { if (e.target.matches('input[type=file]')) picking = false; }, true);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      const away = hiddenAt && Date.now() - hiddenAt;
      hiddenAt = 0;
      if (picking) { picking = false; return; }
      if (away > AWAY_MS) autoSignOut('You left the dashboard, so we signed you out. Please sign in again.');
    });
    addEventListener('pagehide', () => { if (state.user) navigator.sendBeacon('/api/auth/logout'); });
    // A page restored from the back/forward cache must not show the dashboard again.
    addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  }

  // ---------- boot ----------
  async function boot() {
    if (document.body.dataset.page === 'account') return renderAccountPage();
    try {
      const s = await api('auth/status', { allow401: true });
      if (s.setupRequired) return renderAuth('setup');
      if (!s.user) return renderAuth('login');
      state.user = s.user;
      resetIdle();
      renderShell();
      route();
      refreshUnread();
    } catch (ex) {
      app.innerHTML = authWrap(`<h1>Can't reach the server</h1><p>${esc(ex.message)}</p><button class="btn btn-dark" type="button" id="retry">Try Again</button>`);
      $('#retry')?.addEventListener('click', () => location.reload());
    }
  }
  boot();
})();

// iPhone Safari ignores user-scalable=no, so block pinch and double-tap zoom here too.
(() => {
  const stop = (e) => e.preventDefault();
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, stop, { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
  let lastTap = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTap < 300 && !e.target.closest('input, textarea, select, button, a, label')) e.preventDefault();
    lastTap = now;
  }, { passive: false });
})();
