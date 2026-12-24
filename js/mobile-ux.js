/* ==========================================================================
   mobile-ux.js - Mobile Keyboard Docking, Anti-Zoom & iOS Safe Scrolling
   Ensures focused inputs stay right above the mobile keyboard and never get
   trapped behind #mobileNav or iOS Safari's bottom URL toolbar.
   ========================================================================== */

(function initMobileKeyboardUX() {
  const MOBILE_BP = 1024;
  let activeEl = null;
  let activeDock = null;
  let blurTimer = null;
  let scrollTimer = null;

  function isMobileViewport() {
    return window.innerWidth < MOBILE_BP;
  }

  function isTextInput(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    if (tag === 'TEXTAREA') return true;
    if (tag === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      return !['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color', 'range', 'hidden'].includes(type);
    }
    return false;
  }

  function updateVisualViewportVars() {
    const root = document.documentElement.style;
    if (!isMobileViewport()) {
      root.setProperty('--vv-bottom', '0px');
      root.setProperty('--vv-height', `${window.innerHeight}px`);
      document.body.classList.remove('mobile-kb-open');
      clearDock();
      return;
    }

    const vv = window.visualViewport;
    if (vv) {
      // Distance between layout viewport bottom and visual viewport bottom (keyboard height on iOS Safari)
      const kbOffset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      root.setProperty('--vv-bottom', `${kbOffset}px`);
      root.setProperty('--vv-height', `${Math.round(vv.height)}px`);
      if (kbOffset > 90 && activeEl) {
        document.body.classList.add('mobile-kb-open');
      }
    } else {
      root.setProperty('--vv-bottom', '0px');
      root.setProperty('--vv-height', `${window.innerHeight}px`);
    }
  }

  function clearDock() {
    if (activeDock) {
      activeDock.classList.remove('is-kb-docked');
      activeDock = null;
    }
  }

  function keepElementVisible(el) {
    if (!el || !isMobileViewport()) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (!document.body.contains(el)) return;
      // If inside a docked chat composer, scroll the message feed to bottom instead
      if (activeDock) {
        const feedId = activeDock.dataset.mobileDockFeed;
        const feed = feedId ? document.getElementById(feedId) : null;
        if (feed) {
          feed.scrollTop = feed.scrollHeight;
        }
        return;
      }
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      } catch (_) {
        el.scrollIntoView(false);
      }
    }, 200);
  }

  document.addEventListener('focusin', (e) => {
    const target = e.target;
    if (!isMobileViewport() || !isTextInput(target)) return;

    clearTimeout(blurTimer);
    activeEl = target;
    document.body.classList.add('mobile-kb-open');

    // Check if this input belongs to a dockable chat composer bar
    const dockWrap = target.closest('[data-mobile-dock-composer]');
    if (dockWrap) {
      if (activeDock && activeDock !== dockWrap) {
        activeDock.classList.remove('is-kb-docked');
      }
      activeDock = dockWrap;
      activeDock.classList.add('is-kb-docked');
    } else {
      clearDock();
    }

    updateVisualViewportVars();
    keepElementVisible(target);
  });

  document.addEventListener('focusout', () => {
    if (!isMobileViewport()) return;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      const current = document.activeElement;
      if (isTextInput(current)) return;

      activeEl = null;
      clearDock();
      document.body.classList.remove('mobile-kb-open');
      document.documentElement.style.setProperty('--vv-bottom', '0px');

      // Reset any stray horizontal drift after iOS keyboard dismissal
      if (window.scrollX !== 0) {
        window.scrollTo({ left: 0, top: window.scrollY, behavior: 'auto' });
      }
    }, 140);
  });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      updateVisualViewportVars();
      if (activeEl) keepElementVisible(activeEl);
    });
    window.visualViewport.addEventListener('scroll', updateVisualViewportVars);
  }

  window.addEventListener('resize', updateVisualViewportVars);
  window.addEventListener('orientationchange', () => {
    setTimeout(updateVisualViewportVars, 250);
  });

  updateVisualViewportVars();
})();

