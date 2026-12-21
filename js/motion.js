/* ==========================================================================
   motion.js - Bộ máy chuyển động RoomMate Hub v5.1 (Kinetic-Soft Engine)
   Tính năng: Count-up KPI, SVG Score Ring, Sliding Sidebar Pill, 3D Hero Tilt
   & Spotlight, Scroll Progress Bar, Scroll Reveal Observer, Magnetic CTA,
   Ripple, Shake, Pop, Canvas Confetti & User Motion Toggle
   ========================================================================== */

const __motionPrevNumbers = {};
let __confettiRaf = null;
let __scrollObserver = null;

function prefersReducedMotion() {
  if (document.body && document.body.classList.contains('reduce-motion')) return true;
  if (typeof state !== 'undefined' && state && state.theme && state.theme.motionEnabled === false) return true;
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function isFinePointerDesktop() {
  return !!(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Eased numeric count-up for KPI values (exact formatting on every frame)
 */
function animateCountUp(el, targetValue, formatter, key = '', duration = 480) {
  if (!el) return;
  const endVal = Number(targetValue) || 0;
  const startVal = (key && typeof __motionPrevNumbers[key] === 'number') ? __motionPrevNumbers[key] : 0;
  if (key) __motionPrevNumbers[key] = endVal;

  if (prefersReducedMotion() || startVal === endVal || duration <= 0) {
    el.textContent = formatter(endVal);
    return;
  }

  const startTime = performance.now();
  function step(now) {
    const progress = Math.min(1, (now - startTime) / duration);
    const eased = easeOutCubic(progress);
    const current = startVal + (endVal - startVal) * eased;
    el.textContent = formatter(current);
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      el.textContent = formatter(endVal);
    }
  }
  requestAnimationFrame(step);
}

/**
 * Animate all numeric KPI targets with [data-count-target] inside any container
 */
function animateCountTargetsIn(rootEl) {
  if (!rootEl) return;
  rootEl.querySelectorAll('[data-count-target]').forEach(el => {
    const target = Number(el.dataset.countTarget);
    const formatType = el.dataset.countFormat || 'vnd';
    const key = el.dataset.countKey || '';
    if (formatType === 'score') {
      if (target <= 0) el.textContent = '--';
      else animateCountUp(el, target, (v) => `${Math.round(v)}/100`, key, 500);
    } else if (formatType === 'int') {
      animateCountUp(el, target, (v) => String(Math.round(v)), key, 420);
    } else if (formatType === 'pct') {
      animateCountUp(el, target, (v) => `${Math.round(v)}%`, key, 460);
    } else if (formatType === 'star') {
      animateCountUp(el, target, (v) => `${v.toFixed(1)} / 5 ★`, key, 460);
    } else {
      animateCountUp(el, target, (v) => fmtVND(v), key, 480);
    }
  });
}

function animateDashboardKPIs() {
  animateCountTargetsIn(document.getElementById('kpiCards'));
}

/**
 * Animate AI Circular SVG Score Ring smoothly from 0 -> target score
 */
function animateAIScoreRing(scoreValue) {
  const circle = document.getElementById('aiScoreRingCircle');
  const numEl = document.getElementById('aiScoreRingValue');
  if (!circle) return;
  const r = Number(circle.getAttribute('r')) || 28;
  const circumference = 2 * Math.PI * r;
  circle.style.strokeDasharray = `${circumference}`;

  const pct = Math.max(0, Math.min(100, Number(scoreValue) || 0));
  const targetOffset = circumference * (1 - pct / 100);

  if (prefersReducedMotion()) {
    circle.style.strokeDashoffset = `${targetOffset}`;
    if (numEl) numEl.textContent = pct > 0 ? String(Math.round(pct)) : '--';
    return;
  }

  circle.style.transition = 'none';
  circle.style.strokeDashoffset = `${circumference}`;
  void circle.getBoundingClientRect();
  circle.style.transition = 'stroke-dashoffset 780ms cubic-bezier(0.22, 1, 0.36, 1)';
  circle.style.strokeDashoffset = `${targetOffset}`;

  if (numEl) {
    if (pct <= 0) numEl.textContent = '--';
    else animateCountUp(numEl, pct, (v) => String(Math.round(v)), 'ai_ring_score', 700);
  }
}

/**
 * Sliding Active Pill Indicator for Desktop Sidebar Nav
 */
function updateNavSlidingPill() {
  const nav = document.getElementById('desktopNav');
  if (!nav) return;
  let pill = nav.querySelector('.nav-sliding-pill');
  if (!pill) {
    pill = document.createElement('div');
    pill.className = 'nav-sliding-pill';
    pill.setAttribute('aria-hidden', 'true');
    nav.prepend(pill);
  }
  const activeBtn = nav.querySelector('.nav-btn.nav-active');
  if (!activeBtn || activeBtn.offsetHeight === 0) {
    pill.style.opacity = '0';
    nav.classList.remove('has-sliding-pill');
    return;
  }
  nav.classList.add('has-sliding-pill');
  pill.style.height = `${activeBtn.offsetHeight}px`;
  pill.style.transform = `translateY(${activeBtn.offsetTop}px)`;
  pill.style.opacity = '1';
}

/**
 * Unified 45ms stagger choreography for cards inside the newly activated tab
 */
function runStaggerReveal(panelEl) {
  if (!panelEl || prefersReducedMotion()) return;
  const items = panelEl.querySelectorAll(':scope > .card, :scope > .grid > .card, :scope > .grid > div > .card, .kpi-card');
  const seen = new Set();
  let idx = 0;
  items.forEach(el => {
    if (seen.has(el)) return;
    seen.add(el);
    el.classList.remove('motion-stagger-item');
    void el.offsetWidth;
    el.style.setProperty('--stagger-index', String(Math.min(idx, 7)));
    el.classList.add('motion-stagger-item');
    idx++;
  });
  observeScrollReveals(panelEl);
}

/**
 * Scroll-triggered reveal for list items below the fold (mobile & desktop safe)
 */
function observeScrollReveals(containerEl = document) {
  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return;
  if (!__scrollObserver) {
    __scrollObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('motion-scroll-visible');
          entry.target.classList.remove('motion-scroll-hidden');
          __scrollObserver.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -24px 0px', threshold: 0.05 });
  }

  const targets = containerEl.querySelectorAll('#expenseList > .card, #choresScheduleList > div, #notesList > div, #feedbackList > div, #activityHistory > div');
  const vh = window.innerHeight || 800;
  targets.forEach(el => {
    if (el.dataset.scrollBound) return;
    el.dataset.scrollBound = '1';
    const rect = el.getBoundingClientRect();
    // Only hide elements that are actually below the current viewport fold
    if (rect.top > vh - 20) {
      el.classList.add('motion-scroll-hidden');
      __scrollObserver.observe(el);
    }
  });
}

/**
 * Animate Auth Form entrance when switching between Login / Register / Forgot
 */
function animateAuthFormEnter(formEl) {
  if (!formEl || prefersReducedMotion()) return;
  formEl.classList.remove('auth-form-enter');
  void formEl.offsetWidth;
  formEl.classList.add('auth-form-enter');
}

/**
 * Tactile horizontal shake on form validation error
 */
function triggerShake(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('motion-shake');
  void el.offsetWidth;
  el.classList.add('motion-shake');
  setTimeout(() => el.classList.remove('motion-shake'), 420);
}

/**
 * Brief spring pop feedback on an element
 */
function triggerPop(el) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove('motion-pop');
  void el.offsetWidth;
  el.classList.add('motion-pop');
  setTimeout(() => el.classList.remove('motion-pop'), 380);
}

/**
 * Lightweight HTML5 Canvas Confetti celebration burst (auto-cleans after ~1.1s)
 */
function triggerConfetti(originEl = null) {
  if (prefersReducedMotion()) return;
  const old = document.getElementById('motionConfettiCanvas');
  if (old) old.remove();
  if (__confettiRaf) cancelAnimationFrame(__confettiRaf);

  const canvas = document.createElement('canvas');
  canvas.id = 'motionConfettiCanvas';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);

  let ox = w * 0.5;
  let oy = h * 0.36;
  if (originEl && typeof originEl.getBoundingClientRect === 'function') {
    const r = originEl.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      ox = r.left + r.width / 2;
      oy = r.top + r.height / 2;
    }
  }

  const cs = getComputedStyle(document.documentElement);
  const brand600 = cs.getPropertyValue('--brand-600').trim() || '#1d4ed8';
  const brand500 = cs.getPropertyValue('--brand-500').trim() || '#3b82f6';
  const accent = cs.getPropertyValue('--brand-accent').trim() || '#f97316';
  const palette = [brand600, brand500, accent, '#10b981', '#fbbf24', '#ec4899'];

  const count = w < 640 ? 28 : 46;
  const particles = [];
  for (let i = 0; i < count; i++) {
    const angle = (-Math.PI / 2) + (Math.random() - 0.5) * Math.PI * 1.45;
    const speed = 3.8 + Math.random() * 6.8;
    particles.push({
      x: ox,
      y: oy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2.0,
      size: 4 + Math.random() * 4.5,
      color: palette[i % palette.length],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.28,
      shape: i % 3 === 0 ? 'circle' : 'rect'
    });
  }

  const start = performance.now();
  const duration = 1100;

  function draw(now) {
    const elapsed = now - start;
    const progress = elapsed / duration;
    if (progress >= 1) {
      canvas.remove();
      __confettiRaf = null;
      return;
    }
    ctx.clearRect(0, 0, w, h);
    const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
    ctx.globalAlpha = alpha;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.22;
      p.vx *= 0.985;
      p.rot += p.vrot;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      }
      ctx.restore();
    }
    __confettiRaf = requestAnimationFrame(draw);
  }
  __confettiRaf = requestAnimationFrame(draw);
}

