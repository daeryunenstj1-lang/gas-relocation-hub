/**
 * 구글 캘린더 앱 동일 UI & 인터랙션 컨트롤러 (calendar-ui.js)
 *
 * 지원 기능:
 * - 5가지 뷰: 월(month), 주(week), 3일(three_day), 일(day), 일정(agenda)
 * - 모든 일정 내용 자동 줄바꿈(word-break: keep-all)으로 글자 잘림 없이 전체 표시
 * - 확대/줄이기(70%~180%): 상단 [− / % / +] 버튼 + 모바일 두 손가락 핀치 줌 + 자동 저장
 * - 구글 캘린더 좌측 서랍 (뷰 전환 + 5개 컬러 캘린더 체크박스 + CSV/ICS)
 * - 상단 월 선택기(▾) 미니 캘린더 + 오늘 날짜 아이콘 + 좌/우 스와이프 이동
 * - 주간/3일/일간 24시간 타임라인 + 실시간 빨간 현재시간선 + 빈 시간 클릭 추가
 * - 구글 4색 '+' 버튼 + 공정표 실시간 양방향 동기화
 */
(function (global) {
  'use strict';

  const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const VIEW_LABELS = {
    agenda: '일정',
    day: '일',
    three_day: '3일',
    week: '주',
    month: '월',
  };
  const ZOOM_STORAGE_KEY = 'gas_relocation_gcal_zoom_v1';

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function timeToMin(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return 9 * 60;
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function formatHourKo(h) {
    if (h === 0) return '';
    if (h < 12) return `오전 ${h}시`;
    if (h === 12) return '오후 12시';
    return `오후 ${h - 12}시`;
  }

  function formatDateKo(iso) {
    if (!iso) return '';
    const d = global.CalendarBlock.parseIsoDate(iso);
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
  }

  class GoogleCalendarUI {
    constructor(containerEl, opts) {
      this.el = containerEl;
      this.service = opts.service;
      this.getProjects = opts.getProjects;
      this.getBoard = opts.getBoard;
      this.getRole = opts.getRole;
      this.getRegion = opts.getRegion;
      this.onMutate = opts.onMutate;
      this.onOpenProject = opts.onOpenProject;
      this.onExportIcs = opts.onExportIcs;
      this.onExportTapCsv = opts.onExportTapCsv;
      this.toast = opts.toast;

      const now = new Date();
      this.todayIso = global.CalendarBlock.toIsoDate(now);
      this.view = 'month';
      this.anchorIso = this.todayIso;
      this.selectedIso = this.todayIso;
      this.miniOpen = false;
      this.drawerOpen = false;
      this.searchOpen = false;
      this.searchQuery = '';
      this.detailEvent = null;
      this.editorState = null;

      // Zoom state (0.7 ~ 1.8, persisted)
      let savedZoom = 1.0;
      try {
        const z = parseFloat(localStorage.getItem(ZOOM_STORAGE_KEY));
        if (!Number.isNaN(z)) savedZoom = clamp(z, 0.7, 1.8);
      } catch (_) {}
      this.zoom = savedZoom;

      this._touchStartX = null;
      this._touchStartY = null;
      this._pinchStartDist = null;
      this._pinchStartZoom = 1.0;
      this._scrolledTimeline = false;

      this._injectStyles();
    }

    setZoom(nextZoom, showFeedback = false) {
      const rounded = Math.round(clamp(nextZoom, 0.7, 1.8) * 10) / 10;
      if (rounded === this.zoom) return;
      this.zoom = rounded;
      try { localStorage.setItem(ZOOM_STORAGE_KEY, String(this.zoom)); } catch (_) {}
      this.render();
      if (showFeedback) this.toast(`캘린더 확대: ${Math.round(this.zoom * 100)}%`);
    }

    _injectStyles() {
      if (document.getElementById('gcal-styles')) return;
      const st = document.createElement('style');
      st.id = 'gcal-styles';
      st.textContent = `
        .gcal { display:flex; flex-direction:column; height:100%; background:#ffffff; color:#3c4043; position:relative; overflow:hidden; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans KR",sans-serif; }
        .gcal * { box-sizing:border-box; }

        /* Top Bar */
        .gcal-top { flex-shrink:0; height:50px; padding:0 6px; display:flex; align-items:center; gap:4px; border-bottom:1px solid #dadce0; background:#ffffff; user-select:none; overflow-x:auto; scrollbar-width:none; }
        .gcal-top::-webkit-scrollbar { display:none; }
        .gcal-icon-btn { width:34px; height:34px; border-radius:999px; border:none; background:transparent; display:flex; align-items:center; justify-content:center; cursor:pointer; color:#5f6368; font-size:17px; flex-shrink:0; }
        .gcal-icon-btn:hover { background:#f1f3f4; }
        .gcal-month-btn { border:none; background:transparent; padding:5px 6px; border-radius:8px; font-size:16px; font-weight:600; color:#1f1f1f; cursor:pointer; display:flex; align-items:center; gap:3px; white-space:nowrap; flex-shrink:0; }
        .gcal-month-btn:hover { background:#f1f3f4; }
        .gcal-today-box { width:22px; height:22px; border:2px solid #5f6368; border-radius:5px; border-top-width:5px; display:flex; align-items:center; justify-content:center; font-size:10.5px; font-weight:800; color:#3c4043; line-height:1; }
        .gcal-vseg { display:inline-flex; padding:2px; border-radius:8px; border:1px solid #dadce0; background:#f8f9fa; gap:2px; flex-shrink:0; }
        .gcal-vseg button { border:none; background:transparent; padding:4px 8px; border-radius:6px; font-size:12px; font-weight:600; color:#5f6368; cursor:pointer; white-space:nowrap; }
        .gcal-vseg button.active { background:#e8f0fe; color:#1a73e8; }

        /* Zoom Pill (확대/줄이기) */
        .gcal-zoom { display:inline-flex; align-items:center; border:1px solid #dadce0; border-radius:999px; background:#f8f9fa; padding:1px; flex-shrink:0; }
        .gcal-zoom button { border:none; background:transparent; height:26px; min-width:26px; padding:0 5px; border-radius:999px; font-size:13px; font-weight:700; color:#3c4043; cursor:pointer; display:flex; align-items:center; justify-content:center; }
        .gcal-zoom button:hover { background:#e8eaed; }
        .gcal-zoom .z-pct { font-size:11px; font-weight:700; color:#1a73e8; min-width:36px; font-variant-numeric:tabular-nums; }

        .gcal-search-bar { flex-shrink:0; padding:6px 12px; border-bottom:1px solid #dadce0; background:#f8f9fa; display:flex; gap:6px; align-items:center; }
        .gcal-search-bar input { flex:1; border:1px solid #dadce0; border-radius:999px; padding:6px 12px; background:#fff; font-size:13px; outline:none; }
        .gcal-search-bar input:focus { border-color:#1a73e8; }

        /* Expandable Mini Month Calendar */
        .gcal-mini { flex-shrink:0; padding:8px 14px 12px; border-bottom:1px solid #dadce0; background:#ffffff; box-shadow:0 4px 12px rgba(0,0,0,0.06); }
        .gcal-mini-hd { display:flex; align-items:center; justify-content:space-between; margin-bottom:6px; font-size:13px; font-weight:600; }
        .gcal-mini-grid { display:grid; grid-template-columns:repeat(7,1fr); text-align:center; gap:2px; font-size:12px; }
        .gcal-mini-dow { color:#70757a; font-size:11px; padding:3px 0; font-weight:600; }
        .gcal-mini-day { height:28px; width:28px; margin:0 auto; border-radius:999px; border:none; background:transparent; cursor:pointer; font-size:12px; color:#3c4043; display:flex; align-items:center; justify-content:center; position:relative; }
        .gcal-mini-day.out { color:#bdc1c6; }
        .gcal-mini-day.today { background:#1a73e8; color:#fff; font-weight:700; }
        .gcal-mini-day.sel:not(.today) { background:#d2e3fc; color:#174ea6; font-weight:700; }
        .gcal-mini-dot { position:absolute; bottom:2px; width:4px; height:4px; border-radius:99px; background:#1a73e8; }
        .gcal-mini-day.today .gcal-mini-dot { background:#fff; }

        /* Month View (Scrollable + Full Auto-Wrapping Events) */
        .gcal-month-wrap { flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
        .gcal-dow-row { flex-shrink:0; display:grid; grid-template-columns:repeat(7,1fr); border-bottom:1px solid #dadce0; text-align:center; font-size:11px; font-weight:600; color:#70757a; padding:5px 0; background:#fff; }
        .gcal-dow-row span:first-child { color:#d93025; }
        .gcal-dow-row span:last-child { color:#1a73e8; }
        .gcal-month-scroll { flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; }
        .gcal-month-grid { display:grid; grid-template-columns:repeat(7, minmax(0, 1fr)); grid-auto-rows:minmax(var(--gcal-cell-h, 88px), auto); }
        .gcal-cell { border-right:1px solid #e8eaed; border-bottom:1px solid #e8eaed; padding:3px 2px 4px; display:flex; flex-direction:column; gap:3px; min-width:0; cursor:pointer; background:#fff; }
        .gcal-cell:nth-child(7n) { border-right:none; }
        .gcal-cell.sel { background:#f4f8ff; }
        .gcal-day-num { width:22px; height:22px; margin:0 auto 1px; border-radius:999px; display:flex; align-items:center; justify-content:center; font-size:calc(11px * var(--gcal-zoom, 1)); font-weight:600; color:#3c4043; flex-shrink:0; }
        .gcal-cell.out .gcal-day-num { color:#9aa0a6; }
        .gcal-cell.sun:not(.out) .gcal-day-num { color:#d93025; }
        .gcal-cell.sat:not(.out) .gcal-day-num { color:#1a73e8; }
        .gcal-day-num.today { background:#1a73e8 !important; color:#ffffff !important; font-weight:700; }

        /* Wrapped readable event pill */
        .gcal-pill {
          border-radius:4px;
          padding:2px 4px;
          font-size:calc(10.5px * var(--gcal-zoom, 1));
          font-weight:600;
          color:#fff;
          white-space:normal;
          word-break:keep-all;
          overflow-wrap:anywhere;
          line-height:1.28;
          cursor:pointer;
          flex-shrink:0;
        }
        .gcal-pill.cont-l { border-top-left-radius:0; border-bottom-left-radius:0; margin-left:-2px; }
        .gcal-pill.cont-r { border-top-right-radius:0; border-bottom-right-radius:0; margin-right:-2px; }

        /* Selected Day Bottom Strip */
        .gcal-day-strip { flex-shrink:0; max-height:190px; overflow-y:auto; border-top:1px solid #dadce0; background:#f8f9fa; padding:8px 12px calc(76px + env(safe-area-inset-bottom)); display:flex; flex-direction:column; gap:6px; }
        .gcal-strip-hd { display:flex; align-items:center; justify-content:space-between; font-size:12px; font-weight:700; color:#1f1f1f; }
        .gcal-strip-item { display:flex; align-items:flex-start; gap:8px; padding:7px 10px; border-radius:8px; background:#fff; border:1px solid #e8eaed; cursor:pointer; }
        .gcal-strip-bar { width:4px; align-self:stretch; border-radius:4px; flex-shrink:0; }

        /* Time Grid View (Day / 3-Day / Week) */
        .gcal-tg-wrap { flex:1; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
        .gcal-tg-header { flex-shrink:0; display:grid; border-bottom:1px solid #dadce0; background:#fff; }
        .gcal-tg-allday { flex-shrink:0; display:grid; border-bottom:1px solid #dadce0; background:#fafafa; min-height:28px; max-height:110px; overflow-y:auto; }
        .gcal-tg-gutter { font-size:10px; color:#70757a; text-align:right; padding:4px 6px 0 0; border-right:1px solid #e8eaed; }
        .gcal-tg-dcol-hd { text-align:center; padding:5px 2px; border-right:1px solid #f1f3f4; cursor:pointer; }
        .gcal-tg-dcol-hd .dow { font-size:11px; color:#70757a; font-weight:600; }
        .gcal-tg-dcol-hd .num { width:28px; height:28px; margin:2px auto 0; border-radius:999px; display:flex; align-items:center; justify-content:center; font-size:15px; font-weight:500; color:#3c4043; }
        .gcal-tg-dcol-hd.today .dow { color:#1a73e8; }
        .gcal-tg-dcol-hd.today .num { background:#1a73e8; color:#fff; font-weight:700; }
        .gcal-tg-scroll { flex:1; overflow-y:auto; position:relative; -webkit-overflow-scrolling:touch; padding-bottom:84px; }
        .gcal-tg-body { display:grid; position:relative; }
        .gcal-hours-col { position:relative; border-right:1px solid #dadce0; background:#fff; }
        .gcal-hour-lbl { position:absolute; left:0; right:6px; text-align:right; font-size:10px; color:#70757a; transform:translateY(-6px); }
        .gcal-day-col { position:relative; border-right:1px solid #e8eaed; background:#fff; }
        .gcal-hour-slot { border-bottom:1px solid #f1f3f4; cursor:pointer; }
        .gcal-hour-slot:hover { background:#f8fbff; }
        .gcal-tevent {
          position:absolute; left:2px; right:3px; border-radius:6px; padding:3px 5px;
          font-size:calc(11px * var(--gcal-zoom, 1)); font-weight:600; color:#fff;
          overflow:hidden; cursor:pointer; box-shadow:0 1px 3px rgba(0,0,0,0.18); z-index:4;
          line-height:1.28; white-space:normal; word-break:keep-all; overflow-wrap:anywhere;
        }
        .gcal-now-line { position:absolute; left:0; right:0; height:2px; background:#ea4335; z-index:8; pointer-events:none; }
        .gcal-now-dot { position:absolute; left:-4px; top:-4px; width:10px; height:10px; border-radius:99px; background:#ea4335; }

        /* Agenda View */
        .gcal-agenda { flex:1; overflow-y:auto; padding:0 0 96px; background:#fff; -webkit-overflow-scrolling:touch; }
        .gcal-ag-month { position:sticky; top:0; z-index:5; padding:10px 16px; font-size:calc(14.5px * var(--gcal-zoom, 1)); font-weight:700; color:#1f1f1f; background:linear-gradient(135deg,#e8f0fe 0%,#f8f9fa 100%); border-bottom:1px solid #dadce0; }
        .gcal-ag-row { display:grid; grid-template-columns:56px 1fr; gap:8px; padding:10px 14px; border-bottom:1px solid #f1f3f4; }
        .gcal-ag-date { text-align:center; }
        .gcal-ag-date .dow { font-size:11px; color:#70757a; font-weight:600; }
        .gcal-ag-date .num { width:30px; height:30px; margin:2px auto 0; border-radius:999px; display:flex; align-items:center; justify-content:center; font-size:16px; font-weight:600; color:#3c4043; }
        .gcal-ag-date.today .dow { color:#1a73e8; }
        .gcal-ag-date.today .num { background:#1a73e8; color:#fff; }
        .gcal-ag-ev { border-radius:8px; padding:9px 12px; color:#fff; cursor:pointer; display:flex; flex-direction:column; gap:3px; margin-bottom:6px; box-shadow:0 1px 2px rgba(0,0,0,0.08); white-space:normal; word-break:keep-all; overflow-wrap:anywhere; }
        .gcal-ag-ev:last-child { margin-bottom:0; }

        /* Left Drawer */
        .gcal-drawer-bg { position:fixed; inset:0; background:rgba(0,0,0,0.38); z-index:45; }
        .gcal-drawer { position:fixed; top:0; left:0; bottom:0; width:min(290px,84%); background:#fff; z-index:46; box-shadow:6px 0 24px rgba(0,0,0,0.2); display:flex; flex-direction:column; overflow-y:auto; padding-bottom:24px; }
        .gcal-drw-logo { padding:16px 18px 12px; font-size:17px; font-weight:700; color:#1f1f1f; border-bottom:1px solid #e8eaed; display:flex; align-items:center; gap:8px; }
        .gcal-drw-item { border:none; background:transparent; width:calc(100% - 16px); margin:2px 8px; padding:10px 14px; border-radius:999px; display:flex; align-items:center; gap:14px; font-size:13.5px; font-weight:600; color:#3c4043; cursor:pointer; text-align:left; }
        .gcal-drw-item:hover { background:#f1f3f4; }
        .gcal-drw-item.active { background:#e8f0fe; color:#1a73e8; }
        .gcal-drw-sec { padding:12px 20px 6px; font-size:11.5px; font-weight:700; color:#5f6368; border-top:1px solid #e8eaed; margin-top:6px; }
        .gcal-cal-chk { display:flex; align-items:center; gap:12px; padding:8px 20px; cursor:pointer; font-size:13px; font-weight:500; color:#3c4043; }
        .gcal-cal-box { width:18px; height:18px; border-radius:4px; border:2px solid; display:flex; align-items:center; justify-content:center; color:#fff; font-size:12px; font-weight:800; flex-shrink:0; }

        /* Google 4-Color FAB (floats cleanly above Naver-style translucent dock) */
        .gcal-fab {
          position:absolute; right:16px; bottom:calc(82px + env(safe-area-inset-bottom)); z-index:20;
          width:50px; height:50px; border-radius:16px; border:none;
          background:rgba(255,255,255,0.92); backdrop-filter:blur(12px); -webkit-backdrop-filter:blur(12px);
          box-shadow:0 4px 14px rgba(0,0,0,0.2), 0 1px 4px rgba(0,0,0,0.1);
          display:flex; align-items:center; justify-content:center; cursor:pointer;
          transition: bottom 0.24s cubic-bezier(0.22, 1, 0.36, 1), transform 0.22s ease;
        }
        body.nav-compact .gcal-fab { bottom:calc(62px + env(safe-area-inset-bottom)); transform:scale(0.9); }
        .gcal-fab:active { transform:scale(0.86); }

        /* Modals */
        .gcal-modal-bg { position:fixed; inset:0; background:rgba(0,0,0,0.42); z-index:55; display:flex; align-items:center; justify-content:center; padding:12px; }
        .gcal-modal { background:#fff; border-radius:16px; width:min(440px,100%); max-height:88%; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 16px 40px rgba(0,0,0,0.24); }
        .gcal-m-hd { padding:12px 16px; border-bottom:1px solid #e8eaed; display:flex; align-items:center; justify-content:space-between; gap:8px; }
        .gcal-m-bd { padding:16px; overflow-y:auto; display:flex; flex-direction:column; gap:12px; font-size:13px; }
        .gcal-m-ft { padding:10px 16px; border-top:1px solid #e8eaed; display:flex; justify-content:flex-end; gap:8px; background:#fafafa; }
        .gcal-field label { display:block; font-size:11.5px; font-weight:700; color:#5f6368; margin-bottom:4px; }
        .gcal-field input, .gcal-field select, .gcal-field textarea { width:100%; padding:8px 10px; border:1px solid #dadce0; border-radius:8px; background:#f8f9fa; font-size:13px; }
        .gcal-title-inp { width:100%; border:none; border-bottom:2px solid #1a73e8; border-radius:0; background:transparent; padding:6px 2px; font-size:18px; font-weight:600; outline:none; }

        html.mode-portrait .gcal-desk-only { display:none !important; }
        html.mode-portrait .gcal-modal-bg { align-items:flex-end; padding:0; }
        html.mode-portrait .gcal-modal { width:100%; border-radius:18px 18px 0 0; max-height:90%; }
      `;
      document.head.appendChild(st);
    }

    _getEvents() {
      return this.service.getAllEvents(this.getProjects(), {
        role: this.getRole(),
        regionFilter: this.getRegion(),
        query: this.searchQuery,
      });
    }

    navigate(delta) {
      const CB = global.CalendarBlock;
      const d = CB.parseIsoDate(this.anchorIso);
      if (this.view === 'month' || this.view === 'agenda') {
        d.setDate(1);
        d.setMonth(d.getMonth() + delta);
        this.anchorIso = CB.toIsoDate(d);
      } else if (this.view === 'week') {
        this.anchorIso = CB.addDays(this.anchorIso, delta * 7);
      } else if (this.view === 'three_day') {
        this.anchorIso = CB.addDays(this.anchorIso, delta * 3);
      } else {
        this.anchorIso = CB.addDays(this.anchorIso, delta);
      }
      this.render();
    }

    goToday() {
      this.anchorIso = this.todayIso;
      this.selectedIso = this.todayIso;
      this.miniOpen = false;
      this._scrolledTimeline = false;
      this.render();
    }

    setView(v) {
      this.view = v;
      this.drawerOpen = false;
      this._scrolledTimeline = false;
      this.render();
    }

    openCreate(prefill = {}) {
      const projs = this.getProjects();
      this.editorState = {
        mode: 'create',
        entryKind: prefill.entryKind || 'project',
        projectId: prefill.projectId || (projs[0] ? projs[0].projectId : ''),
        kind: prefill.kind || '연결',
        roundNo: prefill.roundNo || 1,
        workType: prefill.workType || '주·예정',
        title: prefill.title || '',
        startDate: prefill.startDate || this.selectedIso || this.todayIso,
        endDate: prefill.endDate || prefill.startDate || this.selectedIso || this.todayIso,
        allDay: prefill.allDay !== undefined ? prefill.allDay : false,
        startTime: prefill.startTime || '09:00',
        endTime: prefill.endTime || '17:00',
        location: prefill.location || '',
        memo: prefill.memo || '',
      };
      this.detailEvent = null;
      this.render();
    }

    openEdit(ev) {
      if (ev.source === 'project') {
        this.editorState = {
          mode: 'edit', id: ev.id, entryKind: 'project',
          projectId: ev.projectId, kind: ev.kind, roundNo: ev.roundNo,
          workType: ev.workType || '주·예정', startDate: ev.startDate, endDate: ev.endDate,
          allDay: ev.allDay, startTime: ev.startTime || '09:00', endTime: ev.endTime || '17:00',
          location: ev.location || '', memo: ev.memo || '',
        };
      } else {
        this.editorState = {
          mode: 'edit', id: ev.id, entryKind: 'custom',
          projectId: ev.projectId || '', title: ev.title,
          startDate: ev.startDate, endDate: ev.endDate, allDay: ev.allDay,
          startTime: ev.startTime || '14:00', endTime: ev.endTime || '15:00',
          location: ev.location || '', memo: ev.memo || '',
        };
      }
      this.detailEvent = null;
      this.render();
    }

    render() {
      const CB = global.CalendarBlock;
      const events = this._getEvents();
      const ad = CB.parseIsoDate(this.anchorIso);
      const headerLabel = `${ad.getFullYear()}년 ${ad.getMonth() + 1}월`;
      const todayNum = Number(this.todayIso.slice(8));
      const cellMinH = Math.round(86 * this.zoom);
      const zoomPct = Math.round(this.zoom * 100);

      this.el.innerHTML = `
        <div class="gcal" id="gcalRoot" style="--gcal-zoom:${this.zoom};--gcal-cell-h:${cellMinH}px;">
          <!-- Google Calendar Top Bar -->
          <div class="gcal-top">
            <button class="gcal-icon-btn" id="gcalMenuBtn" title="캘린더 메뉴">☰</button>
            <button class="gcal-month-btn" id="gcalMonthToggle">
              <span>${headerLabel}</span>
              <span style="font-size:12px;color:#5f6368;">${this.miniOpen ? '▴' : '▾'}</span>
            </button>
            <button class="gcal-icon-btn gcal-desk-only" id="gcalPrev" title="이전">‹</button>
            <button class="gcal-icon-btn gcal-desk-only" id="gcalNext" title="다음">›</button>
            <div style="flex:1;"></div>

            <!-- Zoom Out / Reset / Zoom In -->
            <div class="gcal-zoom" title="캘린더 확대/줄이기 (핀치 줌 지원)">
              <button id="gcalZoomOut" title="줄이기">−</button>
              <button id="gcalZoomReset" class="z-pct" title="100% 기본 크기">${zoomPct}%</button>
              <button id="gcalZoomIn" title="확대">＋</button>
            </div>

            <div class="gcal-vseg gcal-desk-only">
              ${['month','week','three_day','day','agenda'].map((v) => `<button class="gcal-vbtn ${this.view === v ? 'active' : ''}" data-v="${v}">${VIEW_LABELS[v]}</button>`).join('')}
            </div>
            <button class="gcal-icon-btn" id="gcalSearchToggle" title="일정 검색">🔍</button>
            <button class="gcal-icon-btn" id="gcalTodayBtn" title="오늘로 이동">
              <span class="gcal-today-box">${todayNum}</span>
            </button>
          </div>

          ${this.searchOpen ? `
            <div class="gcal-search-bar">
              <input id="gcalSearchInp" type="text" placeholder="공사명, 연결/배관, 회의 검색..." value="${this.searchQuery.replace(/"/g, '&quot;')}" />
              ${this.searchQuery ? `<button class="gcal-icon-btn" id="gcalSearchClear" style="width:28px;height:28px;font-size:13px;">✕</button>` : ''}
            </div>` : ''}

          ${this.miniOpen ? this._renderMiniMonth(ad.getFullYear(), ad.getMonth(), events) : ''}

          <!-- Main Active Calendar View -->
          <div id="gcalSwipeArea" style="flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden;">
            ${this.view === 'month' ? this._renderMonthView(ad.getFullYear(), ad.getMonth(), events) : ''}
            ${this.view === 'week' ? this._renderTimeGrid(events, 7, true) : ''}
            ${this.view === 'three_day' ? this._renderTimeGrid(events, 3, false) : ''}
            ${this.view === 'day' ? this._renderTimeGrid(events, 1, false) : ''}
            ${this.view === 'agenda' ? this._renderAgendaView(events) : ''}
          </div>

          <!-- Classic Google 4-color '+' FAB -->
          <button class="gcal-fab" id="gcalFab" title="새 일정 추가">
            <svg width="26" height="26" viewBox="0 0 36 36">
              <path fill="#34A853" d="M16 16v14h4V20z"></path>
              <path fill="#4285F4" d="M30 16H20l-4 4h14z"></path>
              <path fill="#FBBC05" d="M6 16v4h10l4-4z"></path>
              <path fill="#EA4335" d="M20 16V6h-4v14z"></path>
            </svg>
          </button>

          ${this.drawerOpen ? this._renderDrawer() : ''}
          ${this.detailEvent ? this._renderDetailModal(this.detailEvent) : ''}
          ${this.editorState ? this._renderEditorModal(this.editorState) : ''}
        </div>
      `;

      this._bind(events);
    }

    _renderMiniMonth(year, month, events) {
      const days = this.service.buildMonthGrid(year, month);
      return `
        <div class="gcal-mini">
          <div class="gcal-mini-hd">
            <button class="gcal-icon-btn" id="gcalMiniPrev" style="width:28px;height:28px;">‹</button>
            <span>${year}년 ${month + 1}월</span>
            <button class="gcal-icon-btn" id="gcalMiniNext" style="width:28px;height:28px;">›</button>
          </div>
          <div class="gcal-mini-grid">
            ${DOW_KO.map((w) => `<div class="gcal-mini-dow">${w}</div>`).join('')}
            ${days.map((d) => {
              const hasEv = this.service.eventsOnDate(events, d.iso).length > 0;
              return `<button class="gcal-mini-day ${d.inMonth ? '' : 'out'} ${d.iso === this.todayIso ? 'today' : ''} ${d.iso === this.selectedIso ? 'sel' : ''}" data-mini-iso="${d.iso}">
                ${d.day}${hasEv ? '<span class="gcal-mini-dot"></span>' : ''}
              </button>`;
            }).join('')}
          </div>
        </div>
      `;
    }

    _renderMonthView(year, month, events) {
      const days = this.service.buildMonthGrid(year, month);
      const selEvents = this.service.eventsOnDate(events, this.selectedIso);

      return `
        <div class="gcal-month-wrap">
          <div class="gcal-dow-row">${DOW_KO.map((w) => `<span>${w}</span>`).join('')}</div>
          <div class="gcal-month-scroll">
            <div class="gcal-month-grid">
              ${days.map((d) => {
                const dayEvs = this.service.eventsOnDate(events, d.iso);
                const clsList = [
                  'gcal-cell',
                  d.inMonth ? '' : 'out',
                  d.dow === 0 ? 'sun' : d.dow === 6 ? 'sat' : '',
                  d.iso === this.selectedIso ? 'sel' : '',
                ].join(' ');
                return `
                  <div class="${clsList}" data-cell-iso="${d.iso}">
                    <div class="gcal-day-num ${d.iso === this.todayIso ? 'today' : ''}">${d.day === 1 ? `${d.month + 1}/${d.day}` : d.day}</div>
                    ${dayEvs.map((ev) => {
                      const contL = ev.startDate < d.iso ? 'cont-l' : '';
                      const contR = ev.endDate > d.iso ? 'cont-r' : '';
                      return `<div class="gcal-pill ${contL} ${contR}" style="background:${ev.color};" data-ev-id="${ev.id}">${ev.shortTitle}</div>`;
                    }).join('')}
                  </div>`;
              }).join('')}
            </div>
          </div>
          <div class="gcal-day-strip">
            <div class="gcal-strip-hd">
              <span>${formatDateKo(this.selectedIso)} (${selEvents.length}건)</span>
              <button class="btn" id="gcalAddOnSel" style="padding:3px 8px;font-size:11.5px;color:#1a73e8;border-color:#d2e3fc;background:#e8f0fe;">+ 이 날 추가</button>
            </div>
            ${selEvents.length ? selEvents.map((ev) => `
              <div class="gcal-strip-item" data-ev-id="${ev.id}">
                <div class="gcal-strip-bar" style="background:${ev.color};"></div>
                <div style="flex:1;min-width:0;">
                  <div style="font-weight:700;font-size:calc(12.5px * var(--gcal-zoom, 1));white-space:normal;word-break:keep-all;line-height:1.35;">${ev.title}</div>
                  <div style="font-size:calc(11px * var(--gcal-zoom, 1));color:#5f6368;margin-top:2px;white-space:normal;word-break:keep-all;">${ev.allDay ? `종일 (${ev.startDate.slice(5)}~${ev.endDate.slice(5)})` : `${ev.startTime}~${ev.endTime}`} · ${ev.location || ''}</div>
                </div>
              </div>
            `).join('') : `<div style="font-size:12px;color:#70757a;padding:4px 0;">등록된 일정이 없습니다.</div>`}
          </div>
        </div>
      `;
    }

    _renderTimeGrid(events, dayCount, alignSunday) {
      const days = this.service.buildRangeDays(this.anchorIso, dayCount, alignSunday);
      const gridCols = `52px repeat(${dayCount}, minmax(0, 1fr))`;
      const hourPx = Math.round(48 * this.zoom);
      const totalH = hourPx * 24;
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const nowTopPx = (nowMin / 60) * hourPx;

      const allDayCols = days.map((d) => {
        const adEvs = this.service.eventsOnDate(events, d.iso).filter((ev) => ev.allDay);
        return `<div style="padding:3px 2px;border-right:1px solid #e8eaed;display:flex;flex-direction:column;gap:2px;">
          ${adEvs.map((ev) => `<div class="gcal-pill" style="background:${ev.color};" data-ev-id="${ev.id}">${ev.shortTitle}</div>`).join('')}
        </div>`;
      }).join('');

      const hoursHtml = Array.from({ length: 24 }, (_, h) =>
        `<div class="gcal-hour-lbl" style="top:${h * hourPx}px;">${formatHourKo(h)}</div>`
      ).join('');

      const dayColsHtml = days.map((d) => {
        const timed = this.service.eventsOnDate(events, d.iso).filter((ev) => !ev.allDay);
        const slots = Array.from({ length: 24 }, (_, h) =>
          `<div class="gcal-hour-slot" style="height:${hourPx}px;" data-slot-iso="${d.iso}" data-slot-hour="${h}"></div>`
        ).join('');

        const blocks = timed.map((ev, idx) => {
          const sMin = timeToMin(ev.startTime);
          const eMin = Math.max(sMin + 50, timeToMin(ev.endTime));
          const top = (sMin / 60) * hourPx;
          const height = Math.max(Math.round(30 * this.zoom), ((eMin - sMin) / 60) * hourPx - 2);
          const indent = (idx % 2) * 4;
          return `<div class="gcal-tevent" style="top:${top}px;height:${height}px;left:${2 + indent}px;background:${ev.color};" data-ev-id="${ev.id}">
            <div>${ev.shortTitle}</div>
            <div style="font-size:calc(10px * var(--gcal-zoom, 1));opacity:0.92;margin-top:1px;">${ev.startTime}~${ev.endTime}</div>
          </div>`;
        }).join('');

        const nowLine = d.iso === this.todayIso
          ? `<div class="gcal-now-line" style="top:${nowTopPx}px;"><span class="gcal-now-dot"></span></div>`
          : '';

        return `<div class="gcal-day-col">${slots}${blocks}${nowLine}</div>`;
      }).join('');

      return `
        <div class="gcal-tg-wrap">
          <div class="gcal-tg-header" style="grid-template-columns:${gridCols};">
            <div class="gcal-tg-gutter" style="padding-top:10px;">GMT+9</div>
            ${days.map((d) => `
              <div class="gcal-tg-dcol-hd ${d.iso === this.todayIso ? 'today' : ''}" data-tg-day="${d.iso}">
                <div class="dow" style="${d.dow === 0 ? 'color:#d93025;' : d.dow === 6 ? 'color:#1a73e8;' : ''}">${DOW_KO[d.dow]}</div>
                <div class="num">${d.day}</div>
              </div>
            `).join('')}
          </div>
          <div class="gcal-tg-allday" style="grid-template-columns:${gridCols};">
            <div class="gcal-tg-gutter">종일</div>
            ${allDayCols}
          </div>
          <div class="gcal-tg-scroll" id="gcalTimeScroll">
            <div class="gcal-tg-body" style="grid-template-columns:${gridCols};height:${totalH}px;">
              <div class="gcal-hours-col">${hoursHtml}</div>
              ${dayColsHtml}
            </div>
          </div>
        </div>
      `;
    }

    _renderAgendaView(events) {
      const CB = global.CalendarBlock;
      if (!events.length) {
        return `<div class="gcal-agenda"><div style="text-align:center;padding:48px;color:#70757a;">표시할 일정이 없습니다.</div></div>`;
      }
      const byDate = new Map();
      events.forEach((ev) => {
        if (!byDate.has(ev.startDate)) byDate.set(ev.startDate, []);
        byDate.get(ev.startDate).push(ev);
      });

      let html = '';
      let lastYM = '';
      Array.from(byDate.keys()).sort().forEach((iso) => {
        const d = CB.parseIsoDate(iso);
        const ym = `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
        if (ym !== lastYM) {
          lastYM = ym;
          html += `<div class="gcal-ag-month">${ym}</div>`;
        }
        const dayEvs = byDate.get(iso);
        html += `
          <div class="gcal-ag-row">
            <div class="gcal-ag-date ${iso === this.todayIso ? 'today' : ''}">
              <div class="dow">${DOW_KO[d.getDay()]}</div>
              <div class="num">${d.getDate()}</div>
            </div>
            <div>
              ${dayEvs.map((ev) => `
                <div class="gcal-ag-ev" style="background:${ev.color};" data-ev-id="${ev.id}">
                  <div style="font-weight:700;font-size:calc(13px * var(--gcal-zoom, 1));line-height:1.35;">${ev.title}</div>
                  <div style="font-size:calc(11.5px * var(--gcal-zoom, 1));opacity:0.92;line-height:1.35;">${ev.allDay ? `종일 · ${ev.startDate.slice(5)} ~ ${ev.endDate.slice(5)}` : `${ev.startTime} ~ ${ev.endTime}`}${ev.location ? ' · ' + ev.location : ''}</div>
                </div>
              `).join('')}
            </div>
          </div>`;
      });
      return `<div class="gcal-agenda">${html}</div>`;
    }

    _renderDrawer() {
      const CB = global.CalendarBlock;
      const navViews = [
        ['agenda', '☰', '일정'],
        ['day', '1', '일'],
        ['three_day', '3', '3일'],
        ['week', '7', '주'],
        ['month', '▦', '월'],
      ];
      return `
        <div class="gcal-drawer-bg" id="gcalDrwBg"></div>
        <aside class="gcal-drawer">
          <div class="gcal-drw-logo">
            <span class="gcal-today-box" style="border-color:#1a73e8;color:#1a73e8;">${Number(this.todayIso.slice(8))}</span>
            <span>공사통합관리 캘린더</span>
          </div>
          <div style="padding-top:6px;">
            ${navViews.map(([id, ico, lbl]) => `
              <button class="gcal-drw-item ${this.view === id ? 'active' : ''}" data-drw-view="${id}">
                <span style="width:20px;text-align:center;font-size:15px;">${ico}</span>
                <span>${lbl}</span>
              </button>
            `).join('')}
          </div>
          <div class="gcal-drw-sec">내 캘린더 (권역 · 공종별)</div>
          ${CB.CALENDARS.map((c) => {
            const on = this.service.enabledCalendars.has(c.id);
            return `
              <div class="gcal-cal-chk" data-cal-toggle="${c.id}">
                <span class="gcal-cal-box" style="border-color:${c.color};background:${on ? c.color : 'transparent'};">${on ? '✓' : ''}</span>
                <span>${c.name}</span>
              </div>`;
          }).join('')}
          <div class="gcal-drw-sec">외부 연동 · 내보내기</div>
          <button class="gcal-drw-item" id="gcalDrwIcs"><span>📅</span><span>아웃룩 일정(.ics) 저장</span></button>
          <button class="gcal-drw-item" id="gcalDrwTap"><span>🔗</span><span>태핑파트 연결 CSV</span></button>
        </aside>
      `;
    }

    _renderDetailModal(ev) {
      const cal = global.CalendarBlock.CAL_MAP[ev.calendarId] || { name: '일정', color: ev.color };
      const dateTxt = ev.startDate === ev.endDate
        ? formatDateKo(ev.startDate)
        : `${formatDateKo(ev.startDate)} ~ ${formatDateKo(ev.endDate)}`;
      const timeTxt = ev.allDay ? '종일' : `${ev.startTime} ~ ${ev.endTime}`;
      const canEdit = this.getRole() === 'ADMIN' || ev.source === 'custom';
      const workTypes = global.ProjectBlock.WORK_TYPES.filter(Boolean);

      return `
        <div class="gcal-modal-bg" id="gcalDetBg">
          <div class="gcal-modal">
            <div class="gcal-m-hd">
              <div style="display:flex;align-items:center;gap:6px;">
                ${canEdit ? `<button class="gcal-icon-btn" id="gcalDetEdit" title="수정" style="width:32px;height:32px;font-size:15px;">✏️</button>` : ''}
                ${canEdit ? `<button class="gcal-icon-btn" id="gcalDetDel" title="삭제" style="width:32px;height:32px;font-size:15px;">🗑️</button>` : ''}
              </div>
              <button class="gcal-icon-btn" id="gcalDetClose" style="width:32px;height:32px;font-size:15px;">✕</button>
            </div>
            <div class="gcal-m-bd">
              <div style="display:flex;align-items:flex-start;gap:12px;">
                <span style="width:16px;height:16px;border-radius:4px;background:${ev.color};margin-top:4px;flex-shrink:0;"></span>
                <div>
                  <div style="font-size:17px;font-weight:700;color:#1f1f1f;line-height:1.35;word-break:keep-all;">${ev.title}</div>
                  <div style="font-size:12.5px;color:#5f6368;margin-top:4px;">${dateTxt} · ${timeTxt}</div>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:12px;color:#3c4043;">
                <span style="width:16px;text-align:center;">📅</span>
                <span>${cal.name}</span>
              </div>
              ${ev.location ? `<div style="display:flex;align-items:center;gap:12px;color:#3c4043;"><span style="width:16px;text-align:center;">📍</span><span>${ev.location}</span></div>` : ''}
              ${ev.memo ? `<div style="display:flex;align-items:flex-start;gap:12px;color:#3c4043;"><span style="width:16px;text-align:center;">📝</span><span style="line-height:1.5;word-break:keep-all;">${ev.memo}</span></div>` : ''}
            </div>
            <div class="gcal-m-ft">
              ${ev.source === 'project' ? `<select id="gcalDetWorkSel" style="padding:5px 8px;border-radius:8px;border:1px solid #d2e3fc;background:#e8f0fe;color:#1a73e8;font-weight:700;font-size:12px;">${workTypes.map((wt) => `<option value="${wt}" ${ev.workType === wt ? 'selected' : ''}>${wt}</option>`).join('')}</select>` : ''}
              ${ev.projectId ? `<button class="btn btn-primary" id="gcalDetGoProj">공사 상세 열기 →</button>` : ''}
            </div>
          </div>
        </div>
      `;
    }

    _renderEditorModal(st) {
      const projs = this.getProjects();
      const PB = global.ProjectBlock;
      const isPrj = st.entryKind === 'project';
      return `
        <div class="gcal-modal-bg" id="gcalEdBg">
          <div class="gcal-modal">
            <div class="gcal-m-hd">
              <button class="gcal-icon-btn" id="gcalEdClose" style="width:32px;height:32px;font-size:15px;">✕</button>
              <b style="font-size:14px;">${st.mode === 'edit' ? '일정 수정' : '새 일정 추가'}</b>
              <button class="btn btn-primary" id="gcalEdSave" style="padding:6px 14px;border-radius:999px;">저장</button>
            </div>
            <div class="gcal-m-bd">
              ${st.mode === 'create' ? `
                <div class="gcal-vseg" style="width:100%;">
                  <button type="button" class="gcal-ekind ${isPrj ? 'active' : ''}" data-ek="project" style="flex:1;padding:6px;">🔧 공사 일정 (공정표 연동)</button>
                  <button type="button" class="gcal-ekind ${!isPrj ? 'active' : ''}" data-ek="custom" style="flex:1;padding:6px;">💬 협의 · 회의 일정</button>
                </div>` : ''}

              ${isPrj ? `
                <div class="gcal-field">
                  <label>연결할 공사</label>
                  <select id="edProj">${projs.map((p) => `<option value="${p.projectId}" ${p.projectId === st.projectId ? 'selected' : ''}>[${p.region}] ${p.name}</option>`).join('')}</select>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">
                  <div class="gcal-field">
                    <label>작업 종류</label>
                    <select id="edKind">
                      <option value="연결" ${st.kind === '연결' ? 'selected' : ''}>연결(태핑)</option>
                      <option value="배관" ${st.kind === '배관' ? 'selected' : ''}>배관</option>
                    </select>
                  </div>
                  <div class="gcal-field">
                    <label>차수</label>
                    <select id="edRound">
                      ${[1,2,3,4,5].map((n) => `<option value="${n}" ${Number(st.roundNo) === n ? 'selected' : ''}>${n}차</option>`).join('')}
                    </select>
                  </div>
                  <div class="gcal-field">
                    <label>구분</label>
                    <select id="edWorkType">
                      ${PB.WORK_TYPES.filter(Boolean).map((wt) => `<option value="${wt}" ${st.workType === wt ? 'selected' : ''}>${wt}</option>`).join('')}
                    </select>
                  </div>
                </div>
              ` : `
                <input id="edTitle" class="gcal-title-inp" placeholder="제목 추가 (예: 조합 협의 회의)" value="${(st.title || '').replace(/"/g, '&quot;')}" />
                <div class="gcal-field">
                  <label>관련 공사 (선택)</label>
                  <select id="edCustomProj">
                    <option value="">(전체 공통)</option>
                    ${projs.map((p) => `<option value="${p.projectId}" ${p.projectId === st.projectId ? 'selected' : ''}>${p.name}</option>`).join('')}
                  </select>
                </div>
              `}

              <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 0;">
                <label style="display:flex;align-items:center;gap:6px;font-weight:600;cursor:pointer;">
                  <input type="checkbox" id="edAllDay" ${st.allDay ? 'checked' : ''} style="width:auto;" /> 종일
                </label>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="btn" id="edPresetDay" style="padding:3px 7px;font-size:11px;">주간 09~17</button>
                  <button type="button" class="btn" id="edPresetNight" style="padding:3px 7px;font-size:11px;">야간 22~24</button>
                </div>
              </div>

              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                <div class="gcal-field"><label>시작일</label><input type="date" id="edStartDate" value="${st.startDate}" /></div>
                <div class="gcal-field"><label>종료일</label><input type="date" id="edEndDate" value="${st.endDate}" /></div>
              </div>

              ${!st.allDay && !isPrj ? `
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <div class="gcal-field"><label>시작 시간</label><input type="time" id="edStartTime" value="${st.startTime}" /></div>
                  <div class="gcal-field"><label>종료 시간</label><input type="time" id="edEndTime" value="${st.endTime}" /></div>
                </div>` : ''}

              ${!isPrj ? `
                <div class="gcal-field"><label>장소</label><input type="text" id="edLoc" placeholder="장소 추가" value="${(st.location || '').replace(/"/g, '&quot;')}" /></div>
                <div class="gcal-field"><label>메모</label><textarea id="edMemo" rows="2" placeholder="협의 내용·안건 입력">${st.memo || ''}</textarea></div>
              ` : `<div style="font-size:11.5px;color:#1a73e8;background:#e8f0fe;padding:8px 10px;border-radius:8px;">저장하면 <b>공정관리 표</b>의 배관/연결 일정에도 즉시 반영됩니다.</div>`}
            </div>
          </div>
        </div>
      `;
    }

    _bind(events) {
      const root = this.el;
      const byId = (id) => root.querySelector('#' + id);
      const evMap = Object.fromEntries(events.map((e) => [e.id, e]));

      byId('gcalMenuBtn').onclick = () => { this.drawerOpen = true; this.render(); };
      byId('gcalMonthToggle').onclick = () => { this.miniOpen = !this.miniOpen; this.render(); };
      byId('gcalTodayBtn').onclick = () => this.goToday();
      byId('gcalSearchToggle').onclick = () => { this.searchOpen = !this.searchOpen; this.render(); if (this.searchOpen) setTimeout(() => byId('gcalSearchInp')?.focus(), 20); };
      byId('gcalFab').onclick = () => this.openCreate({ startDate: this.selectedIso || this.anchorIso });

      // Zoom controls
      byId('gcalZoomOut').onclick = () => this.setZoom(this.zoom - 0.15, true);
      byId('gcalZoomIn').onclick = () => this.setZoom(this.zoom + 0.15, true);
      byId('gcalZoomReset').onclick = () => this.setZoom(1.0, true);

      if (byId('gcalPrev')) byId('gcalPrev').onclick = () => this.navigate(-1);
      if (byId('gcalNext')) byId('gcalNext').onclick = () => this.navigate(1);
      if (byId('gcalMiniPrev')) byId('gcalMiniPrev').onclick = () => this.navigate(-1);
      if (byId('gcalMiniNext')) byId('gcalMiniNext').onclick = () => this.navigate(1);

      root.querySelectorAll('.gcal-vbtn').forEach((b) => { b.onclick = () => this.setView(b.dataset.v); });

      if (byId('gcalSearchInp')) byId('gcalSearchInp').oninput = (e) => { this.searchQuery = e.target.value; this.render(); };
      if (byId('gcalSearchClear')) byId('gcalSearchClear').onclick = () => { this.searchQuery = ''; this.render(); };

      root.querySelectorAll('[data-mini-iso]').forEach((b) => {
        b.onclick = () => { this.anchorIso = b.dataset.miniIso; this.selectedIso = b.dataset.miniIso; this.miniOpen = false; this.render(); };
      });
      root.querySelectorAll('[data-cell-iso]').forEach((cell) => {
        cell.onclick = (e) => {
          if (e.target.closest('[data-ev-id]')) return;
          this.selectedIso = cell.dataset.cellIso;
          this.anchorIso = cell.dataset.cellIso;
          this.render();
        };
      });
      if (byId('gcalAddOnSel')) byId('gcalAddOnSel').onclick = () => this.openCreate({ startDate: this.selectedIso });

      root.querySelectorAll('[data-tg-day]').forEach((hd) => {
        hd.onclick = () => { this.anchorIso = hd.dataset.tgDay; this.selectedIso = hd.dataset.tgDay; this.setView('day'); };
      });

      root.querySelectorAll('[data-slot-iso]').forEach((slot) => {
        slot.onclick = () => {
          const h = Number(slot.dataset.slotHour);
          const pad = (n) => String(n).padStart(2, '0');
          this.openCreate({
            entryKind: 'custom', startDate: slot.dataset.slotIso, endDate: slot.dataset.slotIso,
            allDay: false, startTime: `${pad(h)}:00`, endTime: `${pad(Math.min(23, h + 1))}:00`,
          });
        };
      });

      root.querySelectorAll('[data-ev-id]').forEach((el) => {
        el.onclick = (e) => {
          e.stopPropagation();
          const ev = evMap[el.dataset.evId];
          if (ev) { this.detailEvent = ev; this.render(); }
        };
      });

      const ts = byId('gcalTimeScroll');
      if (ts && !this._scrolledTimeline) {
        ts.scrollTop = Math.round(8 * 48 * this.zoom - 16);
        this._scrolledTimeline = true;
      }

      // Swipe Left/Right AND Two-Finger Pinch-to-Zoom!
      const swipe = byId('gcalSwipeArea');
      if (swipe) {
        swipe.addEventListener('touchstart', (e) => {
          if (e.touches.length === 2) {
            this._touchStartX = null;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            this._pinchStartDist = Math.hypot(dx, dy);
            this._pinchStartZoom = this.zoom;
          } else if (e.touches.length === 1) {
            this._pinchStartDist = null;
            this._touchStartX = e.touches[0].clientX;
            this._touchStartY = e.touches[0].clientY;
          }
        }, { passive: true });

        swipe.addEventListener('touchmove', (e) => {
          if (e.touches.length === 2 && this._pinchStartDist) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            const ratio = dist / this._pinchStartDist;
            const candidate = Math.round(clamp(this._pinchStartZoom * ratio, 0.7, 1.8) * 10) / 10;
            if (Math.abs(candidate - this.zoom) >= 0.1) {
              this.setZoom(candidate, false);
            }
          }
        }, { passive: true });

        swipe.addEventListener('touchend', (e) => {
          if (e.touches.length < 2) this._pinchStartDist = null;
          if (this._touchStartX === null) return;
          const dx = e.changedTouches[0].clientX - this._touchStartX;
          const dy = e.changedTouches[0].clientY - this._touchStartY;
          this._touchStartX = null;
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && this.view !== 'agenda') {
            this.navigate(dx < 0 ? 1 : -1);
          }
        }, { passive: true });

        // Ctrl + Wheel Zoom on PC Web
        swipe.addEventListener('wheel', (e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            this.setZoom(this.zoom + (e.deltaY < 0 ? 0.1 : -0.1), false);
          }
        }, { passive: false });
      }

      // Drawer
      if (byId('gcalDrwBg')) byId('gcalDrwBg').onclick = () => { this.drawerOpen = false; this.render(); };
      root.querySelectorAll('[data-drw-view]').forEach((b) => { b.onclick = () => this.setView(b.dataset.drwView); });
      root.querySelectorAll('[data-cal-toggle]').forEach((el) => { el.onclick = () => { this.service.toggleCalendar(el.dataset.calToggle); this.render(); }; });
      if (byId('gcalDrwIcs')) byId('gcalDrwIcs').onclick = () => { this.drawerOpen = false; this.render(); this.onExportIcs(); };
      if (byId('gcalDrwTap')) byId('gcalDrwTap').onclick = () => { this.drawerOpen = false; this.render(); this.onExportTapCsv(); };

      // Detail Modal
      if (byId('gcalDetBg')) byId('gcalDetBg').onclick = (e) => { if (e.target === byId('gcalDetBg')) { this.detailEvent = null; this.render(); } };
      if (byId('gcalDetClose')) byId('gcalDetClose').onclick = () => { this.detailEvent = null; this.render(); };
      if (byId('gcalDetEdit')) byId('gcalDetEdit').onclick = () => this.openEdit(this.detailEvent);
      if (byId('gcalDetDel')) {
        byId('gcalDetDel').onclick = () => {
          const ev = this.detailEvent;
          if (!confirm('이 일정을 삭제할까요?')) return;
          if (ev.source === 'custom') this.service.deleteCustomEvent(ev.id);
          else { const p = this.getBoard().get(ev.projectId); if (p) p.setSchedule(ev.kind, ev.roundNo, '', '', ''); }
          this.detailEvent = null;
          this.onMutate();
          this.render();
          this.toast('일정이 삭제되었습니다.');
        };
      }
      if (byId('gcalDetWorkSel')) {
        byId('gcalDetWorkSel').onchange = (e) => {
          const ev = this.detailEvent;
          const p = this.getBoard().get(ev.projectId);
          if (!p) return;
          const next = e.target.value;
          p.setSchedule(ev.kind, ev.roundNo, ev.startDate, ev.endDate, next);
          this.onMutate();
          this.detailEvent = this._getEvents().find((x) => x.id === ev.id) || null;
          this.render();
          this.toast(`구분 변경: ${next}`);
        };
      }
      if (byId('gcalDetGoProj')) {
        byId('gcalDetGoProj').onclick = () => {
          const pid = this.detailEvent.projectId;
          this.detailEvent = null;
          this.render();
          this.onOpenProject(pid);
        };
      }

      // Editor Modal
      if (byId('gcalEdBg')) byId('gcalEdBg').onclick = (e) => { if (e.target === byId('gcalEdBg')) { this.editorState = null; this.render(); } };
      if (byId('gcalEdClose')) byId('gcalEdClose').onclick = () => { this.editorState = null; this.render(); };
      root.querySelectorAll('.gcal-ekind').forEach((b) => { b.onclick = () => { this.editorState.entryKind = b.dataset.ek; this.render(); }; });
      if (byId('edAllDay')) byId('edAllDay').onchange = (e) => { this.editorState.allDay = e.target.checked; this.render(); };
      if (byId('edPresetDay')) {
        byId('edPresetDay').onclick = () => {
          this.editorState.allDay = false; this.editorState.startTime = '09:00'; this.editorState.endTime = '17:00';
          if (this.editorState.entryKind === 'project') this.editorState.workType = '주/확정';
          this.render();
        };
      }
      if (byId('edPresetNight')) {
        byId('edPresetNight').onclick = () => {
          this.editorState.allDay = false; this.editorState.startTime = '22:00'; this.editorState.endTime = '23:59';
          if (this.editorState.entryKind === 'project') this.editorState.workType = '야/신청';
          this.render();
        };
      }
      if (byId('gcalEdSave')) {
        byId('gcalEdSave').onclick = () => {
          const st = this.editorState;
          const sd = byId('edStartDate').value;
          const ed = byId('edEndDate').value || sd;
          if (!sd) { this.toast('시작일을 선택해 주세요.'); return; }
          if (ed < sd) { this.toast('종료일이 시작일보다 빠를 수 없습니다.'); return; }
          try {
            if (st.entryKind === 'project') {
              const p = this.getBoard().get(byId('edProj').value);
              if (!p) throw new Error('공사를 찾을 수 없습니다.');
              p.setSchedule(byId('edKind').value, Number(byId('edRound').value), sd, ed, byId('edWorkType').value);
              this.onMutate();
              this.toast('공사 일정 저장 & 공정표 동기화 완료!');
            } else {
              const payload = {
                title: byId('edTitle').value.trim() || '(제목 없음)',
                projectId: byId('edCustomProj').value,
                startDate: sd, endDate: ed,
                allDay: byId('edAllDay').checked,
                startTime: byId('edStartTime') ? byId('edStartTime').value : '09:00',
                endTime: byId('edEndTime') ? byId('edEndTime').value : '10:00',
                location: byId('edLoc').value.trim(),
                memo: byId('edMemo').value.trim(),
              };
              if (st.mode === 'edit' && st.id) this.service.updateCustomEvent(st.id, payload);
              else this.service.addCustomEvent(payload);
              this.toast('일정이 저장되었습니다.');
            }
            this.selectedIso = sd; this.anchorIso = sd; this.editorState = null; this.render();
          } catch (err) { this.toast('오류: ' + err.message); }
        };
      }
    }
  }

  global.GoogleCalendarUI = GoogleCalendarUI;
})(window);
