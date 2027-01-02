/**
 * My Glass App OS — 2단계 변경 추적 · 임시저장(Draft) · 업데이트 하이라이트 엔진
 * (change-tracker-block.js)
 *
 * 설계 원칙 (DOM 비의존 순수 OOP 모듈):
 * 1. 미저장 임시 수정 (Draft — 노랑/주황 #fbbf24):
 *    - 사용자가 방금 수정했지만 아직 [저장] 버튼을 누르지 않은 변경 목록
 *    - 실수로 건드린 칸을 한눈에 확인하고 [저장]으로 확정하거나 [되돌리기]로 일괄 취소
 * 2. 이전 대비 업데이트 (Updated — 하늘/파랑 #38bdf8):
 *    - 마지막으로 확인 완료한 시점 이후 새로 저장되거나 자동 연동(공정표<->천공)으로 바뀐 셀 기록
 *    - 앱을 다시 켰을 때도 '전이랑 달라진 곳'이 그대로 하늘색 표시되며,
 *      변경 내역 팝업에서 [모두 확인 완료]를 누르면 깔끔하게 해제
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'gas_relocation_change_tracker_v1';

  function nowStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  class ChangeTracker {
    constructor(storageKey = STORAGE_KEY) {
      this.storageKey = storageKey;
      this._drafts = new Map(); // cellKey -> { key, scope, rowId, rowLabel, field, fieldLabel, oldVal, newVal }
      this._updates = new Map(); // cellKey -> { key, scope, rowId, rowLabel, field, fieldLabel, oldVal, newVal, at, by }
      this._seeded = false;
      this._load();
    }

    _load() {
      try {
        const raw = localStorage.getItem(this.storageKey);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        this._seeded = Boolean(parsed && parsed.seeded);
        if (parsed && Array.isArray(parsed.updates)) {
          parsed.updates.forEach((u) => {
            if (u && u.key) this._updates.set(u.key, u);
          });
        }
      } catch (_) {}
    }

    _save() {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify({
          seeded: this._seeded,
          updates: [...this._updates.values()].slice(0, 200),
        }));
      } catch (_) {}
    }

    /**
     * 최초 실행 시 사용자가 '이전 대비 업데이트 표시(하늘색)'를 바로 체감할 수 있도록
     * 1회성 가상 샘플 업데이트 배지 초기화 (확인 완료 후 다시 나타나지 않음)
     */
    seedInitialDemoUpdates(projects = [], tappingItems = []) {
      if (this._seeded) return;
      this._seeded = true;
      const p1 = projects.find((p) => p.projectId === 'P1');
      const p2 = projects.find((p) => p.projectId === 'P2');
      if (p1) {
        this._updates.set('prj:P1:stage:d_chk', {
          key: 'prj:P1:stage:d_chk',
          scope: 'prj',
          rowId: 'P1',
          rowLabel: p1.name,
          field: 'stage:d_chk',
          fieldLabel: '서류 · 기검',
          oldVal: '요청',
          newVal: '진행',
          at: '01/02 09:10',
          by: '협력사 제출 반영',
        });
      }
      if (p2) {
        this._updates.set('prj:P2:sched:conn_1:workType', {
          key: 'prj:P2:sched:conn_1:workType',
          scope: 'prj',
          rowId: 'P2',
          rowLabel: p2.name,
          field: 'sched:conn_1:workType',
          fieldLabel: '연결 1차 구분',
          oldVal: '야/신청',
          newVal: '야/확정',
          at: '01/02 10:40',
          by: '천공팀 일정확정',
        });
      }
      const tp1 = tappingItems.find((x) => x.id === 'TP_JAN_06') || tappingItems[0];
      const tp2 = tappingItems.find((x) => x.id === 'TP_JAN_08') || tappingItems[1];
      if (tp1) {
        this._updates.set(`tp:${tp1.id}:status`, {
          key: `tp:${tp1.id}:status`,
          scope: 'tp',
          rowId: tp1.id,
          rowLabel: tp1.displayShortTitle || tp1.title,
          field: 'status',
          fieldLabel: '진행상태',
          oldVal: '신청중',
          newVal: tp1.status,
          at: '01/02 10:40',
          by: '천공팀 확정',
        });
      }
      if (tp2) {
        this._updates.set(`tp:${tp2.id}:permitStatus`, {
          key: `tp:${tp2.id}:permitStatus`,
          scope: 'tp',
          rowId: tp2.id,
          rowLabel: tp2.displayShortTitle || tp2.title,
          field: 'permitStatus',
          fieldLabel: '위허신',
          oldVal: '신청중',
          newVal: tp2.permitStatus,
          at: '01/02 11:05',
          by: '안전지원팀 갱신',
        });
      }
      this._save();
    }

    // ==================== 1. 미저장 임시 수정 (Draft — 노랑/주황) ====================
    stageEdit({ key, scope, rowId, rowLabel, field, fieldLabel, oldVal, newVal }) {
      const normNew = String(newVal == null ? '' : newVal);
      const existing = this._drafts.get(key);
      const baseOld = existing ? existing.oldVal : String(oldVal == null ? '' : oldVal);
      if (normNew === baseOld) {
        this._drafts.delete(key);
        return { changed: false, draft: null };
      }
      const draft = {
        key,
        scope,
        rowId,
        rowLabel: rowLabel || rowId,
        field,
        fieldLabel: fieldLabel || field,
        oldVal: baseOld,
        newVal: normNew,
      };
      this._drafts.set(key, draft);
      return { changed: true, draft };
    }

    hasDraft(key) {
      return this._drafts.has(key);
    }

    getDraft(key) {
      return this._drafts.get(key) || null;
    }

    getEffectiveValue(key, committedVal) {
      const d = this._drafts.get(key);
      return d ? d.newVal : String(committedVal == null ? '' : committedVal);
    }

    drafts(scope = null) {
      const arr = [...this._drafts.values()];
      return scope ? arr.filter((d) => d.scope === scope) : arr;
    }

    draftCount(scope = null) {
      return this.drafts(scope).length;
    }

    discardDrafts(scope = null) {
      if (!scope) {
        const cnt = this._drafts.size;
        this._drafts.clear();
        return cnt;
      }
      let cnt = 0;
      for (const [k, d] of this._drafts.entries()) {
        if (d.scope === scope) {
          this._drafts.delete(k);
          cnt++;
        }
      }
      return cnt;
    }

    /**
     * 임시 수정을 확정 저장하고 '최근 업데이트(하늘색)' 기록으로 승격
     * @returns {Array} 커밋된 변경 목록
     */
    commitDrafts(scope = null, authorLabel = '담당자') {
      const target = this.drafts(scope);
      const stamp = nowStamp();
      target.forEach((d) => {
        this._drafts.delete(d.key);
        this._updates.set(d.key, {
          ...d,
          at: stamp,
          by: authorLabel,
        });
      });
      if (target.length) this._save();
      return target;
    }

    // ==================== 2. 이전 대비 업데이트 (Updated — 하늘/파랑) ====================
    recordUpdate({ key, scope, rowId, rowLabel, field, fieldLabel, oldVal, newVal, by = '시스템 연동' }) {
      const o = String(oldVal == null ? '' : oldVal);
      const n = String(newVal == null ? '' : newVal);
      if (o === n) return null;
      const entry = {
        key,
        scope,
        rowId,
        rowLabel: rowLabel || rowId,
        field,
        fieldLabel: fieldLabel || field,
        oldVal: o,
        newVal: n,
        at: nowStamp(),
        by,
      };
      this._updates.set(key, entry);
      this._save();
      return entry;
    }

    hasUpdate(key) {
      return this._updates.has(key);
    }

    getUpdate(key) {
      return this._updates.get(key) || null;
    }

    updates(scope = null) {
      const arr = [...this._updates.values()];
      return scope ? arr.filter((u) => u.scope === scope) : arr;
    }

    updateCount(scope = null) {
      return this.updates(scope).length;
    }

    markAllSeen(scope = null) {
      if (!scope) {
        const cnt = this._updates.size;
        this._updates.clear();
        this._seeded = true;
        this._save();
        return cnt;
      }
      let cnt = 0;
      for (const [k, u] of this._updates.entries()) {
        if (u.scope === scope) {
          this._updates.delete(k);
          cnt++;
        }
      }
      this._seeded = true;
      this._save();
      return cnt;
    }

    clearAll(keepSeeded = true) {
      this._drafts.clear();
      this._updates.clear();
      this._seeded = Boolean(keepSeeded);
      this._save();
    }

    reset() {
      this._drafts.clear();
      this._updates.clear();
      this._seeded = false;
      try { localStorage.removeItem(this.storageKey); } catch (_) {}
    }

    /**
     * 셀의 CSS 상태 클래스 반환 ('cell-draft' 우선, 없으면 'cell-updated')
     */
    cellClass(key) {
      if (this._drafts.has(key)) return 'cell-draft';
      if (this._updates.has(key)) return 'cell-updated';
      return '';
    }
  }

  global.ChangeTrackerBlock = {
    ChangeTracker,
  };
})(window);