/**
 * Top Scroll Progress Bar
 */
function attachScrollProgressBar() {
  let bar = document.getElementById('motionScrollProgress');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'motionScrollProgress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.prepend(bar);
  }
  let ticking = false;
  const update = () => {
    ticking = false;
    if (prefersReducedMotion() || document.body.classList.contains('auth-locked')) {
      bar.classList.remove('visible');
      return;
    }
    const scrollTop = window.scrollY || document.documentElement.scrollTop || 0;
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    if (maxScroll < 60 || scrollTop < 8) {
      bar.classList.remove('visible');
      bar.style.transform = 'scaleX(0)';
      return;
    }
    const pct = Math.min(1, Math.max(0, scrollTop / maxScroll));
    bar.classList.add('visible');
    bar.style.transform = `scaleX(${pct.toFixed(4)})`;
  };
  window.addEventListener('scroll', () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(update);
    }
  }, { passive: true });
  window.addEventListener('resize', update, { passive: true });
}

/**
 * Delegated tactile ripple effect for .btn-primary buttons
 */
function attachRippleEffects() {
  document.addEventListener('pointerdown', (e) => {
    if (prefersReducedMotion()) return;
    const btn = e.target.closest('.btn-primary');
    if (!btn || btn.disabled) return;
    const rect = btn.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height);
    const ripple = document.createElement('span');
    ripple.className = 'motion-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    btn.appendChild(ripple);
    setTimeout(() => ripple.remove(), 550);
  }, { passive: true });
}

