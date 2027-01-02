/**
 * My Glass App OS — 사외 데이터 자동 통로 & 공식 완료자료 반입 게이트 엔진 (gate-block.js)
 *
 * 설계 원칙:
 * 1. 사외 수발신 자동 통로(inspectFile):
 *    - 허용 서류(도면/검토서/안전서류/준공도 등 .pdf/.dwg/.jpg/.png/.xlsx/.docx/.hwp) + SHARED 등급은 자동 통과 + 감사 로그 기록
 *    - 실행파일(.exe/.bat/.cmd/.sh/.msi/.js/.vbs), 일괄압축(.zip/.7z/.rar/.tar), 사내용 기밀(INTERNAL) 또는 금액/품의 키워드는 자동 차단
 * 2. 공식 완료자료 반입 게이트(buildOfficialHandoverPackage):
 *    - 사내 시스템(오라클 등)에 실시간 연동하지 않고, '공사완료' 또는 완료 확정된 공식 서류·공정 요약만
 *      검증된 공식 반입 패키지(CSV/JSON 요약)로 추출하여 기록
 */
(function (global) {
  'use strict';

  const BLOCKED_EXTENSIONS = ['.exe', '.bat', '.cmd', '.sh', '.msi', '.vbs', '.ps1', '.scr', '.js', '.jar'];
  const BULK_ARCHIVE_EXTENSIONS = ['.zip', '.rar', '.7z', '.tar', '.gz'];
  const ALLOWED_EXTENSIONS = ['.pdf', '.dwg', '.dxf', '.jpg', '.jpeg', '.png', '.webp', '.xlsx', '.xls', '.csv', '.docx', '.doc', '.hwp', '.hwpx', '.pptx', '.txt'];
  const CONFIDENTIAL_KEYWORDS = ['내부품의', '품의서', '원가', '단가표', '금액포함', '계약금액', '인사', '급여', '비밀번호'];

  function getExt(filename) {
    const clean = String(filename || '').trim().toLowerCase();
    const dot = clean.lastIndexOf('.');
    return dot >= 0 ? clean.slice(dot) : '';
  }

  function nowStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  class SecurityGate {
    /**
     * 파일 등록/전송 전 실시간 보안 통로 판정
     * @returns {{ ok: boolean, code: string, reason: string, logEntry: object }}
     */
    static inspectTransfer({ filename, scope = 'SHARED', direction = '사외→사내', pid = '', pname = '' }) {
      const name = String(filename || '').trim();
      const ext = getExt(name);
      let ok = true;
      let code = 'ALLOW';
      let reason = '허용 서류 · 자동 통과';

      if (!name) {
        ok = false; code = 'EMPTY_NAME'; reason = '파일명이 비어 있어 차단';
      } else if (BLOCKED_EXTENSIONS.includes(ext)) {
        ok = false; code = 'BLOCK_EXEC'; reason = `실행파일(${ext}) 자동 차단`;
      } else if (BULK_ARCHIVE_EXTENSIONS.includes(ext)) {
        ok = false; code = 'BLOCK_BULK'; reason = `일괄 압축파일(${ext}) 대량 반출 차단`;
      } else if (direction === '사내→사외' && scope === 'INTERNAL') {
        ok = false; code = 'BLOCK_INTERNAL'; reason = '사내용 기밀 등급 사외 반출 자동 차단';
      } else if (direction === '사내→사외' && CONFIDENTIAL_KEYWORDS.some((kw) => name.includes(kw))) {
        ok = false; code = 'BLOCK_KEYWORD'; reason = '사내 기밀/금액 키워드 포함 파일 자동 차단';
      } else if (ext && !ALLOWED_EXTENSIONS.includes(ext)) {
        ok = false; code = 'BLOCK_EXT'; reason = `미허용 확장자(${ext}) 자동 차단`;
      } else if (direction === '사외→사내') {
        reason = '협력사 제출 허용 서류 · 자동 통과';
      } else if (direction === '사내→사외') {
        reason = '공유 등급 허용 서류 · 자동 통과';
      }

      const logEntry = {
        at: nowStamp(),
        dir: direction,
        pid: pid || '-',
        pname: pname || '공통',
        item: name || '(이름없음)',
        ok,
        code,
        reason,
      };
      return { ok, code, reason, logEntry };
    }

    /**
     * 공식 완료자료 반입 대상 요약 추출 (오라클 직접 연동 없이 완료 확정본만 추출)
     */
    static collectOfficialCompleted(projects, files) {
      const completedProjects = projects.filter((p) => p.isCompleted);
      const completedIds = new Set(completedProjects.map((p) => p.projectId));
      const officialFiles = files.filter((f) => completedIds.has(f.pid));
      return {
        completedProjects,
        officialFiles,
        generatedAt: nowStamp(),
      };
    }

    /**
     * 공식 완료자료 사내 반입용 CSV 패키지 생성
     */
    static buildOfficialHandoverCsv(projects, files) {
      const { completedProjects, officialFiles } = this.collectOfficialCompleted(projects, files);
      const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      const header = ['구분', '공사코드', '권역', '공사명', '진행상태', '완료서류건수', '포함서류목록', '반입기준'];
      const rows = [header.map(esc).join(',')];
      completedProjects.forEach((p) => {
        const pFiles = officialFiles.filter((f) => f.pid === p.projectId);
        rows.push([
          '공식완료자료',
          p.code,
          p.region,
          p.name,
          p.status,
          pFiles.length,
          pFiles.map((f) => `${f.stage}:${f.name}`).join(' / ') || '첨부없음',
          '완료확정본 단방향 사내반입',
        ].map(esc).join(','));
      });
      return {
        csv: '\uFEFF' + rows.join('\n'),
        projectCount: completedProjects.length,
        fileCount: officialFiles.length,
      };
    }

    static summarizeLogs(logs) {
      const total = logs.length;
      const passed = logs.filter((l) => l.ok).length;
      const blocked = total - passed;
      return { total, passed, blocked };
    }
  }

  global.SecurityGateBlock = {
    BLOCKED_EXTENSIONS,
    BULK_ARCHIVE_EXTENSIONS,
    ALLOWED_EXTENSIONS,
    SecurityGate,
  };
})(window);
