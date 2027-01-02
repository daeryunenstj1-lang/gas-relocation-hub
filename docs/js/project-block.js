/**
 * 1번 블록: 공사·공정 객체지향 엔진 (브라우저/웹앱용)
 *
 * Python 백엔드(modules/project/)와 1:1 동일한 객체 구조입니다.
 * Google Stitch 등으로 UI(HTML/CSS)를 교체해도 이 파일의 핵심 로직은
 * 그대로 유지됩니다.
 */
(function (global) {
  'use strict';

  const PROJECT_STATUSES = ['접수', '공사계획', '공사준비', '공사진행', '공사완료', '보고완료', '공사정산'];
  const IN_PROGRESS_SET = new Set(['공사준비', '공사진행']);
  const COMPLETED_SET = new Set(['공사완료', '보고완료', '공사정산']);
  const STAGE_STATUSES = ['', '요청', '진행', '완료'];
  const WORK_TYPES = ['', '주·예정', '야·예정', '주/신청', '야/신청', '주/확정', '야/확정', '주/완료', '야/완료'];

  const DEFAULT_STAGES = [
    // 1. 품의 (접수 · 계획 · 완료)
    ['p_doc', '품의', '접수', '공문'],
    ['p_coop', '품의', '접수', '협조'],
    ['p_plan', '품의', '계획', '보고'],
    ['p_bill', '품의', '계획', '청구'],
    ['p_pay', '품의', '계획', '입금'],
    ['p_end_rpt', '품의', '완료', '완료'],
    // 2. 인허가 (전공 · 착공 · 후공)
    ['l_app', '인허가', '전공', '신청'],
    ['l_pay', '인허가', '전공', '납부'],
    ['l_ok', '인허가', '전공', '허가'],
    ['l_doc', '인허가', '착공', '서류'],
    ['l_dir', '인허가', '착공', '직접'],
    ['l_mill', '인허가', '착공', '평삭'],
    ['l_end', '인허가', '후공', '준공'],
    ['l_done', '인허가', '후공', '정산'],
    // 3. 서류 (전공 · 착공 · 준공)
    ['d_des', '서류', '전공', '설계'],
    ['d_cp', '서류', '전공', '방식'],
    ['d_con', '서류', '전공', '계약'],
    ['d_mat', '서류', '전공', '자재'],
    ['d_bp', '서류', '전공', '패스'],
    ['d_chk', '서류', '착공', '기검'],
    ['d_pic', '서류', '착공', '사진'],
    ['d_risk', '서류', '착공', '위험'],
    ['d_comp', '서류', '준공', '서류'],
    ['d_gis', '서류', '준공', 'GIS'],
    ['d_hand', '서류', '준공', '인계'],
    ['d_end_mat', '서류', '준공', '자재'],
  ];

  const GRP_TONE = { 품의: 'app', 인허가: 'per', 서류: 'doc' };

  const STAGE_META = Object.fromEntries(
    DEFAULT_STAGES.map(([code, grp, sub, name]) => [
      code,
      {
        code,
        grp,
        sub,
        name,
        tone: GRP_TONE[grp] || 'doc',
        subLabel: `${grp} · ${sub}`,
        shortLabel: `[${sub}] ${name}`,
        fullLabel: `${grp} · ${sub} · ${name}`,
      },
    ])
  );

  const STAGE_GROUPS = (() => {
    const list = [];
    DEFAULT_STAGES.forEach(([code, grp, sub, name]) => {
      const key = `${grp}:${sub}`;
      let g = list.find((x) => x.key === key);
      if (!g) {
        g = { key, grp, sub, label: `${grp} · ${sub}`, tone: GRP_TONE[grp] || 'doc', items: [] };
        list.push(g);
      }
      g.items.push(STAGE_META[code]);
    });
    return list;
  })();

  const STAGE_LABELS = Object.fromEntries(
    DEFAULT_STAGES.map(([code, grp, sub, name]) => [code, `${grp} · ${sub} · ${name}`])
  );

  /** 다양한 날짜 문자열('26.12.09', '2026. 12. 19', '2026-12-09')을 'YYYY-MM-DD' 로 통일 */
  function normalizeDate(raw) {
    const text = String(raw || '').trim();
    if (!text) return '';
    if (/^\d{5}(?:\.0+)?$/.test(text)) {
      const serial = Math.floor(Number(text));
      const base = new Date(Date.UTC(1899, 11, 30));
      base.setUTCDate(base.getUTCDate() + serial);
      return base.toISOString().slice(0, 10);
    }
    const m = text.match(/^(\d{2,4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?$/);
    if (!m) throw new Error(`날짜 형식을 확인해 주세요: "${text}" (예: 26.12.28 또는 2026-12-28)`);
    let y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y < 100) y += 2000;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
      throw new Error(`유효하지 않은 날짜입니다: "${text}"`);
    }
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  function shortDate(iso) {
    if (!iso) return '';
    return iso.length === 10 ? iso.slice(2).replace(/-/g, '.') : iso;
  }

  class StageCell {
    constructor(fieldKey, status = '', fileCount = 0) {
      this.fieldKey = fieldKey;
      this.status = STAGE_STATUSES.includes(status) ? status : '';
      this.fileCount = Math.max(0, Number(fileCount) || 0);
    }
    get displayText() {
      if (!this.status && this.fileCount === 0) return '';
      if (this.fileCount > 0) return `${this.status || '첨부'} (${this.fileCount})`;
      return this.status;
    }
    cycleNext() {
      const idx = STAGE_STATUSES.indexOf(this.status);
      this.status = STAGE_STATUSES[(idx + 1) % STAGE_STATUSES.length];
      return this.status;
    }
    toJSON() {
      return { fieldKey: this.fieldKey, status: this.status, fileCount: this.fileCount };
    }
  }

  class WorkSchedule {
    constructor(kind, roundNo, startDate = '', endDate = '', workType = '') {
      if (kind !== '배관' && kind !== '연결') throw new Error('작업 종류는 배관 또는 연결이어야 합니다.');
      const maxR = kind === '배관' ? 10 : 5;
      if (roundNo < 1 || roundNo > maxR) throw new Error(`${kind} 차수는 1~${maxR} 범위여야 합니다.`);
      this.kind = kind;
      this.roundNo = Number(roundNo);
      this.startDate = normalizeDate(startDate);
      this.endDate = normalizeDate(endDate);
      if (this.startDate && this.endDate && this.endDate < this.startDate) {
        throw new Error(`종료일(${this.endDate})이 시작일(${this.startDate})보다 빠를 수 없습니다.`);
      }
      this.workType = WORK_TYPES.includes(workType) ? workType : '';
    }
    get fieldKey() {
      return `${this.kind === '배관' ? 'pipe' : 'conn'}_${this.roundNo}`;
    }
    get label() {
      return `공사 › ${this.kind} › ${this.roundNo}차`;
    }
    get isEmpty() {
      return !(this.startDate || this.endDate || this.workType);
    }
    toJSON() {
      return {
        kind: this.kind,
        roundNo: this.roundNo,
        startDate: this.startDate,
        endDate: this.endDate,
        workType: this.workType,
      };
    }
  }

  class Project {
    constructor(data) {
      this.projectId = data.projectId;
      this.majorGroup = data.majorGroup || '2. 서울(대규모)';
      this.minorGroup = data.minorGroup || '신규 구역';
      this.name = Project.cleanName(data.name);
      if (!this.name) throw new Error('공사명은 비어 있을 수 없습니다.');
      this.code = data.code || '';
      this.costType = data.costType || '수탁';
      this.region = data.region || '서울';
      this.status = PROJECT_STATUSES.includes(data.status) ? data.status : '접수';
      this.sortOrder = Number(data.sortOrder) || 0;
      this.stages = {};
      this.schedules = {};
      this._listeners = [];

      Object.entries(data.stages || {}).forEach(([k, v]) => {
        if (v instanceof StageCell) this.stages[k] = v;
        else if (typeof v === 'string') this.stages[k] = new StageCell(k, v, 0);
        else this.stages[k] = new StageCell(k, v.status || '', v.fileCount || 0);
      });

      Object.entries(data.schedules || {}).forEach(([k, v]) => {
        if (v instanceof WorkSchedule) this.schedules[k] = v;
        else if (v) this.schedules[k] = new WorkSchedule(v.kind, v.roundNo, v.startDate, v.endDate, v.workType);
      });
    }

    static cleanName(raw) {
      return String(raw || '').replace(/\s*(?:\(\d+\)|📎\d+|📝\d+)+$/g, '').trim();
    }

    get isInProgress() { return IN_PROGRESS_SET.has(this.status); }
    get isCompleted() { return COMPLETED_SET.has(this.status); }

    onChange(fn) { this._listeners.push(fn); }

    _emit(fieldKey, fieldLabel, oldVal, newVal, actor = '안전지원팀') {
      const ev = {
        projectId: this.projectId,
        projectName: this.name,
        fieldKey,
        fieldLabel,
        oldValue: oldVal || '빈칸',
        newValue: newVal || '빈칸',
        actor,
        occurredAt: new Date().toLocaleTimeString('ko-KR', { hour12: false, hour: '2-digit', minute: '2-digit' }),
      };
      this._listeners.forEach((fn) => fn(ev));
      return ev;
    }

    setStatus(newStatus, actor = '안전지원팀') {
      if (!PROJECT_STATUSES.includes(newStatus)) return null;
      const old = this.status;
      if (old === newStatus) return null;
      this.status = newStatus;
      return this._emit('status', '진행상태', old, this.status, actor);
    }

    setStage(fieldKey, newStatus, actor = '안전지원팀') {
      if (!STAGE_STATUSES.includes(newStatus)) return null;
      const cell = this.stages[fieldKey] || new StageCell(fieldKey, '', 0);
      const old = cell.status;
      if (old === newStatus) return null;
      cell.status = newStatus;
      this.stages[fieldKey] = cell;
      return this._emit(fieldKey, STAGE_LABELS[fieldKey] || fieldKey, old, newStatus, actor);
    }

    cycleStatus(actor = '안전지원팀') {
      const cycle = ['접수', '공사계획', '공사준비', '공사진행', '공사완료'];
      return this.setStatus(cycle[(cycle.indexOf(this.status) + 1) % cycle.length], actor);
    }

    cycleStage(fieldKey, actor = '안전지원팀') {
      const cell = this.stages[fieldKey] || new StageCell(fieldKey, '', 0);
      const next = STAGE_STATUSES[(STAGE_STATUSES.indexOf(cell.status) + 1) % STAGE_STATUSES.length];
      return this.setStage(fieldKey, next, actor);
    }

    setSchedule(kind, roundNo, startDate, endDate, workType, actor = '안전지원팀') {
      const sch = new WorkSchedule(kind, roundNo, startDate, endDate, workType);
      const prev = this.schedules[sch.fieldKey];
      const oldTxt = prev && !prev.isEmpty ? `${shortDate(prev.startDate)}~${shortDate(prev.endDate)} (${prev.workType})` : '빈칸';
      const newTxt = !sch.isEmpty ? `${shortDate(sch.startDate)}~${shortDate(sch.endDate)} (${sch.workType})` : '빈칸';
      this.schedules[sch.fieldKey] = sch;
      return this._emit(sch.fieldKey, sch.label, oldTxt, newTxt, actor);
    }

    getSchedules(kind = null) {
      return Object.values(this.schedules)
        .filter((s) => !s.isEmpty && (!kind || s.kind === kind))
        .sort((a, b) => (a.kind === b.kind ? a.roundNo - b.roundNo : a.kind === '배관' ? -1 : 1));
    }

    toJSON() {
      return {
        projectId: this.projectId,
        majorGroup: this.majorGroup,
        minorGroup: this.minorGroup,
        name: this.name,
        code: this.code,
        costType: this.costType,
        region: this.region,
        status: this.status,
        sortOrder: this.sortOrder,
        stages: Object.fromEntries(Object.entries(this.stages).map(([k, v]) => [k, v.toJSON()])),
        schedules: Object.fromEntries(Object.entries(this.schedules).map(([k, v]) => [k, v.toJSON()])),
      };
    }
  }

  class ProjectBoard {
    constructor(projects = []) {
      this._projects = [...projects].sort((a, b) => a.sortOrder - b.sortOrder);
      this._reindex();
    }
    _reindex() { this._projects.forEach((p, i) => { p.sortOrder = i + 1; }); }
    all() { return [...this._projects]; }
    get(id) { return this._projects.find((p) => p.projectId === id) || null; }
    add(project) { this._projects.push(project); this._reindex(); return project; }
    moveUp(id) {
      const i = this._projects.findIndex((p) => p.projectId === id);
      if (i <= 0) return false;
      [this._projects[i - 1], this._projects[i]] = [this._projects[i], this._projects[i - 1]];
      this._reindex();
      return true;
    }
    moveDown(id) {
      const i = this._projects.findIndex((p) => p.projectId === id);
      if (i === -1 || i >= this._projects.length - 1) return false;
      [this._projects[i], this._projects[i + 1]] = [this._projects[i + 1], this._projects[i]];
      this._reindex();
      return true;
    }
    filter({ region = 'ALL', status = 'ALL', keyword = '', allowedIds = null } = {}) {
      const kw = keyword.trim().toLowerCase();
      const allow = allowedIds ? new Set(allowedIds) : null;
      return new ProjectBoard(
        this._projects.filter((p) => {
          if (allow && !allow.has(p.projectId)) return false;
          if (region !== 'ALL' && p.region !== region) return false;
          if (status !== 'ALL' && p.status !== status) return false;
          if (kw && !`${p.name} ${p.code} ${p.minorGroup}`.toLowerCase().includes(kw)) return false;
          return true;
        })
      );
    }
    summary() {
      const items = this._projects;
      return {
        total: items.length,
        inProgress: items.filter((p) => p.isInProgress).length,
        completed: items.filter((p) => p.isCompleted).length,
        waiting: items.filter((p) => !p.isInProgress && !p.isCompleted).length,
      };
    }
  }

  class ProjectExporter {
    static _esc(v) { return `"${String(v == null ? '' : v).replace(/"/g, '""')}"`; }

    static toOutlookIcs(projects, region = 'ALL') {
      const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GasRelocationHub//Block1//KO', 'CALSCALE:GREGORIAN'];
      projects.forEach((p) => {
        if (region !== 'ALL' && p.region !== region) return;
        p.getSchedules().forEach((sch) => {
          if (!sch.startDate) return;
          const endDt = new Date(`${sch.endDate || sch.startDate}T00:00:00Z`);
          endDt.setUTCDate(endDt.getUTCDate() + 1);
          const ds = sch.startDate.replace(/-/g, '');
          const de = endDt.toISOString().slice(0, 10).replace(/-/g, '');
          lines.push(
            'BEGIN:VEVENT',
            `UID:${p.projectId}-${sch.fieldKey}@gas-relocation-hub`,
            `DTSTART;VALUE=DATE:${ds}`,
            `DTEND;VALUE=DATE:${de}`,
            `SUMMARY:[${p.region}/${sch.workType || '예정'}] ${p.name} (${sch.kind} ${sch.roundNo}차)`,
            `DESCRIPTION:공사코드 ${p.code || '-'} / 구분 ${p.costType} / 상태 ${p.status}`,
            'END:VEVENT'
          );
        });
      });
      lines.push('END:VCALENDAR');
      return lines.join('\r\n');
    }

    static toTappingCsv(projects, region = 'ALL') {
      const header = ['권역', '대구분', '소구분', '공사명', '공사코드', '진행상태', '연결차수', '시작일', '종료일', '구분'];
      const out = [header.map(this._esc).join(',')];
      projects.forEach((p) => {
        if (region !== 'ALL' && p.region !== region) return;
        p.getSchedules('연결').forEach((sch) => {
          out.push([p.region, p.majorGroup, p.minorGroup, p.name, p.code, p.status, `연결 ${sch.roundNo}차`, sch.startDate, sch.endDate, sch.workType].map(this._esc).join(','));
        });
      });
      return '\uFEFF' + out.join('\n');
    }

    static toFullCsv(projects) {
      const header = [
        '번호', '대구분', '소구분', '공사명', '공사코드', '구분', '권역', '진행상태',
        ...DEFAULT_STAGES.map(([, g, s, n]) => `${g}_${s}_${n}`),
        '배관1차_시작', '배관1차_종료', '배관1차_구분',
        '연결1차_시작', '연결1차_종료', '연결1차_구분',
        '연결2차_시작', '연결2차_종료', '연결2차_구분',
        '연결3차_시작', '연결3차_종료', '연결3차_구분',
      ];
      const out = [header.map(this._esc).join(',')];
      projects.forEach((p, idx) => {
        const p1 = p.schedules.pipe_1;
        const c1 = p.schedules.conn_1;
        const c2 = p.schedules.conn_2;
        const c3 = p.schedules.conn_3;
        const row = [
          idx + 1, p.majorGroup, p.minorGroup, p.name, p.code, p.costType, p.region, p.status,
          ...DEFAULT_STAGES.map(([code]) => (p.stages[code] ? p.stages[code].displayText : '')),
          p1 ? p1.startDate : '', p1 ? p1.endDate : '', p1 ? p1.workType : '',
          c1 ? c1.startDate : '', c1 ? c1.endDate : '', c1 ? c1.workType : '',
          c2 ? c2.startDate : '', c2 ? c2.endDate : '', c2 ? c2.workType : '',
          c3 ? c3.startDate : '', c3 ? c3.endDate : '', c3 ? c3.workType : '',
        ];
        out.push(row.map(this._esc).join(','));
      });
      return '\uFEFF' + out.join('\n');
    }
  }

  class LocalProjectRepository {
    constructor(storageKey = 'gas_relocation_hub_v3') {
      this.storageKey = storageKey;
    }
    load() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return {
          board: new ProjectBoard((parsed.projects || []).map((p) => new Project(p))),
          files: parsed.files || [],
          memos: parsed.memos || [],
          logs: parsed.logs || [],
        };
      } catch (_) {
        return null;
      }
    }
    save(board, files, memos, logs) {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({
          projects: board.all().map((p) => p.toJSON()),
          files,
          memos,
          logs: logs.slice(0, 100),
        }));
      } catch (_) {}
    }
    reset() {
      localStorage.removeItem(this.storageKey);
    }
  }

  function createSampleData() {
    const samples = [
      new Project({
        projectId: 'P1', majorGroup: '1. 서울(대규모)', minorGroup: '1) 샘플 A구역 재건축',
        name: '샘플 A구역 본관 이설공사', code: 'EX-27-001', region: '서울', costType: '수탁', status: '공사진행', sortOrder: 1,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '완료',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '완료', l_dir: '진행', l_mill: '요청',
          d_des: { status: '완료', fileCount: 2 }, d_cp: '완료', d_con: '완료', d_mat: '완료', d_bp: { status: '완료', fileCount: 1 },
          d_chk: '진행', d_pic: '진행', d_risk: '완료',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-04', endDate: '2027-01-06', workType: '주/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-07', endDate: '2027-01-08', workType: '주/완료' },
          conn_2: { kind: '연결', roundNo: 2, startDate: '2027-01-21', endDate: '2027-01-22', workType: '야/확정' },
          conn_3: { kind: '연결', roundNo: 3, startDate: '2027-01-28', endDate: '2027-01-29', workType: '야/신청' },
        },
      }),
      new Project({
        projectId: 'P2', majorGroup: '1. 서울(대규모)', minorGroup: '1) 샘플 A구역 재건축',
        name: '샘플 A구역 주변공급관 이설(1공구)', code: 'EX-27-002', region: '서울', costType: '수탁', status: '공사진행', sortOrder: 2,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '진행',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '진행',
          d_des: { status: '완료', fileCount: 1 }, d_cp: '완료', d_con: '완료', d_mat: '진행', d_bp: '진행',
          d_chk: '요청', d_risk: '진행',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-05', endDate: '2027-01-08', workType: '주/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-12', endDate: '2027-01-14', workType: '야/확정' },
          conn_2: { kind: '연결', roundNo: 2, startDate: '2027-01-25', endDate: '2027-01-26', workType: '주/신청' },
        },
      }),
      new Project({
        projectId: 'P3', majorGroup: '1. 서울(대규모)', minorGroup: '1) 샘플 A구역 재건축',
        name: '샘플 A구역 정압기 이설공사', code: 'EX-27-003', region: '서울', costType: '수탁', status: '공사준비', sortOrder: 3,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '진행',
          l_app: '진행', l_pay: '요청',
          d_des: '완료', d_cp: '진행', d_con: '요청', d_mat: '요청',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-18', endDate: '2027-01-20', workType: '주·예정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-26', endDate: '2027-01-27', workType: '주/신청' },
        },
      }),
      new Project({
        projectId: 'P4', majorGroup: '1. 서울(대규모)', minorGroup: '2) 샘플 B역세권 정비',
        name: '샘플 B역세권 중압본관 이설공사', code: 'EX-27-004', region: '서울', costType: '수탁', status: '공사진행', sortOrder: 4,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '완료',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '완료', l_dir: '완료', l_mill: '진행',
          d_des: '완료', d_cp: '완료', d_con: '완료', d_mat: '완료', d_bp: '완료',
          d_chk: '진행', d_pic: '완료', d_risk: '완료',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-11', endDate: '2027-01-14', workType: '야/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-18', endDate: '2027-01-19', workType: '야/확정' },
          conn_2: { kind: '연결', roundNo: 2, startDate: '2027-01-24', endDate: '2027-01-24', workType: '야/신청' },
          conn_3: { kind: '연결', roundNo: 3, startDate: '2027-01-30', endDate: '2027-01-30', workType: '주·예정' },
        },
      }),
      new Project({
        projectId: 'P5', majorGroup: '1. 서울(대규모)', minorGroup: '2) 샘플 B역세권 정비',
        name: '샘플 B역세권 공급관 폐지·연결', code: 'EX-27-005', region: '서울', costType: '수탁', status: '공사완료', sortOrder: 5,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '완료', p_end_rpt: '완료',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '완료', l_dir: '완료', l_mill: '완료', l_end: '완료', l_done: '완료',
          d_des: '완료', d_cp: '완료', d_con: '완료', d_mat: '완료', d_bp: '완료',
          d_chk: '완료', d_pic: '완료', d_risk: '완료',
          d_comp: '완료', d_gis: '완료', d_hand: '완료', d_end_mat: '완료',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-04', endDate: '2027-01-04', workType: '주/완료' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-05', endDate: '2027-01-05', workType: '주/완료' },
        },
      }),
      new Project({
        projectId: 'P6', majorGroup: '2. 경기(대규모)', minorGroup: '1) 샘플 C도로 확장사업',
        name: '샘플 C도로 중압관 이설공사', code: 'EX-27-006', region: '경기', costType: '수탁', status: '공사진행', sortOrder: 6,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '진행',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '진행', l_dir: '요청',
          d_des: '완료', d_cp: '완료', d_con: '완료', d_mat: '진행', d_chk: '진행', d_risk: '완료',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-07', endDate: '2027-01-09', workType: '주/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-14', endDate: '2027-01-15', workType: '주/확정' },
          conn_2: { kind: '연결', roundNo: 2, startDate: '2027-01-22', endDate: '2027-01-23', workType: '야/확정' },
          conn_3: { kind: '연결', roundNo: 3, startDate: '2027-01-28', endDate: '2027-01-29', workType: '야/신청' },
        },
      }),
      new Project({
        projectId: 'P7', majorGroup: '2. 경기(대규모)', minorGroup: '1) 샘플 C도로 확장사업',
        name: '샘플 C도로 인입관 철거·이설', code: 'EX-27-007', region: '경기', costType: '비수탁', status: '공사완료', sortOrder: 7,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '완료', p_end_rpt: '완료',
          l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '완료', l_end: '완료', l_done: '진행',
          d_des: '완료', d_con: '완료', d_chk: '완료', d_pic: '완료', d_comp: '완료', d_gis: '완료', d_hand: '진행', d_end_mat: '요청',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-05', endDate: '2027-01-05', workType: '주/완료' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-06', endDate: '2027-01-06', workType: '주/완료' },
        },
      }),
      new Project({
        projectId: 'P8', majorGroup: '2. 경기(대규모)', minorGroup: '2) 샘플 D택지개발지구',
        name: '샘플 D지구 간선공급관 연결공사', code: 'EX-27-008', region: '경기', costType: '수탁', status: '공사진행', sortOrder: 8,
        stages: {
          p_doc: '완료', p_coop: '완료', p_plan: '완료', p_bill: '완료', p_pay: '진행',
          l_app: '완료', l_pay: '진행', l_ok: '진행',
          d_des: '완료', d_cp: '완료', d_con: '진행', d_risk: '요청',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-13', endDate: '2027-01-16', workType: '주/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-20', endDate: '2027-01-21', workType: '주/신청' },
        },
      }),
      new Project({
        projectId: 'P9', majorGroup: '2. 경기(대규모)', minorGroup: '2) 샘플 D택지개발지구',
        name: '샘플 D지구 하천횡단 배관 이설', code: 'EX-27-009', region: '경기', costType: '수탁', status: '공사준비', sortOrder: 9,
        stages: { p_doc: '완료', p_coop: '완료', p_plan: '진행', l_app: '요청', d_des: '진행', d_bp: '요청' },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-22', endDate: '2027-01-25', workType: '주·예정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-29', endDate: '2027-01-29', workType: '야/신청' },
        },
      }),
      new Project({
        projectId: 'P10', majorGroup: '3. 소규모 · 보수', minorGroup: '1) 서울 소규모',
        name: '샘플 E단지 인입관 이설공사', code: 'EX-27-010', region: '서울', costType: '보수', status: '공사진행', sortOrder: 10,
        stages: {
          p_doc: '완료', p_coop: '완료', l_app: '완료', l_pay: '완료', l_ok: '완료', l_doc: '완료',
          d_des: '완료', d_con: '완료', d_chk: '진행', d_pic: '진행', d_risk: '완료',
        },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-11', endDate: '2027-01-11', workType: '주/확정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-15', endDate: '2027-01-15', workType: '주/확정' },
        },
      }),
      new Project({
        projectId: 'P11', majorGroup: '3. 소규모 · 보수', minorGroup: '1) 서울 소규모',
        name: '샘플 F교차로 노후밸브 교체', code: 'EX-27-011', region: '서울', costType: '자체', status: '공사준비', sortOrder: 11,
        stages: { p_doc: '완료', l_app: '진행', d_des: '완료', d_mat: '완료' },
        schedules: {
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-01-25', endDate: '2027-01-25', workType: '야/신청' },
        },
      }),
      new Project({
        projectId: 'P12', majorGroup: '3. 소규모 · 보수', minorGroup: '2) 경기 소규모',
        name: '샘플 G상가 공급관 분기연결', code: 'EX-27-012', region: '경기', costType: '수탁', status: '접수', sortOrder: 12,
        stages: { p_doc: '진행', d_des: '요청' },
        schedules: {
          pipe_1: { kind: '배관', roundNo: 1, startDate: '2027-01-27', endDate: '2027-01-28', workType: '주·예정' },
          conn_1: { kind: '연결', roundNo: 1, startDate: '2027-02-03', endDate: '2027-02-04', workType: '주·예정' },
        },
      }),
    ];

    const files = [
      { id: 'F1', pid: 'P1', stage: '품의 · 접수 · 공문', stageCode: 'p_doc', name: '내부_품의서_금액포함.pdf', scope: 'INTERNAL', by: '담당부서', date: '27.01.02' },
      { id: 'F2', pid: 'P1', stage: '서류 · 전공 · 설계', stageCode: 'd_des', name: 'A구역_본관_시공도면_확정.pdf', scope: 'SHARED', by: '설계협력사', date: '27.01.03' },
      { id: 'F2B', pid: 'P1', stage: '서류 · 전공 · 설계', stageCode: 'd_des', name: 'A구역_본관_설계내역서_v2.xlsx', scope: 'INTERNAL', by: '담당부서', date: '27.01.03' },
      { id: 'F2C', pid: 'P1', stage: '서류 · 전공 · 패스', stageCode: 'd_bp', name: '바이패스_기술검토서.pdf', scope: 'SHARED', by: '기술기획팀', date: '27.01.04' },
      { id: 'F3', pid: 'P1', stage: '서류 · 착공 · 위험', stageCode: 'd_risk', name: '위험작업허가신청서_1차.pdf', scope: 'SHARED', by: '협력사(가상)', date: '27.01.05' },
      { id: 'F3B', pid: 'P1', stage: '인허가 · 착공 · 서류', stageCode: 'l_doc', name: '도로굴착_착공계_제출본.pdf', scope: 'SHARED', by: '인허가담당', date: '27.01.05' },
      { id: 'F3C', pid: 'P1', stage: '서류 · 착공 · 사진', stageCode: 'd_pic', name: 'A구역_착공전_현장사진.jpg', scope: 'SHARED', by: '협력사(가상)', date: '27.01.06' },
      { id: 'F4', pid: 'P2', stage: '서류 · 전공 · 설계', stageCode: 'd_des', name: 'A구역_공급관_시공도면.pdf', scope: 'SHARED', by: '담당부서', date: '27.01.06' },
      { id: 'F5', pid: 'P4', stage: '인허가 · 전공 · 허가', stageCode: 'l_ok', name: '도로굴착허가서_B역세권.pdf', scope: 'SHARED', by: '인허가담당', date: '27.01.08' },
      { id: 'F5B', pid: 'P4', stage: '인허가 · 착공 · 평삭', stageCode: 'l_mill', name: '야간_노면평삭_작업계획서.pdf', scope: 'SHARED', by: '협력사(가상)', date: '27.01.10' },
      { id: 'F6', pid: 'P5', stage: '서류 · 준공 · GIS', stageCode: 'd_gis', name: 'B역세권_폐지연결_준공도.dwg', scope: 'SHARED', by: '협력사(가상)', date: '27.01.06' },
      { id: 'F6B', pid: 'P5', stage: '서류 · 준공 · 서류', stageCode: 'd_comp', name: 'B역세권_준공검사원_일체.pdf', scope: 'SHARED', by: '협력사(가상)', date: '27.01.06' },
      { id: 'F6C', pid: 'P5', stage: '서류 · 준공 · 자재', stageCode: 'd_end_mat', name: 'B역세권_잉여자재_반납내역서.xlsx', scope: 'SHARED', by: '협력사(가상)', date: '27.01.07' },
      { id: 'F7', pid: 'P6', stage: '서류 · 전공 · 설계', stageCode: 'd_des', name: 'C도로_중압관_시공도면.pdf', scope: 'SHARED', by: '설계협력사', date: '27.01.07' },
      { id: 'F8', pid: 'P7', stage: '서류 · 준공 · GIS', stageCode: 'd_gis', name: 'C도로_철거_준공도면_최종.pdf', scope: 'SHARED', by: '협력사(가상)', date: '27.01.07' },
      { id: 'F8B', pid: 'P7', stage: '서류 · 준공 · 인계', stageCode: 'd_hand', name: 'C도로_시설물_인수인계서.pdf', scope: 'SHARED', by: '담당부서', date: '27.01.08' },
    ];

    const memos = [
      { pid: 'P1', scope: 'SHARED', author: '담당부서', text: '@천공팀 1/21~22 야간 2차 연결 · 1/28~29 3차 연결 사전 협의', at: '01/02 10:15' },
      { pid: 'P1', scope: 'INTERNAL', author: '기술검토', text: '바이패스 200A 기술검토 완료', at: '01/02 09:30' },
      { pid: 'P2', scope: 'SHARED', author: '협력사', text: '1/12~14 야간 도로점용 및 교통통제 계획서 제출 예정', at: '01/02 11:05' },
      { pid: 'P4', scope: 'SHARED', author: '천공팀', text: '1/18~19 중압 스토핑 장비 2대 배정 확정', at: '01/02 13:20' },
    ];

    const logs = [
      { at: '01/02 11:10', dir: '사외→사내', pid: 'P1', pname: '샘플 A구역 본관 이설공사', item: '위험작업허가신청서_1차.pdf', ok: true, reason: '협력사 제출 허용 서류 · 자동 통과' },
      { at: '01/02 10:40', dir: '실시간 공유', pid: 'P2', pname: '샘플 A구역 주변공급관 이설(1공구)', item: '연결 1차: 야/신청 → 야/확정', ok: true, reason: '천공팀 일정확정 양방향 반영' },
      { at: '01/02 09:20', dir: '사내→사외', pid: 'P1', pname: '샘플 A구역 본관 이설공사', item: '내부_품의서_금액포함.pdf', ok: false, reason: '사내용 기밀 등급 사외 반출 자동 차단' },
      { at: '01/02 08:50', dir: '사외→사내', pid: 'P4', pname: '샘플 B역세권 중압본관 이설공사', item: '현장집계_압축.zip', ok: false, reason: '일괄 압축파일(.zip) 대량 반출 차단' },
    ];

    return { board: new ProjectBoard(samples), files, memos, logs };
  }

  global.ProjectBlock = {
    PROJECT_STATUSES,
    STAGE_STATUSES,
    WORK_TYPES,
    DEFAULT_STAGES,
    STAGE_META,
    STAGE_GROUPS,
    STAGE_LABELS,
    normalizeDate,
    shortDate,
    StageCell,
    WorkSchedule,
    Project,
    ProjectBoard,
    ProjectExporter,
    LocalProjectRepository,
    createSampleData,
  };
})(window);
