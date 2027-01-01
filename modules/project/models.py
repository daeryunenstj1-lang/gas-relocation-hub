"""
1번 블록 핵심 객체: 공사(Project), 공종 칸(StageCell), 배관·연결 일정(WorkSchedule).

다른 블록(2차원 폴더, 보안 통로, 서류 확인, 공사비, 서류 작성)은
모두 이 Project 객체의 project_id 를 중심으로 연결됩니다.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
import re
from typing import Callable, Dict, List, Optional, Tuple


# 기존 공정관리 시트 기준 표준 상태 목록
PROJECT_STATUSES: Tuple[str, ...] = (
    "접수",
    "공사계획",
    "공사준비",
    "공사진행",
    "공사완료",
    "보고완료",
    "공사정산",
)
IN_PROGRESS_STATUSES = {"공사준비", "공사진행"}
COMPLETED_STATUSES = {"공사완료", "보고완료", "공사정산"}

STAGE_STATUSES: Tuple[str, ...] = ("", "요청", "진행", "완료")
COST_TYPES: Tuple[str, ...] = ("수탁", "비수탁", "보수")
REGIONS: Tuple[str, ...] = ("서울", "경기")

# 배관 / 연결 차수 구분 (주·야간 + 진행단계)
WORK_TYPES: Tuple[str, ...] = (
    "",
    "주·예정",
    "야·예정",
    "주/신청",
    "야/신청",
    "주/확정",
    "야/확정",
    "주/완료",
    "야/완료",
)

# 표준 4단계 공정 기본 항목 (코드, 대분류, 중분류, 이름)
# 필요 시 현업에서 자유롭게 추가 가능
DEFAULT_STAGES: Tuple[Tuple[str, str, str, str], ...] = (
    # ① 품의
    ("p_doc", "품의", "접수", "공문"),
    ("p_coop", "품의", "접수", "협조"),
    ("p_plan", "품의", "계획", "보고"),
    ("p_bill", "품의", "계획", "청구"),
    ("p_pay", "품의", "계획", "입금"),
    ("p_end_rpt", "품의", "완료", "보고"),
    ("p_refund", "품의", "완료", "환급"),
    # ② 인허가
    ("l_app", "인허가", "전공", "신청"),
    ("l_fee", "인허가", "전공", "납부"),
    ("l_ok", "인허가", "전공", "허가"),
    ("l_doc", "인허가", "착공", "서류"),
    ("l_direct", "인허가", "착공", "직접"),
    ("l_mill", "인허가", "착공", "평삭"),
    ("l_done", "인허가", "후공", "준공"),
    ("l_settle", "인허가", "후공", "정산"),
    # ③ 서류
    ("d_des", "서류", "전공", "설계"),
    ("d_cp", "서류", "전공", "방식"),
    ("d_con", "서류", "전공", "계약"),
    ("d_mat", "서류", "전공", "자재"),
    ("d_bp", "서류", "전공", "패스"),
    ("d_chk", "서류", "착공", "기검"),
    ("d_photo", "서류", "착공", "사진"),
    ("d_risk", "서류", "착공", "위험"),
    ("d_fin", "서류", "준공", "서류"),
    ("d_gis", "서류", "준공", "GIS"),
    ("d_hand", "서류", "준공", "인계"),
    ("d_mat_end", "서류", "준공", "자재"),
)

STAGE_LABEL_MAP: Dict[str, str] = {
    code: f"{grp} › {sub} › {name}" for code, grp, sub, name in DEFAULT_STAGES
}


def normalize_date(raw: object) -> str:
    """
    시트/엑셀에서 들어오는 다양한 날짜 형식을 'YYYY-MM-DD' 로 통일합니다.
    예: '26.12.09', '2026. 12. 19', '2026-12-09', 엑셀 숫자 46380 -> '2026-12-24'
    """
    if raw is None:
        return ""
    if isinstance(raw, datetime):
        return raw.strftime("%Y-%m-%d")
    if isinstance(raw, date):
        return raw.strftime("%Y-%m-%d")

    text = str(raw).strip()
    if not text:
        return ""

    # 엑셀 날짜 일련번호 (예: 46380 또는 46380.0)
    if re.fullmatch(r"\d{5}(?:\.0+)?", text):
        serial = int(float(text))
        dt = date(1899, 12, 30) + timedelta(days=serial)
        return dt.strftime("%Y-%m-%d")

    # 구분자 통일: '2026. 12. 19', '26.12.09', '2026/12/09', '2026-12-09'
    m = re.fullmatch(r"(\d{2,4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?", text)
    if not m:
        raise ValueError(f"날짜 형식을 이해할 수 없습니다: '{text}' (예: 2026-12-09 또는 26.12.09)")

    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if y < 100:
        y += 2000
    # 유효한 실제 날짜인지 확인 (예: 2월 30일 차단)
    return date(y, mo, d).strftime("%Y-%m-%d")


@dataclass
class ChangeEvent:
    """상태·일정이 바뀔 때 기록용으로 내보내는 변경 알림 객체."""
    project_id: str
    project_name: str
    field_key: str
    field_label: str
    old_value: str
    new_value: str
    actor: str = "안전지원팀"
    occurred_at: str = field(default_factory=lambda: datetime.now().strftime("%Y-%m-%d %H:%M:%S"))


@dataclass
class StageCell:
    """공종 칸 하나(예: 서류 › 전공 › 설계)의 상태와 파일 개수를 관리."""
    field_key: str
    status: str = ""
    file_count: int = 0

    def __post_init__(self) -> None:
        if self.status not in STAGE_STATUSES:
            raise ValueError(f"지원하지 않는 공종 상태입니다: '{self.status}'")
        if self.file_count < 0:
            raise ValueError("파일 개수는 0 이상이어야 합니다.")

    @property
    def display_text(self) -> str:
        """시트 표기 방식 그대로 출력 (예: '완료 (2)', '진행', '')."""
        if not self.status and self.file_count == 0:
            return ""
        if self.file_count > 0:
            prefix = self.status or "첨부"
            return f"{prefix} ({self.file_count})"
        return self.status

    def cycle_next(self) -> str:
        """빈칸 → 요청 → 진행 → 완료 → 빈칸 순환."""
        idx = STAGE_STATUSES.index(self.status)
        self.status = STAGE_STATUSES[(idx + 1) % len(STAGE_STATUSES)]
        return self.status


@dataclass
class WorkSchedule:
    """배관(1~10차) 또는 연결(1~5차) 차수별 일정 객체."""
    kind: str         # "배관" | "연결"
    round_no: int     # 배관: 1~10, 연결: 1~5
    start_date: str = ""
    end_date: str = ""
    work_type: str = ""

    def __post_init__(self) -> None:
        if self.kind not in ("배관", "연결"):
            raise ValueError("작업 종류는 '배관' 또는 '연결'이어야 합니다.")
        max_round = 10 if self.kind == "배관" else 5
        if not (1 <= self.round_no <= max_round):
            raise ValueError(f"{self.kind} 차수는 1~{max_round} 범위여야 합니다.")
        if self.work_type not in WORK_TYPES:
            raise ValueError(f"지원하지 않는 작업 구분입니다: '{self.work_type}'")

        self.start_date = normalize_date(self.start_date)
        self.end_date = normalize_date(self.end_date)
        if self.start_date and self.end_date and self.end_date < self.start_date:
            raise ValueError(f"종료일({self.end_date})이 시작일({self.start_date})보다 빠를 수 없습니다.")

    @property
    def field_key(self) -> str:
        prefix = "pipe" if self.kind == "배관" else "conn"
        return f"{prefix}_{self.round_no}"

    @property
    def label(self) -> str:
        return f"공사 › {self.kind} › {self.round_no}차"

    @property
    def is_empty(self) -> bool:
        return not (self.start_date or self.end_date or self.work_type)

    def to_dict(self) -> Dict[str, object]:
        return {
            "field_key": self.field_key,
            "kind": self.kind,
            "round_no": self.round_no,
            "start_date": self.start_date,
            "end_date": self.end_date,
            "work_type": self.work_type,
        }


@dataclass
class Project:
    """
    이설공사 1건의 중심 객체.
    다른 모든 블록(문서함·보안통로·서류검토·공사비·서류작성)이 이 객체에 붙습니다.
    """
    project_id: str
    major_group: str
    minor_group: str
    name: str
    code: str = ""
    cost_type: str = "수탁"
    region: str = "서울"
    status: str = "접수"
    recv_date: str = ""
    end_date: str = ""
    summary: str = ""
    sort_order: int = 0
    memo_count: int = 0
    stages: Dict[str, StageCell] = field(default_factory=dict)
    schedules: Dict[str, WorkSchedule] = field(default_factory=dict)
    _listeners: List[Callable[[ChangeEvent], None]] = field(default_factory=list, repr=False, compare=False)

    def __post_init__(self) -> None:
        self.name = self._clean_name(self.name)
        if not self.name:
            raise ValueError("공사명은 비어 있을 수 없습니다.")
        if self.cost_type not in COST_TYPES:
            raise ValueError(f"공사 구분은 {COST_TYPES} 중 하나여야 합니다.")
        if self.region not in REGIONS:
            raise ValueError(f"권역은 {REGIONS} 중 하나여야 합니다.")
        if self.status not in PROJECT_STATUSES:
            raise ValueError(f"진행상태는 {PROJECT_STATUSES} 중 하나여야 합니다.")
        self.recv_date = normalize_date(self.recv_date)
        self.end_date = normalize_date(self.end_date)

    @staticmethod
    def _clean_name(raw: str) -> str:
        """기존 시트 공사명 뒤에 붙던 '📝1', '(2)', '📎1' 배지를 제거한 순수 공사명 반환."""
        return re.sub(r"\s*(?:\(\d+\)|📎\d+|📝\d+)+$", "", str(raw or "")).strip()

    @property
    def display_name(self) -> str:
        return f"{self.name} 📝{self.memo_count}" if self.memo_count > 0 else self.name

    @property
    def is_in_progress(self) -> bool:
        return self.status in IN_PROGRESS_STATUSES

    @property
    def is_completed(self) -> bool:
        return self.status in COMPLETED_STATUSES

    def on_change(self, callback: Callable[[ChangeEvent], None]) -> None:
        """변경 시 외부 블록(예: 3번 기록/보안 통로)에 자동 알림을 보내기 위한 연결 고리."""
        self._listeners.append(callback)

    def _emit(self, field_key: str, field_label: str, old_val: str, new_val: str, actor: str) -> ChangeEvent:
        ev = ChangeEvent(
            project_id=self.project_id,
            project_name=self.name,
            field_key=field_key,
            field_label=field_label,
            old_value=old_val or "빈칸",
            new_value=new_val or "빈칸",
            actor=actor,
        )
        for fn in self._listeners:
            fn(ev)
        return ev

    def set_status(self, new_status: str, actor: str = "안전지원팀") -> ChangeEvent:
        if new_status not in PROJECT_STATUSES:
            raise ValueError(f"지원하지 않는 진행상태입니다: '{new_status}'")
        old = self.status
        self.status = new_status
        return self._emit("status", "진행상태", old, new_status, actor)

    def set_stage(self, field_key: str, new_status: str, actor: str = "안전지원팀", file_count: Optional[int] = None) -> ChangeEvent:
        prev = self.stages.get(field_key)
        old_val = prev.status if prev else ""
        cnt = file_count if file_count is not None else (prev.file_count if prev else 0)
        self.stages[field_key] = StageCell(field_key=field_key, status=new_status, file_count=cnt)
        label = STAGE_LABEL_MAP.get(field_key, field_key)
        return self._emit(field_key, label, old_val, new_status, actor)

    def set_schedule(
        self,
        kind: str,
        round_no: int,
        start_date: str = "",
        end_date: str = "",
        work_type: str = "",
        actor: str = "안전지원팀",
    ) -> ChangeEvent:
        new_sch = WorkSchedule(
            kind=kind,
            round_no=round_no,
            start_date=start_date,
            end_date=end_date,
            work_type=work_type,
        )
        prev = self.schedules.get(new_sch.field_key)
        old_summary = f"{prev.start_date}~{prev.end_date} ({prev.work_type})" if prev and not prev.is_empty else "빈칸"
        new_summary = f"{new_sch.start_date}~{new_sch.end_date} ({new_sch.work_type})" if not new_sch.is_empty else "빈칸"
        self.schedules[new_sch.field_key] = new_sch
        return self._emit(new_sch.field_key, new_sch.label, old_summary, new_summary, actor)

    def get_schedules(self, kind: Optional[str] = None) -> List[WorkSchedule]:
        items = [s for s in self.schedules.values() if not s.is_empty and (kind is None or s.kind == kind)]
        return sorted(items, key=lambda s: (0 if s.kind == "배관" else 1, s.round_no))

    def completion_rate(self) -> int:
        """등록된 공종 중 '완료' 비율(%)."""
        active = [c for c in self.stages.values() if c.status]
        if not active:
            return 0
        done = sum(1 for c in active if c.status == "완료")
        return round((done / len(active)) * 100)

    def to_dict(self) -> Dict[str, object]:
        return {
            "project_id": self.project_id,
            "major_group": self.major_group,
            "minor_group": self.minor_group,
            "name": self.name,
            "display_name": self.display_name,
            "code": self.code,
            "cost_type": self.cost_type,
            "region": self.region,
            "status": self.status,
            "recv_date": self.recv_date,
            "end_date": self.end_date,
            "summary": self.summary,
            "sort_order": self.sort_order,
            "memo_count": self.memo_count,
            "completion_rate": self.completion_rate(),
            "stages": {
                k: {"status": v.status, "file_count": v.file_count, "display": v.display_text}
                for k, v in self.stages.items()
            },
            "schedules": {k: v.to_dict() for k, v in self.schedules.items()},
        }
