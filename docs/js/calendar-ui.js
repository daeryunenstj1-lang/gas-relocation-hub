/**
 * My Glass App OS — 노조 집행부 앱(v2.38.1) 방식 스마트 월간 캘린더 컨트롤러 (calendar-ui.js)
 *
 * 핵심 운영방식:
 * - 주(Week) 단위 2레이어 오버레이 그리드 + 다일 연속 가로 바 (grid-column span + cont-left/cont-right)
 * - 모바일 기본(1.0x) 빈 줄 세로 자동 병합(2~3줄) · 확대/PC 화면 단어 단위 최대 4줄 자동 줄바꿈 + 초과 시 +N
 * - 물리 폭 확대/축소 (calScrollInner width: calc(scale * 100%)) + 두 손가락 핀치 줌 + 100% 시 1손가락 좌우 스와이프 월 이동(슬라이드 애니메이션)
 * - 상단 1줄 구분 필터 칩(건수 배지) + 공사별 선택 드롭다운 + 원클릭 '전체보기' 초기화 배너 + '+ 일정 등록'
 * - PC 2단(좌 달력 / 우 목록) · 모바일 1단 스택 + '월간목록(오늘 기준 D-Day 배지)' ↔ '선택일(공휴일 배지 · 수정/복제/삭제/공사상세)'
 * - 대한민국 법정 공휴일·대체공휴일 1줄 헤더 표기 + 공정표(배관/연결 1~5차) 실시간 양방향 동기화
 * - UI 컬러 이모티콘 0개: Apple SF 단색 라인 SVG(.sf-ico) 전용
 */
