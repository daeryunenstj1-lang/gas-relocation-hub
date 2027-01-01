"""
1번 블록 저장소 인터페이스(ProjectRepository) + SQLite 구현(SQLiteProjectRepository).

핵심 설계:
- Project / ProjectBoard 는 DB가 SQLite인지 Oracle인지 전혀 모릅니다.
- 사내 배포 시 이 파일의 ProjectRepository 를 상속한 OracleProjectRepository 만
  추가해 끼워 넣으면 나머지 코드는 한 줄도 수정할 필요가 없습니다.
- 테이블/컬럼 이름은 db/oracle_schema.sql (PRJ_MASTER, PRJ_PROGRESS)와 1:1 일치합니다.
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime
import os
import sqlite3
from typing import Dict, List, Optional

from .board import ProjectBoard
from .models import Project, StageCell, WorkSchedule


class ProjectRepository(ABC):
    """저장소 공통 규격 (SQLite / Oracle 교체 가능)."""

    @abstractmethod
    def save(self, project: Project) -> Project:
        raise NotImplementedError

    @abstractmethod
    def save_all(self, projects: List[Project]) -> None:
        raise NotImplementedError

    @abstractmethod
    def find_by_id(self, project_id: str) -> Optional[Project]:
        raise NotImplementedError

    @abstractmethod
    def load_board(self) -> ProjectBoard:
        raise NotImplementedError

    @abstractmethod
    def delete(self, project_id: str) -> bool:
        raise NotImplementedError


class SQLiteProjectRepository(ProjectRepository):
    """로컬/시범 운영용 SQLite 저장소 (Python 기본 내장, 외부 설치 0개)."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path
        parent = os.path.dirname(db_path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        self._init_tables()

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_tables(self) -> None:
        with self._conn() as c:
            c.executescript("""
            CREATE TABLE IF NOT EXISTS PRJ_MASTER (
                PROJECT_ID    TEXT PRIMARY KEY,
                MAJOR_GROUP   TEXT NOT NULL,
                MINOR_GROUP   TEXT NOT NULL,
                PROJECT_NAME  TEXT NOT NULL,
                PROJECT_CODE  TEXT DEFAULT '',
                COST_TYPE     TEXT DEFAULT '수탁',
                REGION        TEXT DEFAULT '서울',
                STATUS        TEXT DEFAULT '접수',
                RECV_DATE     TEXT DEFAULT '',
                END_DATE      TEXT DEFAULT '',
                SUMMARY       TEXT DEFAULT '',
                SORT_ORDER    INTEGER DEFAULT 0,
                MEMO_COUNT    INTEGER DEFAULT 0,
                CREATED_AT    TEXT,
                UPDATED_AT    TEXT
            );
            CREATE TABLE IF NOT EXISTS PRJ_PROGRESS (
                PROGRESS_ID   TEXT PRIMARY KEY,
                PROJECT_ID    TEXT NOT NULL,
                FIELD_KEY     TEXT NOT NULL,
                FIELD_VALUE   TEXT DEFAULT '',
                FILE_COUNT    INTEGER DEFAULT 0,
                START_DATE    TEXT DEFAULT '',
                END_DATE      TEXT DEFAULT '',
                WORK_TYPE     TEXT DEFAULT '',
                UPDATED_AT    TEXT,
                UNIQUE(PROJECT_ID, FIELD_KEY)
            );
            """)

    def _save_one(self, conn: sqlite3.Connection, project: Project) -> None:
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            """
            INSERT INTO PRJ_MASTER (
                PROJECT_ID, MAJOR_GROUP, MINOR_GROUP, PROJECT_NAME, PROJECT_CODE,
                COST_TYPE, REGION, STATUS, RECV_DATE, END_DATE, SUMMARY,
                SORT_ORDER, MEMO_COUNT, CREATED_AT, UPDATED_AT
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
            ON CONFLICT(PROJECT_ID) DO UPDATE SET
                MAJOR_GROUP=excluded.MAJOR_GROUP,
                MINOR_GROUP=excluded.MINOR_GROUP,
                PROJECT_NAME=excluded.PROJECT_NAME,
                PROJECT_CODE=excluded.PROJECT_CODE,
                COST_TYPE=excluded.COST_TYPE,
                REGION=excluded.REGION,
                STATUS=excluded.STATUS,
                RECV_DATE=excluded.RECV_DATE,
                END_DATE=excluded.END_DATE,
                SUMMARY=excluded.SUMMARY,
                SORT_ORDER=excluded.SORT_ORDER,
                MEMO_COUNT=excluded.MEMO_COUNT,
                UPDATED_AT=excluded.UPDATED_AT
            """,
            (
                project.project_id, project.major_group, project.minor_group,
                project.name, project.code, project.cost_type, project.region,
                project.status, project.recv_date, project.end_date, project.summary,
                project.sort_order, project.memo_count, now, now,
            ),
        )
        conn.execute("DELETE FROM PRJ_PROGRESS WHERE PROJECT_ID=?", (project.project_id,))
        for key, cell in project.stages.items():
            conn.execute(
                "INSERT INTO PRJ_PROGRESS VALUES (?,?,?,?,?,?,?,?,?)",
                (f"{project.project_id}_{key}", project.project_id, key, cell.status, cell.file_count, "", "", "", now),
            )
        for key, sch in project.schedules.items():
            if sch.is_empty:
                continue
            conn.execute(
                "INSERT INTO PRJ_PROGRESS VALUES (?,?,?,?,?,?,?,?,?)",
                (f"{project.project_id}_{key}", project.project_id, key, "", 0, sch.start_date, sch.end_date, sch.work_type, now),
            )

    def _hydrate(self, row: sqlite3.Row, progress_rows: List[sqlite3.Row]) -> Project:
        stages: Dict[str, StageCell] = {}
        schedules: Dict[str, WorkSchedule] = {}
        for pr in progress_rows:
            fkey = pr["FIELD_KEY"]
            if fkey.startswith("pipe_") or fkey.startswith("conn_"):
                kind = "배관" if fkey.startswith("pipe_") else "연결"
                round_no = int(fkey.split("_", 1)[1])
                schedules[fkey] = WorkSchedule(
                    kind=kind,
                    round_no=round_no,
                    start_date=pr["START_DATE"] or "",
                    end_date=pr["END_DATE"] or "",
                    work_type=pr["WORK_TYPE"] or "",
                )
            else:
                stages[fkey] = StageCell(
                    field_key=fkey,
                    status=pr["FIELD_VALUE"] or "",
                    file_count=int(pr["FILE_COUNT"] or 0),
                )
        return Project(
            project_id=row["PROJECT_ID"],
            major_group=row["MAJOR_GROUP"],
            minor_group=row["MINOR_GROUP"],
            name=row["PROJECT_NAME"],
            code=row["PROJECT_CODE"] or "",
            cost_type=row["COST_TYPE"] or "수탁",
            region=row["REGION"] or "서울",
            status=row["STATUS"] or "접수",
            recv_date=row["RECV_DATE"] or "",
            end_date=row["END_DATE"] or "",
            summary=row["SUMMARY"] or "",
            sort_order=int(row["SORT_ORDER"] or 0),
            memo_count=int(row["MEMO_COUNT"] or 0),
            stages=stages,
            schedules=schedules,
        )

    def save(self, project: Project) -> Project:
        with self._conn() as c:
            self._save_one(c, project)
        return project

    def save_all(self, projects: List[Project]) -> None:
        with self._conn() as c:
            for p in projects:
                self._save_one(c, p)

    def find_by_id(self, project_id: str) -> Optional[Project]:
        with self._conn() as c:
            row = c.execute("SELECT * FROM PRJ_MASTER WHERE PROJECT_ID=?", (project_id,)).fetchone()
            if not row:
                return None
            prs = c.execute("SELECT * FROM PRJ_PROGRESS WHERE PROJECT_ID=?", (project_id,)).fetchall()
        return self._hydrate(row, prs)

    def load_board(self) -> ProjectBoard:
        with self._conn() as c:
            rows = c.execute("SELECT * FROM PRJ_MASTER ORDER BY SORT_ORDER, PROJECT_ID").fetchall()
            all_prs = c.execute("SELECT * FROM PRJ_PROGRESS").fetchall()
        by_pid: Dict[str, List[sqlite3.Row]] = {}
        for pr in all_prs:
            by_pid.setdefault(pr["PROJECT_ID"], []).append(pr)
        return ProjectBoard([self._hydrate(r, by_pid.get(r["PROJECT_ID"], [])) for r in rows])

    def delete(self, project_id: str) -> bool:
        with self._conn() as c:
            c.execute("DELETE FROM PRJ_PROGRESS WHERE PROJECT_ID=?", (project_id,))
            cur = c.execute("DELETE FROM PRJ_MASTER WHERE PROJECT_ID=?", (project_id,))
            return cur.rowcount > 0
