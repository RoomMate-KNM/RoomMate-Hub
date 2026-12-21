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
