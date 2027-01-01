/**
 * 구글 캘린더 호환 일정 엔진 (calendar-block.js)
 *
 * - 1번 블록(ProjectBoard)의 배관/연결 일정과 실시간 양방향 동기화
 * - 추가 협의/회의 일정(Custom Event) 별도 관리 + localStorage 저장
 * - 서울/경기 · 배관/연결(태핑) · 협의/회의 5개 캘린더 색상 및 필터 지원
 */
(function (global) {
  'use strict';

  const CALENDARS = [
    { id: 'seoul_pipe', name: '서울 · 배관', color: '#10b981', soft: 'rgba(16,185,129,0.22)', region: '서울', kind: '배관' },
    { id: 'seoul_conn', name: '서울 · 연결(태핑)', color: '#ef4444', soft: 'rgba(239,68,68,0.22)', region: '서울', kind: '연결' },
    { id: 'gg_pipe',    name: '경기 · 배관', color: '#0ea5e9', soft: 'rgba(14,165,233,0.22)', region: '경기', kind: '배관' },
    { id: 'gg_conn',    name: '경기 · 연결(태핑)', color: '#a855f7', soft: 'rgba(168,85,247,0.22)', region: '경기', kind: '연결' },
    { id: 'meeting',    name: '협의 · 회의', color: '#f59e0b', soft: 'rgba(245,158,11,0.22)', region: '공통', kind: '회의' },
  ];

  // 대한민국 법정 공휴일 · 대체공휴일 검증 테이블 (기념일 제외, 2025~2028)
  const KR_HOLIDAYS = {
    // 2025
    '2025-01-01': '신정', '2025-01-27': '임시공휴일', '2025-01-28': '설날 연휴', '2025-01-29': '설날', '2025-01-30': '설날 연휴',
    '2025-03-01': '삼일절', '2025-03-03': '대체공휴일', '2025-05-05': '어린이날', '2025-05-06': '대체공휴일',
    '2025-06-03': '대통령선거', '2025-06-06': '현충일', '2025-08-15': '광복절',
    '2025-10-03': '개천절', '2025-10-05': '추석 연휴', '2025-10-06': '추석', '2025-10-07': '추석 연휴',
    '2025-10-08': '대체공휴일', '2025-10-09': '한글날', '2025-12-25': '성탄절',
    // 2026
    '2026-01-01': '신정', '2026-02-16': '설날 연휴', '2026-02-17': '설날', '2026-02-18': '설날 연휴',
    '2026-03-01': '삼일절', '2026-03-02': '대체공휴일', '2026-05-05': '어린이날', '2026-05-24': '부처님오신날',
    '2026-05-25': '대체공휴일', '2026-06-03': '지방선거', '2026-06-06': '현충일', '2026-08-15': '광복절',
    '2026-08-17': '대체공휴일', '2026-09-24': '추석 연휴', '2026-09-25': '추석', '2026-09-26': '추석 연휴',
    '2026-10-03': '개천절', '2026-10-05': '대체공휴일', '2026-10-09': '한글날', '2026-12-25': '성탄절',
    // 2027
    '2027-01-01': '신정', '2027-02-06': '설날 연휴', '2027-02-07': '설날', '2027-02-08': '설날 연휴', '2027-02-09': '대체공휴일',
    '2027-03-01': '삼일절', '2027-05-05': '어린이날', '2027-05-13': '부처님오신날', '2027-06-06': '현충일',
    '2027-08-15': '광복절', '2027-08-16': '대체공휴일', '2027-09-14': '추석 연휴', '2027-09-15': '추석', '2027-09-16': '추석 연휴',
    '2027-10-03': '개천절', '2027-10-04': '대체공휴일', '2027-10-09': '한글날', '2027-10-11': '대체공휴일',
    '2027-12-25': '성탄절', '2027-12-27': '대체공휴일',
    // 2028
    '2028-01-01': '신정', '2028-01-26': '설날 연휴', '2028-01-27': '설날', '2028-01-28': '설날 연휴',
    '2028-03-01': '삼일절', '2028-04-12': '국회의원선거', '2028-05-02': '부처님오신날', '2028-05-05': '어린이날',
    '2028-06-06': '현충일', '2028-08-15': '광복절', '2028-10-02': '추석 연휴', '2028-10-03': '추석·개천절',
    '2028-10-04': '추석 연휴', '2028-10-05': '대체공휴일', '2028-10-09': '한글날', '2028-12-25': '성탄절',
  };

  function getHoliday(iso) {
    return KR_HOLIDAYS[iso] || null;
  }

  const CAL_MAP = Object.fromEntries(CALENDARS.map((c) => [c.id, c]));

  function pad2(n) { return String(n).padStart(2, '0'); }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseIsoDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(iso, delta) {
    const d = parseIsoDate(iso);
    d.setDate(d.getDate() + delta);
    return toIsoDate(d);
  }

  function diffDays(startIso, endIso) {
    const a = parseIsoDate(startIso);
    const b = parseIsoDate(endIso);
    return Math.round((b - a) / 86400000);
  }

  function getCalendarIdForProject(region, kind) {
    if (kind === '회의') return 'meeting';
    if (region === '경기') return kind === '연결' ? 'gg_conn' : 'gg_pipe';
    return kind === '연결' ? 'seoul_conn' : 'seoul_pipe';
  }

  /** 주간/야간 구분에 따라 기본 시간대 추론 */
  function defaultHoursForWorkType(workType) {
    if (String(workType || '').startsWith('야')) {
      return { startTime: '22:00', endTime: '23:59', isNight: true };
    }
    return { startTime: '09:00', endTime: '17:00', isNight: false };
  }

  class CalendarService {
    constructor(storageKey = 'gas_relocation_custom_events_v1') {
      this.storageKey = storageKey;
      this.enabledCalendars = new Set(CALENDARS.map((c) => c.id));
      this.customEvents = this._loadCustom();
    }

    _loadCustom() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (raw) return JSON.parse(raw);
      } catch (_) {}
      // 기본 샘플 협의 일정 2건 (가상 데이터)
      return [
        {
          id: 'CE_1',
          source: 'custom',
          projectId: 'P1',
          calendarId: 'meeting',
          title: '샘플 A구역 연결 일정 협의 회의',
          startDate: '2027-01-04',
          endDate: '2027-01-04',
          allDay: false,
          startTime: '14:00',
          endTime: '15:30',
          location: '현장 사무실(샘플)',
          memo: '야간 연결 시 안전정보 공유 및 교통처리 협의',
        },
        {
          id: 'CE_2',
          source: 'custom',
          projectId: 'P2',
          calendarId: 'meeting',
          title: '샘플 A구역 정압기 부지 인계 협의',
          startDate: '2027-01-08',
          endDate: '2027-01-08',
          allDay: false,
          startTime: '10:30',
          endTime: '12:00',
          location: '회의실(샘플)',
          memo: '부지 정비 선행 일정 및 도면 확인',
        },
      ];
    }

    saveCustom() {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(this.customEvents));
      } catch (_) {}
    }

    resetCustom() {
      localStorage.removeItem(this.storageKey);
      this.customEvents = this._loadCustom();
    }

    toggleCalendar(calId) {
      if (this.enabledCalendars.has(calId)) this.enabledCalendars.delete(calId);
      else this.enabledCalendars.add(calId);
    }

    /** ProjectBoard 일정 + Custom 협의 일정을 통합된 구글 캘린더 이벤트 목록으로 반환 */
    getAllEvents(projects, { role = 'ADMIN', regionFilter = 'ALL', query = '' } = {}) {
      const events = [];
      const kw = query.trim().toLowerCase();
      const allowedPids = new Set(projects.map((p) => p.projectId));

      // 1. ProjectBoard 배관/연결 일정 변환
      projects.forEach((p) => {
        if (regionFilter !== 'ALL' && p.region !== regionFilter) return;
        p.getSchedules().forEach((s) => {
          if (!s.startDate) return;
          const calId = getCalendarIdForProject(p.region, s.kind);
          if (!this.enabledCalendars.has(calId)) return;
          const cal = CAL_MAP[calId];
          const hrs = defaultHoursForWorkType(s.workType);
          const endDate = s.endDate || s.startDate;
          const isMulti = endDate > s.startDate;
          const title = `[${s.workType || '예정'}] ${p.name} (${s.kind} ${s.roundNo}차)`;
          if (kw && !`${title} ${p.code} ${p.minorGroup}`.toLowerCase().includes(kw)) return;

          events.push({
            id: `PRJ:${p.projectId}:${s.kind}:${s.roundNo}`,
            source: 'project',
            projectId: p.projectId,
            projectName: p.name,
            projectCode: p.code,
            region: p.region,
            kind: s.kind,
            roundNo: s.roundNo,
            workType: s.workType,
            calendarId: calId,
            color: cal.color,
            softColor: cal.soft,
            title,
            shortTitle: `${s.kind}${s.roundNo} ${p.name}`,
            startDate: s.startDate,
            endDate,
            allDay: isMulti,
            startTime: hrs.startTime,
            endTime: hrs.endTime,
            location: `${p.region} · ${p.minorGroup}`,
            memo: `공사코드 ${p.code || '-'} · 상태 ${p.status} · 구분 ${s.workType || '미정'}`,
          });
        });
      });

      // 2. Custom 회의/협의 일정 포함
      if (this.enabledCalendars.has('meeting')) {
        const cal = CAL_MAP.meeting;
        this.customEvents.forEach((ce) => {
          if (role === 'CONTRACTOR' && ce.projectId && !allowedPids.has(ce.projectId)) return;
          if (kw && !`${ce.title} ${ce.location || ''} ${ce.memo || ''}`.toLowerCase().includes(kw)) return;
          events.push({
            ...ce,
            color: (CAL_MAP[ce.calendarId] || cal).color,
            softColor: (CAL_MAP[ce.calendarId] || cal).soft,
            shortTitle: ce.title,
          });
        });
      }

      return events.sort((a, b) => {
        if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return (a.startTime || '00:00').localeCompare(b.startTime || '00:00');
      });
    }

    /** 특정 날짜(iso)에 걸치는 이벤트만 반환 */
    eventsOnDate(events, iso) {
      return events.filter((ev) => ev.startDate <= iso && iso <= ev.endDate);
    }

    /** 월간 그리드용 42일(6주) 날짜 배열 생성 (일~토) */
    buildMonthGrid(year, monthIndex) {
      const first = new Date(year, monthIndex, 1);
      const startOffset = first.getDay(); // 0=Sun
      const start = new Date(year, monthIndex, 1 - startOffset);
      const days = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        days.push({
          iso: toIsoDate(d),
          day: d.getDate(),
          month: d.getMonth(),
          year: d.getFullYear(),
          dow: d.getDay(),
          inMonth: d.getMonth() === monthIndex,
        });
      }
      return days;
    }

    /** 주간/3일/일간 날짜 배열 생성 */
    buildRangeDays(anchorIso, count, alignToSunday = false) {
      const base = parseIsoDate(anchorIso);
      if (alignToSunday) {
        base.setDate(base.getDate() - base.getDay());
      }
      const days = [];
      for (let i = 0; i < count; i++) {
        const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
        days.push({
          iso: toIsoDate(d),
          day: d.getDate(),
          month: d.getMonth(),
          year: d.getFullYear(),
          dow: d.getDay(),
        });
      }
      return days;
    }

    addCustomEvent(ev) {
      const item = {
        id: 'CE_' + Date.now(),
        source: 'custom',
        projectId: ev.projectId || '',
        calendarId: ev.calendarId || 'meeting',
        title: (ev.title || '').trim() || '(제목 없음)',
        startDate: ev.startDate,
        endDate: ev.endDate || ev.startDate,
        allDay: Boolean(ev.allDay),
        startTime: ev.startTime || '09:00',
        endTime: ev.endTime || '10:00',
        location: ev.location || '',
        memo: ev.memo || '',
      };
      this.customEvents.push(item);
      this.saveCustom();
      return item;
    }

    updateCustomEvent(id, patch) {
      const idx = this.customEvents.findIndex((x) => x.id === id);
      if (idx === -1) return false;
      this.customEvents[idx] = { ...this.customEvents[idx], ...patch };
      this.saveCustom();
      return true;
    }

    deleteCustomEvent(id) {
      const before = this.customEvents.length;
      this.customEvents = this.customEvents.filter((x) => x.id !== id);
      if (this.customEvents.length !== before) {
        this.saveCustom();
        return true;
      }
      return false;
    }

    clearCustom() {
      this.customEvents = [];
      this.saveCustom();
    }

    enableAllCalendars() {
      this.enabledCalendars = new Set(CALENDARS.map((c) => c.id));
    }
  }

  global.CalendarBlock = {
    CALENDARS,
    CAL_MAP,
    KR_HOLIDAYS,
    getHoliday,
    toIsoDate,
    parseIsoDate,
    addDays,
    diffDays,
    CalendarService,
  };
})(window);
