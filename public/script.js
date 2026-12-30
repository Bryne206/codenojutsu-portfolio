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
    // Count from the moment the page started opening, so a slow start never makes it run past 7s.
    const DURATION = 7000;
    const bar = $('.loader-bar span');
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      loader.classList.add('done');
      document.documentElement.classList.remove('show-loader');
      setTimeout(() => loader.remove(), 800);
      revealVisible();
    };
    const tick = () => {
      const p = Math.min(1, performance.now() / DURATION);
      if (pct) pct.textContent = `${Math.round(p * 100)}%`;
      if (bar) bar.style.width = `${p * 100}%`;
      if (p < 1) requestAnimationFrame(tick); else finish();
    };
    setTimeout(finish, Math.max(0, DURATION - performance.now()));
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
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });
    $$('.nav a').forEach((a) => a.addEventListener('click', () => {
      document.body.classList.remove('menu-open');
      toggle.setAttribute('aria-expanded', 'false');
    }));
  }

  // ---------- Scroll reveal ----------
  const reveal = new IntersectionObserver((entries) => {
    // Hold reveals while the loading screen is up, so the animations play when people can see them.
    if (document.documentElement.classList.contains('show-loader')) return;
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  // Headings get a shuriken that flies across and uncovers the text.
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 0 L14.6 9.4 L24 12 L14.6 14.6 L12 24 L9.4 14.6 L0 12 L9.4 9.4 Z M12 10.2 A1.8 1.8 0 1 0 12 13.8 A1.8 1.8 0 1 0 12 10.2 Z"/></svg>';
  const HEADINGS = '.hero h1, .page-head h1, .section-head h2, .feature h2, .cta h2, .about-intro h1, .split h2, .faq .section-head h2';
  function armShuriken(root = document) {
    $$(HEADINGS, root).forEach((h) => {
      if (h.dataset.shuriken !== undefined) return;
      h.dataset.shuriken = '';
      if (!h.hasAttribute('data-reveal')) h.setAttribute('data-reveal', '');
      h.innerHTML = `<span class="shu-text">${h.innerHTML}</span><span class="shu-star">${STAR}</span>`;
    });
  }
  const observeReveals = (root = document) => {
    armShuriken(root);
    $$('[data-reveal]:not(.in)', root).forEach((el) => reveal.observe(el));
  };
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

  // ---------- Light / dark theme (light by default; dark only when the visitor picks it) ----------
  const root = document.documentElement;
  const netRGB = () => (root.getAttribute('data-theme') === 'dark' ? '237,237,237' : '23,23,23');
  const setTheme = (t, save) => {
    root.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = t === 'dark' ? '#0b0b0b' : '#ffffff';
    const b = $('#theme-toggle');
    if (b) b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
    if (save) try { localStorage.setItem('cnj-theme', t); } catch (e) { /* private mode */ }
  };
  setTheme(root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light', false);
  $('#theme-toggle')?.addEventListener('click', () => setTheme(root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true));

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
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) document.documentElement.classList.add('is-standalone');
  window.addEventListener('appinstalled', () => document.documentElement.classList.add('is-standalone'));
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const showInstallHelp = () => {
    const share = '<svg class="share-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
    const steps = isIOS
      ? `<li>Open this site in <b>Safari</b>.</li><li>Tap the <b>Share</b> button ${share} at the bottom of the screen.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>`
      : '<li>Open your browser menu (<b>⋮</b> or <b>⋯</b>).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Confirm, and CodeNoJutsu appears with your other apps.</li>';
    const el = document.createElement('div');
    el.className = 'install-sheet';
    el.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="Install the app"><h3><img src="/assets/icon-192.png" alt="">Install CodeNoJutsu</h3><ol>${steps}</ol><button type="button" class="btn btn-dark">Got It</button></div>`;
    const close = () => el.remove();
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('.btn')) close(); });
    document.body.appendChild(el);
  };
  const installBtn = $('#install-btn');
  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (!deferredPrompt) { showInstallHelp(); return; }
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
            ctx.strokeStyle = `rgba(${netRGB()},${0.09 * (1 - d / 150)})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        ctx.fillStyle = `rgba(${netRGB()},0.18)`;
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
        title: 'Felduf Pharmacy', category: 'E-commerce', featured: true, url: 'https://felduf-pharmacy.vercel.app', image: '/assets/felduf-v2.jpg',
        summary: 'A full online pharmacy for a shop in Offinso-Boamang. Customers browse medicines and medical equipment by category, pay with mobile money or card, send prescriptions and track their delivery, all from their phone.',
        tags: ['Next.js', 'React', 'Paystack'],
        specs: [
          { label: 'Payments', value: 'Mobile money, card and cash on delivery' },
          { label: 'Features', value: 'Prescriptions, quotes and order tracking' },
          { label: 'Built with', value: 'Next.js · React · Paystack' },
        ],
      },
      {"title": "FelAnn Real Estate", "category": "Real Estate", "url": "https://felann-realestate.vercel.app", "image": "/assets/felann-v2.jpg", "summary": "A website for homes to buy and rent across Ghana. Visitors tap a region on the map, browse homes priced in cedis and dollars, look inside, and book a viewing or list a home to sell. It also installs as an app.", "tags": ["Astro", "Interactive map", "Web app"], "specs": [], "sort": 2},
      {"title": "Gift Aesthetics Importation", "category": "E-commerce", "url": "https://gift-aesthetics-importation.vercel.app", "image": "/assets/gift-v2.jpg", "summary": "An online shop for an importer of home, beauty, fashion and tech goods. Shoppers buy what is already in stock or pre-order items to be brought in, then track their order.", "tags": ["Online shop", "Pre-orders", "Order tracking"], "specs": [], "sort": 3},
      {"title": "AJ Iron Gym", "category": "Fitness", "url": "https://gymproject-nine.vercel.app", "image": "/assets/gym-v2.jpg", "summary": "A website for a strength gym. Visitors load plates onto a bar to compare memberships, where each plate is the months on the plan, explore strength, cardio and coaching programs, and book a class.", "tags": ["Memberships", "Class booking", "Interactive"], "specs": [], "sort": 4},
      {"title": "Stormrex Eatery", "category": "Restaurant", "url": "https://stormrex-eatery.vercel.app", "image": "/assets/stormrex-v2.jpg", "summary": "A website for a Ghanaian eatery in Adenta. Guests see what is cooking each day, order jollof, banku or fufu for pickup or delivery, and reserve a table. Staff run orders, bookings and the menu from their own dashboard.", "tags": ["Next.js", "Online orders", "Bookings"], "specs": [], "sort": 5},
      {"title": "Didi Good Essentials", "category": "E-commerce", "url": "https://didigoodessentials.vercel.app", "image": "/assets/didigood-v2.jpg", "summary": "An online shop for a maker of soaps, bleach, disinfectants and cleaning tools. Shoppers browse by what they are cleaning, catch seasonal deals and fill a basket in Ghana cedis.", "tags": ["Online shop", "Basket", "Offers"], "specs": [], "sort": 6},
      {"title": "Eniola Dental Care", "category": "Healthcare", "url": "https://dentalproject-rho.vercel.app", "image": "/assets/eniola-v2.jpg", "summary": "A website for a dental group with clinics across Ghana. Patients explore treatments from check-ups to braces and implants, find the nearest clinic and book an appointment. It also installs as an app.", "tags": ["Appointments", "Clinic finder", "Web app"], "specs": [], "sort": 7},
      {"title": "VicAnn Grill & Burgers", "category": "Restaurant", "url": "https://vicann-grill-burgers.vercel.app", "image": "/assets/vicanngrill-v2.jpg", "summary": "A bold website for a burger grill in Adoato, open daily from 11am. Visitors flip through the menu, combos and gallery, read the story and find their way there. It also installs as an app.", "tags": ["Menu", "Combos", "Web app"], "specs": [], "sort": 8},
      {"title": "VicAnn Cafe", "category": "Restaurant", "url": "https://coffeecafe-plum.vercel.app", "image": "/assets/vicanncafe-v2.jpg", "summary": "A website for a coffee, bakery and breakfast spot. Guests build their own drink, add pastries to a cart, see the offers and book a table.", "tags": ["Menu", "Cart", "Table booking"], "specs": [], "sort": 9},
      { title: 'Wear Jesu', category: 'Fashion Store', url: 'https://wearjesu.vercel.app', image: '/assets/wearjesu-v2.jpg', summary: 'An online store for a faith-inspired clothing brand made in Ghana. Shoppers pay with mobile money and confirm orders on WhatsApp.', tags: ['Next.js', 'E-commerce', 'Mobile money'], specs: [] },
      { title: 'Rhema Foundation', category: 'Non-profit', url: 'https://outreachrhemafoundation.vercel.app', image: '/assets/rhema-v2.jpg', summary: 'A website for a Kumasi non-profit running school support, health outreach, food drives and skills training. Visitors can explore programmes, read field stories and donate by mobile money or card.', tags: ['Donations', 'Paystack', 'Non-profit'], specs: [] },
      {"title": "Brynegear", "category": "Concept", "url": "https://mouseproject.vercel.app", "image": "/assets/brynegear-v2.jpg", "summary": "A demo store for gaming and work mice, built to show what a product page can do. Visitors change the lighting, add weights, remap buttons and feel the difference DPI makes before they buy.", "tags": ["Demo store", "Product builder", "Interactive"], "specs": [], "sort": 12},
      {"title": "IronHorn Scripture", "category": "Concept", "url": "https://ironscriptureproject.vercel.app", "image": "/assets/ironscripture-v2.jpg", "summary": "An illustrated archive of a fictional world, the Iron Wastes. Readers move through its machines, relics and factions in a design inspired by old printed field guides.", "tags": ["Storytelling", "Illustration", "Archive"], "specs": [], "sort": 13},
    ],
    team: [{ name: 'Felix', role: 'Founder & Lead Developer', bio: 'Designs and builds every CodeNoJutsu project, from first sketch to launch.', image: '' }],
    profile: { image: '' },
  };

  const hostOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
  // Bundled screenshots ship as small WebP files.
  const img = (src) => src; // original JPG screenshots, full quality

  const shot = (p, cls = 'shot') => {
    const src = safeUrl(img(p.image));
    const url = safeUrl(p.url);
    const inner = `<div class="shot-bar"><i></i><i></i><i></i><em>${esc(hostOf(p.url) || p.title)}</em></div>${
      src ? `<img class="fade" src="${esc(src)}" alt="${esc(p.title)} screenshot" width="1200" height="617" decoding="async">` : '<div class="card-placeholder" style="margin:0;border:0;border-radius:0">No image yet</div>'}`;
    return url ? `<a href="${esc(url)}" target="_blank" rel="noopener" class="${cls}">${inner}</a>` : `<div class="${cls}">${inner}</div>`;
  };

  const card = (p, i = 0) => `
    <article class="card" data-reveal data-reveal-delay="${i % 2}">
      ${shot(p)}
      <p class="eyebrow">${esc(p.category)}</p>
      <h3>${esc(p.title)}.</h3>
      <p>${esc(p.summary)}</p>
      <div class="tags">${(p.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      ${safeUrl(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">View Project</a>` : ''}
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
          <a href="/contact" class="btn btn-ghost">Build Something Similar</a>
        </div>
      </div>
      <div data-reveal data-reveal-delay="1">${shot(p)}</div>
    </div>`;

  const initials = (n) => String(n || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
  const member = (m, i) => `
    <article class="member" data-reveal data-reveal-delay="${i % 3}">
      <div class="photo">${safeUrl(m.image) ? `<img class="fade" src="${esc(m.image)}" alt="${esc(m.name)}" decoding="async">` : `<span class="initials">${esc(initials(m.name))}</span>`}</div>
      <h3>${esc(m.name)}</h3>
      <p class="role">${esc(m.role)}</p>
      <p>${esc(m.bio)}</p>
      ${safeUrl(m.link) ? `<a class="btn btn-ghost btn-sm" href="${esc(m.link)}" target="_blank" rel="noopener">View Profile</a>` : ''}
    </article>`;

  function render(data) {
    const projects = data.projects || [];
    if (page === 'home') {
      const top = projects.find((p) => p.featured) || projects[0];
      const rest = projects.filter((p) => p !== top).slice(0, 3);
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
      const gallery = (data.gallery || []).filter((g) => safeUrl(g.image));
      const block = $('#gallery-block');
      if (block) {
        block.hidden = !gallery.length;
        // Whole photo is always shown (never cropped or stretched); a soft blurred copy fills the rest of the tile.
        $('#gallery').innerHTML = gallery.map((g, i) => {
          const { name, rest } = splitName(g);
          return `<figure class="gal" style="view-transition-name:gal-${i}"><img class="gal-bg" src="${esc(g.image)}" alt="" aria-hidden="true" decoding="async"><img class="gal-img fade" src="${esc(g.image)}" alt="${esc([name, rest].filter(Boolean).join(' ') || 'Team photo')}" decoding="async">${name || rest ? `<figcaption>${name ? `<b>${esc(name)}</b>` : ''}${rest ? `<span>${esc(rest)}</span>` : ''}</figcaption>` : ''}</figure>`;
        }).join('');
        startMosaic($('#gallery'));
        settleImages(block);
      }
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

  // Gallery captions: the team member's name shows in colour. Uses the name field when set,
  // otherwise picks the name off the front of the caption ("Mr Sammy is our PRO" -> "Mr Sammy").
  function splitName(g) {
    const caption = String(g.caption || '').trim();
    const person = String(g.person || '').trim();
    if (person) {
      const rest = caption.toLowerCase().startsWith(person.toLowerCase()) ? caption.slice(person.length).replace(/^[\s,:·-]+/, '') : caption;
      return { name: person, rest };
    }
    const m = /^((?:(?:Mr|Mrs|Ms|Miss|Dr|Sir|Madam)\.?\s+)?[A-Z][\w'-]*(?:\s+[A-Z][\w'-]*){0,2})(?=\s+(?:is|our|the|as|-|–|·|,)\b|\s*[,:·–-]|\s+[^\w\s])/u.exec(caption);
    if (m && /^(?:Mr|Mrs|Ms|Miss|Dr|Sir|Madam)\b/.test(m[1]) || (m && /\s+(?:is|as)\b/.test(caption.slice(m[1].length, m[1].length + 4)))) {
      return { name: m[1], rest: caption.slice(m[1].length).replace(/^[\s,:·–-]+/, '') };
    }
    return { name: '', rest: caption };
  }

  // Team gallery on large screens: a moving mosaic. Every 3 seconds the tile sizes shift along,
  // so a small photo grows into the wide or big one. Phones keep a calm two-column grid.
  let mosaicTimer = null;
  function startMosaic(grid) {
    clearInterval(mosaicTimer);
    const tiles = $$('.gal', grid);
    const wide = window.matchMedia('(min-width: 861px)');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const SIZES = ['big', '', 'wide', '', 'tall', '', '', 'wide', ''];
    let step = 0;
    let paused = false;
    let visible = true;
    const AREA = { big: 4, wide: 2, tall: 2, '': 1 };
    const apply = () => {
      const sizes = tiles.map((t, i) => (wide.matches && tiles.length >= 3 ? SIZES[(i + step) % SIZES.length] : ''));
      if (wide.matches && tiles.length >= 3) {
        // Fill whole rows of four, so the mosaic never ends with a gap.
        let total = sizes.reduce((n, z) => n + AREA[z], 0);
        for (let i = sizes.length - 1; i >= 0 && total % 4; i -= 1) if (!sizes[i]) { sizes[i] = 'wide'; total += 1; }
      }
      tiles.forEach((t, i) => {
        t.classList.remove('big', 'wide', 'tall');
        if (sizes[i]) t.classList.add(sizes[i]);
      });
    };
    grid.classList.toggle('mosaic', tiles.length >= 3);
    apply();
    if (tiles.length < 3) return;
    grid.addEventListener('mouseenter', () => { paused = true; });
    grid.addEventListener('mouseleave', () => { paused = false; });
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(grid);
    wide.addEventListener?.('change', apply);
    let ready = false;
    Promise.all($$('img.gal-img', grid).map((im) => (im.decode ? im.decode().catch(() => {}) : Promise.resolve()))).then(() => { ready = true; });
    mosaicTimer = setInterval(() => {
      if (!ready) return;
      if (!wide.matches || still.matches || paused || !visible || document.hidden) return;
      step = (step + SIZES.length - 1) % SIZES.length;
      if (document.startViewTransition) document.startViewTransition(apply); else apply();
    }, 3000);
  }

  // Fade images in once they have loaded, so nothing pops in half-drawn.
  const settleImages = (root = document) => $$('img.fade:not(.ready)', root).forEach((im) => {
    const done = () => im.classList.add('ready');
    if (im.complete && im.naturalWidth) done(); else { im.addEventListener('load', done, { once: true }); im.addEventListener('error', done, { once: true }); }
  });

  // Download every image the site uses up front (during the loading screen on first visit),
  // so pages switch instantly with no images popping in.
  const preloaded = new Set();
  function preloadImages(data) {
    const urls = [
      ...(data.projects || []).map((p) => img(p.image)),
      ...(data.team || []).map((m) => m.image),
      ...(data.gallery || []).map((g) => g.image),
      data.profile && data.profile.image,
    ].filter((u) => u && safeUrl(u) && !preloaded.has(u));
    urls.forEach((u) => {
      preloaded.add(u);
      const im = new Image();
      im.decoding = 'async';
      im.src = u;
    });
  }

  // Warm up the other pages too.
  ['/', '/about', '/work', '/team', '/contact'].forEach((href) => {
    if (href === location.pathname) return;
    const l = document.createElement('link');
    l.rel = 'prefetch';
    l.href = href;
    document.head.appendChild(l);
  });

  const CACHE_KEY = 'cnj-site-data';
  let cachedData = null;
  try { cachedData = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) { cachedData = null; }

  const draw = (data) => {
    if (['home', 'work', 'team', 'about'].includes(page)) render(data);
    settleImages();
  };

  // Show the last saved content straight away, then refresh it from the server.
  if (cachedData) { preloadImages(cachedData); draw(cachedData); } else if (page === 'team') {
    $('#team-grid').innerHTML = '<div class="member-skeleton"></div><div class="member-skeleton"></div><div class="member-skeleton"></div>';
  }
  fetch('/api/public/site', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((data) => {
      preloadImages(data);
      const fresh = JSON.stringify(data);
      if (!cachedData || fresh !== JSON.stringify(cachedData)) draw(data);
      try { localStorage.setItem(CACHE_KEY, fresh); } catch (e) { /* storage full or blocked */ }
    })
    .catch(() => { if (!cachedData) draw(FALLBACK); });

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
