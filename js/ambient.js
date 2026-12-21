/* ==========================================================================
   ambient.js - Hiệu ứng nền nhẹ nhàng cho Dashboard (Mưa mỏng, Sao, Cầu vồng)
   ========================================================================== */

(function () {
  const AMBIENT_KEY = 'roommate_hub_ambient_v1';
  const VALID_EFFECTS = ['rain', 'stars', 'rainbow', 'off'];
  let currentEffect = 'rain';
  let canvas = null;
  let ctx = null;
  let layer = null;
  let rafId = null;
  let particles = [];
  let width = 0;
  let height = 0;

  function loadEffect() {
    try {
      const saved = localStorage.getItem(AMBIENT_KEY);
      if (saved && VALID_EFFECTS.includes(saved)) return saved;
    } catch (e) {}
    return 'rain';
  }

  function saveEffect(eff) {
    try {
      localStorage.setItem(AMBIENT_KEY, eff);
    } catch (e) {}
  }

  function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initParticles();
  }

  function initParticles() {
    particles = [];
    if (currentEffect === 'rain') {
      const count = Math.min(55, Math.max(28, Math.floor(width / 28)));
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          len: 10 + Math.random() * 14,
          speed: 2.2 + Math.random() * 2.2,
          drift: -0.45 - Math.random() * 0.25,
          alpha: 0.14 + Math.random() * 0.16
        });
      }
    } else if (currentEffect === 'stars') {
      const count = Math.min(60, Math.max(30, Math.floor((width * height) / 22000)));
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          r: 1.0 + Math.random() * 1.9,
          phase: Math.random() * Math.PI * 2,
          speed: 0.012 + Math.random() * 0.018,
          driftY: -0.06 - Math.random() * 0.08
        });
      }
    }
  }

  function drawFrame() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    const isDark = document.body.classList.contains('dark-mode');

    if (currentEffect === 'rain') {
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      for (const p of particles) {
        ctx.strokeStyle = isDark
          ? `rgba(186, 230, 253, ${p.alpha})`
          : `rgba(71, 95, 119, ${p.alpha})`;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.drift * 4, p.y + p.len);
        ctx.stroke();

        p.y += p.speed;
        p.x += p.drift;
        if (p.y > height + 20) {
          p.y = -20 - Math.random() * 60;
          p.x = Math.random() * (width + 40);
        }
        if (p.x < -20) p.x = width + 20;
      }
    } else if (currentEffect === 'stars') {
      for (const p of particles) {
        p.phase += p.speed;
        const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase));
        ctx.fillStyle = isDark
          ? `rgba(254, 243, 199, ${twinkle * 0.85})`
          : `rgba(180, 146, 86, ${twinkle * 0.45})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();

        // Tiny cross glint on larger stars
        if (p.r > 2.0 && twinkle > 0.65) {
          ctx.strokeStyle = isDark
            ? `rgba(255, 251, 235, ${twinkle * 0.5})`
            : `rgba(180, 146, 86, ${twinkle * 0.28})`;
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(p.x - p.r * 2.2, p.y);
          ctx.lineTo(p.x + p.r * 2.2, p.y);
          ctx.moveTo(p.x, p.y - p.r * 2.2);
          ctx.lineTo(p.x, p.y + p.r * 2.2);
          ctx.stroke();
        }

        p.y += p.driftY;
        if (p.y < -10) {
          p.y = height + 10;
          p.x = Math.random() * width;
        }
      }
    }

    if (currentEffect === 'rain' || currentEffect === 'stars') {
      rafId = requestAnimationFrame(drawFrame);
    }
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (ctx) ctx.clearRect(0, 0, width, height);
  }

  function updateButtons() {
    document.querySelectorAll('[data-ambient-effect]').forEach(btn => {
      const active = btn.dataset.ambientEffect === currentEffect;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function setEffect(eff) {
    if (!VALID_EFFECTS.includes(eff)) eff = 'off';
    currentEffect = eff;
    saveEffect(eff);
    if (layer) layer.setAttribute('data-effect', eff);
    updateButtons();
    stopLoop();

    const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced && (eff === 'rain' || eff === 'stars')) return;

    if (eff === 'rain' || eff === 'stars') {
      initParticles();
      drawFrame();
    }
  }

  function initAmbient() {
    if (document.getElementById('ambientLayer')) return;
    layer = document.createElement('div');
    layer.id = 'ambientLayer';
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = `<div class="ambient-rainbow"></div><canvas id="ambientCanvas"></canvas>`;
    document.body.prepend(layer);

    canvas = document.getElementById('ambientCanvas');
    ctx = canvas.getContext('2d');

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopLoop();
      } else if (currentEffect === 'rain' || currentEffect === 'stars') {
        const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (!prefersReduced) drawFrame();
      }
    });
    resize();

    document.querySelectorAll('[data-ambient-effect]').forEach(btn => {
      btn.addEventListener('click', () => setEffect(btn.dataset.ambientEffect));
    });

    setEffect(loadEffect());
  }

  window.setAmbientEffect = setEffect;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAmbient);
  } else {
    initAmbient();
  }
})();