(function initSmoothMobileNavScroll() {
  const MOBILE_BP = 1024;
  const TOP_PIN_THRESHOLD = 28;      // Luôn hiện thanh menu khi ở gần đỉnh trang
  const HIDE_AFTER_Y = 44;           // Chỉ bắt đầu ẩn sau khi cuộn qua 44px
  const DOWN_HIDE_DISTANCE = 20;     // Cuộn xuống liên tục >= 20px -> lướt xuống ẩn
  const UP_SHOW_DISTANCE = 12;       // Cuộn lên liên tục >= 12px -> trồi lên ngay
  const JITTER_EPSILON = 2;          // Bỏ qua rung lắc nhỏ dưới 2px

  let lastY = Math.max(0, window.scrollY || window.pageYOffset || 0);
  let downAccum = 0;
  let upAccum = 0;
  let isHidden = false;
  let rafId = 0;

  function getNav() {
    return document.getElementById('mobileNav');
  }

  function setNavHidden(hidden) {
    const nav = getNav();
    if (!nav) return;
    if (isHidden === hidden) return;
    isHidden = hidden;
    nav.classList.toggle('nav-scroll-hidden', hidden);
    nav.setAttribute('aria-hidden', hidden ? 'true' : 'false');
  }

  function resetNavVisible() {
    downAccum = 0;
    upAccum = 0;
    lastY = Math.max(0, window.scrollY || window.pageYOffset || 0);
    setNavHidden(false);
  }

  function onScrollFrame() {
    rafId = 0;
    if (window.innerWidth >= MOBILE_BP) {
      if (isHidden) resetNavVisible();
      return;
    }

    // Nếu bàn phím đang mở thì để CSS body.mobile-kb-open xử lý
    if (document.body.classList.contains('mobile-kb-open')) {
      return;
    }

    const docEl = document.documentElement;
    const rawY = window.scrollY || window.pageYOffset || docEl.scrollTop || 0;
    const maxScroll = Math.max(0, docEl.scrollHeight - window.innerHeight);

    // Chống hiệu ứng bật đàn hồi (rubber-band bounce) ở đỉnh/đáy iOS
    if (rawY < 0) {
      resetNavVisible();
      return;
    }
    const y = Math.min(rawY, maxScroll);

    // Ở đỉnh trang hoặc trang ngắn không cần cuộn -> luôn hiện thanh menu
    if (y <= TOP_PIN_THRESHOLD || maxScroll <= 40) {
      resetNavVisible();
      return;
    }

    // Chạm sát đáy trang -> giữ trạng thái ẩn nếu đang cuộn xuống (tránh bật ngược hiện đè nội dung cuối)
    if (rawY >= maxScroll - 2 && isHidden) {
      lastY = y;
      return;
    }

    const delta = y - lastY;
    lastY = y;
    if (Math.abs(delta) < JITTER_EPSILON) return;

    if (delta > 0) {
      // Đang vuốt màn hình xuống -> lướt thanh menu xuống ẩn
      upAccum = 0;
      downAccum += delta;
      if (!isHidden && y > HIDE_AFTER_Y && downAccum >= DOWN_HIDE_DISTANCE) {
        setNavHidden(true);
        downAccum = 0;
      }
    } else {
      // Đang vuốt màn hình lên -> trồi thanh menu lên mượt mà
      downAccum = 0;
      upAccum += -delta;
      if (isHidden && upAccum >= UP_SHOW_DISTANCE) {
        setNavHidden(false);
        upAccum = 0;
      }
    }
  }

  function scheduleScrollCheck() {
    if (!rafId) {
      rafId = window.requestAnimationFrame(onScrollFrame);
    }
  }

  window.addEventListener('scroll', scheduleScrollCheck, { passive: true });
  window.addEventListener('resize', () => {
    if (window.innerWidth >= MOBILE_BP) {
      resetNavVisible();
    }
  }, { passive: true });

  // Khi bấm chuyển tab -> tự động trồi thanh menu lên nhẹ nhàng
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('[data-tab]')) {
      setTimeout(resetNavVisible, 60);
    }
  }, { passive: true });
})();



(function initMobileNavSwipeHint() {
  const bind = () => {
    const scroller = document.getElementById('mobileNavScroll');
    const hint = document.getElementById('mobileNavSwipeHint');
    if (!scroller || !hint || hint.__bound) return;
    hint.__bound = true;
    const syncHint = () => {
      const atEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 10;
      hint.style.opacity = atEnd ? '0' : '1';
      hint.style.pointerEvents = atEnd ? 'none' : 'auto';
    };
    scroller.addEventListener('scroll', syncHint, { passive: true });
    window.addEventListener('resize', syncHint, { passive: true });
    hint.addEventListener('click', () => {
      scroller.scrollBy({ left: 160, behavior: 'smooth' });
    });
    setTimeout(syncHint, 200);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