(function (global) {
  'use strict';

  const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
  const CAT_ORDER = ['seoul_conn', 'gg_conn', 'seoul_pipe', 'gg_pipe', 'meeting'];
  const CAT_SHORT = {
    seoul_pipe: '서울·배관',
    seoul_conn: '서울·연결',
    gg_pipe: '경기·배관',
    gg_conn: '경기·연결',
    meeting: '협의·회의',
  };

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function ico(name) {
    return global.GlassKit ? global.GlassKit.ico(name) : '';
  }

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatShortHoliday(name, expanded) {
    if (!name) return '';
    if (expanded) return name;
    if (name === '대체공휴일') return '대체';
    if (name === '임시공휴일') return '임시';
    if (name === '부처님오신날') return '석가탄신';
    if (name === '대통령선거') return '대선';
    if (name === '국회의원선거') return '총선';
    if (name.endsWith(' 연휴')) return name.replace(' 연휴', '');
    return name;
  }

  function formatDateKo(iso) {
    if (!iso) return '';
    const d = global.CalendarBlock.parseIsoDate(iso);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW_KO[d.getDay()]})`;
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
      this.year = now.getFullYear();
      this.month = now.getMonth() + 1; // 1~12
      this.selectedIso = this.todayIso;
      this.catFilter = 'ALL';          // 'ALL' | 'seoul_pipe' | 'seoul_conn' | 'gg_pipe' | 'gg_conn' | 'meeting'
      this.projectFilter = 'ALL';      // 'ALL' | projectId
      this.listView = 'month';         // 'month' | 'day'
      this.zoomScale = 1.0;            // 1.0 ~ 2.6
      this.slideDir = '';              // '' | 'left' | 'right'
      this.editorState = null;

      this._injectStyles();
    }

    _injectStyles() {
      if (document.getElementById('gcal-styles')) return;
      const st = document.createElement('style');
      st.id = 'gcal-styles';
      st.textContent = `
        /* ==================== 노조 집행부 앱(v2.38.1) 이식 스마트 글래스 캘린더 ==================== */
        .ucal {
          flex: 1; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch;
          padding: 12px 14px calc(94px + env(safe-area-inset-bottom));
          display: flex; flex-direction: column; gap: 14px;
          color: var(--text, #f5f5f7);
        }
        html.mode-desktop .ucal { padding: 16px 20px 24px; gap: 16px; }
        html.mode-portrait .ucal { padding: 10px 8px calc(94px + env(safe-area-inset-bottom)); gap: 12px; }
        .ucal * { box-sizing: border-box; }

        /* 상단 1줄 툴바: 카테고리 필터 칩 + 공사 선택 + 등록 버튼 */
        .ucal-toolbar {
          display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
          gap: 8px;
        }
        .ucal-chips {
          display: flex; align-items: center; gap: 6px;
          overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; flex: 1; min-width: 0;
        }
        .ucal-chips::-webkit-scrollbar { display: none; }
        .cal-filter-chip {
          display: inline-flex; align-items: center; gap: 5px;
          padding: 6px 10px; border-radius: 999px;
          border: 1px solid rgba(255,255,255,0.14);
          background: rgba(255,255,255,0.06);
          color: #cbd5e1; font-size: 11.5px; font-weight: 600;
          cursor: pointer; white-space: nowrap; flex-shrink: 0;
          transition: background 0.14s, border-color 0.14s, color 0.14s;
        }
        .cal-filter-chip:hover { background: rgba(255,255,255,0.12); color: #f5f5f7; }
        .cal-filter-chip.is-active {
          background: rgba(16,185,129,0.22);
          border-color: rgba(52,211,153,0.58);
          color: #34d399; font-weight: 700;
        }
        .cal-filter-dot { width: 7px; height: 7px; border-radius: 999px; display: inline-block; flex-shrink: 0; }
        .cal-filter-cnt { font-size: 10.5px; opacity: 0.78; font-variant-numeric: tabular-nums; }
        .cal-filter-chip.is-active .cal-filter-cnt { color: #a7f3d0; opacity: 1; }

        .ucal-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; flex-wrap: wrap; }
        .ucal-proj-sel {
          height: 33px; padding: 0 10px; border-radius: 10px; max-width: 170px;
          border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.07);
          color: #f5f5f7; font-size: 11.5px; font-weight: 600; outline: none; cursor: pointer;
        }
        .ucal-proj-sel option { background: #0f172a; color: #f5f5f7; }

        /* 필터 활성 시 원클릭 전체보기 배너 */
        .cal-active-filter-bar {
          display: flex; align-items: center; justify-content: space-between; gap: 8px;
          padding: 7px 12px; border-radius: 12px;
          background: rgba(16,185,129,0.14);
          border: 1px solid rgba(52,211,153,0.36);
          color: #a7f3d0; font-size: 12px; font-weight: 600;
        }
        .cal-filter-reset-btn {
          border: 1px solid rgba(52,211,153,0.52); background: rgba(16,185,129,0.24);
          color: #34d399; padding: 4px 10px; border-radius: 999px;
          font-size: 11.5px; font-weight: 700; cursor: pointer; white-space: nowrap;
        }
        .cal-filter-reset-btn:hover { background: #10b981; color: #04130d; }

        /* PC 2단 / 모바일 1단 레이아웃 (중첩 패널 금지: 내부는 투명 + 구분선) */
        .ucal-layout {
          display: flex; flex-direction: column; gap: 20px;
        }
        html.mode-desktop .ucal-layout {
          display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(320px, 0.9fr);
          gap: 24px; align-items: start;
        }

        /* 달력 상단 컨트롤 헤더 */
        .ucal-head {
          display: flex; align-items: center; justify-content: space-between;
          gap: 8px; flex-wrap: wrap; margin-bottom: 8px; padding: 0 2px;
        }
        .ucal-month-title {
          font-size: 17px; font-weight: 800; color: #f5f5f7; letter-spacing: -0.02em;
          min-width: 102px; text-align: center; font-variant-numeric: tabular-nums;
        }

        /* 물리 폭 핀치 확대/좌우 스크롤 래퍼 */
        .cal-scroll-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; touch-action: pan-y; }
        .ucal-cal-box.cal-zoom .cal-scroll-wrap { touch-action: pan-x pan-y; padding-bottom: 6px; }
        .cal-scroll-inner { width: calc(var(--cal-zoom-scale, 1) * 100%); transition: width 0.08s ease-out; }
        .ucal-cal-box.cal-pinching .cal-scroll-inner { transition: none; }
        .cal-zoom-hint {
          margin: 0 0 8px; padding: 6px 10px; border-radius: 10px;
          background: rgba(16,185,129,0.12); border: 1px dashed rgba(52,211,153,0.42);
          color: #a7f3d0; font-size: 11px; font-weight: 600; text-align: center;
        }

        /* 구글·노조 스타일 월간 격자 셸 */
        .cal-gcal-shell {
          border: 1px solid rgba(255,255,255,0.12);
          border-radius: 14px;
          overflow: hidden;
          background: rgba(8, 13, 24, 0.34);
        }
        .cal-weekdays {
          display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
          text-align: center; font-size: 11px; font-weight: 700; color: #94a3b8;
          padding: 6px 0 5px;
          background: rgba(255,255,255,0.04);
          border-bottom: 1px solid rgba(255,255,255,0.09);
        }
        .cal-gcal-body {
          display: flex; flex-direction: column;
          will-change: transform;
          transition: transform 0.16s ease-out;
        }
        .cal-gcal-body.is-swiping { transition: none; }
        @keyframes calSlideLeft  { from { opacity: 0.55; transform: translateX(26px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes calSlideRight { from { opacity: 0.55; transform: translateX(-26px); } to { opacity: 1; transform: translateX(0); } }
        .cal-gcal-body.slide-left  { animation: calSlideLeft 0.18s ease-out; }
        .cal-gcal-body.slide-right { animation: calSlideRight 0.18s ease-out; }

        /* 주(Week) 단위 2레이어 오버레이 행 */
        .cal-week {
          position: relative;
          display: grid;
          grid-template-columns: repeat(7, minmax(0, 1fr));
          border-bottom: 1px solid rgba(255,255,255,0.08);
        }
        .cal-week:last-child { border-bottom: none; }
        .cal-week-bg {
          grid-row: 1; grid-column: 1 / -1;
          display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
        }
        .cal-day-cell {
          min-height: 76px;
          padding: 3px 1px 4px;
          border: 0;
          border-right: 1px solid rgba(255,255,255,0.07);
          background: transparent;
          color: #dce5f0;
          display: flex; flex-direction: column; align-items: center; justify-content: flex-start;
          cursor: pointer; position: relative; font-family: inherit;
          transition: background 0.12s ease;
        }
        .cal-day-cell:last-child { border-right: none; }
        .cal-day-cell:hover { background: rgba(255,255,255,0.04); }
        .cal-day-cell.is-out { opacity: 0.34; background: rgba(0,0,0,0.16); }
        .cal-day-cell.sun .cal-day-num,
        .cal-day-cell.is-holiday .cal-day-num { color: #f87171 !important; font-weight: 800; }
        .cal-day-cell.sat:not(.is-holiday) .cal-day-num { color: #38bdf8; }

        .cal-day-head {
          display: flex; align-items: center; justify-content: center;
          gap: 2px; width: 100%; height: 21px; padding: 0 2px; overflow: hidden;
        }
        .cal-day-num {
          width: 20px; height: 20px; line-height: 20px;
          border-radius: 999px; font-size: 11px; font-weight: 800;
          text-align: center; font-variant-numeric: tabular-nums; flex-shrink: 0;
        }
        .cal-hol-label {
          font-size: 9px; font-weight: 700; color: #fca5a5; line-height: 1.1;
          max-width: calc(100% - 20px); overflow: hidden; text-overflow: ellipsis;
          white-space: nowrap; letter-spacing: -0.35px;
        }
        .cal-day-cell.today .cal-day-num {
          background: #34d399; color: #04130a !important; font-weight: 900;
          box-shadow: 0 0 8px rgba(52,211,153,0.45);
        }
        .cal-day-cell.selected {
          background: rgba(52,211,153,0.13);
          box-shadow: inset 0 0 0 1.5px rgba(52,211,153,0.82);
        }
        .cal-day-cell.selected .cal-day-num { color: #a7f3d0; font-weight: 900; }
        .cal-day-cell.today.selected .cal-day-num { color: #04130a !important; }

        /* 연속 가로 바 레이어 */
        .cal-week-events {
          grid-row: 1; grid-column: 1 / -1;
          padding: 25px 0 3px;
          display: grid;
          grid-template-columns: repeat(7, minmax(0, 1fr));
          grid-template-rows: repeat(3, 16px);
          grid-auto-rows: 16px;
          row-gap: 1.5px; column-gap: 0;
          pointer-events: none; z-index: 2; align-content: start;
        }
        .cal-span-bar {
          pointer-events: auto; cursor: pointer;
          height: 15px; line-height: 15px;
          margin: 0 1px; padding: 0 4px; border-radius: 4px;
          font-size: 9.8px; font-weight: 700; letter-spacing: -0.02em;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
          text-align: left; user-select: none; color: #ffffff;
          box-shadow: inset 0 0 0 0.5px rgba(255,255,255,0.18);
        }
        .cal-span-bar:active { filter: brightness(1.16); }
        .cal-span-bar.cont-left  { margin-left: 0; border-top-left-radius: 0; border-bottom-left-radius: 0; padding-left: 4px; }
        .cal-span-bar.cont-right { margin-right: 0; border-top-right-radius: 0; border-bottom-right-radius: 0; }

        /* 모바일 기본(1.0x) 빈 줄 세로 병합 2~3줄 자동 줄바꿈 */
        .cal-span-bar.wrap-2,
        .cal-span-bar.wrap-3 {
          height: auto; min-height: 15px; line-height: 1.24; padding: 1.5px 3.5px;
          white-space: normal; word-break: break-all; overflow-wrap: anywhere;
          display: -webkit-box; -webkit-box-orient: vertical; align-self: start;
        }
        .cal-span-bar.wrap-2 { -webkit-line-clamp: 2; }
        .cal-span-bar.wrap-3 { -webkit-line-clamp: 3; }

        .cal-more-bar {
          pointer-events: auto; cursor: pointer;
          height: 15px; line-height: 15px; padding: 0 4px;
          font-size: 9.8px; font-weight: 800; color: #34d399;
          text-align: left; white-space: nowrap; overflow: hidden;
        }

        /* 모바일 확대 모드 (1.25x 이상) */
        .ucal-cal-box.cal-zoom .cal-day-cell { min-height: calc(96px + (var(--cal-zoom-scale, 1.8) - 1) * 24px); }
        .ucal-cal-box.cal-zoom .cal-day-head { justify-content: flex-start; padding: 0 4px; gap: 4px; height: 22px; }
        .ucal-cal-box.cal-zoom .cal-day-num { width: 22px; height: 22px; line-height: 22px; font-size: 12px; }
        .ucal-cal-box.cal-zoom .cal-hol-label { font-size: 10.5px; }
        .ucal-cal-box.cal-zoom .cal-week-events { padding-top: 27px; grid-template-rows: none; grid-auto-rows: auto; row-gap: 3px; }
        .ucal-cal-box.cal-zoom .cal-span-bar {
          height: auto; min-height: 19px; line-height: 1.28; padding: 2.5px 5px; font-size: 11px;
          white-space: normal; word-break: keep-all; overflow-wrap: anywhere;
          display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; align-self: start;
        }
        .ucal-cal-box.cal-zoom .cal-more-bar { height: 18px; line-height: 18px; font-size: 10.5px; }

        /* PC 모드 (mode-desktop): 넓은 셀 + 4줄 단어 줄바꿈 */
        html.mode-desktop .cal-day-cell { min-height: 108px; padding-top: 3px; }
        html.mode-desktop .cal-day-head { justify-content: flex-start; padding: 0 5px; gap: 4px; height: 23px; }
        html.mode-desktop .cal-day-num { width: 22px; height: 22px; line-height: 22px; font-size: 12px; }
        html.mode-desktop .cal-hol-label { font-size: 10.5px; letter-spacing: -0.2px; }
        html.mode-desktop .cal-week-events { padding-top: 28px; grid-template-rows: none; grid-auto-rows: auto; row-gap: 3px; }
        html.mode-desktop .cal-span-bar {
          height: auto; min-height: 20px; line-height: 1.28; padding: 2.5px 6px; margin: 0 2px; font-size: 11.2px;
          white-space: normal; word-break: keep-all; overflow-wrap: anywhere;
          display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; align-self: start;
        }
        html.mode-desktop .cal-more-bar { height: 19px; line-height: 19px; font-size: 11px; padding-left: 5px; }
        html.mode-desktop .ucal-zoom-btn,
        html.mode-desktop .cal-zoom-hint,
        html.mode-desktop .cal-swipe-tip { display: none !important; }

        .cal-swipe-tip { text-align: center; font-size: 10.5px; color: #94a3b8; margin-top: 6px; font-weight: 600; }
        .cal-legend {
          display: flex; flex-wrap: wrap; justify-content: center; gap: 12px;
          padding-top: 8px; margin-top: 8px;
          border-top: 1px solid rgba(255,255,255,0.08);
          font-size: 11px; font-weight: 600; color: #a3b0c2;
        }

        /* 우측 / 하단 통합 목록 섹션 (월간목록 ↔ 선택일, 중첩 박스 없이 구분선으로 평탄화) */
        .ucal-side {
          display: flex; flex-direction: column;
          border-top: 1px solid rgba(255,255,255,0.10); padding-top: 14px;
        }
        html.mode-desktop .ucal-side {
          border-top: none; border-left: 1px solid rgba(255,255,255,0.10);
          padding-top: 0; padding-left: 20px;
        }
        .ucal-side-head {
          display: flex; align-items: center; justify-content: space-between;
          gap: 8px; flex-wrap: wrap; padding-bottom: 10px;
          border-bottom: 1px solid rgba(255,255,255,0.10); margin-bottom: 6px;
        }
        .ucal-side-title { font-size: 14px; font-weight: 700; color: #f5f5f7; }

        .cal-day-hol-pill {
          display: inline-flex; align-items: center; gap: 6px;
          padding: 4px 10px; margin: 6px 0 8px; border-radius: 999px;
          background: rgba(239,68,68,0.16); border: 1px solid rgba(248,113,113,0.44);
          color: #fecaca; font-size: 11.5px; font-weight: 700; width: fit-content;
        }
        .ucal-list-sec {
          font-size: 11.5px; font-weight: 700; color: #34d399;
          margin: 12px 0 4px; letter-spacing: 0.02em;
        }
        .ucal-list-sec.muted { color: #94a3b8; }

        /* 평탄화된 일정 행 (좌측 컬러 액센트 라인 + 얇은 하단 구분선) */
        .ucal-row {
          padding: 10px 4px 10px 10px;
          border-bottom: 1px solid rgba(255,255,255,0.08);
          border-left: 3px solid #34d399;
          display: flex; flex-direction: column; gap: 5px;
          transition: background 0.12s;
        }
        .ucal-row:last-child { border-bottom: none; }
        .ucal-row:hover { background: rgba(255,255,255,0.04); }
        .ucal-row.is-past { opacity: 0.62; }
        .ucal-row.is-selected { background: rgba(52,211,153,0.08); }
        .ucal-row-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
        .ucal-row-title { font-size: 13px; font-weight: 700; color: #f5f5f7; line-height: 1.38; word-break: keep-all; cursor: pointer; flex: 1; }
        .ucal-row-title:hover { color: #34d399; }
        .ucal-row-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }

        .cal-dday-tag {
          display: inline-block; padding: 2px 7px; border-radius: 999px;
          font-size: 10.5px; font-weight: 800; white-space: nowrap; flex-shrink: 0;
        }
        .cal-dday-tag.today  { background: rgba(16,185,129,0.24); color: #6ee7b7; border: 1px solid rgba(52,211,153,0.55); }
        .cal-dday-tag.soon   { background: rgba(251,191,36,0.18); color: #fcd34d; border: 1px solid rgba(251,191,36,0.45); }
        .cal-dday-tag.future { background: rgba(56,189,248,0.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.40); }
        .cal-dday-tag.past   { background: rgba(148,163,184,0.14); color: #94a3b8; border: 1px solid rgba(148,163,184,0.32); }

        /* 고밀도 글래스 모달 */
        .gcal-modal-bg { position: fixed; inset: 0; background: rgba(2,6,14,0.62); z-index: 68; display: flex; align-items: center; justify-content: center; padding: 12px; }
        .gcal-modal {
          background: rgba(10,15,28,0.88);
          backdrop-filter: saturate(185%) blur(26px); -webkit-backdrop-filter: saturate(185%) blur(26px);
          border: 1px solid rgba(255,255,255,0.16); border-radius: 20px;
          width: min(440px, 100%); max-height: 88%;
          display: flex; flex-direction: column; overflow: hidden;
          box-shadow: 0 20px 48px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.12);
          color: #f5f5f7;
        }
        .gcal-m-hd { padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.10); display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .gcal-m-bd { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; font-size: 13px; }
        .gcal-field label { display: block; font-size: 11.5px; font-weight: 700; color: #a3b0c2; margin-bottom: 4px; }
        .gcal-field input, .gcal-field select, .gcal-field textarea {
          width: 100%; padding: 8px 10px; border: 1px solid rgba(255,255,255,0.16);
          border-radius: 10px; background: rgba(255,255,255,0.07); color: #f5f5f7; font-size: 13px; outline: none;
        }
        .gcal-field select option { background: #0f172a; color: #f5f5f7; }
        .gcal-title-inp {
          width: 100%; border: none; border-bottom: 2px solid #34d399; border-radius: 0;
          background: transparent; color: #f5f5f7; padding: 6px 2px; font-size: 16px; font-weight: 700; outline: none;
        }
        html.mode-portrait .gcal-modal-bg { align-items: flex-end; padding: 0; }
        html.mode-portrait .gcal-modal { width: 100%; border-radius: 20px 20px 0 0; max-height: 90%; }
      `;
      document.head.appendChild(st);
    }

    _ymStr() {
      return `${this.year}-${String(this.month).padStart(2, '0')}`;
    }

    _isExpandedView() {
      return document.documentElement.classList.contains('mode-desktop') || this.zoomScale >= 1.25;
    }

    _allMonthEventsRaw() {
      // 모든 캘린더를 켠 상태로 가져온 뒤, 상단 필터 칩으로 깔끔하게 필터링 (노조 앱 방식)
      this.service.enableAllCalendars();
      return this.service.getAllEvents(this.getProjects(), {
        role: this.getRole(),
        regionFilter: this.getRegion(),
        query: '',
      });
    }

    _filterEvents(allEvents) {
      return allEvents.filter((ev) => {
        if (this.catFilter !== 'ALL' && ev.calendarId !== this.catFilter) return false;
        if (this.projectFilter !== 'ALL' && ev.projectId !== this.projectFilter) return false;
        return true;
      });
    }

    changeMonth(delta) {
      let y = this.year;
      let m = this.month + delta;
      if (m < 1) { m = 12; y--; }
      if (m > 12) { m = 1; y++; }
      this.year = y;
      this.month = m;
      const ym = this._ymStr();
      this.selectedIso = this.todayIso.slice(0, 7) === ym ? this.todayIso : `${ym}-01`;
      this.slideDir = delta > 0 ? 'left' : 'right';
      this.render();
      this.slideDir = '';
    }

    goToday() {
      const p = this.todayIso.split('-').map(Number);
      this.year = p[0];
      this.month = p[1];
      this.selectedIso = this.todayIso;
      this.render();
    }

    applyZoomScale(nextScale, anchorRatioX) {
      const prevZoomed = this.zoomScale >= 1.25;
      const clamped = Math.round(clamp(nextScale, 1.0, 2.6) * 100) / 100;
      this.zoomScale = clamped;
      const zoomed = clamped >= 1.25;
      const box = this.el.querySelector('#ucalCalBox');
      const wrap = this.el.querySelector('#calScrollWrap');
      const btn = this.el.querySelector('#calZoomBtn');
      const hint = this.el.querySelector('#calZoomHint');
      if (box) {
        box.style.setProperty('--cal-zoom-scale', String(clamped));
        box.classList.toggle('cal-zoom', zoomed);
      }
      if (wrap && typeof anchorRatioX === 'number' && !Number.isNaN(anchorRatioX)) {
        const maxScroll = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
        wrap.scrollLeft = Math.max(0, Math.min(maxScroll, Math.round(anchorRatioX * wrap.scrollWidth - wrap.clientWidth * 0.5)));
      } else if (wrap && clamped <= 1.01) {
        wrap.scrollLeft = 0;
      }
      if (btn) {
        btn.textContent = clamped > 1.05 ? `${Math.round(clamped * 100)}%` : '확대';
        btn.classList.toggle('is-active', clamped > 1.05);
      }
      if (hint) hint.classList.toggle('hidden', clamped <= 1.05);
      if (prevZoomed !== zoomed) this.render();
    }

    toggleMobileZoom() {
      if (this.zoomScale > 1.08) {
        this.applyZoomScale(1.0);
      } else {
        this.applyZoomScale(1.85, 0.35);
        this.toast('두 손가락 확대/축소 · 100%로 줄이면 좌우 스와이프 월 이동');
      }
    }

    openCreate(prefill = {}) {
      const projs = this.getProjects();
      this.editorState = {
        mode: 'create',
        entryKind: prefill.entryKind || (projs.length ? 'project' : 'custom'),
        projectId: prefill.projectId || (this.projectFilter !== 'ALL' ? this.projectFilter : (projs[0] ? projs[0].projectId : '')),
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
      this.render();
    }

    openEdit(ev, duplicate = false) {
      if (ev.source === 'project') {
        const nextRound = duplicate ? Math.min(5, (Number(ev.roundNo) || 1) + 1) : ev.roundNo;
        this.editorState = {
          mode: duplicate ? 'create' : 'edit',
          id: duplicate ? '' : ev.id,
          entryKind: 'project',
          projectId: ev.projectId,
          kind: ev.kind,
          roundNo: nextRound,
          workType: ev.workType || '주·예정',
          startDate: ev.startDate,
          endDate: ev.endDate,
          allDay: ev.allDay,
          startTime: ev.startTime || '09:00',
          endTime: ev.endTime || '17:00',
          location: ev.location || '',
          memo: ev.memo || '',
        };
      } else {
        this.editorState = {
          mode: duplicate ? 'create' : 'edit',
          id: duplicate ? '' : ev.id,
          entryKind: 'custom',
          projectId: ev.projectId || '',
          title: duplicate ? `${ev.title} (복사)` : ev.title,
          startDate: ev.startDate,
          endDate: ev.endDate,
          allDay: ev.allDay,
          startTime: ev.startTime || '14:00',
          endTime: ev.endTime || '15:00',
          location: ev.location || '',
          memo: ev.memo || '',
        };
      }
      this.render();
    }

    _buildWeekRowsHtml(visibleEvents) {
      const CB = global.CalendarBlock;
      const y = this.year;
      const m = this.month;
      const curYm = this._ymStr();
      const firstDate = new Date(y, m - 1, 1);
      const firstDow = firstDate.getDay();
      const daysInMonth = new Date(y, m, 0).getDate();
      const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;
      const monthStartIso = `${curYm}-01`;
      const gridStartIso = CB.addDays(monthStartIso, -firstDow);
      const gridEndIso = CB.addDays(gridStartIso, totalCells - 1);

      const isExpanded = this._isExpandedView();
      const maxLanes = isExpanded ? 5 : 3;

      // 그리드 범위에 걸치는 바 준비
      const bars = visibleEvents
        .filter((ev) => ev.endDate >= gridStartIso && ev.startDate <= gridEndIso)
        .map((ev) => ({
          ev,
          start: ev.startDate,
          end: ev.endDate || ev.startDate,
          label: ev.source === 'project'
            ? `${ev.kind}${ev.roundNo} ${ev.projectName}`
            : ev.title,
        }));

      let weeksHtml = '';
      for (let w = 0; w < totalCells / 7; w++) {
        const weekStartIso = CB.addDays(gridStartIso, w * 7);
        const weekEndIso = CB.addDays(weekStartIso, 6);
        const weekDates = [];
        let bgHtml = '';

        for (let c = 0; c < 7; c++) {
          const ds = CB.addDays(weekStartIso, c);
          weekDates.push(ds);
          const isOut = ds.slice(0, 7) !== curYm;
          const dayNum = Number(ds.slice(8, 10));
          const holName = CB.getHoliday(ds) || '';
          const shortHol = holName ? formatShortHoliday(holName, isExpanded) : '';
          const cls = ['cal-day-cell'];
          if (c === 0) cls.push('sun');
          if (c === 6) cls.push('sat');
          if (holName) cls.push('is-holiday');
          if (isOut) cls.push('is-out');
          if (ds === this.todayIso) cls.push('today');
          if (ds === this.selectedIso) cls.push('selected');

          bgHtml += `<button type="button" class="${cls.join(' ')}" data-cell-iso="${ds}" data-out="${isOut ? '1' : '0'}" title="${escHtml(holName)}">
            <span class="cal-day-head">
              <span class="cal-day-num">${dayNum}</span>
              ${shortHol ? `<span class="cal-hol-label">${escHtml(shortHol)}</span>` : ''}
            </span>
          </button>`;
        }

        // 주 경계 클리핑 세그먼트 생성
        const segs = [];
        bars.forEach((b) => {
          if (b.end < weekStartIso || b.start > weekEndIso) return;
          const effS = b.start < weekStartIso ? weekStartIso : b.start;
          const effE = b.end > weekEndIso ? weekEndIso : b.end;
          const c0 = weekDates.indexOf(effS);
          const c1 = weekDates.indexOf(effE);
          if (c0 === -1 || c1 === -1) return;
          segs.push({
            bar: b,
            c0,
            c1,
            span: (c1 - c0) + 1,
            contLeft: b.start < weekStartIso,
            contRight: b.end > weekEndIso,
          });
        });

        // 긴 연속 일정 우선 -> 카테고리 우선 -> 시작일순
        segs.sort((a, b) => {
          if (b.span !== a.span) return b.span - a.span;
          const cd = CAT_ORDER.indexOf(a.bar.ev.calendarId) - CAT_ORDER.indexOf(b.bar.ev.calendarId);
          if (cd !== 0) return cd;
          if (a.c0 !== b.c0) return a.c0 - b.c0;
          return String(a.bar.ev.startTime || '').localeCompare(String(b.bar.ev.startTime || ''));
        });

        const lanes = [];
        const placed = [];
        const hiddenByCol = [0, 0, 0, 0, 0, 0, 0];

        segs.forEach((seg) => {
          let lane = -1;
          for (let r = 0; r < lanes.length; r++) {
            let free = true;
            for (let c = seg.c0; c <= seg.c1; c++) {
              if (lanes[r][c]) { free = false; break; }
            }
            if (free) { lane = r; break; }
          }
          if (lane === -1) {
            lane = lanes.length;
            lanes.push([false, false, false, false, false, false, false]);
          }
          for (let c = seg.c0; c <= seg.c1; c++) lanes[lane][c] = true;

          if (lane < maxLanes) placed.push({ seg, lane });
          else for (let c = seg.c0; c <= seg.c1; c++) hiddenByCol[c]++;
        });

        while (lanes.length < maxLanes) lanes.push([false, false, false, false, false, false, false]);
        placed.sort((a, b) => a.lane - b.lane);

        let barsHtml = '';
        placed.forEach(({ seg, lane }) => {
          let rowSpan = 1;
          // 모바일 기본(1.0x)에서 아래 줄이 비어 있으면 2~3줄 자동 병합해 제목 표시
          if (!isExpanded) {
            const maxRowEnd = Math.min(maxLanes - 1, lane + 2);
            for (let nextR = lane + 1; nextR <= maxRowEnd; nextR++) {
              let allFree = true;
              for (let c = seg.c0; c <= seg.c1; c++) {
                if (lanes[nextR][c]) { allFree = false; break; }
              }
              if (!allFree) break;
              for (let c = seg.c0; c <= seg.c1; c++) lanes[nextR][c] = true;
              rowSpan++;
            }
          }
          const bCls = ['cal-span-bar'];
          if (seg.contLeft) bCls.push('cont-left');
          if (seg.contRight) bCls.push('cont-right');
          if (!isExpanded && rowSpan === 2) bCls.push('wrap-2');
          else if (!isExpanded && rowSpan >= 3) bCls.push('wrap-3');

          const rowStyle = `${lane + 1}${rowSpan > 1 ? ` / span ${rowSpan}` : ''}`;
          const clickIso = weekDates[seg.c0];
          barsHtml += `<div class="${bCls.join(' ')}" style="grid-column:${seg.c0 + 1} / span ${seg.span};grid-row:${rowStyle};background:${seg.bar.ev.color};" data-bar-ev="${escHtml(seg.bar.ev.id)}" data-bar-iso="${clickIso}" title="${escHtml(seg.bar.ev.title)}">${escHtml(seg.bar.label)}</div>`;
        });

        for (let c = 0; c < 7; c++) {
          if (hiddenByCol[c] > 0) {
            const ds = weekDates[c];
            const isOut = ds.slice(0, 7) !== curYm;
            barsHtml += `<div class="cal-more-bar" style="grid-column:${c + 1} / span 1;grid-row:${maxLanes + 1};" data-more-iso="${ds}" data-out="${isOut ? '1' : '0'}">+${hiddenByCol[c]}</div>`;
          }
        }

        weeksHtml += `<div class="cal-week">
          <div class="cal-week-bg">${bgHtml}</div>
          <div class="cal-week-events">${barsHtml}</div>
        </div>`;
      }
      return weeksHtml;
    }

    _renderSideListHtml(visibleEvents, monthEvents) {
      const CB = global.CalendarBlock;
      const PB = global.ProjectBlock;
      const workTypes = PB.WORK_TYPES.filter(Boolean);
      const canEditAll = this.getRole() === 'ADMIN';

      if (this.listView === 'month') {
        const upcoming = [];
        const past = [];
        monthEvents.forEach((ev) => {
          const endRef = (ev.endDate && ev.endDate >= ev.startDate) ? ev.endDate : ev.startDate;
          if (endRef >= this.todayIso) upcoming.push(ev);
          else past.push(ev);
        });
        const renderItem = (ev, isPast) => {
          const diff = CB.diffDays(this.todayIso, ev.startDate);
          const inRangeToday = ev.startDate <= this.todayIso && this.todayIso <= ev.endDate;
          let ddayTxt = '';
          let ddayCls = 'future';
          if (inRangeToday || diff === 0) { ddayTxt = '오늘'; ddayCls = 'today'; }
          else if (diff > 0) { ddayTxt = `D-${diff}`; ddayCls = diff <= 7 ? 'soon' : 'future'; }
          else { ddayTxt = `D+${Math.abs(diff)}`; ddayCls = 'past'; }

          const dateSpan = ev.startDate === ev.endDate
            ? formatDateKo(ev.startDate)
            : `${ev.startDate.slice(5)} ~ ${ev.endDate.slice(5)}`;
          const selectedHere = ev.startDate <= this.selectedIso && this.selectedIso <= ev.endDate;
          const catName = CAT_SHORT[ev.calendarId] || '일정';

          return `<div class="ucal-row ${isPast ? 'is-past' : ''} ${selectedHere ? 'is-selected' : ''}" style="border-left-color:${ev.color};">
            <div class="ucal-row-top">
              <div class="ucal-row-title" data-jump-iso="${ev.startDate}">${escHtml(ev.title)}</div>
              <span class="cal-dday-tag ${ddayCls}">${ddayTxt}</span>
            </div>
            <div style="font-size:11.5px;color:#a3b0c2;">${dateSpan} · ${ev.allDay ? '종일' : `${ev.startTime}~${ev.endTime}`} · ${catName}</div>
            <div class="ucal-row-foot">
              <span style="font-size:11px;color:#94a3b8;">${escHtml(ev.location || '')}</span>
              <div style="display:flex;gap:5px;align-items:center;">
                ${ev.source === 'project' ? `<select class="tag-sel" data-inline-work="${escHtml(ev.id)}" style="font-size:11px;padding:2px 6px;">${workTypes.map((wt) => `<option value="${wt}" ${ev.workType === wt ? 'selected' : ''}>${wt}</option>`).join('')}</select>` : ''}
                ${canEditAll || ev.source === 'custom' ? `<button class="btn-glass" style="padding:3px 7px;font-size:11px;" data-edit-ev="${escHtml(ev.id)}">수정</button>` : ''}
                ${ev.projectId ? `<button class="btn-glass is-active" style="padding:3px 7px;font-size:11px;" data-open-proj="${escHtml(ev.projectId)}">상세</button>` : ''}
              </div>
            </div>
          </div>`;
        };

        if (!monthEvents.length) {
          return `<div style="text-align:center;padding:28px 8px;color:#a3b0c2;font-size:12.5px;">${this.month}월 조건에 맞는 일정이 없습니다.</div>`;
        }
        let html = '';
        if (upcoming.length) html += `<div class="ucal-list-sec">다가오는 일정 (${upcoming.length})</div>${upcoming.map((e) => renderItem(e, false)).join('')}`;
        if (past.length) html += `<div class="ucal-list-sec muted">지난 일정 (${past.length})</div>${past.map((e) => renderItem(e, true)).join('')}`;
        return html;
      }

      // 선택일 보기
      const ds = this.selectedIso;
      const holName = CB.getHoliday(ds) || '';
      const dayEvs = this.service.eventsOnDate(visibleEvents, ds);
      const prjEvs = dayEvs.filter((e) => e.source === 'project');
      const customEvs = dayEvs.filter((e) => e.source !== 'project');

      const renderDayRow = (ev) => {
        const canEdit = canEditAll || ev.source === 'custom';
        const catName = CAT_SHORT[ev.calendarId] || '일정';
        return `<div class="ucal-row" style="border-left-color:${ev.color};">
          <div class="ucal-row-top">
            <div class="ucal-row-title" data-edit-ev="${escHtml(ev.id)}">${escHtml(ev.title)}</div>
            <span style="font-size:11px;font-weight:700;color:${ev.color};flex-shrink:0;">${catName}</span>
          </div>
          <div style="font-size:11.5px;color:#a3b0c2;">${ev.allDay ? `종일 (${ev.startDate.slice(5)}~${ev.endDate.slice(5)})` : `${ev.startTime}~${ev.endTime}`}${ev.location ? ' · ' + escHtml(ev.location) : ''}</div>
          ${ev.memo ? `<div style="font-size:11.5px;color:#cbd5e1;line-height:1.45;word-break:keep-all;">${escHtml(ev.memo)}</div>` : ''}
          <div class="ucal-row-foot">
            <div>
              ${ev.source === 'project' ? `<select class="tag-sel" data-inline-work="${escHtml(ev.id)}" style="font-size:11px;padding:2px 6px;">${workTypes.map((wt) => `<option value="${wt}" ${ev.workType === wt ? 'selected' : ''}>${wt}</option>`).join('')}</select>` : ''}
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${canEdit ? `<button class="btn-glass" style="padding:3px 7px;font-size:11px;" data-edit-ev="${escHtml(ev.id)}">수정</button>` : ''}
              ${canEdit ? `<button class="btn-glass" style="padding:3px 7px;font-size:11px;" data-dup-ev="${escHtml(ev.id)}">복제</button>` : ''}
              ${canEdit ? `<button class="btn-glass is-danger" style="padding:3px 7px;font-size:11px;" data-del-ev="${escHtml(ev.id)}">삭제</button>` : ''}
              ${ev.projectId ? `<button class="btn-glass is-active" style="padding:3px 7px;font-size:11px;" data-open-proj="${escHtml(ev.projectId)}">공사상세</button>` : ''}
            </div>
          </div>
        </div>`;
      };

      let out = '';
      if (holName) out += `<div class="cal-day-hol-pill">공휴일 · ${escHtml(holName)}</div>`;
      if (prjEvs.length) out += `<div class="ucal-list-sec">공사 일정 · 배관/연결 (${prjEvs.length})</div>${prjEvs.map(renderDayRow).join('')}`;
      if (customEvs.length) out += `<div class="ucal-list-sec muted">협의 · 회의 일정 (${customEvs.length})</div>${customEvs.map(renderDayRow).join('')}`;
      if (!prjEvs.length && !customEvs.length) {
        out += `<div style="text-align:center;padding:22px 8px;color:#a3b0c2;font-size:12px;">이 날짜에 등록된 일정이 없습니다. 위 [+ 일정 등록] 또는 [${this.month}월 목록]을 눌러보세요.</div>`;
      }
      return out;
    }

    _renderEditorModal(st) {
      const projs = this.getProjects();
      const PB = global.ProjectBlock;
      const isPrj = st.entryKind === 'project' && projs.length > 0;
      return `
        <div class="gcal-modal-bg" id="gcalEdBg">
          <div class="gcal-modal">
            <div class="gcal-m-hd">
              <button class="btn-glass" id="gcalEdClose" style="padding:5px 8px;">${ico('x')}</button>
              <b style="font-size:14px;">${st.mode === 'edit' ? '일정 수정' : '새 일정 등록'}</b>
              <button class="btn-glass is-active" id="gcalEdSave" style="padding:6px 14px;border-radius:999px;">저장</button>
            </div>
            <div class="gcal-m-bd">
              ${st.mode === 'create' && projs.length ? `
                <div class="seg" style="width:100%;">
                  <button type="button" class="gcal-ekind ${isPrj ? 'active' : ''}" data-ek="project" style="flex:1;padding:6px;">공사 일정 (공정표 연동)</button>
                  <button type="button" class="gcal-ekind ${!isPrj ? 'active' : ''}" data-ek="custom" style="flex:1;padding:6px;">협의 · 회의 일정</button>
                </div>` : ''}

              ${isPrj ? `
                <div class="gcal-field">
                  <label>연결할 공사</label>
                  <select id="edProj">${projs.map((p) => `<option value="${p.projectId}" ${p.projectId === st.projectId ? 'selected' : ''}>[${p.region}] ${escHtml(p.name)}</option>`).join('')}</select>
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
                    <select id="edRound">${[1,2,3,4,5].map((n) => `<option value="${n}" ${Number(st.roundNo) === n ? 'selected' : ''}>${n}차</option>`).join('')}</select>
                  </div>
                  <div class="gcal-field">
                    <label>구분</label>
                    <select id="edWorkType">${PB.WORK_TYPES.filter(Boolean).map((wt) => `<option value="${wt}" ${st.workType === wt ? 'selected' : ''}>${wt}</option>`).join('')}</select>
                  </div>
                </div>
              ` : `
                <input id="edTitle" class="gcal-title-inp" placeholder="제목 입력 (예: 조합 협의 회의)" value="${escHtml(st.title || '')}" />
                <div class="gcal-field">
                  <label>관련 공사 (선택)</label>
                  <select id="edCustomProj">
                    <option value="">(전체 공통)</option>
                    ${projs.map((p) => `<option value="${p.projectId}" ${p.projectId === st.projectId ? 'selected' : ''}>${escHtml(p.name)}</option>`).join('')}
                  </select>
                </div>
              `}

              <div style="display:flex;align-items:center;justify-content:space-between;padding:2px 0;">
                <label style="display:flex;align-items:center;gap:6px;font-weight:600;cursor:pointer;color:#e2e8f0;">
                  <input type="checkbox" id="edAllDay" ${st.allDay ? 'checked' : ''} style="width:auto;" /> 종일
                </label>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn-glass" id="edPresetDay" style="padding:4px 8px;font-size:11px;">주간 09~17</button>
                  <button type="button" class="btn-glass" id="edPresetNight" style="padding:4px 8px;font-size:11px;">야간 22~24</button>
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
                <div class="gcal-field"><label>장소</label><input type="text" id="edLoc" placeholder="장소 입력" value="${escHtml(st.location || '')}" /></div>
                <div class="gcal-field"><label>메모</label><textarea id="edMemo" rows="2" placeholder="협의 내용·안건 입력">${escHtml(st.memo || '')}</textarea></div>
              ` : `<div style="font-size:11.5px;color:#a7f3d0;background:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.3);padding:8px 10px;border-radius:10px;">저장하면 <b>공정관리 표</b>의 배관/연결 일정에도 즉시 반영됩니다.</div>`}
            </div>
          </div>
        </div>
      `;
    }

    render() {
      const CB = global.CalendarBlock;
      const allEvents = this._allMonthEventsRaw();
      const ym = this._ymStr();
      const monthStart = `${ym}-01`;
      const monthEnd = `${ym}-${String(new Date(this.year, this.month, 0).getDate()).padStart(2, '0')}`;
      const allInMonth = allEvents.filter((ev) => ev.endDate >= monthStart && ev.startDate <= monthEnd);
      const visibleEvents = this._filterEvents(allEvents);
      const visibleInMonth = visibleEvents.filter((ev) => ev.endDate >= monthStart && ev.startDate <= monthEnd);
      const projects = this.getProjects();

      // 카테고리별 이번 달 건수 계산
      const cntByCat = { ALL: allInMonth.length };
      CB.CALENDARS.forEach((c) => {
        cntByCat[c.id] = allInMonth.filter((ev) => ev.calendarId === c.id).length;
      });

      const isFiltered = this.catFilter !== 'ALL' || this.projectFilter !== 'ALL';
      const filterDescParts = [];
      if (this.catFilter !== 'ALL') filterDescParts.push(CAT_SHORT[this.catFilter] || this.catFilter);
      if (this.projectFilter !== 'ALL') {
        const p = this.getBoard().get(this.projectFilter);
        if (p) filterDescParts.push(p.name);
      }

      const sideHeading = this.listView === 'month'
        ? `${this.month}월 일정 (${visibleInMonth.length}건)`
        : `${formatDateKo(this.selectedIso)}`;

      const isZoomed = this.zoomScale >= 1.25;
      const slideCls = this.slideDir ? `slide-${this.slideDir}` : '';

      this.el.innerHTML = `
        <div class="ucal" id="ucalRoot">
          <!-- 상단 1줄 필터 칩 + 공사 선택 + 등록 버튼 (노조 집행부 앱 방식) -->
          <div class="ucal-toolbar">
            <div class="ucal-chips">
              <button type="button" class="cal-filter-chip ${this.catFilter === 'ALL' ? 'is-active' : ''}" data-cat="ALL">
                <span>전체</span><span class="cal-filter-cnt">${cntByCat.ALL}</span>
              </button>
              ${CB.CALENDARS.map((c) => `
                <button type="button" class="cal-filter-chip ${this.catFilter === c.id ? 'is-active' : ''}" data-cat="${c.id}">
                  <span class="cal-filter-dot" style="background:${c.color};"></span>
                  <span>${CAT_SHORT[c.id] || c.name}</span>
                  <span class="cal-filter-cnt">${cntByCat[c.id] || 0}</span>
                </button>
              `).join('')}
            </div>
            <div class="ucal-actions">
              <select id="ucalProjFilter" class="ucal-proj-sel" title="공사별 필터">
                <option value="ALL">공사: 전체 보기</option>
                ${projects.map((p) => `<option value="${p.projectId}" ${this.projectFilter === p.projectId ? 'selected' : ''}>${escHtml(p.name)}</option>`).join('')}
              </select>
              <button type="button" class="btn-glass is-active" id="ucalAddBtn" style="height:33px;padding:0 12px;font-size:12px;">${ico('plus')} 일정 등록</button>
            </div>
          </div>

          ${isFiltered ? `
            <div class="cal-active-filter-bar">
              <span>필터 적용 중: ${escHtml(filterDescParts.join(' · '))} (${visibleInMonth.length}건)</span>
              <button type="button" class="cal-filter-reset-btn" id="ucalResetFilters">전체보기</button>
            </div>` : ''}

          <!-- 메인 2단(PC) / 1단(모바일) 레이아웃 -->
          <div class="ucal-layout">
            <!-- 좌측/상단: 주 단위 연속바 월간 달력 -->
            <div id="ucalCalBox" class="ucal-cal-box ${isZoomed ? 'cal-zoom' : ''}" style="--cal-zoom-scale:${this.zoomScale};">
              <div class="ucal-head">
                <div style="display:flex;align-items:center;gap:6px;">
                  <button type="button" class="btn-glass" id="ucalPrev" style="width:32px;height:32px;padding:0;" aria-label="이전 달">${ico('chevronLeft')}</button>
                  <span class="ucal-month-title">${this.year}년 ${this.month}월</span>
                  <button type="button" class="btn-glass" id="ucalNext" style="width:32px;height:32px;padding:0;" aria-label="다음 달">${ico('chevronRight')}</button>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  <button type="button" id="calZoomBtn" class="btn-glass ucal-zoom-btn ${this.zoomScale > 1.05 ? 'is-active' : ''}" style="padding:5px 10px;font-size:12px;">${this.zoomScale > 1.05 ? `${Math.round(this.zoomScale * 100)}%` : '확대'}</button>
                  <button type="button" id="ucalTodayBtn" class="btn-glass" style="padding:5px 10px;font-size:12px;">오늘</button>
                  <button type="button" id="ucalIcsBtn" class="btn-glass" style="padding:5px 9px;font-size:11.5px;" title="아웃룩 .ics 내보내기">${ico('download')} ICS</button>
                  <button type="button" id="ucalTapBtn" class="btn-glass" style="padding:5px 9px;font-size:11.5px;" title="태핑 연결 CSV 내보내기">${ico('link')} 태핑</button>
                </div>
              </div>

              <div id="calZoomHint" class="cal-zoom-hint ${this.zoomScale <= 1.05 ? 'hidden' : ''}">
                두 손가락 확대/축소 · 확대 상태에선 좌우 스크롤 · 100%로 줄이면 좌우 스와이프 월 이동
              </div>

              <div id="calScrollWrap" class="cal-scroll-wrap">
                <div id="calScrollInner" class="cal-scroll-inner">
                  <div class="cal-gcal-shell">
                    <div class="cal-weekdays">
                      <div style="color:#f87171;">일</div><div>월</div><div>화</div><div>수</div><div>목</div><div>금</div><div style="color:#38bdf8;">토</div>
                    </div>
                    <div id="calGrid" class="cal-gcal-body ${slideCls}">
                      ${this._buildWeekRowsHtml(visibleEvents)}
                    </div>
                  </div>
                </div>
              </div>

              <div class="cal-swipe-tip">좌우로 밀어 전달 · 다음달 이동 · 두 손가락 확대 가능</div>
              <div class="cal-legend">
                ${CB.CALENDARS.map((c) => `
                  <span style="display:inline-flex;align-items:center;gap:5px;">
                    <i class="cal-filter-dot" style="background:${c.color};"></i>${CAT_SHORT[c.id] || c.name}
                  </span>
                `).join('')}
              </div>
            </div>

            <!-- 우측/하단: 월간목록(D-Day) ↔ 선택일 상세 패널 -->
            <div class="ucal-side">
              <div class="ucal-side-head">
                <div class="ucal-side-title">${sideHeading}</div>
                <div style="display:flex;gap:6px;">
                  <button type="button" id="calViewMonthBtn" class="btn-glass ${this.listView === 'month' ? 'is-active' : ''}" style="padding:5px 10px;font-size:11.5px;">${this.month}월 목록</button>
                  <button type="button" id="calViewDayBtn" class="btn-glass ${this.listView === 'day' ? 'is-active' : ''}" style="padding:5px 10px;font-size:11.5px;">선택일</button>
                </div>
              </div>
              <div id="selectedDayEvents">
                ${this._renderSideListHtml(visibleEvents, visibleInMonth)}
              </div>
            </div>
          </div>

          ${this.editorState ? this._renderEditorModal(this.editorState) : ''}
        </div>
      `;

      this._bind(visibleEvents);
    }

    _bind(visibleEvents) {
      const root = this.el;
      const byId = (id) => root.querySelector('#' + id);
      const evMap = Object.fromEntries(visibleEvents.map((e) => [e.id, e]));

      // 상단 필터 칩 & 공사 선택 & 전체보기
      root.querySelectorAll('.cal-filter-chip').forEach((b) => {
        b.onclick = () => {
          this.catFilter = b.dataset.cat;
          this.render();
        };
      });
      if (byId('ucalProjFilter')) {
        byId('ucalProjFilter').onchange = (e) => {
          this.projectFilter = e.target.value;
          this.render();
        };
      }
      if (byId('ucalResetFilters')) {
        byId('ucalResetFilters').onclick = () => {
          this.catFilter = 'ALL';
          this.projectFilter = 'ALL';
          this.render();
          this.toast('필터를 초기화했습니다.');
        };
      }

      if (byId('ucalAddBtn')) byId('ucalAddBtn').onclick = () => this.openCreate({ startDate: this.selectedIso });
      if (byId('ucalPrev')) byId('ucalPrev').onclick = () => this.changeMonth(-1);
      if (byId('ucalNext')) byId('ucalNext').onclick = () => this.changeMonth(1);
      if (byId('ucalTodayBtn')) byId('ucalTodayBtn').onclick = () => this.goToday();
      if (byId('calZoomBtn')) byId('calZoomBtn').onclick = () => this.toggleMobileZoom();
      if (byId('ucalIcsBtn')) byId('ucalIcsBtn').onclick = () => this.onExportIcs();
      if (byId('ucalTapBtn')) byId('ucalTapBtn').onclick = () => this.onExportTapCsv();

      if (byId('calViewMonthBtn')) byId('calViewMonthBtn').onclick = () => { this.listView = 'month'; this.render(); };
      if (byId('calViewDayBtn')) byId('calViewDayBtn').onclick = () => { this.listView = 'day'; this.render(); };

      // 날짜 셀 클릭 -> 선택일 보기 전환 (타월 날짜면 해당 월로 이동)
      const selectDate = (ds, isOut) => {
        this.selectedIso = ds;
        this.listView = 'day';
        if (isOut) {
          const p = ds.split('-').map(Number);
          this.year = p[0];
          this.month = p[1];
        }
        this.render();
      };

      root.querySelectorAll('[data-cell-iso]').forEach((cell) => {
        cell.onclick = () => selectDate(cell.dataset.cellIso, cell.dataset.out === '1');
      });
      root.querySelectorAll('[data-more-iso]').forEach((m) => {
        m.onclick = (e) => { e.stopPropagation(); selectDate(m.dataset.moreIso, m.dataset.out === '1'); };
      });
      root.querySelectorAll('[data-bar-ev]').forEach((bar) => {
        bar.onclick = (e) => {
          e.stopPropagation();
          this.selectedIso = bar.dataset.barIso;
          this.listView = 'day';
          this.render();
        };
      });
      root.querySelectorAll('[data-jump-iso]').forEach((el) => {
        el.onclick = () => {
          this.selectedIso = el.dataset.jumpIso;
          this.listView = 'day';
          this.render();
        };
      });

      // 선택일/월간목록 내 인라인 구분 드롭다운 · 수정 · 복제 · 삭제 · 공사상세
      root.querySelectorAll('[data-inline-work]').forEach((sel) => {
        sel.onchange = (e) => {
          const ev = evMap[sel.dataset.inlineWork];
          if (!ev) return;
          const p = this.getBoard().get(ev.projectId);
          if (!p) return;
          p.setSchedule(ev.kind, ev.roundNo, ev.startDate, ev.endDate, e.target.value);
          this.onMutate();
          this.render();
          this.toast(`구분 변경: ${e.target.value}`);
        };
      });
      root.querySelectorAll('[data-edit-ev]').forEach((btn) => {
        btn.onclick = () => { const ev = evMap[btn.dataset.editEv]; if (ev) this.openEdit(ev, false); };
      });
      root.querySelectorAll('[data-dup-ev]').forEach((btn) => {
        btn.onclick = () => { const ev = evMap[btn.dataset.dupEv]; if (ev) this.openEdit(ev, true); };
      });
      root.querySelectorAll('[data-del-ev]').forEach((btn) => {
        btn.onclick = () => {
          const ev = evMap[btn.dataset.delEv];
          if (!ev || !confirm('이 일정을 삭제할까요?')) return;
          if (ev.source === 'custom') this.service.deleteCustomEvent(ev.id);
          else {
            const p = this.getBoard().get(ev.projectId);
            if (p) p.setSchedule(ev.kind, ev.roundNo, '', '', '');
          }
          this.onMutate();
          this.render();
          this.toast('일정이 삭제되었습니다.');
        };
      });
      root.querySelectorAll('[data-open-proj]').forEach((btn) => {
        btn.onclick = () => this.onOpenProject(btn.dataset.openProj);
      });

      // 두 손가락 핀치 확대/축소 + 1손가락 좌우 스와이프 월 이동 (노조 집행부 앱 v2.38.1 엔진)
      const wrap = byId('calScrollWrap');
      const box = byId('ucalCalBox');
      if (wrap && box) {
        let pinchActive = false;
        let startDist = 0;
        let startScale = 1;
        let anchorRatioX = 0.5;
        let swipeActive = false;
        let swipeLocked = false;
        let swipeStartX = 0;
        let swipeStartY = 0;
        let swipeLastX = 0;
        let swipeStartTime = 0;

        const touchDist = (t0, t1) => Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const resetSwipe = () => {
          const grid = byId('calGrid');
          if (grid) { grid.classList.remove('is-swiping'); grid.style.transform = ''; }
        };

        wrap.addEventListener('touchstart', (ev) => {
          if (ev.touches && ev.touches.length === 2) {
            swipeActive = false; swipeLocked = false; resetSwipe();
            pinchActive = true;
            box.classList.add('cal-pinching');
            startDist = Math.max(10, touchDist(ev.touches[0], ev.touches[1]));
            startScale = this.zoomScale || 1;
            const rect = wrap.getBoundingClientRect();
            const midX = (ev.touches[0].clientX + ev.touches[1].clientX) / 2;
            const contentX = wrap.scrollLeft + (midX - rect.left);
            anchorRatioX = wrap.scrollWidth > 0 ? (contentX / wrap.scrollWidth) : 0.5;
            return;
          }
          if (ev.touches && ev.touches.length === 1 && this.zoomScale <= 1.05 && wrap.scrollLeft <= 2) {
            swipeActive = true; swipeLocked = false;
            swipeStartX = ev.touches[0].clientX;
            swipeStartY = ev.touches[0].clientY;
            swipeLastX = swipeStartX;
            swipeStartTime = Date.now();
          }
        }, { passive: true });

        wrap.addEventListener('touchmove', (ev) => {
          if (pinchActive && ev.touches && ev.touches.length === 2) {
            ev.preventDefault();
            const dist = touchDist(ev.touches[0], ev.touches[1]);
            this.applyZoomScale(startScale * (dist / startDist), anchorRatioX);
            return;
          }
          if (!swipeActive || !ev.touches || ev.touches.length !== 1) return;
          const dx = ev.touches[0].clientX - swipeStartX;
          const dy = ev.touches[0].clientY - swipeStartY;
          swipeLastX = ev.touches[0].clientX;
          if (!swipeLocked) {
            if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
            if (Math.abs(dx) > Math.abs(dy) * 1.3) swipeLocked = true;
            else { swipeActive = false; return; }
          }
          ev.preventDefault();
          const grid = byId('calGrid');
          if (grid) {
            const offset = Math.max(-72, Math.min(72, Math.round(dx * 0.36)));
            grid.classList.add('is-swiping');
            grid.style.transform = `translateX(${offset}px)`;
          }
        }, { passive: false });

        const endTouch = () => {
          if (pinchActive) {
            pinchActive = false;
            box.classList.remove('cal-pinching');
            if (this.zoomScale < 1.14) this.applyZoomScale(1.0);
          }
          if (swipeActive) {
            const dx = swipeLastX - swipeStartX;
            const elapsed = Date.now() - swipeStartTime;
            const wasLocked = swipeLocked;
            swipeActive = false; swipeLocked = false;
            resetSwipe();
            if (wasLocked && (Math.abs(dx) >= 48 || (Math.abs(dx) >= 30 && elapsed < 260))) {
              this.changeMonth(dx < 0 ? 1 : -1);
            }
          }
        };
        wrap.addEventListener('touchend', endTouch, { passive: true });
        wrap.addEventListener('touchcancel', endTouch, { passive: true });
      }

      // 일정 등록/수정 모달 바인딩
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
            if (st.entryKind === 'project' && byId('edProj')) {
              const p = this.getBoard().get(byId('edProj').value);
              if (!p) throw new Error('공사를 찾을 수 없습니다.');
              p.setSchedule(byId('edKind').value, Number(byId('edRound').value), sd, ed, byId('edWorkType').value);
              this.onMutate();
              this.toast('공사 일정 저장 및 공정표 동기화 완료');
            } else {
              const payload = {
                title: byId('edTitle').value.trim() || '(제목 없음)',
                projectId: byId('edCustomProj') ? byId('edCustomProj').value : '',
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
            const p = sd.split('-').map(Number);
            this.year = p[0]; this.month = p[1];
            this.selectedIso = sd; this.editorState = null;
            this.render();
          } catch (err) { this.toast('오류: ' + err.message); }
        };
      }
    }
  }

  global.GoogleCalendarUI = GoogleCalendarUI;
})(window);
