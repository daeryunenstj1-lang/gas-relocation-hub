"""
저장소 계층 (repository.py)

현재 데모 실행은 Python 기본 내장 SQLite를 사용합니다.
사내 배포 시 이 클래스의 연결부만 Oracle 드라이버(oracledb)로 교체하고
db/oracle_schema.sql 의 동일 8개 테이블을 사용하면 핵심 로직(domain.py)을
한 줄도 바꾸지 않고 그대로 운영할 수 있습니다.
"""
from __future__ import annotations

import os
import sqlite3
import time
from datetime import datetime
from typing import Any, Dict, List, Optional

from domain import CostEstimator, ExternalGatePolicy, FolderMatrix2D


def _now_ts() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M")


def _new_id(prefix: str) -> str:
    return f"{prefix}_{int(time.time() * 1000)}"


class HubRepository:
    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        self._init_schema()
        self._seed_if_empty()

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._conn() as c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS PRJ_MASTER (
                PROJECT_ID TEXT PRIMARY KEY,
                MAJOR_GROUP TEXT NOT NULL,
                MINOR_GROUP TEXT NOT NULL,
                PROJECT_NAME TEXT NOT NULL,
                PROJECT_CODE TEXT DEFAULT '',
                COST_TYPE TEXT DEFAULT '수탁',
                REGION TEXT DEFAULT '서울',
                STATUS TEXT DEFAULT '접수',
                SORT_ORDER INTEGER DEFAULT 0,
                CREATED_AT TEXT,
                UPDATED_AT TEXT
            );
            CREATE TABLE IF NOT EXISTS PROC_TEMPLATE (
                STAGE_ID TEXT PRIMARY KEY,
                STAGE_GROUP TEXT NOT NULL,
                STAGE_LABEL TEXT NOT NULL,
                SORT_ORDER INTEGER DEFAULT 0,
                DEFAULT_SCOPE TEXT DEFAULT 'SHARED',
                IS_ACTIVE TEXT DEFAULT 'Y'
            );
            CREATE TABLE IF NOT EXISTS PRJ_PROGRESS (
                PROGRESS_ID TEXT PRIMARY KEY,
                PROJECT_ID TEXT NOT NULL,
                FIELD_KEY TEXT NOT NULL,
                FIELD_VALUE TEXT DEFAULT '',
                START_DATE TEXT DEFAULT '',
                END_DATE TEXT DEFAULT '',
                WORK_TYPE TEXT DEFAULT '',
                UPDATED_BY TEXT DEFAULT '안전지원팀',
                UPDATED_AT TEXT,
                UNIQUE(PROJECT_ID, FIELD_KEY)
            );
            CREATE TABLE IF NOT EXISTS FILE_NODE (
                FILE_ID TEXT PRIMARY KEY,
                PROJECT_ID TEXT NOT NULL,
                STAGE_ID TEXT NOT NULL,
                FILE_NAME TEXT NOT NULL,
                FILE_EXT TEXT NOT NULL,
                FILE_SIZE_BYTES INTEGER DEFAULT 0,
                STORAGE_PATH TEXT NOT NULL,
                SCOPE_TYPE TEXT DEFAULT 'INTERNAL',
                UPLOADED_BY TEXT DEFAULT '안전지원팀',
                UPLOADED_AT TEXT
            );
            CREATE TABLE IF NOT EXISTS TRANSFER_LOG (
                LOG_ID TEXT PRIMARY KEY,
                EVENT_AT TEXT NOT NULL,
                DIRECTION TEXT NOT NULL,
                PROJECT_ID TEXT DEFAULT '',
                PROJECT_NAME TEXT DEFAULT '',
                ITEM_DESC TEXT NOT NULL,
                TARGET_PARTY TEXT DEFAULT '',
                RESULT_CODE TEXT NOT NULL,
                REASON TEXT DEFAULT '',
                ACTOR TEXT DEFAULT '안전지원팀'
            );
            CREATE TABLE IF NOT EXISTS COST_ITEM (
                COST_ID TEXT PRIMARY KEY,
                PROJECT_ID TEXT NOT NULL,
                VERSION_NAME TEXT NOT NULL,
                COST_CATEGORY TEXT NOT NULL,
                ITEM_NAME TEXT NOT NULL,
                SPEC TEXT DEFAULT '',
                UNIT TEXT DEFAULT '식',
                QTY REAL DEFAULT 0,
                UNIT_PRICE REAL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS STAKEHOLDER_MEMO (
                MEMO_ID TEXT PRIMARY KEY,
                PROJECT_ID TEXT NOT NULL,
                STAGE_ID TEXT DEFAULT '',
                SCOPE_TYPE TEXT DEFAULT 'INTERNAL',
                AUTHOR TEXT DEFAULT '안전지원팀',
                MENTIONS TEXT DEFAULT '',
                CONTENT TEXT NOT NULL,
                CREATED_AT TEXT
            );
            CREATE TABLE IF NOT EXISTS DOC_REVIEW_ITEM (
                REVIEW_ID TEXT PRIMARY KEY,
                PROJECT_ID TEXT NOT NULL,
                STAGE_ID TEXT NOT NULL,
                DOC_NAME TEXT NOT NULL,
                REVIEW_STATUS TEXT DEFAULT '누락',
                REVIEW_NOTE TEXT DEFAULT '',
                UPDATED_AT TEXT
            );
            """)

    def _seed_if_empty(self) -> None:
        with self._conn() as c:
            if c.execute("SELECT COUNT(*) FROM PRJ_MASTER").fetchone()[0] > 0:
                return
            now = _now_ts()

            templates = [
                ("품의", "품의", "품의 (접수·계획·완료)", 1, "INTERNAL"),
                ("인허가", "인허가", "인허가 (전공·착공·후공)", 2, "SHARED"),
                ("설계", "서류", "서류 - 설계/방식/바이패스", 3, "SHARED"),
                ("계약", "서류", "서류 - 계약/자재", 4, "SHARED"),
                ("안전", "서류", "서류 - 위험작업/기검/사진", 5, "SHARED"),
                ("준공", "서류", "서류 - 준공/GIS/인수인계", 6, "SHARED"),
                ("공사", "공사", "공사 - 배관/연결", 7, "SHARED"),
            ]
            c.executemany(
                "INSERT INTO PROC_TEMPLATE VALUES (?,?,?,?,?,'Y')",
                templates,
            )

            projects = [
                ("P001", "2. 서울(대규모)", "1) 샘플 A구역 정비사업 이설공사", "샘플 A구역 본관 이설공사", "EX-2026-001", "수탁", "서울", "공사진행", 1, now, now),
                ("P002", "2. 서울(대규모)", "1) 샘플 A구역 정비사업 이설공사", "샘플 A구역 정압기 이설공사", "EX-2026-002", "수탁", "서울", "공사준비", 2, now, now),
                ("P003", "3. 경기(대규모)", "2) 샘플 B도로 확장 이설공사", "샘플 B도로 공급관 이설공사", "EX-2026-003", "수탁", "경기", "공사완료", 3, now, now),
                ("P004", "4. 소규모", "3) 샘플 C단지 소규모 이설", "샘플 C단지 인입관 철거공사", "EX-2026-004", "비수탁", "서울", "접수", 4, now, now),
            ]
            c.executemany("INSERT INTO PRJ_MASTER VALUES (?,?,?,?,?,?,?,?,?,?,?)", projects)

            progress_rows = [
                ("P001_p_doc", "P001", "p_doc", "완료", "", "", "", "안전지원팀", now),
                ("P001_p_coop", "P001", "p_coop", "완료", "", "", "", "안전지원팀", now),
                ("P001_p_plan", "P001", "p_plan", "완료", "", "", "", "안전지원팀", now),
                ("P001_p_bill", "P001", "p_bill", "완료", "", "", "", "안전지원팀", now),
                ("P001_p_pay", "P001", "p_pay", "완료", "", "", "", "안전지원팀", now),
                ("P001_l_app", "P001", "l_app", "완료", "", "", "", "공사관리팀", now),
                ("P001_l_ok", "P001", "l_ok", "완료", "", "", "", "공사관리팀", now),
                ("P001_d_des", "P001", "d_des", "완료", "", "", "", "기술기획팀", now),
                ("P001_d_cp", "P001", "d_cp", "완료", "", "", "", "안전지원팀", now),
                ("P001_d_con", "P001", "d_con", "완료", "", "", "", "총무팀", now),
                ("P001_d_mat", "P001", "d_mat", "진행", "", "", "", "총무팀", now),
                ("P001_d_bp", "P001", "d_bp", "완료", "", "", "", "기술기획팀", now),
                ("P001_d_chk", "P001", "d_chk", "진행", "", "", "", "안전관리팀", now),
                ("P001_pipe_1", "P001", "pipe_1", "", "2026-12-10", "2026-12-14", "주/확정", "안전지원팀", now),
                ("P001_conn_1", "P001", "conn_1", "", "2026-12-28", "2026-12-29", "야/신청", "안전지원팀", now),
                ("P002_p_doc", "P002", "p_doc", "완료", "", "", "", "안전지원팀", now),
                ("P002_p_plan", "P002", "p_plan", "진행", "", "", "", "안전지원팀", now),
                ("P002_l_app", "P002", "l_app", "요청", "", "", "", "공사관리팀", now),
                ("P002_d_des", "P002", "d_des", "진행", "", "", "", "설계협력사", now),
                ("P002_d_con", "P002", "d_con", "요청", "", "", "", "총무팀", now),
                ("P002_pipe_1", "P002", "pipe_1", "", "2027-01-05", "2027-01-10", "주·예정", "안전지원팀", now),
                ("P002_conn_1", "P002", "conn_1", "", "2027-01-18", "2027-01-19", "주/신청", "안전지원팀", now),
                ("P003_p_doc", "P003", "p_doc", "완료", "", "", "", "안전지원팀", now),
                ("P003_p_end", "P003", "p_end", "진행", "", "", "", "회계팀", now),
                ("P003_l_done", "P003", "l_done", "요청", "", "", "", "공사관리팀", now),
                ("P003_d_des", "P003", "d_des", "완료", "", "", "", "설계협력사", now),
                ("P003_d_gis", "P003", "d_gis", "진행", "", "", "", "기술기획팀", now),
                ("P003_pipe_1", "P003", "pipe_1", "", "2026-11-12", "2026-11-18", "주/완료", "안전지원팀", now),
                ("P003_conn_1", "P003", "conn_1", "", "2026-11-24", "2026-11-25", "야/완료", "안전지원팀", now),
                ("P004_p_doc", "P004", "p_doc", "진행", "", "", "", "안전지원팀", now),
                ("P004_d_des", "P004", "d_des", "요청", "", "", "", "안전지원팀", now),
                ("P004_conn_1", "P004", "conn_1", "", "2027-02-02", "2027-02-02", "주·예정", "안전지원팀", now),
            ]
            c.executemany("INSERT INTO PRJ_PROGRESS VALUES (?,?,?,?,?,?,?,?,?)", progress_rows)

            files = [
                ("F001", "P001", "품의", "내부_품의보고서_결재금액포함.pdf", "pdf", 1240000, "/사내저장소/P001/품의", "INTERNAL", "안전지원팀", "2026-12-02"),
                ("F002", "P001", "설계", "A구역_본관_시공도면_확정.pdf", "pdf", 4820000, "/사내저장소/P001/설계", "SHARED", "설계협력사(가상)", "2026-12-05"),
                ("F003", "P001", "설계", "바이패스_기술검토서.xlsx", "xlsx", 620000, "/사내저장소/P001/설계", "SHARED", "기술기획팀", "2026-12-06"),
                ("F004", "P001", "인허가", "도로굴착허가서_샘플.pdf", "pdf", 910000, "/사내저장소/P001/인허가", "SHARED", "공사관리팀", "2026-12-08"),
                ("F005", "P001", "안전", "위험작업신청서_1차.pdf", "pdf", 1100000, "/사내저장소/P001/안전", "SHARED", "시공사(가상)", "2026-12-20"),
                ("F006", "P002", "설계", "정압기_부지검토_내부메모.xlsx", "xlsx", 410000, "/사내저장소/P002/설계", "INTERNAL", "안전지원팀", "2026-12-11"),
                ("F007", "P003", "준공", "B도로_준공도면_최종.dwg", "dwg", 6150000, "/사내저장소/P003/준공", "SHARED", "시공사(가상)", "2026-12-18"),
                ("F008", "P003", "준공", "B도로_GIS_선입력_확인서.pdf", "pdf", 730000, "/사내저장소/P003/준공", "INTERNAL", "기술기획팀", "2026-12-22"),
            ]
            c.executemany("INSERT INTO FILE_NODE VALUES (?,?,?,?,?,?,?,?,?,?)", files)

            logs = [
                ("L001", "2026-12-26 09:40", "사외→사내", "P001", "샘플 A구역 본관 이설공사", "위험작업신청서_1차.pdf", "시공사(가상)", "AUTO_PASS", "허용 서류 · 폴더 자동 정리", "시공사(가상)"),
                ("L002", "2026-12-26 09:15", "실시간 공유", "P001", "샘플 A구역 본관 이설공사", "연결 1차: 야·예정 → 야/신청", "사내 부서·태핑파트·협력사", "SHARE_LOG", "일정 협의 상태 실시간 공유", "안전지원팀"),
                ("L003", "2026-12-25 16:20", "사내→사외", "P001", "샘플 A구역 본관 이설공사", "내부_품의보고서_결재금액포함.pdf", "시공사(가상)", "AUTO_BLOCK", "사내용 기밀 문서 반출 차단 규칙", "안전지원팀"),
            ]
            c.executemany("INSERT INTO TRANSFER_LOG VALUES (?,?,?,?,?,?,?,?,?,?)", logs)

            costs = [
                ("C001", "P001", "초기설계", "자재비", "PE 배관", "100A", "m", 120, 42000),
                ("C002", "P001", "초기설계", "노무비", "배관 포설 및 접합", "중압", "m", 120, 85000),
                ("C003", "P001", "초기설계", "경비", "간접비 · 안전관리비", "요율반영", "식", 1, 4800000),
                ("C004", "P001", "설계변경1", "자재비", "PE 배관", "100A", "m", 135, 42000),
                ("C005", "P001", "설계변경1", "노무비", "배관 포설 및 접합", "중압", "m", 135, 85000),
                ("C006", "P001", "설계변경1", "경비", "간접비 · 안전관리비", "요율반영", "식", 1, 5400000),
                ("C007", "P001", "준공정산", "자재비", "PE 배관", "100A", "m", 132, 42000),
                ("C008", "P001", "준공정산", "노무비", "배관 포설 및 접합", "중압", "m", 132, 85000),
                ("C009", "P001", "준공정산", "경비", "간접비 · 안전관리비", "요율반영", "식", 1, 5250000),
                ("C010", "P002", "초기설계", "자재비", "정압기 설비(샘플)", "중압", "대", 1, 18500000),
                ("C011", "P002", "초기설계", "노무비", "설치 및 시운전", "식", "식", 1, 6200000),
                ("C012", "P003", "초기설계", "자재비", "강관(샘플)", "150A", "m", 80, 78000),
                ("C013", "P003", "초기설계", "노무비", "용접 및 비파괴검사", "식", "식", 1, 9500000),
                ("C014", "P004", "초기설계", "노무비", "인입관 철거 작업", "식", "식", 1, 2400000),
            ]
            c.executemany("INSERT INTO COST_ITEM VALUES (?,?,?,?,?,?,?,?,?)", costs)

            memos = [
                ("M001", "P001", "", "SHARED", "안전지원팀", "@태핑파트", "12월 말 야간 연결 일정 협의 중", "2026-12-25 14:10"),
                ("M002", "P001", "설계", "INTERNAL", "기술기획팀", "@안전지원팀", "바이패스 관경 내부 검토 완료", "2026-12-24 10:30"),
                ("M003", "P002", "", "INTERNAL", "안전지원팀", "", "정압기 설치 부지 인계 시점 협의 예정", "2026-12-23 16:00"),
                ("M004", "P004", "", "SHARED", "안전지원팀", "", "철거 전 안전정보 제공 완료", "2026-12-22 11:20"),
            ]
            c.executemany("INSERT INTO STAKEHOLDER_MEMO VALUES (?,?,?,?,?,?,?,?)", memos)

            reviews = [
                ("R001", "P001", "안전", "위험작업신청서", "적합", "협력사 자율 제출 확인", now),
                ("R002", "P001", "설계", "기술검토서 / 바이패스 검토", "적합", "", now),
                ("R003", "P001", "안전", "기밀시험성적서", "검토중", "날짜 기재 확인 필요", now),
                ("R004", "P001", "안전", "시공사진 (전·중·후)", "누락", "", now),
                ("R005", "P001", "준공", "준공도면 (CAD/PDF)", "누락", "", now),
                ("R006", "P001", "준공", "인수인계서 / GIS 확인서", "누락", "", now),
                ("R007", "P002", "설계", "기술검토서", "보완필요", "정압기 위치 협의 자료 추가 필요", now),
                ("R008", "P002", "안전", "위험작업신청서", "누락", "", now),
                ("R009", "P003", "안전", "위험작업신청서", "적합", "", now),
                ("R010", "P003", "준공", "준공도면 (CAD/PDF)", "적합", "", now),
                ("R011", "P003", "준공", "인수인계서 / GIS 확인서", "적합", "", now),
                ("R012", "P004", "품의", "철거 요청 공문", "적합", "", now),
                ("R013", "P004", "안전", "현장 안전정보 공유 확인", "누락", "", now),
            ]
            c.executemany("INSERT INTO DOC_REVIEW_ITEM VALUES (?,?,?,?,?,?,?)", reviews)

    def _add_log(
        self,
        conn: sqlite3.Connection,
        direction: str,
        project_id: str,
        project_name: str,
        item_desc: str,
        target_party: str,
        result_code: str,
        reason: str,
        actor: str = "안전지원팀",
    ) -> None:
        conn.execute(
            "INSERT INTO TRANSFER_LOG VALUES (?,?,?,?,?,?,?,?,?,?)",
            (_new_id("LOG"), _now_ts(), direction, project_id, project_name, item_desc, target_party, result_code, reason, actor),
        )

    def get_bootstrap(self) -> Dict[str, Any]:
        with self._conn() as c:
            templates = [dict(r) for r in c.execute("SELECT * FROM PROC_TEMPLATE WHERE IS_ACTIVE='Y' ORDER BY SORT_ORDER, STAGE_ID").fetchall()]
            projects_raw = [dict(r) for r in c.execute("SELECT * FROM PRJ_MASTER ORDER BY SORT_ORDER, PROJECT_ID").fetchall()]
            prog_raw = [dict(r) for r in c.execute("SELECT * FROM PRJ_PROGRESS").fetchall()]
            files_raw = [dict(r) for r in c.execute("SELECT * FROM FILE_NODE ORDER BY UPLOADED_AT DESC, FILE_ID DESC").fetchall()]
            logs_raw = [dict(r) for r in c.execute("SELECT * FROM TRANSFER_LOG ORDER BY EVENT_AT DESC, LOG_ID DESC LIMIT 200").fetchall()]
            memos_raw = [dict(r) for r in c.execute("SELECT * FROM STAKEHOLDER_MEMO ORDER BY CREATED_AT DESC, MEMO_ID DESC").fetchall()]
            reviews_raw = [dict(r) for r in c.execute("SELECT * FROM DOC_REVIEW_ITEM ORDER BY REVIEW_ID").fetchall()]
            costs_raw = [dict(r) for r in c.execute("SELECT * FROM COST_ITEM ORDER BY COST_ID").fetchall()]

        # normalize lowercase keys for clean JSON API
        def low(d: Dict) -> Dict:
            return {k.lower(): v for k, v in d.items()}

        templates_l = [low(t) for t in templates]
        files_l = [low(f) for f in files_raw]
        logs_l = [low(l) for l in logs_raw]
        memos_l = [low(m) for m in memos_raw]
        reviews_l = [low(r) for r in reviews_raw]
        costs_l = [low(ci) for ci in costs_raw]

        prog_map: Dict[str, Dict[str, Dict]] = {}
        for pr in prog_raw:
            pl = low(pr)
            prog_map.setdefault(pl["project_id"], {})[pl["field_key"]] = {
                "value": pl["field_value"],
                "start_date": pl["start_date"],
                "end_date": pl["end_date"],
                "work_type": pl["work_type"],
            }

        projects_l = []
        for p in projects_raw:
            pl = low(p)
            pid = pl["project_id"]
            pl["progress"] = prog_map.get(pid, {})
            pl["memo_count"] = sum(1 for m in memos_l if m["project_id"] == pid)
            pl["file_count"] = sum(1 for f in files_l if f["project_id"] == pid)
            projects_l.append(pl)

        return {
            "templates": templates_l,
            "projects": projects_l,
            "files": files_l,
            "logs": logs_l,
            "memos": memos_l,
            "reviews": reviews_l,
            "costs": costs_l,
        }

    def create_project(self, data: Dict[str, Any]) -> Dict[str, Any]:
        pid = _new_id("P")
        now = _now_ts()
        with self._conn() as c:
            max_ord = c.execute("SELECT COALESCE(MAX(SORT_ORDER),0) FROM PRJ_MASTER").fetchone()[0]
            name = (data.get("project_name") or "").strip()
            if not name:
                raise ValueError("공사명은 필수입니다.")
            code = (data.get("project_code") or "").strip() or f"EX-2026-{max_ord + 1:03d}"
            c.execute(
                "INSERT INTO PRJ_MASTER VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (
                    pid,
                    data.get("major_group") or "2. 서울(대규모)",
                    data.get("minor_group") or "신규 구역",
                    name,
                    code,
                    data.get("cost_type") or "수탁",
                    data.get("region") or "서울",
                    "접수",
                    max_ord + 1,
                    now,
                    now,
                ),
            )
            c.execute(
                "INSERT INTO DOC_REVIEW_ITEM VALUES (?,?,?,?,?,?,?)",
                (_new_id("R"), pid, "안전", "위험작업신청서", "누락", "", now),
            )
            self._add_log(c, "실시간 공유", pid, name, f"신규 공사 등록 ({code})", "사내 부서 · 협력사", "SHARE_LOG", "공사 목록 추가")
        return {"project_id": pid}

    def update_progress(self, project_id: str, field_key: str, data: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_ts()
        with self._conn() as c:
            row = c.execute("SELECT PROJECT_NAME FROM PRJ_MASTER WHERE PROJECT_ID=?", (project_id,)).fetchone()
            if not row:
                raise ValueError("공사를 찾을 수 없습니다.")
            pname = row["PROJECT_NAME"]

            if field_key == "status":
                new_status = data.get("value") or "접수"
                c.execute("UPDATE PRJ_MASTER SET STATUS=?, UPDATED_AT=? WHERE PROJECT_ID=?", (new_status, now, project_id))
                self._add_log(c, "실시간 공유", project_id, pname, f"진행상태 → {new_status}", "사내 부서 · 협력사", "SHARE_LOG", "상태 변경 자동 기록")
                return {"ok": True}

            val = data.get("value", "")
            s_date = data.get("start_date", "")
            e_date = data.get("end_date", "")
            w_type = data.get("work_type", "")
            c.execute(
                """
                INSERT INTO PRJ_PROGRESS (PROGRESS_ID, PROJECT_ID, FIELD_KEY, FIELD_VALUE, START_DATE, END_DATE, WORK_TYPE, UPDATED_BY, UPDATED_AT)
                VALUES (?,?,?,?,?,?,?,?,?)
                ON CONFLICT(PROJECT_ID, FIELD_KEY) DO UPDATE SET
                    FIELD_VALUE=excluded.FIELD_VALUE,
                    START_DATE=excluded.START_DATE,
                    END_DATE=excluded.END_DATE,
                    WORK_TYPE=excluded.WORK_TYPE,
                    UPDATED_AT=excluded.UPDATED_AT
                """,
                (f"{project_id}_{field_key}", project_id, field_key, val, s_date, e_date, w_type, "안전지원팀", now),
            )
            desc = f"{data.get('label') or field_key} → {w_type or val or '빈칸'}"
            self._add_log(c, "실시간 공유", project_id, pname, desc, "사내 부서 · 태핑파트 · 협력사", "SHARE_LOG", "일정·상태 협의 실시간 공유")
        return {"ok": True}

    def move_project(self, project_id: str, direction: str) -> Dict[str, Any]:
        with self._conn() as c:
            rows = c.execute("SELECT PROJECT_ID, SORT_ORDER FROM PRJ_MASTER ORDER BY SORT_ORDER, PROJECT_ID").fetchall()
            idx = next((i for i, r in enumerate(rows) if r["PROJECT_ID"] == project_id), -1)
            if idx == -1:
                return {"ok": False}
            target = idx - 1 if direction == "up" else idx + 1
            if target < 0 or target >= len(rows):
                return {"ok": True}
            ids = [r["PROJECT_ID"] for r in rows]
            ids[idx], ids[target] = ids[target], ids[idx]
            for order, pid in enumerate(ids, start=1):
                c.execute("UPDATE PRJ_MASTER SET SORT_ORDER=? WHERE PROJECT_ID=?", (order, pid))
        return {"ok": True}

    def add_template(self, label: str, group: str = "서류") -> Dict[str, Any]:
        clean = (label or "").strip()
        if not clean:
            raise ValueError("공종명을 입력해 주세요.")
        sid = clean.replace(" ", "_")
        with self._conn() as c:
            max_ord = c.execute("SELECT COALESCE(MAX(SORT_ORDER),0) FROM PROC_TEMPLATE").fetchone()[0]
            c.execute(
                "INSERT OR IGNORE INTO PROC_TEMPLATE VALUES (?,?,?,?,?,'Y')",
                (sid, group, clean, max_ord + 1, "SHARED"),
            )
        return {"stage_id": sid}

    def add_file(self, data: Dict[str, Any]) -> Dict[str, Any]:
        name = (data.get("file_name") or "").strip()
        if not name:
            raise ValueError("파일명을 입력해 주세요.")
        pid = data.get("project_id") or "P001"
        sid = data.get("stage_id") or "설계"
        scope = data.get("scope_type") or "INTERNAL"
        size_b = int(data.get("file_size_bytes") or 1024000)
        ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""

        decision = ExternalGatePolicy.evaluate_transfer(name, scope, direction="사외→사내", file_size_bytes=size_b)
        with self._conn() as c:
            row = c.execute("SELECT PROJECT_NAME FROM PRJ_MASTER WHERE PROJECT_ID=?", (pid,)).fetchone()
            pname = row["PROJECT_NAME"] if row else pid
            if not decision.allowed:
                self._add_log(c, "사외→사내", pid, pname, name, "협력사(가상)", decision.result_code, decision.reason)
                return {"allowed": False, "reason": decision.reason}
            fid = _new_id("F")
            c.execute(
                "INSERT INTO FILE_NODE VALUES (?,?,?,?,?,?,?,?,?,?)",
                (fid, pid, sid, name, ext, size_b, f"/사내저장소/{pid}/{sid}", scope, data.get("uploaded_by") or "안전지원팀", datetime.now().strftime("%Y-%m-%d")),
            )
            self._add_log(c, "사외→사내", pid, pname, name, "사내 저장소", "AUTO_PASS", f"{sid} 폴더 자동 정리")
        return {"allowed": True, "file_id": fid}

    def toggle_file_scope(self, file_id: str) -> Dict[str, Any]:
        with self._conn() as c:
            row = c.execute("SELECT SCOPE_TYPE FROM FILE_NODE WHERE FILE_ID=?", (file_id,)).fetchone()
            if not row:
                raise ValueError("파일을 찾을 수 없습니다.")
            next_scope = "INTERNAL" if row["SCOPE_TYPE"] == "SHARED" else "SHARED"
            c.execute("UPDATE FILE_NODE SET SCOPE_TYPE=? WHERE FILE_ID=?", (next_scope, file_id))
        return {"scope_type": next_scope}

    def attempt_transfer(self, data: Dict[str, Any]) -> Dict[str, Any]:
        file_name = data.get("file_name") or "샘플파일.pdf"
        scope_type = data.get("scope_type") or "SHARED"
        direction = data.get("direction") or "사내→사외"
        is_bulk = bool(data.get("is_bulk", False))
        pid = data.get("project_id") or "P001"
        decision = ExternalGatePolicy.evaluate_transfer(file_name, scope_type, direction=direction, is_bulk=is_bulk)
        with self._conn() as c:
            row = c.execute("SELECT PROJECT_NAME FROM PRJ_MASTER WHERE PROJECT_ID=?", (pid,)).fetchone()
            pname = row["PROJECT_NAME"] if row else "샘플 공사"
            self._add_log(c, direction, pid, pname, file_name, "협력사(가상)", decision.result_code, decision.reason)
        return {
            "allowed": decision.allowed,
            "result_code": decision.result_code,
            "result_label": decision.result_label,
            "reason": decision.reason,
        }

    def add_memo(self, data: Dict[str, Any]) -> Dict[str, Any]:
        content = (data.get("content") or "").strip()
        if not content:
            raise ValueError("메모 내용을 입력해 주세요.")
        pid = data.get("project_id") or "P001"
        mid = _new_id("M")
        with self._conn() as c:
            c.execute(
                "INSERT INTO STAKEHOLDER_MEMO VALUES (?,?,?,?,?,?,?,?)",
                (mid, pid, data.get("stage_id") or "", data.get("scope_type") or "INTERNAL", data.get("author") or "안전지원팀", data.get("mentions") or "", content, _now_ts()),
            )
            row = c.execute("SELECT PROJECT_NAME FROM PRJ_MASTER WHERE PROJECT_ID=?", (pid,)).fetchone()
            pname = row["PROJECT_NAME"] if row else pid
            self._add_log(c, "실시간 공유", pid, pname, f"협의 메모 등록: {content[:40]}", data.get("mentions") or "사내 부서", "SHARE_LOG", "협의 이력 자동 저장")
        return {"memo_id": mid}

    def update_review(self, review_id: str, status: str, note: str = "") -> Dict[str, Any]:
        with self._conn() as c:
            c.execute("UPDATE DOC_REVIEW_ITEM SET REVIEW_STATUS=?, REVIEW_NOTE=?, UPDATED_AT=? WHERE REVIEW_ID=?", (status, note, _now_ts(), review_id))
        return {"ok": True}

    def send_revision_notice(self, project_id: str) -> Dict[str, Any]:
        with self._conn() as c:
            missing = c.execute(
                "SELECT DOC_NAME FROM DOC_REVIEW_ITEM WHERE PROJECT_ID=? AND REVIEW_STATUS IN ('누락','보완필요')",
                (project_id,),
            ).fetchall()
            if not missing:
                return {"sent": 0}
            names = ", ".join(r["DOC_NAME"] for r in missing)
            row = c.execute("SELECT PROJECT_NAME FROM PRJ_MASTER WHERE PROJECT_ID=?", (project_id,)).fetchone()
            pname = row["PROJECT_NAME"] if row else project_id
            self._add_log(c, "사내→사외", project_id, pname, f"보완 요청 목록 ({names})", "협력사(가상)", "AUTO_PASS", "계약상 서류 확인·보완 요청 공유")
            return {"sent": len(missing)}

    def add_cost_item(self, data: Dict[str, Any]) -> Dict[str, Any]:
        cid = _new_id("C")
        with self._conn() as c:
            c.execute(
                "INSERT INTO COST_ITEM VALUES (?,?,?,?,?,?,?,?,?)",
                (
                    cid,
                    data["project_id"],
                    data.get("version_name") or "초기설계",
                    data.get("cost_category") or "자재비",
                    data.get("item_name") or "신규 일위대가 항목",
                    data.get("spec") or "규격",
                    data.get("unit") or "EA",
                    float(data.get("qty") or 1),
                    float(data.get("unit_price") or 0),
                ),
            )
        return {"cost_id": cid}

    def update_cost_item(self, cost_id: str, qty: float, unit_price: float) -> Dict[str, Any]:
        with self._conn() as c:
            c.execute("UPDATE COST_ITEM SET QTY=?, UNIT_PRICE=? WHERE COST_ID=?", (qty, unit_price, cost_id))
        return {"ok": True}

    def delete_cost_item(self, cost_id: str) -> Dict[str, Any]:
        with self._conn() as c:
            c.execute("DELETE FROM COST_ITEM WHERE COST_ID=?", (cost_id,))
        return {"ok": True}

    def get_folder_tree(self, axis: str = "project", scope_filter: str = "ALL") -> List[Dict]:
        boot = self.get_bootstrap()
        return FolderMatrix2D.build_tree(boot["projects"], boot["templates"], boot["files"], axis=axis, scope_filter=scope_filter)

    def get_cost_summary(self, project_id: str, version_name: str) -> Dict[str, Any]:
        with self._conn() as c:
            cur = [dict(r) for r in c.execute("SELECT * FROM COST_ITEM WHERE PROJECT_ID=? AND VERSION_NAME=?", (project_id, version_name)).fetchall()]
            base = [dict(r) for r in c.execute("SELECT * FROM COST_ITEM WHERE PROJECT_ID=? AND VERSION_NAME='초기설계'", (project_id,)).fetchall()]
        cur_l = [{k.lower(): v for k, v in r.items()} for r in cur]
        base_l = [{k.lower(): v for k, v in r.items()} for r in base]
        return CostEstimator.summarize(cur_l, base_l)
