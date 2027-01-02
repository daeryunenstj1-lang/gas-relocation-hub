/**
 * My Glass App OS — 역할별 전용 워크스페이스 인증·세션 엔진 (auth-session.js)
 *
 * 설계 원칙:
 * - 테스트·시연 시 로그인 벽 없이 즉시 접속(기본: 담당자 모드)하며,
 *   원할 때 상단 소속 배지(1탭)로 소속을 전환하거나 '자동 접속 소속'으로 저장 가능
 * - 각 역할(담당자 / 태핑파트 / 협력사 / 관리자·보안감사)마다 허용 탭, 기본 탭,
 *   데이터 열람 범위(scope)를 선언적 객체(ROLE_PROFILES)로 완전히 분리
 * - 사내 오라클 직접 연동 없이, 공식 완료자료만 별도 반입 게이트(SecurityGate)로 연계
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'gas_relocation_auth_session_v1';

  const ROLE_PROFILES = {
    ADMIN: {
      id: 'ADMIN',
      label: '담당자',
      fullName: '이설공사 담당자',
      org: '안전지원팀 · 공사관리팀',
      desc: '전체 공정표 · 천공·차단 신청현황 · 스마트 캘린더 · 2차원 문서함 · 보안 통로',
      icon: 'sliders',
      defaultTab: 'board',
      primaryTabs: ['board', 'tapping', 'schedule', 'docs'],
      extraTabs: ['logs', 'tools'],
      allTabs: ['board', 'tapping', 'schedule', 'docs', 'logs', 'tools'],
      tabLabels: {
        board: '공정',
        tapping: '천공',
        schedule: '일정',
        docs: '문서',
        logs: '기록',
        tools: '도구',
      },
      tabTitles: {
        board: '공사통합관리',
        tapping: '천공 · 차단작업 신청현황',
        schedule: '일정 캘린더',
        docs: '2차원 문서함',
        logs: '자동 보안·기록',
        tools: '도구 및 설정',
      },
      allowedProjectIds: null, // 전체
      canSeeApproval: true,
      canSeeInternalDocs: true,
      canEditStructure: true,
      canChangeScope: true,
      bannerTone: '',
      bannerText: '',
    },
    TAPPING: {
      id: 'TAPPING',
      label: '천공팀',
      fullName: '천공 · 태핑 전담 파트',
      org: '사내 천공·연결 시공 지원 부서',
      desc: '천공·차단 신청현황 요약 · 월별 일자 원장(25개 항목) · 연결달력 · 공유 도면',
      icon: 'link',
      defaultTab: 'tapping',
      primaryTabs: ['tapping', 'schedule', 'docs'],
      extraTabs: ['tools'],
      allTabs: ['tapping', 'schedule', 'docs', 'tools'],
      tabLabels: {
        tapping: '천공현황',
        schedule: '연결달력',
        docs: '도면·서류',
        tools: '도구',
      },
      tabTitles: {
        tapping: '천공 · 차단작업 신청현황',
        schedule: '연결(태핑) 스케줄러',
        docs: '공유 도면 · 바이패스',
        tools: '도구 및 내보내기',
      },
      allowedProjectIds: null,
      canSeeApproval: false,
      canSeeInternalDocs: false,
      canEditStructure: false,
      canChangeScope: false,
      bannerTone: 'tapping',
      bannerText: '천공팀 전용 화면: 천공·차단 신청현황(요약·월별 원장)과 연결 달력·공유 도면만 표시됩니다.',
    },
    CONTRACTOR: {
      id: 'CONTRACTOR',
      label: '협력사',
      fullName: '시공사 · 협력사 포털',
      org: '계약 협력업체 (가상 샘플: A구역)',
      desc: '내 계약 공사 공정 현황 · 배관/연결 일정 협의 · 착공/안전/준공 서류 제출',
      icon: 'folder',
      defaultTab: 'board',
      primaryTabs: ['board', 'schedule', 'docs'],
      extraTabs: [],
      allTabs: ['board', 'schedule', 'docs'],
      tabLabels: {
        board: '내 공정',
        schedule: '일정협의',
        docs: '서류제출',
      },
      tabTitles: {
        board: '계약 공사 · 공정 현황',
        schedule: '배관 · 연결 일정 협의',
        docs: '공유 도면 · 서류 제출함',
      },
      allowedProjectIds: ['P1'],
      canSeeApproval: false,
      canSeeInternalDocs: false,
      canEditStructure: false,
      canChangeScope: false,
      bannerTone: 'contractor',
      bannerText: '협력사 전용 포털: 계약 공사 1건의 공정·일정 협의 및 서류 제출 전용 (사내용 품의·금액·타사 공사 원천 비노출)',
    },
    AUDITOR: {
      id: 'AUDITOR',
      label: '현황·감사',
      fullName: '관리자 · 보안 감사뷰',
      org: '팀장 · 정보보안 관리부문',
      desc: '전체 공사 진행 현황판(읽기 전용) · 사외 통로 통과/차단 감사 로그 · 공식 완료자료 반입 현황',
      icon: 'shieldCheck',
      defaultTab: 'overview',
      primaryTabs: ['overview', 'logs'],
      extraTabs: ['tools'],
      allTabs: ['overview', 'logs', 'tools'],
      tabLabels: {
        overview: '현황판',
        logs: '감사로그',
        tools: '도구',
      },
      tabTitles: {
        overview: '이설공사 전체 현황판',
        logs: '사외 통로 · 보안 감사 로그',
        tools: '공식 완료자료 · 설정',
      },
      allowedProjectIds: null,
      canSeeApproval: true,
      canSeeInternalDocs: true,
      canEditStructure: false,
      canChangeScope: false,
      bannerTone: 'auditor',
      bannerText: '관리자·보안 감사 모드: 전체 공정 진행 요약 및 사외 데이터 통로·공식 완료자료 반입 이력을 확인합니다.',
    },
  };

  const ROLE_ORDER = ['ADMIN', 'TAPPING', 'CONTRACTOR', 'AUDITOR'];

  class AuthSession {
    constructor(storageKey = STORAGE_KEY) {
      this.storageKey = storageKey;
      const saved = this._load();
      this.roleId = (saved && ROLE_PROFILES[saved.roleId]) ? saved.roleId : 'ADMIN';
      this.requireLoginOnStart = Boolean(saved && saved.requireLoginOnStart);
      this.userName = (saved && saved.userName) || '';
    }

    _load() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    _save() {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({
          roleId: this.roleId,
          requireLoginOnStart: this.requireLoginOnStart,
          userName: this.userName,
        }));
      } catch (_) {}
    }

    get profile() {
      return ROLE_PROFILES[this.roleId] || ROLE_PROFILES.ADMIN;
    }

    setRole(roleId, opts = {}) {
      if (!ROLE_PROFILES[roleId]) return false;
      this.roleId = roleId;
      if (typeof opts.requireLoginOnStart === 'boolean') {
        this.requireLoginOnStart = opts.requireLoginOnStart;
      }
      if (typeof opts.userName === 'string') {
        this.userName = opts.userName.trim();
      }
      this._save();
      return true;
    }

    setRequireLoginOnStart(flag) {
      this.requireLoginOnStart = Boolean(flag);
      this._save();
    }

    isTabAllowed(tabId) {
      return this.profile.allTabs.includes(tabId);
    }

    filterProjects(projects) {
      const allow = this.profile.allowedProjectIds;
      if (!allow) return projects;
      const set = new Set(allow);
      return projects.filter((p) => set.has(p.projectId));
    }

    filterFiles(files) {
      const p = this.profile;
      let out = files;
      if (p.allowedProjectIds) {
        const set = new Set(p.allowedProjectIds);
        out = out.filter((f) => set.has(f.pid));
      }
      if (!p.canSeeInternalDocs) {
        out = out.filter((f) => f.scope === 'SHARED');
      }
      return out;
    }

    filterMemos(memos) {
      const p = this.profile;
      let out = memos;
      if (p.allowedProjectIds) {
        const set = new Set(p.allowedProjectIds);
        out = out.filter((m) => set.has(m.pid));
      }
      if (!p.canSeeInternalDocs) {
        out = out.filter((m) => m.scope === 'SHARED');
      }
      return out;
    }
  }

  global.AuthSessionBlock = {
    ROLE_PROFILES,
    ROLE_ORDER,
    AuthSession,
  };
})(window);
