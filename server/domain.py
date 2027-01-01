"""
공급시설 이설공사 통합시스템 - 객체지향(OOP) 핵심 업무 모델 (domain.py)

모든 업무 규칙을 한 곳에 모아, 나중에 저장소(SQLite → Oracle)나
화면(웹/엑셀/아웃룩)이 바뀌어도 핵심 로직은 그대로 유지되도록 설계했습니다.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Dict, List, Tuple


ALLOWED_EXTENSIONS = {"pdf", "xlsx", "xls", "csv", "jpg", "jpeg", "png", "dwg", "dxf", "hwp", "hwpx"}
BLOCKED_EXTENSIONS = {"exe", "bat", "cmd", "js", "vbs", "ps1", "msi", "sh"}
MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024  # 50MB


@dataclass
class GateDecision:
    """2층 사외 데이터 자동 통로 판별 결과."""
    allowed: bool
    result_code: str   # AUTO_PASS | AUTO_BLOCK | SHARE_LOG
    result_label: str  # 자동 통과 | 자동 차단 | 자동 공유
    reason: str


class ExternalGatePolicy:
    """
    사외 데이터 이동 자동 규칙 (승인 버튼 병목 제거용).

    - 초록(자동 통과 + 기록): 허용된 확장자, 사외공유 가능(SHARED), 단건/공사별 자료
    - 빨강(자동 차단 + 기록): 사내용(INTERNAL), 일괄 대량 다운로드, 실행파일, 용량 초과
    """

    @staticmethod
    def evaluate_transfer(
        file_name: str,
        scope_type: str,
        direction: str = "사내→사외",
        is_bulk: bool = False,
        file_size_bytes: int = 0,
    ) -> GateDecision:
        if is_bulk:
            return GateDecision(
                allowed=False,
                result_code="AUTO_BLOCK",
                result_label="자동 차단",
                reason="전체 폴더/다건 일괄 다운로드 차단 정책",
            )

        ext = file_name.rsplit(".", 1)[-1].lower() if "." in file_name else ""
        if ext in BLOCKED_EXTENSIONS or (ext and ext not in ALLOWED_EXTENSIONS):
            return GateDecision(
                allowed=False,
                result_code="AUTO_BLOCK",
                result_label="자동 차단",
                reason=f"허용되지 않은 파일 형식(.{ext or '없음'})",
            )

        if file_size_bytes > MAX_FILE_SIZE_BYTES:
            return GateDecision(
                allowed=False,
                result_code="AUTO_BLOCK",
                result_label="자동 차단",
                reason="단일 파일 허용 용량(50MB) 초과",
            )

        if direction == "사내→사외" and scope_type == "INTERNAL":
            return GateDecision(
                allowed=False,
                result_code="AUTO_BLOCK",
                result_label="자동 차단",
                reason="사내용 기밀 문서(품의·결재·내부메모) 반출 차단 규칙",
            )

        return GateDecision(
            allowed=True,
            result_code="AUTO_PASS",
            result_label="자동 통과",
            reason="허용된 현장 공유 자료 (자동 통과 및 이동 기록 저장)",
        )


class FolderMatrix2D:
    """
    2차원 폴더트리 계산기.
    실제 파일은 사내 저장소 1곳에만 저장하고,
    보기 방향(공사별 ↔ 공종별)만 자유롭게 바꿔서 묶어 보여줍니다.
    """

    @staticmethod
    def build_tree(
        projects: List[Dict],
        templates: List[Dict],
        files: List[Dict],
        axis: str = "project",
        scope_filter: str = "ALL",
    ) -> List[Dict]:
        visible = [
            f for f in files
            if scope_filter == "ALL" or f.get("scope_type") == scope_filter
        ]

        if axis == "stage":
            tree = []
            for st in templates:
                sid = st["stage_id"]
                st_files = [f for f in visible if f["stage_id"] == sid]
                children = []
                for p in projects:
                    pid = p["project_id"]
                    cnt = sum(1 for f in st_files if f["project_id"] == pid)
                    if cnt:
                        children.append({
                            "key": f"SP:{sid}:{pid}",
                            "label": p["project_name"],
                            "count": cnt,
                        })
                tree.append({
                    "key": f"S:{sid}",
                    "label": st["stage_label"],
                    "count": len(st_files),
                    "children": children,
                })
            return tree

        tree = []
        for p in projects:
            pid = p["project_id"]
            p_files = [f for f in visible if f["project_id"] == pid]
            children = []
            for st in templates:
                sid = st["stage_id"]
                cnt = sum(1 for f in p_files if f["stage_id"] == sid)
                if cnt:
                    children.append({
                        "key": f"PS:{pid}:{sid}",
                        "label": st["stage_label"],
                        "count": cnt,
                    })
            tree.append({
                "key": f"P:{pid}",
                "label": p["project_name"],
                "count": len(p_files),
                "children": children,
            })
        return tree


class CostEstimator:
    """수탁·비수탁·보수 공사비 집계 및 초기 설계 대비 증감 계산."""

    @staticmethod
    def summarize(items: List[Dict], base_items: List[Dict] | None = None) -> Dict:
        def _calc(rows: List[Dict]) -> Tuple[float, float, float]:
            mat = lab = exp = 0.0
            for r in rows:
                amt = float(r.get("qty") or 0) * float(r.get("unit_price") or 0)
                cat = r.get("cost_category", "")
                if cat == "자재비":
                    mat += amt
                elif cat == "노무비":
                    lab += amt
                else:
                    exp += amt
            return mat, lab, exp

        mat, lab, exp = _calc(items)
        total = mat + lab + exp
        base_total = sum(_calc(base_items)) if base_items is not None else total
        return {
            "material": mat,
            "labor": lab,
            "expense": exp,
            "total": total,
            "diff_from_base": total - base_total,
        }


class ExportService:
    """Outlook 일정(.ics) 및 태핑파트/부서 공유용 엑셀(.csv) 내보내기."""

    @staticmethod
    def build_ics(projects: List[Dict]) -> str:
        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//GasRelocationHub//Internal//KO",
        ]
        for p in projects:
            progress = p.get("progress", {})
            for field_key, label in [("pipe_1", "배관1차"), ("conn_1", "연결1차(태핑)")]:
                cell = progress.get(field_key) or {}
                start = (cell.get("start_date") or "").strip()
                if not start:
                    continue
                end = (cell.get("end_date") or start).strip()
                ds = start.replace("-", "").replace(".", "")
                de = end.replace("-", "").replace(".", "")
                if len(ds) == 6:
                    ds = "20" + ds
                if len(de) == 6:
                    de = "20" + de
                work_type = cell.get("work_type") or "예정"
                lines.extend([
                    "BEGIN:VEVENT",
                    f"UID:{p['project_id']}-{field_key}@gas-relocation-hub",
                    f"DTSTART;VALUE=DATE:{ds}",
                    f"DTEND;VALUE=DATE:{de}",
                    f"SUMMARY:[{p['region']}/{work_type}] {p['project_name']} - {label}",
                    f"DESCRIPTION:공사코드 {p.get('project_code') or '-'} / 구분 {p.get('cost_type') or '수탁'}",
                    "END:VEVENT",
                ])
        lines.append("END:VCALENDAR")
        return "\r\n".join(lines)

    @staticmethod
    def build_process_csv(projects: List[Dict]) -> str:
        header = [
            "공사코드", "대구분", "소구분", "공사명", "권역", "공사구분", "진행상태",
            "배관1차_시작", "배관1차_종료", "배관1차_구분",
            "연결1차_시작", "연결1차_종료", "연결1차_구분",
        ]

        def _esc(val: object) -> str:
            return '"' + str(val if val is not None else "").replace('"', '""') + '"'

        rows = [",".join(_esc(h) for h in header)]
        for p in projects:
            pr = p.get("progress", {})
            p1 = pr.get("pipe_1") or {}
            c1 = pr.get("conn_1") or {}
            rows.append(",".join(_esc(v) for v in [
                p.get("project_code", ""),
                p.get("major_group", ""),
                p.get("minor_group", ""),
                p.get("project_name", ""),
                p.get("region", ""),
                p.get("cost_type", ""),
                p.get("status", ""),
                p1.get("start_date", ""), p1.get("end_date", ""), p1.get("work_type", ""),
                c1.get("start_date", ""), c1.get("end_date", ""), c1.get("work_type", ""),
            ]))
        return "\ufeff" + "\n".join(rows)
