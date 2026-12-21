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
  const authWrap = (inner) => `<main class="auth"><div class="auth-card"><img class="logo" src="/assets/logo-dark.webp" alt="CodeNoJutsu">${inner}
    <a class="mini back-site" href="/">Back to the website</a></div></main>`;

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
    users: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    activity: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    account: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  };
  const VIEWS = {
    overview: { label: 'Overview', admin: true },
    projects: { label: 'Projects', admin: true },
    team: { label: 'Team', admin: false },
    photo: { label: 'My Photo', admin: true },
    messages: { label: 'Messages', admin: true },
    activity: { label: 'Activity', admin: true },
    settings: { label: 'Settings', admin: true },
    account: { label: 'My Account', admin: false },
  };
  const allowed = (v) => VIEWS[v] && (!VIEWS[v].admin || state.user.role === 'admin');

  function renderShell() {
    const nav = Object.entries(VIEWS).filter(([k]) => allowed(k)).map(([k, v]) => `
      <a href="#${k}" data-view="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[k]}</svg>${v.label}${k === 'messages' ? '<span class="badge" id="unread" hidden></span>' : ''}</a>`).join('');
    app.innerHTML = `<div class="shell">
      <aside class="side" id="side">
        <a class="brand" href="/"><img src="/assets/logo-light.webp" alt=""><span class="brand-name">CodeNoJutsu<small>Dashboard</small></span></a>
        <nav aria-label="Dashboard">${nav}</nav>
        <div class="side-foot"><strong>${esc(state.user.name)}</strong><span>${esc(state.user.email)} · ${state.user.role === 'admin' ? 'Owner' : 'Staff'}</span>
          <a class="side-btn" href="/" target="_blank" rel="noopener">View site</a><button type="button" class="side-btn" id="logout">Sign out</button></div>
      </aside>
      <div class="side-scrim" id="scrim" aria-hidden="true"></div>
      <div class="main">
        <div class="topbar">
          <button type="button" class="menu-btn" id="menu" aria-label="Open menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
          <div><nav class="crumbs" id="crumbs" aria-label="Breadcrumb"></nav><h1 id="title"></h1></div>
          <div class="actions" id="actions"></div>
        </div>
        <div id="view"></div>
      </div>
    </div>`;
    $('#logout').addEventListener('click', async () => { await api('auth/logout', { method: 'POST' }).catch(() => {}); state.user = null; renderAuth('login', { notice: 'You have signed out.' }); });
    $('#menu').addEventListener('click', () => $('#side').classList.toggle('open'));
    $('#scrim').addEventListener('click', () => $('#side').classList.remove('open'));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#side')?.classList.remove('open'); });
    $('#side').addEventListener('click', (e) => { if (e.target.closest('a[data-view]')) $('#side').classList.remove('open'); });
  }

  function setHead(title, actions = '') {
    $('#title').textContent = title;
    $('#crumbs').innerHTML = `<a href="/">Website</a><span class="sep">/</span><span aria-current="page">Dashboard</span>`;
    $('#actions').innerHTML = actions;
    document.title = `${title} | CodeNoJutsu Admin`;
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
    let v = location.hash.replace('#', '') || (state.user.role === 'admin' ? 'overview' : 'team');
    if (v === 'users') v = 'team';
    if (!allowed(v)) v = state.user.role === 'admin' ? 'overview' : 'team';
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
      setHead('Overview', '<a class="btn btn-dark" href="#projects" id="quick-add">Add Project</a>');
      const [o, acts] = await Promise.all([api('admin/overview'), api('admin/activity')]);
      view.innerHTML = `<div class="stats">
          <div class="stat"><b>${o.projects}</b><span>Projects on the site</span><br><a class="mini" href="#projects">Manage</a></div>
          <div class="stat"><b>${o.team}</b><span>Team members</span><br><a class="mini" href="#team">Manage</a></div>
          <div class="stat"><b>${o.unread}</b><span>Unread messages</span><br><a class="mini" href="#messages">Open</a></div>
          <div class="stat"><b>${o.staff}</b><span>Team with dashboard access</span><br><a class="mini" href="#team">Manage</a></div>
        </div>
        <div class="panel"><h2>Recent activity</h2><p class="sub">The latest things that happened on your dashboard.</p>
          ${actTable(acts.slice(0, 8))}<p style="margin-top:16px"><a class="mini" href="#activity">See All Activity</a></p></div>`;
      $('#quick-add').addEventListener('click', () => setTimeout(() => editProject(null), 50));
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
      view.innerHTML = `<p class="sub" style="color:var(--ink-65);margin-bottom:18px;font-size:14px">These people appear on the <a class="linkish" href="/team" target="_blank">Team page</a>. Lower order numbers show first.</p>` + (list.length ? `<div class="list">${list.map((m) => `
        <div class="row-item"><div class="thumb round">${m.image ? `<img src="${esc(m.image)}" alt="">` : esc(m.name.slice(0, 1))}</div>
          <div><h3>${esc(m.name)} <span class="pill">${esc(m.role || 'No role')}</span></h3><p>${esc(m.bio)}</p></div>
          <div class="acts"><button type="button" class="mini" data-edit="${m.id}">Edit</button><button type="button" class="mini danger" data-del="${m.id}">Remove</button></div>
        </div>`).join('')}</div>` : '<div class="empty">No team members yet.</div>');
      if (state.user.role === 'admin') {
        view.insertAdjacentHTML('beforeend', '<div class="panel access" id="access" style="margin-top:28px"><div class="loading">Loading…</div></div>');
        renderAccess($('#access')).catch((ex) => { $('#access').innerHTML = `<div class="notice">${esc(ex.message)}</div>`; });
      }
      $('.list, .empty', view)?.addEventListener('click', async (e) => {
        const ed = e.target.closest('[data-edit]');
        const del = e.target.closest('[data-del]');
        if (ed) editMember(list.find((m) => String(m.id) === ed.dataset.edit));
        if (del) {
          const m = list.find((x) => String(x.id) === del.dataset.del);
          if (await confirmBox(`Remove ${m.name}?`, 'They will no longer show on the Team page.', 'Remove')) {
            await api(`admin/team/${m.id}`, { method: 'DELETE' }).then(() => { toast('Team member removed'); route(); }).catch((ex) => toast(ex.message, true));
          }
        }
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
    },
  };

  const actRow = (a) => `<tr><td class="when">${when(a.created_at)}</td><td class="who">${esc(a.user_name)}</td><td>${esc(a.action)}${a.detail ? `<br><span style="color:var(--ink-45)">${esc(a.detail)}</span>` : ''}</td><td class="ip">${esc(a.ip)}</td></tr>`;
  const actTable = (rows) => (rows.length
    ? `<div class="table-wrap"><table class="log"><thead><tr><th>When</th><th>Who</th><th>What</th><th>IP</th></tr></thead><tbody>${rows.map(actRow).join('')}</tbody></table></div>`
    : '<div class="empty">Nothing yet.</div>');

  async function renderAccess(view) {
      const list = await api('admin/users');
      const badge = (u) => (u.status === 'active' ? '<span class="pill green">Active</span>' : u.status === 'invited' ? '<span class="pill amber">Invite sent</span>' : '<span class="pill red">Disabled</span>');
      view.innerHTML = `<div class="access-head"><div><h2>Dashboard access</h2><p class="sub">Team members you give access can sign in and manage this Team page only. You can reset their password, turn access off or remove it at any time.</p></div><button type="button" class="btn btn-dark" id="give">Give Access</button></div>
        <div class="list">${list.map((u) => `
        <div class="row-item"><div class="thumb round">${esc(u.name.slice(0, 1))}</div>
          <div><h3>${esc(u.name)} ${u.role === 'admin' ? '<span class="pill dark">Owner</span>' : '<span class="pill">Team</span>'} ${badge(u)}</h3><p>${esc(u.email)} · Last sign-in: ${when(u.last_login)}</p></div>
          <div class="acts">${u.id === state.user.id ? '<a class="mini" href="#account">Change my password</a>' : `
            <button type="button" class="mini" data-reset="${u.id}">${u.status === 'invited' ? 'New invite link' : 'Reset password'}</button>
            <button type="button" class="mini" data-toggle="${u.id}" data-dis="${u.status === 'disabled' ? 0 : 1}">${u.status === 'disabled' ? 'Turn on' : 'Turn off'}</button>
            <button type="button" class="mini danger" data-del="${u.id}">Remove</button>`}</div>
        </div>`).join('')}</div>`;
      $('#give', view).addEventListener('click', inviteUser);
      view.onclick = async (e) => {
        const rs = e.target.closest('[data-reset]');
        const tg = e.target.closest('[data-toggle]');
        const del = e.target.closest('[data-del]');
        try {
          if (rs) {
            const u = list.find((x) => String(x.id) === rs.dataset.reset);
            if (!await confirmBox(`Reset access for ${u.name}?`, u.status === 'invited' ? 'This makes a new invite link and cancels the old one.' : 'They will be signed out and need the new link to choose a password.', 'Create link', false)) return;
            const r = await api(`admin/users/${u.id}/reset`, { method: 'POST' });
            showLink(`Link for ${u.name}`, r.link, r.emailed);
            route();
          }
          if (tg) {
            await api(`admin/users/${tg.dataset.toggle}/status`, { method: 'POST', body: { disabled: tg.dataset.dis === '1' } });
            toast(tg.dataset.dis === '1' ? 'Access turned off' : 'Access turned on');
            route();
          }
          if (del) {
            const u = list.find((x) => String(x.id) === del.dataset.del);
            if (await confirmBox(`Remove ${u.name}'s access?`, 'They will lose access to the dashboard straight away. They stay on the Team page.', 'Remove')) {
              await api(`admin/users/${u.id}`, { method: 'DELETE' }); toast('Access removed'); route();
            }
          }
        } catch (ex) { toast(ex.message, true); }
      };
  }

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

  function inviteUser() {
    const d = drawer('Give dashboard access', `<p style="color:var(--ink-65);font-size:14px;line-height:1.6;margin-bottom:22px">They'll get a link to set their own password, then they can manage the Team page.</p>
      <form class="form" id="inv" novalidate>
        <div class="field"><label for="i-name">Name</label><input id="i-name" name="name" required></div>
        <div class="field"><label for="i-email">Email</label><input id="i-email" name="email" type="email" required></div>
        <div class="form-error" role="alert"></div>
        <button class="btn btn-dark" type="submit">Create Access Link</button>
      </form>`);
    bindForm($('#inv', d.el), async (data) => {
      const r = await api('admin/users', { method: 'POST', body: data });
      d.close();
      showLink(`Invite for ${data.name}`, r.link, r.emailed);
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
        ${!m && state.user.role === 'admin' ? '<div class="field"><label for="m-email">Email (optional)</label><input id="m-email" name="access_email" type="email" placeholder="Add it to let them sign in to the dashboard"><span class="hint">They get a link to set a password and can then manage the Team page.</span></div>' : ''}
        <div class="form-error" role="alert"></div>
        <button class="btn btn-dark" type="submit">${m ? 'Save Changes' : 'Add Member'}</button>
      </form>`);
    bindUpload(d.el, 900, (data) => { image = data; });
    bindForm($('#mf', d.el), async (f) => {
      const { access_email: accessEmail, ...fields } = f;
      await api(m ? `admin/team/${m.id}` : 'admin/team', { method: m ? 'PUT' : 'POST', body: { ...fields, image } });
      d.close();
      toast(m ? 'Team member saved' : 'Team member added');
      if (accessEmail && String(accessEmail).trim()) {
        try {
          const r = await api('admin/users', { method: 'POST', body: { name: fields.name, email: String(accessEmail).trim() } });
          showLink(`Access link for ${fields.name}`, r.link, r.emailed);
        } catch (ex) { toast(`Added to the team, but access wasn't created: ${ex.message}`, true); }
      }
      route();
    });
  }

  // ---------- boot ----------
  async function boot() {
    if (document.body.dataset.page === 'account') return renderAccountPage();
    try {
      const s = await api('auth/status', { allow401: true });
      if (s.setupRequired) return renderAuth('setup');
      if (!s.user) return renderAuth('login');
      state.user = s.user;
      renderShell();
      route();
      refreshUnread();
    } catch (ex) {
      app.innerHTML = authWrap(`<h1>Can't reach the server</h1><p>${esc(ex.message)}</p><button class="btn btn-dark" type="button" onclick="location.reload()">Try Again</button>`);
    }
  }
  boot();
})();