/**
 * Desktop-only 3D tilt + spotlight sheen on Hero Duty Banner
 */
function attachHeroSpotlight() {
  if (!isFinePointerDesktop()) return;

  document.addEventListener('pointermove', (e) => {
    if (prefersReducedMotion()) return;
    const hero = e.target.closest('.hero-duty-card');
    if (!hero) return;
    const rect = hero.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;   // 0..1
    const ny = (e.clientY - rect.top) / rect.height;   // 0..1
    const rotY = (nx - 0.5) * 6;   // -3deg .. +3deg
    const rotX = (0.5 - ny) * 5;   // -2.5deg .. +2.5deg
    hero.style.setProperty('--mx', `${(nx * 100).toFixed(1)}%`);
    hero.style.setProperty('--my', `${(ny * 100).toFixed(1)}%`);
    hero.style.setProperty('--rx', `${rotX.toFixed(2)}deg`);
    hero.style.setProperty('--ry', `${rotY.toFixed(2)}deg`);
    hero.classList.add('spotlight-active');
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    const hero = e.target.closest('.hero-duty-card');
    if (hero && !hero.contains(e.relatedTarget)) {
      hero.classList.remove('spotlight-active');
      hero.style.setProperty('--rx', '0deg');
      hero.style.setProperty('--ry', '0deg');
    }
  }, { passive: true });
}

/**
 * Subtle desktop-only magnetic hover pull on .btn-primary buttons (2.5px max)
 */
function attachMagneticButtons() {
  if (!isFinePointerDesktop()) return;

  document.addEventListener('pointermove', (e) => {
    if (prefersReducedMotion()) return;
    const btn = e.target.closest('.btn-primary');
    if (!btn || btn.disabled || btn.offsetWidth > 260) return;
    const rect = btn.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 5;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 4;
    btn.style.transform = `translate(${dx.toFixed(1)}px, ${(dy - 1).toFixed(1)}px)`;
    btn.dataset.magActive = '1';
  }, { passive: true });

  document.addEventListener('pointerout', (e) => {
    const btn = e.target.closest('.btn-primary');
    if (btn && btn.dataset.magActive && !btn.contains(e.relatedTarget)) {
      btn.style.transform = '';
      delete btn.dataset.magActive;
    }
  }, { passive: true });
}

function initMotionEvents() {
  attachScrollProgressBar();
  attachRippleEffects();
  attachHeroSpotlight();
  attachMagneticButtons();
  window.addEventListener('resize', () => {
    updateNavSlidingPill();
  }, { passive: true });
}
