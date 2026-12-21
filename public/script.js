// CodeNoJutsu site script: shared on every public page.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const page = document.body.dataset.page;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => (/^(https?:\/\/|\/|assets\/)/i.test(u || '') ? u : '');

  // ---------- Loading screen: 7 seconds, once per visit (shown again after 30 minutes away) ----------
  const loader = $('#loader');
  if (document.documentElement.classList.contains('show-loader') && loader) {
    const pct = $('#loader-pct');
    const start = performance.now();
    const DURATION = 7000;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / DURATION);
      if (pct) pct.textContent = `${Math.round(p * 100)}%`;
      if (p < 1) requestAnimationFrame(tick);
      else {
        loader.classList.add('done');
        document.documentElement.classList.remove('show-loader');
        setTimeout(() => loader.remove(), 800);
        revealVisible();
      }
    };
    requestAnimationFrame(tick);
  } else if (loader) {
    loader.remove();
  }

  // ---------- Header ----------
  const header = $('.site-header');
  const toggle = $('.menu-toggle');
  const onScroll = () => header && header.classList.toggle('scrolled', window.scrollY > 20);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  if (toggle) {
    toggle.addEventListener('click', () => {
      const open = document.body.classList.toggle('menu-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    $$('.nav a').forEach((a) => a.addEventListener('click', () => {
      document.body.classList.remove('menu-open');
      toggle.setAttribute('aria-expanded', 'false');
    }));
  }

  // ---------- Scroll reveal ----------
  const reveal = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  const observeReveals = (root = document) => $$('[data-reveal]:not(.in)', root).forEach((el) => reveal.observe(el));
  function revealVisible() {
    $$('[data-reveal]:not(.in)').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight && r.bottom > 0) el.classList.add('in');
    });
  }
  observeReveals();

  // ---------- Marquee ----------
  $$('.marquee').forEach((m) => {
    const track = $('.marquee-track', m);
    const clone = track.cloneNode(true);
    clone.setAttribute('aria-hidden', 'true');
    m.appendChild(clone);
  });

  const year = $('#year');
  if (year) year.textContent = new Date().getFullYear();

  // ---------- Hidden admin door: tap the footer logo 5 times ----------
  const footLogo = $('#footer-logo');
  if (footLogo) {
    let taps = 0;
    let timer;
    footLogo.addEventListener('click', () => {
      taps += 1;
      clearTimeout(timer);
      timer = setTimeout(() => { taps = 0; }, 1500);
      if (taps >= 5) {
        taps = 0;
        window.location.href = '/admin/';
      }
    });
  }

  // ---------- Installable app ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    document.documentElement.classList.add('can-install');
  });
  const installBtn = $('#install-btn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      await deferredPrompt.userChoice.catch(() => {});
      deferredPrompt = null;
      document.documentElement.classList.remove('can-install');
    });
  }

  // ---------- Hero background network (home only) ----------
  const canvas = $('#net');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w; let h; let nodes = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(90, (w * h) / 16000));
      nodes = Array.from({ length: count }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25,
      }));
    };
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 150) {
            ctx.strokeStyle = `rgba(23,23,23,${0.09 * (1 - d / 150)})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        ctx.fillStyle = 'rgba(23,23,23,0.18)';
        ctx.beginPath(); ctx.arc(a.x, a.y, 1.4, 0, Math.PI * 2); ctx.fill();
      }
    };
    const step = () => {
      nodes.forEach((n) => {
        n.x += n.vx; n.y += n.vy;
        if (n.x < 0 || n.x > w) n.vx *= -1;
        if (n.y < 0 || n.y > h) n.vy *= -1;
      });
      draw();
      requestAnimationFrame(step);
    };
    resize();
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => {
      // Mobile browsers fire resize when the address bar hides; only rebuild on real width changes.
      if (window.innerWidth !== lastW) { lastW = window.innerWidth; resize(); }
    });
    if (reduce) draw(); else requestAnimationFrame(step);
  }

  // ---------- Live content from the admin dashboard ----------
  const FALLBACK = {
    projects: [
      {
        title: 'Felduf Pharmacy', category: 'E-commerce', featured: true, url: 'https://felduf-pharmacy.vercel.app', image: '/assets/felduf.jpg',
        summary: 'A full online pharmacy for a shop in Offinso-Boamang. Customers browse medicines and medical equipment by category, pay with mobile money or card, send prescriptions and track their delivery, all from their phone.',
        tags: ['Next.js', 'React', 'Paystack'],
        specs: [
          { label: 'Payments', value: 'Mobile money, card and cash on delivery' },
          { label: 'Features', value: 'Prescriptions, quotes and order tracking' },
          { label: 'Built with', value: 'Next.js · React · Paystack' },
        ],
      },
      { title: 'Wear Jesu', category: 'Fashion Store', url: 'https://wearjesu.netlify.app', image: '/assets/wearjesu.jpg', summary: 'An online store for a faith-inspired clothing brand made in Ghana. Shoppers pay with mobile money and confirm orders on WhatsApp.', tags: ['Next.js', 'E-commerce', 'Mobile money'], specs: [] },
      { title: 'Rhema Foundation', category: 'Non-profit', url: 'https://outreachrhemafoundation.vercel.app', image: '/assets/rhema.jpg', summary: 'A website for a Kumasi non-profit running school support, health outreach, food drives and skills training. Visitors can explore programmes, read field stories and donate by mobile money or card.', tags: ['Donations', 'Paystack', 'Non-profit'], specs: [] },
    ],
    team: [{ name: 'Felix', role: 'Founder & Lead Developer', bio: 'Designs and builds every CodeNoJutsu project, from first sketch to launch.', image: '' }],
    profile: { image: '' },
  };

  const hostOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
  const img = (src) => (src && src);

  const shot = (p, cls = 'shot') => {
    const src = safeUrl(img(p.image));
    const url = safeUrl(p.url);
    const inner = `<div class="shot-bar"><i></i><i></i><i></i><em>${esc(hostOf(p.url) || p.title)}</em></div>${
      src ? `<img src="${esc(src)}" alt="${esc(p.title)} screenshot" loading="lazy">` : '<div class="card-placeholder" style="margin:0;border:0;border-radius:0">No image yet</div>'}`;
    return url ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="${cls}">${inner}</a>` : `<div class="${cls}">${inner}</div>`;
  };

  const card = (p, i = 0) => `
    <article class="card" data-reveal data-reveal-delay="${i % 2}">
      ${shot(p)}
      <p class="eyebrow">${esc(p.category)}</p>
      <h3>${esc(p.title)}.</h3>
      <p>${esc(p.summary)}</p>
      <div class="tags">${(p.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      ${safeUrl(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" class="text-link">View project <span class="arrow">↗</span></a>` : ''}
    </article>`;

  const featured = (p) => `
    <div class="feature">
      <div>
        <p class="eyebrow" data-reveal>Featured Project &nbsp;·&nbsp; ${esc(p.category)}</p>
        <h2 class="h2" data-reveal>${esc(p.title)}.</h2>
        <p class="lead" data-reveal>${esc(p.summary)}</p>
        ${(p.specs || []).length ? `<div class="specs" data-reveal>${p.specs.map((s) => `<div class="spec"><span>${esc(s.label)}</span><span>${esc(s.value)}</span></div>`).join('')}</div>` : ''}
        <div class="feature-actions" data-reveal>
          ${safeUrl(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" class="btn btn-dark">Visit Live Site</a>` : ''}
          <a href="/contact" class="text-link">Build something similar <span class="arrow">↗</span></a>
        </div>
      </div>
      <div data-reveal data-reveal-delay="1">${shot(p)}</div>
    </div>`;

  const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const member = (m, i) => `
    <article class="member" data-reveal data-reveal-delay="${i % 3}">
      <div class="photo">${safeUrl(m.image) ? `<img src="${esc(m.image)}" alt="${esc(m.name)}" loading="lazy">` : `<span class="initials">${esc(initials(m.name))}</span>`}</div>
      <h3>${esc(m.name)}</h3>
      <p class="role">${esc(m.role)}</p>
      <p>${esc(m.bio)}</p>
      ${safeUrl(m.link) ? `<a class="text-link" href="${esc(m.link)}" target="_blank" rel="noopener">Profile <span class="arrow">↗</span></a>` : ''}
    </article>`;

  function render(data) {
    const projects = data.projects || [];
    if (page === 'home') {
      const top = projects.find((p) => p.featured) || projects[0];
      const rest = projects.filter((p) => p !== top).slice(0, 4);
      $('#featured').innerHTML = top ? featured(top) : '';
      $('#project-cards').innerHTML = rest.map(card).join('');
    }
    if (page === 'work') {
      const cats = ['All', ...new Set(projects.map((p) => p.category).filter(Boolean))];
      const bar = $('#filters');
      const grid = $('#all-projects');
      const show = (cat) => {
        const list = cat === 'All' ? projects : projects.filter((p) => p.category === cat);
        grid.innerHTML = list.length ? list.map(card).join('') : '<p class="empty-note">No projects here yet.</p>';
        $$('button', bar).forEach((b) => b.classList.toggle('on', b.dataset.cat === cat));
        $$('button', bar).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
        observeReveals(grid);
        revealVisible();
      };
      bar.innerHTML = cats.length > 2 ? cats.map((c) => `<button type="button" data-cat="${esc(c)}">${esc(c)}</button>`).join('') : '';
      bar.onclick = (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.cat); };
      show('All');
    }
    if (page === 'team') {
      const team = data.team || [];
      $('#team-grid').innerHTML = team.length ? team.map(member).join('') : '<p class="empty-note">The team will appear here soon.</p>';
    }
    if (page === 'about') {
      const src = safeUrl(data.profile && data.profile.image);
      if (src) {
        const el = $('#portrait');
        el.src = src;
        el.hidden = false;
        $('#portrait-ph').hidden = true;
      }
    }
    observeReveals();
    if (!document.documentElement.classList.contains('show-loader')) revealVisible();
  }

  if (['home', 'work', 'team', 'about'].includes(page)) {
    if (page === 'team') $('#team-grid').innerHTML = '<div class="member-skeleton"></div><div class="member-skeleton"></div><div class="member-skeleton"></div>';
    fetch('/api/public/site', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(render)
      .catch(() => render(FALLBACK));
  }

  // ---------- Contact form ----------
  const form = $('#contact-form');
  if (form) {
    const err = $('#contact-error');
    const btn = $('#contact-send');
    const showError = (msg) => { err.textContent = msg; err.classList.add('show'); };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.classList.remove('show');
      const data = Object.fromEntries(new FormData(form).entries());
      data.name = (data.name || '').trim();
      data.email = (data.email || '').trim();
      data.message = (data.message || '').trim();
      if (!data.name) return showError('Please tell me your name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return showError('Please enter a valid email address so I can reply.');
      if (data.message.length < 5) return showError('Please add a short message about your project.');
      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span> Sending…';
      try {
        const res = await fetch('/api/contact', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error || 'Could not send right now.');
        $('#success-name').textContent = data.name.split(' ')[0];
        $('#success-email').textContent = data.email;
        form.hidden = true;
        const ok = $('#contact-success');
        ok.classList.add('show');
        ok.focus();
        let left = 8;
        const note = $('#redirect-note');
        const t = setInterval(() => {
          left -= 1;
          note.textContent = `Taking you back in ${left} second${left === 1 ? '' : 's'}…`;
          if (left <= 0) { clearInterval(t); window.location.href = '/'; }
        }, 1000);
      } catch (ex) {
        showError(ex.message === 'Failed to fetch' ? 'You seem to be offline. Please check your connection and try again.' : ex.message);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Send Message';
      }
    });
  }
})();
