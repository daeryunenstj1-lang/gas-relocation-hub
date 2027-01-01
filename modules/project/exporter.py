"""
1번 블록 내보내기 객체 (ProjectExporter).

- 아웃룩(Outlook) 일정 파일(.ics) 생성 — 서울 / 경기 권역별 분리 내보내기 지원
- 태핑파트 공유용 엑셀(.csv) 생성 — 연결 1~5차 일정만 깔끔하게 추출
- 전체 공정표 엑셀(.csv) 생성 — 한글 깨짐 방지(UTF-8 BOM)
"""
from __future__ import annotations

from datetime import date, timedelta
from typing import List, Optional

from .models import DEFAULT_STAGES, Project


def _csv_escape(val: object) -> str:
    return '"' + str("" if val is None else val).replace('"', '""') + '"'


class ProjectExporter:
    """공사·공정 데이터를 아웃룩(.ics) 및 엑셀(.csv)로 내보내는 전용 객체."""

    @staticmethod
    def to_outlook_ics(projects: List[Project], region: Optional[str] = None) -> str:
        """
        Outlook에서 바로 열 수 있는 .ics 일정 파일 문자열 생성.
        ICS 종일 일정 규격(RFC 5545)에 맞춰 종료일 +1일(DTEND exclusive)로 정확히 계산합니다.
        """
        lines = [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "PRODID:-//GasRelocationHub//Block1//KO",
            "CALSCALE:GREGORIAN",
        ]
        for p in projects:
            if region and region != "ALL" and p.region != region:
                continue
            for sch in p.get_schedules():
                if not sch.start_date:
                    continue
                s_dt = date.fromisoformat(sch.start_date)
                e_dt = date.fromisoformat(sch.end_date or sch.start_date) + timedelta(days=1)
                tag = sch.work_type or "예정"
                lines.extend([
                    "BEGIN:VEVENT",
                    f"UID:{p.project_id}-{sch.field_key}@gas-relocation-hub",
                    f"DTSTART;VALUE=DATE:{s_dt.strftime('%Y%m%d')}",
                    f"DTEND;VALUE=DATE:{e_dt.strftime('%Y%m%d')}",
                    f"SUMMARY:[{p.region}/{tag}] {p.name} ({sch.kind} {sch.round_no}차)",
                    f"DESCRIPTION:공사코드 {p.code or '-'} / 구분 {p.cost_type} / 진행상태 {p.status}",
                    "END:VEVENT",
                ])
        lines.append("END:VCALENDAR")
        return "\r\n".join(lines)

    @staticmethod
    def to_tapping_csv(projects: List[Project], region: Optional[str] = None) -> str:
        """
        태핑파트 공유 전용 CSV (연결 1~5차 일정 중심).
        기존 Apps Script의 TappingBridge 역할을 외부 클라우드 없이 대체합니다.
        """
        header = [
            "권역", "대구분", "소구분", "공사명", "공사코드", "진행상태",
            "연결차수", "시작일", "종료일", "구분(주/야·상태)",
        ]
        lines = [",".join(_csv_escape(h) for h in header)]
        for p in projects:
            if region and region != "ALL" and p.region != region:
                continue
            for sch in p.get_schedules(kind="연결"):
                lines.append(",".join(_csv_escape(v) for v in [
                    p.region, p.major_group, p.minor_group, p.name, p.code, p.status,
                    f"연결 {sch.round_no}차", sch.start_date, sch.end_date, sch.work_type,
                ]))
        return "\ufeff" + "\n".join(lines)

    @staticmethod
    def to_full_board_csv(projects: List[Project]) -> str:
        """전체 공정표 엑셀 호환 CSV 생성."""
        stage_cols = [(code, f"{grp}_{name}") for code, grp, _, name in DEFAULT_STAGES]
        header = (
            ["번호", "대구분", "소구분", "공사명", "공사코드", "구분", "권역", "접수일", "종료일", "진행상태"]
            + [label for _, label in stage_cols]
            + ["배관1차_시작", "배관1차_종료", "배관1차_구분", "연결1차_시작", "연결1차_종료", "연결1차_구분"]
        )
        lines = [",".join(_csv_escape(h) for h in header)]
        for idx, p in enumerate(projects, start=1):
            p1 = p.schedules.get("pipe_1")
            c1 = p.schedules.get("conn_1")
            row_vals: List[object] = [
                idx, p.major_group, p.minor_group, p.display_name, p.code,
                p.cost_type, p.region, p.recv_date, p.end_date, p.status,
            ]
            for code, _ in stage_cols:
                cell = p.stages.get(code)
                row_vals.append(cell.display_text if cell else "")
            row_vals.extend([
                p1.start_date if p1 else "", p1.end_date if p1 else "", p1.work_type if p1 else "",
                c1.start_date if c1 else "", c1.end_date if c1 else "", c1.work_type if c1 else "",
            ])
            lines.append(",".join(_csv_escape(v) for v in row_vals))
        return "\ufeff" + "\n".join(lines)
