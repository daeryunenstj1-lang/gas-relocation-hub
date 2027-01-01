/**
 * My Glass App OS — SF Line SVG Icon Pack & Responsive Scroll-Compact Dock Engine
 * (glass-dock-kit.js)
 *
 * - UI 컬러 이모티콘 0개: 모든 아이콘을 통일된 Apple SF 단색 라인 SVG(.sf-ico)로 렌더링
 * - 전 탭 + 내부 스크롤 + iframe(postMessage) 통합 즉각 축소 엔진
 *   (y > 10 이후 아래로 10px 스크롤 시 축소 / 위로 14px 또는 최상단 복원)
 * - 모바일 가상 키보드 열림(body.kb-open) 감지 및 하단 플로팅 알약 자동 숨김
 */
(function (global) {
  'use strict';

  const SF_ICONS = {
    board: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 10h18M9 10v10M15 10v10"/></svg>',
    calendar: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>',
    folder: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
    shieldCheck: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 2.5 4.5 5.5v6c0 5 3.3 8.8 7.5 10 4.2-1.2 7.5-5 7.5-10v-6L12 2.5Z"/><path d="M9.2 12.2 11.2 14.2 15.2 9.8"/></svg>',
    sliders: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/></svg>',
    more: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.8"/><rect x="14" y="3" width="7" height="7" rx="1.8"/><rect x="3" y="14" width="7" height="7" rx="1.8"/><rect x="14" y="14" width="7" height="7" rx="1.8"/></svg>',
    menu: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    plus: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M5 12h14"/></svg>',
    search: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    lock: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    unlock: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.6-1.6"/></svg>',
    download: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    upload: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 15V3m0 0-4 4m4-4 4 4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    paperclip: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg>',
    file: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/></svg>',
    note: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    chevronDown: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
    chevronUp: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m18 15-6-6-6 6"/></svg>',
    chevronRight: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
    chevronLeft: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
    check: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    x: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    rotateCcw: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
    smartphone: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18h2"/></svg>',
    table: '<svg class="sf-ico" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16"/></svg>',
    list: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    clock: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    mapPin: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    trash: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M6 6l1 14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-14"/></svg>',
    bolt: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
    layers: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/></svg>',
    alertCircle: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5M12 16.2h.01"/></svg>',
    checkCircle: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="m8.8 12.2 2.2 2.2 4.2-4.6"/></svg>',
    link: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7.1-7.1L11.2 4.7"/><path d="M14 11a5 5 0 0 0-7.1 0L4.1 13.8a5 5 0 0 0 7.1 7.1l1.6-1.6"/></svg>',
    sun: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    info: '<svg class="sf-ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
    arrowUp: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="m12 19V5m0 0-6 6m6-6 6 6"/></svg>',
    arrowDown: '<svg class="sf-ico" viewBox="0 0 24 24"><path d="M12 5v14m0 0-6-6m6 6 6-6"/></svg>',
  };

  function ico(name, extraClass) {
    const svg = SF_ICONS[name] || SF_ICONS.info;
    if (!extraClass) return svg;
    return svg.replace('class="sf-ico"', `class="sf-ico ${extraClass}"`);
  }

  /**
   * 전 탭 + 내부 스크롤 + iframe 통합 하단바 즉각 축소 엔진
   * - isMobileDockActive(): 모바일 하단 독이 활성화된 상태인지 외부에서 판단 가능 (화면 방향 잠금과 완벽 연동)
   */
  function initResponsiveFloatingDock(dockRootEl, options = {}) {
    const downThreshold = options.downThreshold ?? 10;
    const upThreshold = options.upThreshold ?? 14;
    const topResetY = options.topResetY ?? 10;
    const isDockActive = typeof options.isDockActive === 'function'
      ? options.isDockActive
      : () => (window.innerWidth || 0) < 960;

    let lockUntil = 0;
    let accDelta = 0;
    let lastWinY = window.scrollY || 0;
    let ticking = false;

    function setCompact(compact) {
      if (!dockRootEl) return;
      const flag = Boolean(compact);
      if (flag && typeof options.onCompact === 'function') options.onCompact();
      dockRootEl.classList.toggle('is-compact', flag);
      document.body.classList.toggle('nav-compact', flag);
    }

    function applyDelta(y, dy) {
      if (!isDockActive()) {
        setCompact(false);
        return;
      }
      if (Date.now() < lockUntil) return;
      const curY = Math.max(0, Number(y) || 0);
      const delta = Number(dy) || 0;
      if (curY <= topResetY) {
        accDelta = 0;
        setCompact(false);
        return;
      }
      if (Math.abs(delta) < 0.5) return;
      if ((delta > 0 && accDelta < 0) || (delta < 0 && accDelta > 0)) accDelta = 0;
      accDelta += delta;
      if (accDelta >= downThreshold && curY > topResetY) {
        accDelta = 0;
        setCompact(true);
      } else if (accDelta <= -upThreshold) {
        accDelta = 0;
        setCompact(false);
      }
    }

    window.addEventListener('scroll', () => {
      if (!isDockActive() || ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const y = Math.max(0, window.scrollY || 0);
        const dy = y - lastWinY;
        lastWinY = y;
        applyDelta(y, dy);
      });
    }, { passive: true });

    const innerMap = new WeakMap();
    document.addEventListener('scroll', (ev) => {
      if (!isDockActive()) return;
      const t = ev.target;
      if (!(t instanceof HTMLElement)) return;
      if (t.closest('.mobile-dock-sheet, .glass-overlay, .drawer, .gcal-drawer, .gcal-modal, .filter-bar, .gcal-top, .desktop-top-tabs')) return;
      const hasV = t.scrollHeight > t.clientHeight + 20;
      const hasH = t.scrollWidth > t.clientWidth + 24;
      if (!hasV && !hasH) return;
      const curTop = Math.max(0, t.scrollTop || 0);
      const curLeft = Math.max(0, t.scrollLeft || 0);
      const prev = innerMap.has(t) ? innerMap.get(t) : { top: curTop, left: curLeft };
      innerMap.set(t, { top: curTop, left: curLeft });
      const dy = curTop - prev.top;
      const dx = curLeft - prev.left;
      if (hasV && Math.abs(dy) >= 0.5) {
        applyDelta(curTop, dy);
      } else if (hasH && Math.abs(dx) > 16 && curLeft > 36) {
        setCompact(true);
      } else if (curTop <= topResetY && curLeft <= 10) {
        setCompact(false);
      }
    }, { capture: true, passive: true });

    window.addEventListener('message', (ev) => {
      const d = ev && ev.data;
      if (d && d.type === 'APP_DOCK_SCROLL') applyDelta(d.y, d.dy);
    });

    // 모바일 가상 키보드 열림(body.kb-open) 감지 -> 하단 플로팅 바 자동 숨김
    function syncKeyboardState() {
      const ae = document.activeElement;
      const isTextInput = !!(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') && !['checkbox', 'radio', 'button', 'submit'].includes(ae.type));
      let vvShrank = false;
      if (window.visualViewport) {
        vvShrank = window.visualViewport.height < window.innerHeight * 0.78;
      }
      document.body.classList.toggle('kb-open', isDockActive() && (vvShrank || (isTextInput && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent))));
    }
    document.addEventListener('focusin', syncKeyboardState);
    document.addEventListener('focusout', () => setTimeout(syncKeyboardState, 120));
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncKeyboardState);
    }

    return {
      setCompact,
      resetOnTabChange() {
        lockUntil = Date.now() + 180;
        accDelta = 0;
        setCompact(false);
        lastWinY = window.scrollY || 0;
      },
      applyDelta,
    };
  }

  global.GlassKit = {
    SF_ICONS,
    ico,
    initResponsiveFloatingDock,
  };
})(window);
