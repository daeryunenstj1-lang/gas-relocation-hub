/**
 * My Glass App OS — 천공 및 차단작업 신청현황 UI 컨트롤러 (tapping-ui.js)
 *
 * 설계 원칙:
 * - 단일 반투명 글래스 패널 내부 평탄화 구분선 레이아웃 (중첩 박스 0개)
 * - UI 컬러 이모티콘 0개 (window.GlassKit.ico Apple SF 단색 라인 SVG 전용)
 * - 구글 시트 모바일형 셀 선택 퀵 편집:
 *   1) 표의 어느 칸이든 1탭 선택 -> 상단 1줄 퀵 편집 바에서 직관적으로 수정 (스와이프 중 오입력 0%)
 *   2) 수정 즉시 저장되지 않고 🟡 미저장(Draft) 강조 -> [저장 (N건)] 버튼으로 확정 / [되돌리기]로 일괄 취소
 *   3) 이전 확인 시점 이후 바뀐 셀은 🔵 업데이트됨(하늘색)으로 표시 + [업데이트 N건] 비교 팝업에서 확인 완료
 */
(function (global) {
  'use strict';

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function statusCls(st) {
    if (st === '작업완료' || st === '완료' || st === '수납완료' || st === '발급완료') return 'c-done';
    if (st === '일정확정' || st === '신청중') return 'c-prog';
    if (st === '미완료' || st === '미수납' || st === '보류') return 'c-req';
    return '';
  }

  function optsHtml(list, cur) {
    return list.map((v) => `<option value="${escHtml(v)}" ${v === cur ? 'selected' : ''}>${escHtml(v || '-')}</option>`).join('');
  }

  function getFieldDefs(TB) {
    return {
      shortTitle: { label: '간단 공사명', type: 'text', ph: '좌측 고정 약칭' },
      status: { label: '진행상태', type: 'select', options: TB.STATUSES },
      permitStatus: { label: '위허신', type: 'select', options: TB.PERMIT_STATUSES },
      startHour: { label: '요청시간', type: 'select', options: TB.HOURS },
      endHour: { label: '종료시간', type: 'select', options: TB.HOURS },
      applicantType: { label: '신청구분', type: 'select', options: TB.APPLICANT_TYPES },
      workType: { label: '작업구분', type: 'select', options: TB.WORK_TYPES },
      region: { label: '지역', type: 'text', ph: '예: 북부권역' },
      title: { label: '전체 공사명(작업위치)', type: 'text', ph: '공사명 및 연결 차수' },
      pressure: { label: '압력', type: 'select', options: TB.PRESSURES },
      material: { label: '재질', type: 'select', options: TB.MATERIALS },
      oldDiameter: { label: '기존관경', type: 'select', options: TB.DIAMETERS },
      newDiameter: { label: '신설관경', type: 'select', options: TB.DIAMETERS },
      connType: { label: '연결구분', type: 'select', options: TB.CONN_TYPES },
      bypass: { label: '바이패스', type: 'select', options: TB.BYPASS_OPTS },
      contractor: { label: '시공사', type: 'text', ph: '협력업체명' },
      workCost: { label: '작업비용', type: 'text', ph: '예: 1,850,000' },
      paymentStatus: { label: '수납확인', type: 'select', options: TB.PAYMENT_STATUSES },
      paidDate: { label: '입금일', type: 'date' },
      costType: { label: '비용구분', type: 'select', options: TB.COST_TYPES },
      taxInvoice: { label: '세금계산서발급', type: 'select', options: TB.TAX_STATUSES },
      note: { label: '비고', type: 'text', ph: '야간 작업·도로점용 등' },
    };
  }

  class TappingUI {
    constructor(mountEl, opts = {}) {
      this.mount = mountEl;
      this.getLedger = opts.getLedger;
      this.getBoard = opts.getBoard;
      this.getProjects = opts.getProjects;
      this.getTracker = opts.getTracker || (() => null);
      this.getRole = opts.getRole || (() => 'ADMIN');
      this.getRoleLabel = opts.getRoleLabel || (() => '담당자');
      this.getHoliday = opts.getHoliday || (() => null);
      this.isPortrait = opts.isPortrait || (() => window.innerWidth <= 680);
      this.onMutate = opts.onMutate || (() => {});
      this.onOpenProject = opts.onOpenProject || (() => {});
      this.onExportCsv = opts.onExportCsv || (() => {});
      this.onOpenDiff = opts.onOpenDiff || (() => {});
      this.toast = opts.toast || (() => {});

      const now = new Date();
      this.subView = 'month'; // 'summary' | 'month'
      this.viewMode = 'grid'; // 'grid' (엑셀 시트 기본) | 'card' (목록)
      this.year = now.getFullYear();
      this.month = now.getMonth() + 1;
      this.filterApplicant = 'ALL';
      this.filterStatus = 'ALL';
      this.onlyActiveDays = false;
      this.showSpecCols = true;
      this.showCostCols = false;
      this.selectedCell = null; // { id, field }
      this.editingId = null;
      this.editingDefaultDate = '';

      this._bindDelegation();
    }

    ico(name) {
      return (global.GlassKit && global.GlassKit.ico) ? global.GlassKit.ico(name) : '';
    }

    _cellKey(id, field) {
      return `tp:${id}:${field}`;
    }

    _effectiveVal(req, field) {
      const tracker = this.getTracker();
      const committed = field === 'shortTitle' ? req.shortTitle : (req[field] || '');
      if (!tracker) return committed;
      return tracker.getEffectiveValue(this._cellKey(req.id, field), committed);
    }

    _displayShort(req) {
      const effShort = this._effectiveVal(req, 'shortTitle');
      if (effShort && effShort.trim()) return effShort.trim();
      const effTitle = this._effectiveVal(req, 'title');
      if (effTitle !== req.title) {
        const tmp = new global.TappingBlock.TappingRequest({ title: effTitle });
        return tmp.displayShortTitle;
      }
      return req.displayShortTitle;
    }

    _syncStatusToProject(req) {
      if (!req || !req.projectId || !req.connRound) return;
      const board = this.getBoard ? this.getBoard() : null;
      if (!board) return;
      const proj = board.get(req.projectId);
      if (!proj) return;
      const sc = proj.schedules && proj.schedules[`conn_${req.connRound}`];
      if (!sc || sc.isEmpty) return;
      const TB = global.TappingBlock;
      const nextWorkType = TB.projectWorkTypeFromStatus(req.status);
      if (sc.workType !== nextWorkType) {
        const oldWt = sc.workType;
        try {
          proj.setSchedule('연결', req.connRound, sc.startDate, sc.endDate, nextWorkType);
          const tracker = this.getTracker();
          if (tracker) {
            tracker.recordUpdate({
              key: `prj:${proj.projectId}:sched:conn_${req.connRound}:workType`,
              scope: 'prj',
              rowId: proj.projectId,
              rowLabel: proj.name,
              field: `sched:conn_${req.connRound}:workType`,
              fieldLabel: `연결 ${req.connRound}차 구분`,
              oldVal: oldWt,
              newVal: nextWorkType,
              by: `${this.getRoleLabel()} 천공연동`,
            });
          }
        } catch (_) {}
      }
    }

    _stageCellEdit(id, field, newVal) {
      const ledger = this.getLedger();
      const tracker = this.getTracker();
      const TB = global.TappingBlock;
      const req = ledger && ledger.get(id);
      if (!req || !tracker) return;
      const defs = getFieldDefs(TB);
      const def = defs[field] || { label: field };
      const oldVal = req[field] || '';
      tracker.stageEdit({
        key: this._cellKey(id, field),
        scope: 'tp',
        rowId: id,
        rowLabel: `${TB.formatMd(req.date)} ${req.displayShortTitle}`,
        field,
        fieldLabel: def.label,
        oldVal,
        newVal,
      });
      this.render();
    }

    _commitAllDrafts() {
      const ledger = this.getLedger();
      const tracker = this.getTracker();
      if (!ledger || !tracker) return;
      const drafts = tracker.drafts('tp');
      if (!drafts.length) return;
      const touchedIds = new Set();
      drafts.forEach((d) => {
        const req = ledger.update(d.rowId, { [d.field]: d.newVal });
        if (req && d.field === 'status') touchedIds.add(req.id);
      });
      touchedIds.forEach((id) => this._syncStatusToProject(ledger.get(id)));
      const committed = tracker.commitDrafts('tp', this.getRoleLabel());
      this.onMutate();
      this.render();
      this.toast(`천공 시트 ${committed.length}건 저장 완료 (업데이트 표시 갱신)`);
    }

    _discardAllDrafts() {
      const tracker = this.getTracker();
      if (!tracker) return;
      const cnt = tracker.discardDrafts('tp');
      if (!cnt) return;
      this.render();
      this.toast(`미저장 수정 ${cnt}건을 원래대로 되돌렸습니다.`);
    }

    _bindDelegation() {
      this.mount.addEventListener('click', (e) => {
        if (e.target && e.target.dataset && e.target.dataset.tpBackdrop === '1') {
          this.editingId = null;
          this.render();
          return;
        }

        const cellEl = e.target.closest('[data-tp-cell]');
        if (cellEl) {
          const [id, field] = cellEl.dataset.tpCell.split('|');
          if (id && field) {
            this.selectedCell = { id, field };
            this.render();
            const qInput = this.mount.querySelector('#tpQuickInput');
            if (qInput && qInput.tagName === 'INPUT') {
              qInput.focus();
              if (qInput.type === 'text') qInput.select();
            }
          }
          return;
        }

        const btn = e.target.closest('[data-tp-act]');
        if (!btn) return;
        const act = btn.dataset.tpAct;
        const TB = global.TappingBlock;
        const ledger = this.getLedger();
        const tracker = this.getTracker();

        if (act === 'subview') {
          this.subView = btn.dataset.val;
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (act === 'viewmode') {
          this.viewMode = btn.dataset.val === 'card' ? 'card' : 'grid';
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (act === 'prev-month') {
          this.month--;
          if (this.month < 1) { this.month = 12; this.year--; }
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (act === 'next-month') {
          this.month++;
          if (this.month > 12) { this.month = 1; this.year++; }
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (act === 'today-month') {
          const d = new Date();
          this.year = d.getFullYear();
          this.month = d.getMonth() + 1;
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (act === 'jump-month') {
          const ym = btn.dataset.ym || '';
          const m = ym.match(/^(\d{4})-(\d{2})$/);
          if (m) {
            this.year = Number(m[1]);
            this.month = Number(m[2]);
            this.subView = 'month';
            this.selectedCell = null;
            this.render({ resetScroll: true });
          }
        } else if (act === 'toggle-active-days') {
          this.onlyActiveDays = !this.onlyActiveDays;
          this.render();
        } else if (act === 'toggle-spec') {
          this.showSpecCols = !this.showSpecCols;
          this.render();
        } else if (act === 'toggle-cost') {
          this.showCostCols = !this.showCostCols;
          this.render();
        } else if (act === 'sync-projects') {
          const projects = this.getProjects ? this.getProjects() : [];
          const prevIds = new Set(ledger.all().map((x) => x.id));
          const res = ledger.syncFromProjects(projects, '안전지원팀');
          if (tracker && res.created > 0) {
            ledger.all().forEach((it) => {
              if (!prevIds.has(it.id)) {
                tracker.recordUpdate({
                  key: this._cellKey(it.id, 'status'),
                  scope: 'tp',
                  rowId: it.id,
                  rowLabel: `${TB.formatMd(it.date)} ${it.displayShortTitle}`,
                  field: 'status',
                  fieldLabel: '신규 전개',
                  oldVal: '(신규)',
                  newVal: it.status,
                  by: '공정표 자동전개',
                });
              }
            });
          }
          this.onMutate();
          this.render();
          this.toast(`공정표 연결 자동전개 완료 (신규 ${res.created}건 · 갱신 ${res.updated}건)`);
        } else if (act === 'export-csv') {
          this.onExportCsv(this.year, this.month);
        } else if (act === 'quick-apply') {
          const qInput = this.mount.querySelector('#tpQuickInput');
          if (this.selectedCell && qInput) {
            this._stageCellEdit(this.selectedCell.id, this.selectedCell.field, qInput.value.trim());
          }
        } else if (act === 'quick-close') {
          this.selectedCell = null;
          this.render();
        } else if (act === 'commit-drafts') {
          this._commitAllDrafts();
        } else if (act === 'discard-drafts') {
          this._discardAllDrafts();
        } else if (act === 'open-diff') {
          this.onOpenDiff('tp');
        } else if (act === 'mark-seen') {
          if (tracker) {
            const cnt = tracker.markAllSeen('tp');
            this.render();
            this.toast(`천공 업데이트 표시 ${cnt}건을 확인 완료했습니다.`);
          }
        } else if (act === 'open-new') {
          this.editingId = 'NEW';
          this.editingDefaultDate = btn.dataset.date || `${this.year}-${pad2(this.month)}-${pad2(Math.min(28, new Date().getDate()))}`;
          this.render();
        } else if (act === 'open-edit') {
          this.editingId = btn.dataset.id;
          this.render();
        } else if (act === 'close-modal') {
          this.editingId = null;
          this.render();
        } else if (act === 'save-modal') {
          this._saveModalForm();
        } else if (act === 'delete-item') {
          const id = btn.dataset.id;
          if (!id || !confirm('이 천공·차단 신청 건을 삭제할까요?')) return;
          ledger.remove(id);
          if (this.selectedCell && this.selectedCell.id === id) this.selectedCell = null;
          this.editingId = null;
          this.onMutate();
          this.render();
          this.toast('천공 신청 건을 삭제했습니다.');
        } else if (act === 'open-linked-project') {
          const pid = btn.dataset.pid;
          this.editingId = null;
          this.render();
          if (pid) this.onOpenProject(pid);
        }
      });

      this.mount.addEventListener('change', (e) => {
        const el = e.target.closest('[data-tp-chg]');
        if (!el) return;
        const kind = el.dataset.tpChg;

        if (kind === 'filter-applicant') {
          this.filterApplicant = el.value;
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (kind === 'filter-status') {
          this.filterStatus = el.value;
          this.selectedCell = null;
          this.render({ resetScroll: true });
        } else if (kind === 'quick-select') {
          if (this.selectedCell) {
            this._stageCellEdit(this.selectedCell.id, this.selectedCell.field, el.value);
          }
        } else if (kind === 'card-status') {
          this._stageCellEdit(el.dataset.id, 'status', el.value);
        } else if (kind === 'card-permit') {
          this._stageCellEdit(el.dataset.id, 'permitStatus', el.value);
        }
      });

      this.mount.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && e.target && e.target.id === 'tpQuickInput') {
          e.preventDefault();
          if (this.selectedCell) {
            this._stageCellEdit(this.selectedCell.id, this.selectedCell.field, e.target.value.trim());
          }
        } else if (e.key === 'Escape' && this.selectedCell) {
          this.selectedCell = null;
          this.render();
        }
      });
    }

    _saveModalForm() {
      const form = this.mount.querySelector('#tpEditForm');
      if (!form) return;
      const val = (name) => {
        const el = form.querySelector(`[name="${name}"]`);
        return el ? el.value.trim() : '';
      };
      const date = val('date');
      const title = val('title');
      if (!date || !title) {
        this.toast('일자와 공사명(작업위치)을 입력해 주세요.');
        return;
      }

      const patch = {
        date,
        startHour: val('startHour'),
        endHour: val('endHour'),
        applicantType: val('applicantType'),
        applicantName: val('applicantName'),
        workType: val('workType'),
        region: val('region'),
        title,
        shortTitle: val('shortTitle'),
        status: val('status'),
        permitStatus: val('permitStatus'),
        pressure: val('pressure'),
        material: val('material'),
        oldDiameter: val('oldDiameter'),
        newDiameter: val('newDiameter'),
        connType: val('connType'),
        bypass: val('bypass'),
        contractor: val('contractor'),
        workCost: val('workCost'),
        paymentStatus: val('paymentStatus'),
        paidDate: val('paidDate'),
        costType: val('costType'),
        taxInvoice: val('taxInvoice'),
        note: val('note'),
      };

      const ledger = this.getLedger();
      const tracker = this.getTracker();
      const TB = global.TappingBlock;
      const defs = getFieldDefs(TB);
      let saved = null;

      if (this.editingId === 'NEW') {
        saved = ledger.add(patch);
        if (tracker) {
          tracker.recordUpdate({
            key: this._cellKey(saved.id, 'status'),
            scope: 'tp',
            rowId: saved.id,
            rowLabel: `${TB.formatMd(saved.date)} ${saved.displayShortTitle}`,
            field: 'status',
            fieldLabel: '신규 등록',
            oldVal: '(신규)',
            newVal: saved.status,
            by: this.getRoleLabel(),
          });
        }
        this.toast('천공·차단 작업 신청이 저장되었습니다.');
      } else {
        const before = ledger.get(this.editingId);
        const snap = before ? before.toJSON() : {};
        saved = ledger.update(this.editingId, patch);
        if (saved && tracker) {
          Object.keys(patch).forEach((k) => {
            if (String(snap[k] || '') !== String(patch[k] || '')) {
              tracker.recordUpdate({
                key: this._cellKey(saved.id, k),
                scope: 'tp',
                rowId: saved.id,
                rowLabel: `${TB.formatMd(saved.date)} ${saved.displayShortTitle}`,
                field: k,
                fieldLabel: (defs[k] && defs[k].label) || k,
                oldVal: snap[k] || '',
                newVal: patch[k] || '',
                by: this.getRoleLabel(),
              });
            }
          });
        }
        this._syncStatusToProject(saved);
        this.toast('천공·차단 작업 내용이 저장되었습니다.');
      }

      if (saved && saved.date) {
        this.year = Number(saved.date.slice(0, 4));
        this.month = Number(saved.date.slice(5, 7));
      }
      this.editingId = null;
      this.onMutate();
      this.render();
    }

    _filteredMonthRows(ledger) {
      const rows = ledger.monthGridRows(this.year, this.month, this.getHoliday);
      return rows.filter((r) => {
        if (!r.item) {
          return !this.onlyActiveDays && this.filterApplicant === 'ALL' && this.filterStatus === 'ALL';
        }
        const effApplicant = this._effectiveVal(r.item, 'applicantType');
        const effStatus = this._effectiveVal(r.item, 'status');
        if (this.filterApplicant !== 'ALL' && effApplicant !== this.filterApplicant) return false;
        if (this.filterStatus !== 'ALL' && effStatus !== this.filterStatus) return false;
        return true;
      });
    }

    _renderChangeBar() {
      const tracker = this.getTracker();
      if (!tracker) return '';
      const dCnt = tracker.draftCount('tp');
      const uCnt = tracker.updateCount('tp');
      return `
        <div class="change-bar">
          <div class="change-legend">
            <span><i class="chg-dot draft"></i>내 수정(미저장)</span>
            <span><i class="chg-dot updated"></i>업데이트됨</span>
          </div>
          <div style="flex:1;"></div>
          ${uCnt > 0 ? `
            <button type="button" class="btn-glass is-updated" style="padding:4px 9px;font-size:11px;" data-tp-act="open-diff">${this.ico('bolt')} 업데이트 ${uCnt}건</button>
            <button type="button" class="btn-glass" style="padding:4px 8px;font-size:11px;" data-tp-act="mark-seen">확인완료</button>
          ` : ''}
          ${dCnt > 0 ? `
            <button type="button" class="btn-glass" style="padding:4px 8px;font-size:11px;" data-tp-act="discard-drafts">${this.ico('rotateCcw')} 되돌리기</button>
            <button type="button" class="btn-glass is-draft-save" style="padding:4px 11px;font-size:11.5px;" data-tp-act="commit-drafts">${this.ico('check')} 저장 (${dCnt}건)</button>
          ` : `<span style="font-size:11px;color:var(--muted);">칸을 1탭해 수정 후 [저장]</span>`}
        </div>
      `;
    }

    _renderQuickEditBar(ledger) {
      if (!this.selectedCell) return '';
      const req = ledger.get(this.selectedCell.id);
      if (!req) return '';
      const TB = global.TappingBlock;
      const tracker = this.getTracker();
      const field = this.selectedCell.field;
      const defs = getFieldDefs(TB);
      const def = defs[field];
      if (!def) return '';

      const key = this._cellKey(req.id, field);
      const curVal = this._effectiveVal(req, field);
      const draft = tracker ? tracker.getDraft(key) : null;
      const upd = tracker ? tracker.getUpdate(key) : null;

      let hint = '';
      if (draft) hint = `<span class="qbar-diff draft">미저장: ${escHtml(draft.oldVal || '(빈칸)')} → ${escHtml(draft.newVal || '(빈칸)')}</span>`;
      else if (upd) hint = `<span class="qbar-diff updated">이전 대비: ${escHtml(upd.oldVal || '(빈칸)')} → ${escHtml(upd.newVal || '(빈칸)')}</span>`;

      let ctrlHtml = '';
      if (def.type === 'select') {
        ctrlHtml = `<select id="tpQuickInput" class="inp" style="min-width:110px;padding:5px 8px;" data-tp-chg="quick-select">${optsHtml(def.options, curVal)}</select>`;
      } else if (def.type === 'date') {
        ctrlHtml = `
          <input id="tpQuickInput" class="inp" type="date" value="${escHtml(curVal)}" style="min-width:130px;padding:4px 8px;" />
          <button type="button" class="btn-glass is-active" style="padding:5px 9px;font-size:11.5px;" data-tp-act="quick-apply">적용</button>
        `;
      } else {
        ctrlHtml = `
          <input id="tpQuickInput" class="inp" type="text" value="${escHtml(curVal)}" placeholder="${escHtml(def.ph || '')}" style="flex:1;min-width:120px;padding:5px 8px;" />
          <button type="button" class="btn-glass is-active" style="padding:5px 9px;font-size:11.5px;" data-tp-act="quick-apply">적용</button>
        `;
      }

      return `
        <div class="quick-edit-bar">
          <div class="qbar-meta">
            <span style="color:var(--accent);font-weight:700;">${TB.formatMd(req.date)}(${req.dow})</span>
            <b style="color:var(--text);">${escHtml(this._displayShort(req))}</b>
            <span class="tag" style="padding:1px 6px;font-size:10.5px;">${escHtml(def.label)}</span>
            ${hint}
          </div>
          <div class="qbar-ctrl">
            ${ctrlHtml}
            <button type="button" class="btn-glass" style="padding:5px 8px;font-size:11px;" data-tp-act="open-edit" data-id="${escHtml(req.id)}" title="25개 항목 전체 편집">전체편집</button>
            <button type="button" class="btn-glass" style="padding:5px 7px;" data-tp-act="quick-close" aria-label="닫기">${this.ico('x')}</button>
          </div>
        </div>
      `;
    }

    _renderSummaryView(ledger) {
      const TB = global.TappingBlock;
      const sum = ledger.summary();
      const baseMonths = [];
      for (let offset = -1; offset <= 2; offset++) {
        const d = new Date(this.year, this.month - 1 + offset, 1);
        baseMonths.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
      }
      const monthly = ledger.monthlySummary(baseMonths);
      const todayYmd = `${new Date().getFullYear()}-${pad2(new Date().getMonth() + 1)}-${pad2(new Date().getDate())}`;
      const upcoming = ledger.upcoming14Days(todayYmd);

      return `
        ${this._renderChangeBar()}
        <div class="scroll-body">
          <div class="kpi-grid-4">
            <div class="kpi-box"><small>전체 신청</small><b>${sum.total}건</b></div>
            <div class="kpi-box"><small>신청중</small><b style="color:var(--warn);">${sum.requested}건</b></div>
            <div class="kpi-box"><small>일정확정</small><b style="color:var(--info);">${sum.confirmed}건</b></div>
            <div class="kpi-box"><small>작업완료 · 위허신미완</small><b><span style="color:var(--accent);">${sum.completed}</span> / <span style="color:#fca5a5;">${sum.permitPending}</span></b></div>
          </div>

          <div class="tools-sec-title">${this.ico('board')} 1. 월별 · 입력주체별 신청현황 요약</div>
          <div style="overflow-x:auto;">
            <table class="sheet" style="width:100%;min-width:560px;">
              <thead>
                <tr>
                  <th style="text-align:left;padding-left:10px;">연·월</th>
                  <th>전체</th>
                  <th>안전지원팀</th>
                  <th>공사관리팀</th>
                  <th>외부업체</th>
                  <th>신청중</th>
                  <th>일정확정</th>
                  <th>작업완료</th>
                  <th>이동</th>
                </tr>
              </thead>
              <tbody>
                ${monthly.map((m) => `
                  <tr>
                    <td style="text-align:left;padding-left:10px;font-weight:700;">${escHtml(m.label)}</td>
                    <td><b>${m.total}</b></td>
                    <td>${m.safety}</td>
                    <td>${m.construction}</td>
                    <td>${m.external}</td>
                    <td class="${m.requested ? 'c-req' : ''}">${m.requested}</td>
                    <td class="${m.confirmed ? 'c-prog' : ''}">${m.confirmed}</td>
                    <td class="${m.completed ? 'c-done' : ''}">${m.completed}</td>
                    <td><button class="btn-glass" style="padding:3px 8px;font-size:11px;" data-tp-act="jump-month" data-ym="${escHtml(m.ym)}">열기 ${this.ico('chevronRight')}</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div class="tools-sec-title">${this.ico('clock')} 2. 향후 14일 이내 천공·차단 예정 작업 (${upcoming.length}건)</div>
          ${upcoming.length ? upcoming.map((it) => {
            const st = this._effectiveVal(it, 'status');
            const pm = this._effectiveVal(it, 'permitStatus');
            return `
            <div class="list-row">
              <div class="card-top">
                <div class="card-title" data-tp-act="open-edit" data-id="${escHtml(it.id)}" style="cursor:pointer;">
                  <span style="color:var(--accent);margin-right:6px;">${TB.formatMd(it.date)}(${it.dow})</span>${escHtml(it.title)}
                </div>
                <select class="pill-sel ${statusCls(st)}" data-tp-chg="card-status" data-id="${escHtml(it.id)}">
                  ${optsHtml(TB.STATUSES, st)}
                </select>
              </div>
              <div class="card-meta">
                <span>${escHtml(it.timeRange)}${it.isNightWork ? ' (야간)' : ''} · ${escHtml(it.applicantType)} · ${escHtml(it.workType)}${it.region ? ' · ' + escHtml(it.region) : ''}</span>
                <div style="display:flex;align-items:center;gap:6px;">
                  <span style="font-size:11px;color:var(--muted);">위허신</span>
                  <select class="tag-sel ${statusCls(pm)}" data-tp-chg="card-permit" data-id="${escHtml(it.id)}">
                    ${optsHtml(TB.PERMIT_STATUSES, pm)}
                  </select>
                  <button class="btn-glass" style="padding:3px 8px;font-size:11px;" data-tp-act="open-edit" data-id="${escHtml(it.id)}">상세</button>
                </div>
              </div>
            </div>`;
          }).join('') : `<div class="list-row" style="color:var(--muted);font-size:12px;">향후 14일 이내 예정된 천공·차단 작업이 없습니다. 상단 [공정표 자동전개] 또는 [+ 신청 등록]을 눌러 추가해 보세요.</div>`}
          ${global.renderAppFooterHtml ? `<footer class="app-footer">${global.renderAppFooterHtml()}</footer>` : ''}
        </div>
      `;
    }

    _renderMonthView(ledger) {
      const TB = global.TappingBlock;
      const tracker = this.getTracker();
      const rows = this._filteredMonthRows(ledger);
      const portrait = this.isPortrait();
      const monthCount = ledger.all().filter((x) => x.yearMonth === `${this.year}-${pad2(this.month)}`).length;

      const subBar = `
        <div class="filter-bar" style="border-top:none;padding-top:5px;padding-bottom:5px;">
          <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">
            <button class="btn-glass" style="padding:4px 7px;" data-tp-act="prev-month" title="이전 달">${this.ico('chevronLeft')}</button>
            <b style="font-size:12.5px;min-width:78px;text-align:center;">${this.year}년 ${this.month}월</b>
            <button class="btn-glass" style="padding:4px 7px;" data-tp-act="next-month" title="다음 달">${this.ico('chevronRight')}</button>
            <button class="btn-glass" style="padding:4px 7px;font-size:11px;" data-tp-act="today-month">오늘</button>
          </div>
          <div class="seg" style="flex-shrink:0;" title="보기 전환">
            <button class="${this.viewMode === 'grid' ? 'active' : ''}" data-tp-act="viewmode" data-val="grid">표</button>
            <button class="${this.viewMode === 'card' ? 'active' : ''}" data-tp-act="viewmode" data-val="card">목록</button>
          </div>
          <select class="inp" style="padding:4px 7px;font-size:11.5px;" data-tp-chg="filter-applicant">
            <option value="ALL" ${this.filterApplicant === 'ALL' ? 'selected' : ''}>전체 주체</option>
            ${TB.APPLICANT_TYPES.map((t) => `<option value="${t}" ${this.filterApplicant === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
          <select class="inp" style="padding:4px 7px;font-size:11.5px;" data-tp-chg="filter-status">
            <option value="ALL" ${this.filterStatus === 'ALL' ? 'selected' : ''}>전체 상태</option>
            ${TB.STATUSES.map((s) => `<option value="${s}" ${this.filterStatus === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
          <button class="chip ${this.onlyActiveDays ? 'on' : ''}" data-tp-act="toggle-active-days">작업일만 (${monthCount})</button>
          ${this.viewMode === 'grid' ? `
            <button class="chip ${this.showSpecCols ? 'on' : ''}" data-tp-act="toggle-spec">배관제원</button>
            <button class="chip ${this.showCostCols ? 'on' : ''}" data-tp-act="toggle-cost">비용·정산</button>
          ` : ''}
        </div>
      `;

      if (this.viewMode === 'card') {
        const cards = rows.map((r) => {
          const it = r.item;
          const isRed = r.dowIdx === 0 || Boolean(r.holiday);
          const isSat = r.dowIdx === 6 && !r.holiday;
          const dayColor = isRed ? '#f87171' : isSat ? '#60a5fa' : 'var(--muted)';

          if (!it) {
            return `
              <div class="list-row" style="padding:7px 2px;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;">
                <div style="font-size:12px;color:${dayColor};display:flex;align-items:center;gap:6px;">
                  <b>${escHtml(r.dayLabel)}</b><span>(${r.dow})</span>
                  ${r.holiday ? `<span class="pill c-err" style="font-size:10px;padding:1px 6px;">${escHtml(r.holiday)}</span>` : ''}
                </div>
                <button class="btn-glass" style="padding:2px 8px;font-size:11px;color:var(--muted);" data-tp-act="open-new" data-date="${escHtml(r.date)}">${this.ico('plus')} 신청</button>
              </div>`;
          }

          const st = this._effectiveVal(it, 'status');
          const pm = this._effectiveVal(it, 'permitStatus');
          const specParts = [it.pressure, it.material, it.oldDiameter && it.newDiameter ? `${it.oldDiameter}→${it.newDiameter}` : (it.oldDiameter || it.newDiameter), it.connType, it.bypass ? `패스:${it.bypass}` : ''].filter(Boolean);
          return `
            <div class="list-row">
              <div class="card-top">
                <div class="card-title" data-tp-act="open-edit" data-id="${escHtml(it.id)}" style="cursor:pointer;">
                  <span style="color:${isRed ? '#f87171' : 'var(--accent)'};font-size:12px;margin-right:6px;">${TB.formatMd(it.date)}(${it.dow})</span>${escHtml(it.title)}
                </div>
                <select class="pill-sel ${statusCls(st)}" data-tp-chg="card-status" data-id="${escHtml(it.id)}">
                  ${optsHtml(TB.STATUSES, st)}
                </select>
              </div>
              <div class="card-meta">
                <span>${escHtml(it.timeRange)}${it.isNightWork ? ' 야간' : ''} · ${escHtml(it.applicantType)} · ${escHtml(it.workType)}${it.region ? ' · ' + escHtml(it.region) : ''}</span>
                ${it.contractor ? `<span>${escHtml(it.contractor)}</span>` : ''}
              </div>
              ${specParts.length ? `<div style="font-size:11.5px;color:var(--info);">${escHtml(specParts.join(' · '))}</div>` : ''}
              <div class="card-foot">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span style="font-size:11px;color:var(--muted);">위허신</span>
                  <select class="tag-sel ${statusCls(pm)}" data-tp-chg="card-permit" data-id="${escHtml(it.id)}">
                    ${optsHtml(TB.PERMIT_STATUSES, pm)}
                  </select>
                  ${it.costType ? `<span class="tag">${escHtml(it.costType)}${it.workCost ? ' ' + escHtml(it.workCost) : ''}</span>` : ''}
                  ${it.paymentStatus ? `<span class="pill ${statusCls(it.paymentStatus)}" style="font-size:10.5px;">${escHtml(it.paymentStatus)}</span>` : ''}
                </div>
                <button class="btn-glass is-active" style="padding:4px 9px;font-size:11px;" data-tp-act="open-edit" data-id="${escHtml(it.id)}">편집</button>
              </div>
            </div>`;
        }).join('');

        return `${subBar}${this._renderChangeBar()}<div class="scroll-body">${cards || `<div style="text-align:center;padding:40px;color:var(--muted);">표시할 천공·차단 작업이 없습니다.</div>`}${global.renderAppFooterHtml ? `<footer class="app-footer">${global.renderAppFooterHtml()}</footer>` : ''}</div>`;
      }

      // 고밀도 스프레드시트 원장 (좌측 2열 동시 틀고정: 일자 + 간단 공사명 / 셀 1탭 퀵 편집)
      const col1W = portrait ? 56 : 76;
      const col2W = portrait ? 108 : 146;
      const colgroup = `
        <colgroup>
          <col style="width:${col1W}px;">
          <col style="width:${col2W}px;">
          <col style="width:68px;">
          <col style="width:62px;">
          <col style="width:52px;">
          <col style="width:52px;">
          <col style="width:72px;">
          <col style="width:56px;">
          <col style="width:64px;">
          <col style="width:210px;">
          ${this.showSpecCols ? `
            <col style="width:48px;"><col style="width:48px;"><col style="width:56px;"><col style="width:56px;"><col style="width:64px;"><col style="width:54px;"><col style="width:82px;">
          ` : ''}
          ${this.showCostCols ? `
            <col style="width:80px;"><col style="width:68px;"><col style="width:76px;"><col style="width:54px;"><col style="width:68px;">
          ` : ''}
          <col style="width:120px;">
        </colgroup>
      `;

      const head = `
        <tr>
          <th class="sticky-1">일자</th>
          <th class="sticky-2">간단 공사명</th>
          <th>진행상태</th>
          <th>위허신</th>
          <th>요청</th>
          <th>종료</th>
          <th>신청구분</th>
          <th>작업</th>
          <th>지역</th>
          <th style="text-align:left;padding-left:8px;">전체 공사명(작업위치)</th>
          ${this.showSpecCols ? `
            <th>압력</th>
            <th>재질</th>
            <th>기존관경</th>
            <th>신설관경</th>
            <th>연결구분</th>
            <th>바이패스</th>
            <th>시공사</th>
          ` : ''}
          ${this.showCostCols ? `
            <th>작업비용</th>
            <th>수납확인</th>
            <th>입금일</th>
            <th>비용구분</th>
            <th>세금계산서</th>
          ` : ''}
          <th>비고</th>
        </tr>
      `;

      const tdCell = (it, field, opts = {}) => {
        const key = this._cellKey(it.id, field);
        const val = opts.displayText !== undefined ? opts.displayText : this._effectiveVal(it, field);
        const isSel = this.selectedCell && this.selectedCell.id === it.id && this.selectedCell.field === field;
        const chgCls = tracker ? tracker.cellClass(key) : '';
        const stCls = opts.colorize ? statusCls(val) : '';
        const extraCls = opts.extraCls || '';
        const styleAttr = opts.style ? ` style="${opts.style}"` : '';
        const titleTxt = opts.title || `${val || '(빈칸)'} · 1탭하여 수정`;
        return `<td class="edit ${extraCls} ${stCls} ${chgCls} ${isSel ? 'cell-selected' : ''}" data-tp-cell="${escHtml(it.id)}|${escHtml(field)}"${styleAttr} title="${escHtml(titleTxt)}">${opts.prefixHtml || ''}${escHtml(val)}</td>`;
      };

      const body = rows.map((r) => {
        const it = r.item;
        const isRed = r.dowIdx === 0 || Boolean(r.holiday);
        const isSat = r.dowIdx === 6 && !r.holiday;
        const dayColor = isRed ? '#f87171' : isSat ? '#60a5fa' : 'var(--text)';
        const dayText = r.isFirstOfDay ? `${TB.formatMd(r.date)}(${r.dow})` : '';
        const colCount = 11 + (this.showSpecCols ? 7 : 0) + (this.showCostCols ? 5 : 0);

        if (!it) {
          return `
            <tr style="${r.holiday ? 'background:rgba(248,113,113,0.07);' : ''}">
              <td class="sticky-1" style="color:${dayColor};font-weight:700;">${escHtml(dayText)}</td>
              <td class="sticky-2" style="text-align:left;padding-left:6px;color:${r.holiday ? '#fca5a5' : 'var(--muted)'};font-size:11px;cursor:pointer;" data-tp-act="open-new" data-date="${escHtml(r.date)}" title="클릭하여 이 날짜에 신청 등록">
                ${r.holiday ? `[휴일] ${escHtml(r.holiday)}` : ''}
              </td>
              <td colspan="${colCount - 3}" style="cursor:pointer;" data-tp-act="open-new" data-date="${escHtml(r.date)}"></td>
              <td>
                <button class="btn-glass" style="padding:1px 6px;font-size:10px;color:var(--muted);" data-tp-act="open-new" data-date="${escHtml(r.date)}">${this.ico('plus')} 신청</button>
              </td>
            </tr>`;
        }

        const effStart = this._effectiveVal(it, 'startHour');
        const sh = parseInt(effStart, 10);
        const isNight = !Number.isNaN(sh) && (sh >= 20 || sh <= 5);

        return `
          <tr>
            <td class="sticky-1" style="color:${dayColor};font-weight:700;cursor:pointer;" data-tp-act="open-edit" data-id="${escHtml(it.id)}" title="클릭하여 25개 전체 항목 편집">${escHtml(dayText)}</td>
            ${tdCell(it, 'shortTitle', {
              extraCls: 'sticky-2',
              displayText: this._displayShort(it),
              style: 'text-align:left;padding-left:6px;font-weight:700;color:var(--text);',
              prefixHtml: isNight ? `<span style="color:#fbbf24;font-weight:800;margin-right:3px;">야</span>` : '',
              title: `${it.title} · 1탭: 간단 공사명 수정`,
            })}
            ${tdCell(it, 'status', { colorize: true })}
            ${tdCell(it, 'permitStatus', { colorize: true })}
            ${tdCell(it, 'startHour')}
            ${tdCell(it, 'endHour')}
            ${tdCell(it, 'applicantType')}
            ${tdCell(it, 'workType')}
            ${tdCell(it, 'region')}
            ${tdCell(it, 'title', { style: 'text-align:left;padding-left:7px;color:var(--muted);' })}
            ${this.showSpecCols ? `
              ${tdCell(it, 'pressure')}
              ${tdCell(it, 'material')}
              ${tdCell(it, 'oldDiameter')}
              ${tdCell(it, 'newDiameter')}
              ${tdCell(it, 'connType')}
              ${tdCell(it, 'bypass')}
              ${tdCell(it, 'contractor')}
            ` : ''}
            ${this.showCostCols ? `
              ${tdCell(it, 'workCost')}
              ${tdCell(it, 'paymentStatus', { colorize: true })}
              ${tdCell(it, 'paidDate')}
              ${tdCell(it, 'costType')}
              ${tdCell(it, 'taxInvoice', { colorize: true })}
            ` : ''}
            ${tdCell(it, 'note', { style: 'text-align:left;padding-left:6px;color:var(--muted);' })}
          </tr>`;
      }).join('');

      return `
        ${subBar}
        ${this._renderChangeBar()}
        ${this._renderQuickEditBar(ledger)}
        <div class="grid-wrap">
          <table class="sheet tp-sheet">
            ${colgroup}
            <thead>${head}</thead>
            <tbody>${body || `<tr><td colspan="22" style="padding:36px;color:var(--muted);">표시할 천공·차단 작업이 없습니다.</td></tr>`}</tbody>
          </table>
          ${global.renderAppFooterHtml ? `<footer class="app-footer">${global.renderAppFooterHtml()}</footer>` : ''}
        </div>
      `;
    }

    _renderModal(ledger) {
      if (!this.editingId) return '';
      const TB = global.TappingBlock;
      const isNew = this.editingId === 'NEW';
      const it = isNew
        ? new TB.TappingRequest({ date: this.editingDefaultDate, applicantType: '안전지원팀', workType: '스토핑', status: '신청중', permitStatus: '미완료', costType: '수탁' })
        : ledger.get(this.editingId);
      if (!it) return '';

      const field = (label, inputHtml) => `
        <label style="display:flex;flex-direction:column;gap:4px;font-size:11.5px;color:var(--muted);">
          <span>${label}</span>${inputHtml}
        </label>`;
      const sel = (name, list, cur) => `<select class="inp" name="${name}" style="width:100%;">${optsHtml(list, cur)}</select>`;
      const txt = (name, val, ph = '') => `<input class="inp" name="${name}" value="${escHtml(val)}" placeholder="${escHtml(ph)}" style="width:100%;" />`;

      return `
        <div class="profile-modal-bg" data-tp-backdrop="1">
          <div class="profile-modal" style="max-width:560px;max-height:88vh;display:flex;flex-direction:column;">
            <div class="profile-hd">
              <div>
                <div style="font-size:15px;font-weight:800;color:var(--text);">${isNew ? '천공 · 차단작업 신규 신청' : '천공 · 차단작업 상세 편집'}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">${it.syncKey ? `공정표 연동 키: ${escHtml(it.syncKey)}` : '개별 등록 (안전지원팀 · 공사관리팀 · 외부업체)'}</div>
              </div>
              <button type="button" class="btn-glass" style="min-width:38px;min-height:38px;justify-content:center;padding:6px;flex-shrink:0;" data-tp-act="close-modal" aria-label="닫기">${this.ico('x')}</button>
            </div>

            <form id="tpEditForm" style="overflow-y:auto;padding:12px 18px;display:flex;flex-direction:column;gap:14px;" onsubmit="return false;">
              <div style="font-size:12px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:5px;">${this.ico('clock')} 1. 일정 및 신청 정보</div>
              <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
                ${field('작업 일자 *', `<input class="inp" type="date" name="date" value="${escHtml(it.date)}" style="width:100%;" />`)}
                ${field('요청시간', sel('startHour', TB.HOURS, it.startHour))}
                ${field('종료시간', sel('endHour', TB.HOURS, it.endHour))}
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
                ${field('신청구분', sel('applicantType', TB.APPLICANT_TYPES, it.applicantType))}
                ${field('신청자', txt('applicantName', it.applicantName, '담당자명'))}
                ${field('작업구분', sel('workType', TB.WORK_TYPES, it.workType))}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1.3fr;gap:8px;">
                ${field('지역', txt('region', it.region, '예: 북부권역'))}
                ${field('간단 공사명 (좌측 고정표기)', txt('shortTitle', it.shortTitle, it.displayShortTitle || '비우면 자동 축약'))}
              </div>
              ${field('전체 공사명 (작업위치) *', txt('title', it.title, '공사명 및 연결 차수'))}
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;">
                ${field('진행상태 (공정표 자동연동)', sel('status', TB.STATUSES, it.status))}
                ${field('위허신 (위험작업허가)', sel('permitStatus', TB.PERMIT_STATUSES, it.permitStatus))}
              </div>

              <div style="font-size:12px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:5px;border-top:1px solid var(--glass-divider);padding-top:12px;">${this.ico('link')} 2. 배관 기술 제원</div>
              <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;">
                ${field('압력', sel('pressure', TB.PRESSURES, it.pressure))}
                ${field('재질', sel('material', TB.MATERIALS, it.material))}
                ${field('기존관경', sel('oldDiameter', TB.DIAMETERS, it.oldDiameter))}
                ${field('신설관경', sel('newDiameter', TB.DIAMETERS, it.newDiameter))}
              </div>
              <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
                ${field('연결구분', sel('connType', TB.CONN_TYPES, it.connType))}
                ${field('바이패스', sel('bypass', TB.BYPASS_OPTS, it.bypass))}
                ${field('시공사', txt('contractor', it.contractor, '협력업체명'))}
              </div>

              <div style="font-size:12px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:5px;border-top:1px solid var(--glass-divider);padding-top:12px;">${this.ico('file')} 3. 비용 · 정산 및 비고 (사내 관리용)</div>
              <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;">
                ${field('비용구분', sel('costType', TB.COST_TYPES, it.costType))}
                ${field('작업비용', txt('workCost', it.workCost, '예: 1,850,000'))}
                ${field('수납확인', sel('paymentStatus', TB.PAYMENT_STATUSES, it.paymentStatus))}
              </div>
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;">
                ${field('입금일', `<input class="inp" type="date" name="paidDate" value="${escHtml(it.paidDate)}" style="width:100%;" />`)}
                ${field('세금계산서발급', sel('taxInvoice', TB.TAX_STATUSES, it.taxInvoice))}
              </div>
              ${field('비고', txt('note', it.note, '야간 작업 유의사항, 도로점용 등'))}
            </form>

            <div class="profile-ft" style="flex-wrap:wrap;">
              <div style="display:flex;gap:6px;">
                ${!isNew ? `<button type="button" class="btn-glass is-danger" data-tp-act="delete-item" data-id="${escHtml(it.id)}">${this.ico('trash')} 삭제</button>` : ''}
                ${it.projectId ? `<button type="button" class="btn-glass" data-tp-act="open-linked-project" data-pid="${escHtml(it.projectId)}">${this.ico('board')} 연동 공사 열기</button>` : ''}
              </div>
              <div style="display:flex;gap:6px;">
                <button type="button" class="btn-glass" data-tp-act="close-modal">취소</button>
                <button type="button" class="btn-glass is-active" data-tp-act="save-modal">${this.ico('check')} 저장</button>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    render(opts = {}) {
      const ledger = this.getLedger();
      if (!ledger) return;

      const prevWrap = this.mount.querySelector('.grid-wrap, .scroll-body');
      const prevTop = (!opts.resetScroll && prevWrap) ? prevWrap.scrollTop : 0;
      const prevLeft = (!opts.resetScroll && prevWrap) ? prevWrap.scrollLeft : 0;

      const topBar = `
        <div class="filter-bar">
          <div class="seg" style="flex-shrink:0;">
            <button class="${this.subView === 'summary' ? 'active' : ''}" data-tp-act="subview" data-val="summary">신청현황 요약</button>
            <button class="${this.subView === 'month' ? 'active' : ''}" data-tp-act="subview" data-val="month">월별 일자 원장</button>
          </div>
          <div style="flex:1;"></div>
          <button class="btn-glass" data-tp-act="sync-projects" title="공정표의 연결 1~5차 일정을 일자별로 자동 전개">${this.ico('rotateCcw')} 공정표 자동전개</button>
          <button class="btn-glass is-active" data-tp-act="open-new">${this.ico('plus')} 신청 등록</button>
          <button class="btn-glass" data-tp-act="export-csv" title="현재 월 25개 칼럼 엑셀 CSV 내려받기">${this.ico('download')} 천공 CSV</button>
        </div>
      `;

      const body = this.subView === 'summary'
        ? this._renderSummaryView(ledger)
        : this._renderMonthView(ledger);

      this.mount.innerHTML = `${topBar}${body}${this._renderModal(ledger)}`;

      if (!opts.resetScroll && (prevTop || prevLeft)) {
        const nextWrap = this.mount.querySelector('.grid-wrap, .scroll-body');
        if (nextWrap) {
          nextWrap.scrollTop = prevTop;
          nextWrap.scrollLeft = prevLeft;
          requestAnimationFrame(() => {
            nextWrap.scrollTop = prevTop;
            nextWrap.scrollLeft = prevLeft;
          });
        }
      }
    }
  }

  global.TappingUI = TappingUI;
})(window);
