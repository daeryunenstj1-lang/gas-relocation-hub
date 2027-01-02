/**
 * My Glass App OS — 천공 및 차단작업 신청현황 도메인·동기화 엔진 (tapping-block.js)
 *
 * 실제 현업 '천공 및 차단작업 신청현황' 시트(25개 칼럼 + 월별 일자 원장 + 14일 요약 + _SYNC_KEY)
 * 구조를 100% 객체지향 블록으로 구현한 순수 로직 모듈 (DOM 비의존).
 *
 * 주요 기능:
 * 1. TappingRequest: 25개 칼럼(일정·시간 / 신청·상태·위허신 / 배관 기술 제원 / 비용·정산 / _SYNC_KEY) 모델
 * 2. TappingLedger: 월별·입력주체별 현황 요약, 향후 14일 예정 작업, 월별 일자 원장(공휴일·복수작업 전개)
 * 3. syncFromProjects: 공정관리표(ProjectBoard)의 '연결 1~5차' 다일 일정을 일자별(1/3일차~) 자동 전개하고
 *    천공팀이 이미 입력한 상태·위허신·배관제원·비용 정보를 보존
 * 4. 양방향 상태 매핑: 천공팀 진행상태(신청중/일정확정/작업완료) <-> 공정표 연결구분(연결신청/연결확정/연결완료)
 * 5. 엑셀(CSV) 내보내기: 현업 시트 25개 칼럼 순서 그대로 UTF-8 BOM CSV 출력
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'gas_relocation_tapping_v2';

  const HOURS = [
    '0시', '1시', '2시', '3시', '4시', '5시', '6시', '7시', '8시',
    '9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시',
    '17시', '18시', '19시', '20시', '21시', '22시', '23시', '24시',
  ];
  const APPLICANT_TYPES = ['안전지원팀', '공사관리팀', '외부업체'];
  const WORK_TYPES = ['스토핑', '천공', '차단', '핫태핑', '퍼지'];
  const STATUSES = ['신청중', '일정확정', '작업완료', '보류'];
  const PERMIT_STATUSES = ['미완료', '신청중', '완료'];
  const PRESSURES = ['', '저압', '중압', '고압'];
  const MATERIALS = ['', 'PLP', 'PE', 'STEEL'];
  const DIAMETERS = ['', '50A', '80A', '100A', '150A', '200A', '250A', '300A', '400A', '500A', '600A'];
  const CONN_TYPES = ['', 'T-연결', '직관연결', '이설연결', '정압기', '바이패스', '폐지'];
  const BYPASS_OPTS = ['', '무', '유', '검토중'];
  const PAYMENT_STATUSES = ['', '미수납', '수납완료', '해당없음'];
  const COST_TYPES = ['', '수탁', '자체', '원인자', '외부'];
  const TAX_STATUSES = ['', '미발급', '발급완료', '해당없음'];
  const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];

  function pad2(n) { return String(n).padStart(2, '0'); }

  function toYmd(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseYmd(str) {
    const m = String(str || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function addDaysYmd(ymd, delta) {
    const d = parseYmd(ymd);
    if (!d) return '';
    d.setDate(d.getDate() + delta);
    return toYmd(d);
  }

  function dayOfWeekKo(ymd) {
    const d = parseYmd(ymd);
    return d ? DOW_KO[d.getDay()] : '';
  }

  function formatMd(ymd) {
    const d = parseYmd(ymd);
    return d ? `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}` : '';
  }

  function formatKoreanDay(ymd) {
    const d = parseYmd(ymd);
    return d ? `${pad2(d.getMonth() + 1)}월 ${pad2(d.getDate())}일` : '';
  }

  function statusFromProjectWorkType(workType) {
    const wt = String(workType || '');
    if (wt.includes('완료')) return '작업완료';
    if (wt.includes('확정')) return '일정확정';
    return '신청중';
  }

  function projectWorkTypeFromStatus(status) {
    if (status === '작업완료') return '연결완료';
    if (status === '일정확정') return '연결확정';
    return '연결신청';
  }

  function deriveShortTitle(title) {
    let s = String(title || '').trim();
    if (!s) return '';
    // 연결 차수/일차 태그를 짧은 표기로 추출 예: (연결1차 1/3일차) -> (1/3), (연결2차) -> (2차)
    let suffix = '';
    const dayM = s.match(/\(\s*연결\d+차\s+(\d+\/\d+)일차\s*\)/);
    const roundM = s.match(/\(\s*연결(\d+)차\s*\)/);
    const plainDayM = s.match(/\((\d+\/\d+)일차\)/);
    if (dayM) {
      suffix = `(${dayM[1]})`;
      s = s.replace(dayM[0], '');
    } else if (plainDayM) {
      suffix = `(${plainDayM[1]})`;
      s = s.replace(plainDayM[0], '');
    } else if (roundM) {
      suffix = `(${roundM[1]}차)`;
      s = s.replace(roundM[0], '');
    }
    s = s
      .replace(/^샘플\s+/, '')
      .replace(/관련\s*/g, '')
      .replace(/이설공사/g, '이설')
      .replace(/연결공사/g, '연결')
      .replace(/천공작업/g, '천공')
      .replace(/차단작업/g, '차단')
      .replace(/주변공급관/g, '공급관')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length > 11) s = s.slice(0, 11);
    return suffix ? `${s}${suffix}` : s;
  }

  class TappingRequest {
    constructor(raw = {}) {
      this.id = raw.id || ('TP' + Date.now() + '_' + Math.random().toString(36).slice(2, 6));
      this.date = raw.date || ''; // YYYY-MM-DD
      this.startHour = raw.startHour || '10시';
      this.endHour = raw.endHour || '16시';
      this.applicantType = APPLICANT_TYPES.includes(raw.applicantType) ? raw.applicantType : '안전지원팀';
      this.applicantName = raw.applicantName || '';
      this.workType = raw.workType || '스토핑';
      this.region = raw.region || '';
      this.title = raw.title || '';
      this.shortTitle = raw.shortTitle || '';
      this.status = STATUSES.includes(raw.status) ? raw.status : '신청중';
      this.permitStatus = PERMIT_STATUSES.includes(raw.permitStatus) ? raw.permitStatus : '미완료';

      // 배관 기술 제원
      this.pressure = raw.pressure || '';
      this.material = raw.material || '';
      this.oldDiameter = raw.oldDiameter || '';
      this.newDiameter = raw.newDiameter || '';
      this.connType = raw.connType || '';
      this.bypass = raw.bypass || '';
      this.contractor = raw.contractor || '';

      // 비용·정산 (외부업체/수탁 관리용)
      this.workCost = raw.workCost || '';
      this.paymentStatus = raw.paymentStatus || '';
      this.paidDate = raw.paidDate || '';
      this.costType = raw.costType || '';
      this.taxInvoice = raw.taxInvoice || '';
      this.note = raw.note || '';

      // 공정표 양방향 동기화 키 (_SYNC_KEY)
      this.syncKey = raw.syncKey || '';
      this.projectId = raw.projectId || '';
      this.connRound = Number(raw.connRound || 0);
      this.dayIndex = Number(raw.dayIndex || 0);
      this.totalDays = Number(raw.totalDays || 1);
    }

    get displayShortTitle() {
      return (this.shortTitle && this.shortTitle.trim()) ? this.shortTitle.trim() : deriveShortTitle(this.title);
    }

    get yearMonth() {
      return this.date ? this.date.slice(0, 7) : '';
    }

    get dow() {
      return dayOfWeekKo(this.date);
    }

    get timeRange() {
      if (!this.startHour && !this.endHour) return '';
      return `${this.startHour || ''}~${this.endHour || ''}`;
    }

    get isNightWork() {
      const sh = parseInt(this.startHour, 10);
      return !Number.isNaN(sh) && (sh >= 20 || sh <= 5);
    }

    toJSON() {
      return {
        id: this.id,
        date: this.date,
        startHour: this.startHour,
        endHour: this.endHour,
        applicantType: this.applicantType,
        applicantName: this.applicantName,
        workType: this.workType,
        region: this.region,
        title: this.title,
        shortTitle: this.shortTitle,
        status: this.status,
        permitStatus: this.permitStatus,
        pressure: this.pressure,
        material: this.material,
        oldDiameter: this.oldDiameter,
        newDiameter: this.newDiameter,
        connType: this.connType,
        bypass: this.bypass,
        contractor: this.contractor,
        workCost: this.workCost,
        paymentStatus: this.paymentStatus,
        paidDate: this.paidDate,
        costType: this.costType,
        taxInvoice: this.taxInvoice,
        note: this.note,
        syncKey: this.syncKey,
        projectId: this.projectId,
        connRound: this.connRound,
        dayIndex: this.dayIndex,
        totalDays: this.totalDays,
      };
    }
  }

  class TappingLedger {
    constructor(items = []) {
      this._items = items.map((it) => (it instanceof TappingRequest ? it : new TappingRequest(it)));
    }

    all() {
      return this._items.slice().sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        const ah = parseInt(a.startHour, 10) || 0;
        const bh = parseInt(b.startHour, 10) || 0;
        if (ah !== bh) return ah - bh;
        return a.title.localeCompare(b.title);
      });
    }

    get(id) {
      return this._items.find((x) => x.id === id) || null;
    }

    findBySyncKey(syncKey) {
      if (!syncKey) return null;
      return this._items.find((x) => x.syncKey === syncKey) || null;
    }

    add(raw) {
      const req = raw instanceof TappingRequest ? raw : new TappingRequest(raw);
      this._items.push(req);
      return req;
    }

    update(id, patch = {}) {
      const req = this.get(id);
      if (!req) return null;
      Object.keys(patch).forEach((k) => {
        if (k !== 'id' && patch[k] !== undefined) req[k] = patch[k];
      });
      return req;
    }

    remove(id) {
      const idx = this._items.findIndex((x) => x.id === id);
      if (idx === -1) return false;
      this._items.splice(idx, 1);
      return true;
    }

    /**
     * 공정관리표(ProjectBoard)의 연결 1~5차 일정을 일자별(1/N일차)로 자동 전개
     * - 이미 존재하는 _SYNC_KEY 행은 날짜·공사명·지역·비용구분만 갱신하고,
     *   천공팀이 직접 입력한 시간·상태·위허신·배관제원·비용정산은 보존
     */
    syncFromProjects(projects, applicantType = '안전지원팀') {
      const prefix = applicantType === '공사관리팀' ? 'RELOC' : 'SAFETY';
      let created = 0;
      let updated = 0;
      let skipped = 0;

      (projects || []).forEach((p) => {
        for (let r = 1; r <= 5; r++) {
          const sc = p.schedules && p.schedules[`conn_${r}`];
          if (!sc || sc.isEmpty || !sc.startDate) continue;
          const sd = parseYmd(sc.startDate);
          const ed = parseYmd(sc.endDate || sc.startDate);
          if (!sd || !ed) { skipped++; continue; }

          const totalDays = Math.max(1, Math.min(14, Math.round((ed - sd) / 86400000) + 1));
          for (let d = 0; d < totalDays; d++) {
            const curDate = addDaysYmd(sc.startDate, d);
            const syncKey = `${prefix}|${p.projectId}|C${r}|${d}`;
            const dayTag = totalDays > 1 ? ` (연결${r}차 ${d + 1}/${totalDays}일차)` : ` (연결${r}차)`;
            const title = `${p.name}${dayTag}`;
            const existing = this.findBySyncKey(syncKey)
              || this._items.find((x) => x.projectId === p.projectId && x.connRound === r && x.dayIndex === d);

            if (existing) {
              existing.date = curDate;
              existing.title = title;
              existing.region = p.minorGroup || p.region || existing.region;
              existing.costType = p.costType || existing.costType;
              existing.totalDays = totalDays;
              if (!existing.syncKey) existing.syncKey = syncKey;
              updated++;
            } else {
              this.add({
                date: curDate,
                startHour: '10시',
                endHour: '16시',
                applicantType,
                workType: '스토핑',
                region: p.minorGroup || p.region || '',
                title,
                status: statusFromProjectWorkType(sc.workType),
                permitStatus: '미완료',
                costType: p.costType || '수탁',
                syncKey,
                projectId: p.projectId,
                connRound: r,
                dayIndex: d,
                totalDays,
              });
              created++;
            }
          }
        }
      });

      return { created, updated, skipped };
    }

    /**
     * 📊 신청현황 요약 표 1: 월별 · 입력주체별 · 상태별 집계
     */
    monthlySummary(ensureMonths = []) {
      const map = new Map();
      const ensure = (ym) => {
        if (!ym) return;
        if (!map.has(ym)) {
          map.set(ym, {
            ym,
            label: `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`,
            total: 0,
            safety: 0,
            construction: 0,
            external: 0,
            requested: 0,
            confirmed: 0,
            completed: 0,
          });
        }
        return map.get(ym);
      };

      ensureMonths.forEach(ensure);
      this._items.forEach((it) => {
        const row = ensure(it.yearMonth);
        if (!row) return;
        row.total++;
        if (it.applicantType === '안전지원팀') row.safety++;
        else if (it.applicantType === '공사관리팀') row.construction++;
        else row.external++;

        if (it.status === '신청중') row.requested++;
        else if (it.status === '일정확정') row.confirmed++;
        else if (it.status === '작업완료') row.completed++;
      });

      return [...map.values()].sort((a, b) => a.ym.localeCompare(b.ym));
    }

    /**
     * 📊 신청현황 요약 표 2: 향후 14일 이내 예정 작업
     */
    upcoming14Days(baseDateStr) {
      const base = baseDateStr || toYmd(new Date());
      const limit = addDaysYmd(base, 14);
      return this.all().filter((it) => it.date >= base && it.date <= limit);
    }

    /**
     * 월별 일자 원장 생성 (1일~말일, 공휴일 표기, 동일 날짜 복수 작업 전개)
     */
    monthGridRows(year, month, getHolidayFn) {
      const ym = `${year}-${pad2(month)}`;
      const lastDay = new Date(year, month, 0).getDate();
      const byDate = new Map();
      this.all().forEach((it) => {
        if (it.yearMonth !== ym) return;
        if (!byDate.has(it.date)) byDate.set(it.date, []);
        byDate.get(it.date).push(it);
      });

      const rows = [];
      for (let d = 1; d <= lastDay; d++) {
        const ymd = `${ym}-${pad2(d)}`;
        const dow = dayOfWeekKo(ymd);
        const dowIdx = new Date(year, month - 1, d).getDay();
        const holiday = typeof getHolidayFn === 'function' ? getHolidayFn(ymd) : null;
        const items = byDate.get(ymd) || [];
        if (items.length === 0) {
          rows.push({
            date: ymd,
            dayLabel: formatKoreanDay(ymd),
            dow,
            dowIdx,
            holiday,
            isFirstOfDay: true,
            item: null,
          });
        } else {
          items.forEach((item, idx) => {
            rows.push({
              date: ymd,
              dayLabel: idx === 0 ? formatKoreanDay(ymd) : '',
              dow,
              dowIdx,
              holiday: idx === 0 ? holiday : null,
              isFirstOfDay: idx === 0,
              item,
            });
          });
        }
      }
      return rows;
    }

    summary() {
      const all = this._items;
      return {
        total: all.length,
        requested: all.filter((x) => x.status === '신청중').length,
        confirmed: all.filter((x) => x.status === '일정확정').length,
        completed: all.filter((x) => x.status === '작업완료').length,
        permitPending: all.filter((x) => x.status !== '작업완료' && x.permitStatus !== '완료').length,
      };
    }

    /**
     * 현업 '천공 및 차단작업 신청현황' 25개 칼럼 CSV 그대로 내보내기
     */
    toExcelCsv(year, month, getHolidayFn) {
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const headers = [
        '일자', '요일', '요청시간', '종료시간', '신청구분', '신청자', '작업구분',
        '지역', '공사명(작업위치)', '진행상태', '위허신', '압력', '재질',
        '기존관경', '신설관경', '연결구분', '바이패스', '시공사',
        '작업비용', '수납확인', '입금일', '비용구분', '세금계산서발급', '비고', '_SYNC_KEY',
      ];
      const lines = [headers.map(esc).join(',')];
      const grid = this.monthGridRows(year, month, getHolidayFn);
      grid.forEach((r) => {
        const it = r.item;
        if (!it) {
          lines.push([
            r.dayLabel, r.dow, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
            r.holiday ? `[휴일] ${r.holiday}` : '', '',
          ].map(esc).join(','));
        } else {
          lines.push([
            r.dayLabel, r.dow, it.startHour, it.endHour, it.applicantType, it.applicantName, it.workType,
            it.region, it.title, it.status, it.permitStatus, it.pressure, it.material,
            it.oldDiameter, it.newDiameter, it.connType, it.bypass, it.contractor,
            it.workCost, it.paymentStatus, it.paidDate, it.costType, it.taxInvoice, it.note, it.syncKey,
          ].map(esc).join(','));
        }
      });
      return '\uFEFF' + lines.join('\n');
    }

    toJSON() {
      return this._items.map((x) => x.toJSON());
    }
  }

  class LocalTappingRepository {
    constructor(storageKey = STORAGE_KEY) {
      this.storageKey = storageKey;
    }

    load() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (!raw) return null;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return null;
        return new TappingLedger(arr);
      } catch (_) {
        return null;
      }
    }

    save(ledger) {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(ledger.toJSON()));
      } catch (_) {}
    }

    reset() {
      try { localStorage.removeItem(this.storageKey); } catch (_) {}
    }
  }

  /**
   * 100% 가상 익명 샘플 천공 데이터 생성 (실제 현장·인물·업체명 미포함)
   */
  function createSampleTappingData(projects = []) {
    const ledger = new TappingLedger([]);
    // 1) 공정표(ProjectBoard)의 연결 1~5차 일정을 먼저 자동 전개
    if (projects.length) {
      ledger.syncFromProjects(projects, '안전지원팀');
    }

    // 2) 전개된 안전지원팀 행에 실전 배관 제원·시간·위허신·시공사 자동 보강
    const specPresets = [
      { startHour: '10시', endHour: '16시', applicantName: '담당자A', pressure: '중압', material: 'PLP', oldDiameter: '200A', newDiameter: '200A', connType: '이설연결', bypass: '유', contractor: '가상시공(주)' },
      { startHour: '22시', endHour: '4시', applicantName: '담당자B', pressure: '중압', material: 'PLP', oldDiameter: '300A', newDiameter: '300A', connType: '이설연결', bypass: '유', contractor: '샘플엔지니어링', note: '야간 도로점용 및 교통통제 준수' },
      { startHour: '10시', endHour: '15시', applicantName: '담당자C', pressure: '저압', material: 'PE', oldDiameter: '150A', newDiameter: '150A', connType: 'T-연결', bypass: '무', contractor: '가상건설(주)' },
      { startHour: '9시', endHour: '14시', applicantName: '담당자D', pressure: '저압', material: 'PLP', oldDiameter: '100A', newDiameter: '100A', connType: '직관연결', bypass: '무', contractor: '샘플배관(주)' },
      { startHour: '22시', endHour: '4시', applicantName: '담당자A', pressure: '중압', material: 'STEEL', oldDiameter: '400A', newDiameter: '400A', connType: '정압기', bypass: '유', contractor: '가상시공(주)', note: '중압 본관 바이패스 압력계 상시 감시' },
    ];
    ledger.all().forEach((it, idx) => {
      const p = specPresets[idx % specPresets.length];
      it.startHour = p.startHour;
      it.endHour = p.endHour;
      it.applicantName = p.applicantName;
      it.pressure = p.pressure;
      it.material = p.material;
      it.oldDiameter = p.oldDiameter;
      it.newDiameter = p.newDiameter;
      it.connType = p.connType;
      it.bypass = p.bypass;
      it.contractor = p.contractor;
      if (p.note && !it.note) it.note = p.note;
      it.permitStatus = it.status === '작업완료' ? '완료' : (it.status === '일정확정' ? '완료' : (idx % 2 === 0 ? '신청중' : '미완료'));
    });

    // 3) 2027년 1월 전체가 비주얼적으로 꽉 차 보이도록 공사관리팀·외부업체·복수작업 샘플 보강
    const extraJan = [
      { id: 'TP_JAN_01', date: '2027-01-04', startHour: '9시', endHour: '13시', applicantType: '공사관리팀', applicantName: '담당자E', workType: '천공', region: '북부권역', title: '샘플 H지구 신축빌딩 인입 분기천공', status: '작업완료', permitStatus: '완료', pressure: '저압', material: 'PE', oldDiameter: '100A', newDiameter: '50A', connType: 'T-연결', bypass: '무', contractor: '가상배관(주)', costType: '자체', note: '연초 1차 작업 완료' },
      { id: 'TP_JAN_02', date: '2027-01-05', startHour: '13시', endHour: '17시', applicantType: '외부업체', applicantName: '외부담당A', workType: '차단', region: '서부권역', title: '샘플 J상가 철거구간 인입관 차단', status: '작업완료', permitStatus: '완료', pressure: '저압', material: 'PLP', oldDiameter: '80A', newDiameter: '', connType: '폐지', bypass: '무', contractor: '샘플건설(주)', workCost: '1,200,000', paymentStatus: '수납완료', paidDate: '2027-01-03', costType: '외부', taxInvoice: '발급완료', note: '수납·계산서 완료' },
      { id: 'TP_JAN_03', date: '2027-01-07', startHour: '22시', endHour: '4시', applicantType: '공사관리팀', applicantName: '담당자C', workType: '스토핑', region: '동부권역', title: '샘플 K교차로 중압 공급관 밸브교체 차단', status: '작업완료', permitStatus: '완료', pressure: '중압', material: 'PLP', oldDiameter: '250A', newDiameter: '250A', connType: '직관연결', bypass: '유', contractor: '가상시공(주)', costType: '자체', note: '기밀시험 정상' },
      { id: 'TP_JAN_04', date: '2027-01-08', startHour: '10시', endHour: '15시', applicantType: '외부업체', applicantName: '외부담당B', workType: '천공', region: '북부권역', title: '샘플 L물류센터 신규 공급관 핫태핑', status: '작업완료', permitStatus: '완료', pressure: '중압', material: 'PLP', oldDiameter: '200A', newDiameter: '100A', connType: 'T-연결', bypass: '무', contractor: '샘플엔지니어링', workCost: '2,450,000', paymentStatus: '수납완료', paidDate: '2027-01-06', costType: '외부', taxInvoice: '발급완료', note: '' },
      { id: 'TP_JAN_05', date: '2027-01-11', startHour: '10시', endHour: '16시', applicantType: '공사관리팀', applicantName: '담당자E', workType: '스토핑', region: '남부권역', title: '샘플 M아파트 노후 배관 교체 차단(1/2일차)', status: '일정확정', permitStatus: '완료', pressure: '저압', material: 'PE', oldDiameter: '150A', newDiameter: '150A', connType: '이설연결', bypass: '유', contractor: '가상시공(주)', costType: '자체', note: '단지 내 공급중단 없음' },
      { id: 'TP_JAN_06', date: '2027-01-12', startHour: '9시', endHour: '14시', applicantType: '외부업체', applicantName: '외부담당C', workType: '천공', region: '북부권역', title: '샘플 D지구 상업시설 인입관 천공작업', status: '일정확정', permitStatus: '완료', pressure: '저압', material: 'PLP', oldDiameter: '100A', newDiameter: '80A', connType: 'T-연결', bypass: '무', contractor: '샘플건설(주)', workCost: '1,850,000', paymentStatus: '수납완료', paidDate: '2027-01-10', costType: '외부', taxInvoice: '발급완료', note: '수납 확인 완료' },
      { id: 'TP_JAN_07', date: '2027-01-13', startHour: '10시', endHour: '16시', applicantType: '공사관리팀', applicantName: '담당자C', workType: '퍼지', region: '동부권역', title: '샘플 N산업단지 신설 본관 질소퍼지·연결', status: '일정확정', permitStatus: '신청중', pressure: '중압', material: 'PLP', oldDiameter: '200A', newDiameter: '200A', connType: '직관연결', bypass: '무', contractor: '샘플배관(주)', costType: '수탁', note: '가스농도 측정기 2대 지참' },
      { id: 'TP_JAN_08', date: '2027-01-15', startHour: '9시', endHour: '13시', applicantType: '외부업체', applicantName: '외부담당D', workType: '천공', region: '경기북부', title: '샘플 P병원 비상발전기 연료관 분기천공', status: '신청중', permitStatus: '미완료', pressure: '저압', material: 'PLP', oldDiameter: '150A', newDiameter: '80A', connType: 'T-연결', bypass: '무', contractor: '가상건설(주)', workCost: '1,650,000', paymentStatus: '미수납', costType: '외부', taxInvoice: '미발급', note: '사전 수납 확인 필요' },
      { id: 'TP_JAN_09', date: '2027-01-16', startHour: '10시', endHour: '15시', applicantType: '안전지원팀', applicantName: '담당자A', workType: '차단', region: '서울북부', title: '샘플 Q재개발 3블록 철거예정관 사전차단', status: '일정확정', permitStatus: '완료', pressure: '저압', material: 'PLP', oldDiameter: '100A', newDiameter: '', connType: '폐지', bypass: '무', contractor: '가상시공(주)', costType: '수탁', note: '토요 주간 작업' },
      { id: 'TP_JAN_10', date: '2027-01-19', startHour: '10시', endHour: '16시', applicantType: '공사관리팀', applicantName: '담당자E', workType: '핫태핑', region: '서부권역', title: '샘플 R복합단지 중압 정압기 인입 핫태핑', status: '일정확정', permitStatus: '완료', pressure: '중압', material: 'STEEL', oldDiameter: '300A', newDiameter: '150A', connType: '정압기', bypass: '유', contractor: '샘플엔지니어링', costType: '수탁', note: '압력조정기 사전 점검' },
      { id: 'TP_JAN_11', date: '2027-01-20', startHour: '22시', endHour: '4시', applicantType: '외부업체', applicantName: '외부담당A', workType: '스토핑', region: '경기남부', title: '샘플 S역 지하연결통로 간섭관 임시차단', status: '신청중', permitStatus: '신청중', pressure: '중압', material: 'PLP', oldDiameter: '200A', newDiameter: '200A', connType: '바이패스', bypass: '유', contractor: '샘플건설(주)', workCost: '3,400,000', paymentStatus: '미수납', costType: '외부', taxInvoice: '미발급', note: '야간 22시 이후 차선 통제' },
      { id: 'TP_JAN_12', date: '2027-01-22', startHour: '10시', endHour: '15시', applicantType: '공사관리팀', applicantName: '담당자C', workType: '천공', region: '동부권역', title: '샘플 T초등학교 급식동 인입관 분기연결', status: '신청중', permitStatus: '신청중', pressure: '저압', material: 'PE', oldDiameter: '100A', newDiameter: '50A', connType: 'T-연결', bypass: '무', contractor: '가상배관(주)', costType: '자체', note: '방학기간 내 완료' },
      { id: 'TP_JAN_13', date: '2027-01-23', startHour: '9시', endHour: '14시', applicantType: '안전지원팀', applicantName: '담당자B', workType: '스토핑', region: '서울동부', title: '샘플 U대로 지하철 출입구 간섭관 이설(1차)', status: '신청중', permitStatus: '미완료', pressure: '중압', material: 'PLP', oldDiameter: '250A', newDiameter: '250A', connType: '이설연결', bypass: '유', contractor: '가상시공(주)', costType: '수탁', note: '주말 주간작업 협의중' },
      { id: 'TP_JAN_14', date: '2027-01-25', startHour: '10시', endHour: '16시', applicantType: '외부업체', applicantName: '외부담당B', workType: '차단', region: '경기동부', title: '샘플 V공장 증축부 기존 공급관 철거차단', status: '신청중', permitStatus: '미완료', pressure: '저압', material: 'PLP', oldDiameter: '150A', newDiameter: '', connType: '폐지', bypass: '무', contractor: '샘플배관(주)', workCost: '1,950,000', paymentStatus: '미수납', costType: '외부', taxInvoice: '미발급', note: '입금 확인 후 확정' },
      { id: 'TP_JAN_15', date: '2027-01-27', startHour: '22시', endHour: '4시', applicantType: '공사관리팀', applicantName: '담당자E', workType: '스토핑', region: '서울서부', title: '샘플 W고가철거 구간 중압본관 2차 연결', status: '신청중', permitStatus: '신청중', pressure: '중압', material: 'STEEL', oldDiameter: '400A', newDiameter: '400A', connType: '이설연결', bypass: '유', contractor: '샘플엔지니어링', costType: '수탁', note: '대관경 장비 2조 투입' },
      { id: 'TP_JAN_16', date: '2027-01-28', startHour: '10시', endHour: '15시', applicantType: '외부업체', applicantName: '외부담당C', workType: '천공', region: '경기북부', title: '샘플 X지식산업센터 인입 분기천공', status: '보류', permitStatus: '미완료', pressure: '저압', material: 'PE', oldDiameter: '150A', newDiameter: '100A', connType: 'T-연결', bypass: '무', contractor: '가상건설(주)', workCost: '2,100,000', paymentStatus: '미수납', costType: '외부', taxInvoice: '미발급', note: '도로굴착 허가 지연으로 일정 보류' },
    ];
    extraJan.forEach((item) => ledger.add(item));

    return ledger;
  }

  global.TappingBlock = {
    HOURS,
    APPLICANT_TYPES,
    WORK_TYPES,
    STATUSES,
    PERMIT_STATUSES,
    PRESSURES,
    MATERIALS,
    DIAMETERS,
    CONN_TYPES,
    BYPASS_OPTS,
    PAYMENT_STATUSES,
    COST_TYPES,
    TAX_STATUSES,
    formatMd,
    formatKoreanDay,
    dayOfWeekKo,
    statusFromProjectWorkType,
    projectWorkTypeFromStatus,
    TappingRequest,
    TappingLedger,
    LocalTappingRepository,
    createSampleTappingData,
  };
})(window);
