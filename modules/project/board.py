"""
1번 블록 공정표 관리 객체 (ProjectBoard).

기존 구글 시트에서 수식(COUNTA/COUNTIFS)이 행 삽입 때 한 줄씩 밀리던 문제를
객체 자동 집계로 완전히 없애고, 필터·정렬·행 이동·맞바꾸기를 안전하게 처리합니다.
"""
from __future__ import annotations

from collections import OrderedDict
from typing import Dict, List, Optional

from .models import Project


class ProjectBoard:
    """여러 공사(Project)를 대구분 → 소구분 → 공사 계층으로 묶어 관리하는 공정표."""

    def __init__(self, projects: Optional[List[Project]] = None) -> None:
        self._projects: List[Project] = sorted(
            list(projects or []),
            key=lambda p: (p.sort_order, p.project_id),
        )
        self._reindex_sort_order()

    def _reindex_sort_order(self) -> None:
        for idx, p in enumerate(self._projects, start=1):
            p.sort_order = idx

    def all(self) -> List[Project]:
        return list(self._projects)

    def get(self, project_id: str) -> Optional[Project]:
        return next((p for p in self._projects if p.project_id == project_id), None)

    def add(self, project: Project) -> Project:
        if self.get(project.project_id) is not None:
            raise ValueError(f"이미 존재하는 공사 ID입니다: {project.project_id}")
        self._projects.append(project)
        self._reindex_sort_order()
        return project

    def remove(self, project_id: str) -> bool:
        before = len(self._projects)
        self._projects = [p for p in self._projects if p.project_id != project_id]
        if len(self._projects) == before:
            return False
        self._reindex_sort_order()
        return True

    def move_up(self, project_id: str) -> bool:
        idx = next((i for i, p in enumerate(self._projects) if p.project_id == project_id), -1)
        if idx <= 0:
            return False
        self._projects[idx - 1], self._projects[idx] = self._projects[idx], self._projects[idx - 1]
        self._reindex_sort_order()
        return True

    def move_down(self, project_id: str) -> bool:
        idx = next((i for i, p in enumerate(self._projects) if p.project_id == project_id), -1)
        if idx == -1 or idx >= len(self._projects) - 1:
            return False
        self._projects[idx], self._projects[idx + 1] = self._projects[idx + 1], self._projects[idx]
        self._reindex_sort_order()
        return True

    def swap(self, id_a: str, id_b: str) -> bool:
        ia = next((i for i, p in enumerate(self._projects) if p.project_id == id_a), -1)
        ib = next((i for i, p in enumerate(self._projects) if p.project_id == id_b), -1)
        if ia == -1 or ib == -1 or ia == ib:
            return False
        self._projects[ia], self._projects[ib] = self._projects[ib], self._projects[ia]
        self._reindex_sort_order()
        return True

    def filter(
        self,
        major_group: Optional[str] = None,
        region: Optional[str] = None,
        status: Optional[str] = None,
        cost_type: Optional[str] = None,
        keyword: str = "",
        allowed_project_ids: Optional[List[str]] = None,
    ) -> "ProjectBoard":
        """조건에 맞는 공사만 추린 새 ProjectBoard 반환 (협력사 1건 제한에도 사용)."""
        kw = keyword.strip().lower()
        allowed_set = set(allowed_project_ids) if allowed_project_ids is not None else None
        matched = []
        for p in self._projects:
            if allowed_set is not None and p.project_id not in allowed_set:
                continue
            if major_group and major_group != "ALL" and p.major_group != major_group:
                continue
            if region and region != "ALL" and p.region != region:
                continue
            if status and status != "ALL" and p.status != status:
                continue
            if cost_type and cost_type != "ALL" and p.cost_type != cost_type:
                continue
            if kw and kw not in f"{p.name} {p.code} {p.minor_group}".lower():
                continue
            matched.append(p)
        return ProjectBoard(matched)

    @staticmethod
    def _counts(items: List[Project]) -> Dict[str, int]:
        return {
            "total": len(items),
            "in_progress": sum(1 for p in items if p.is_in_progress),
            "completed": sum(1 for p in items if p.is_completed),
            "waiting": sum(1 for p in items if not p.is_in_progress and not p.is_completed),
        }

    def summary(self) -> Dict[str, int]:
        """상단 대시보드 전체 건수 자동 집계 (행 밀림 없음)."""
        return self._counts(self._projects)

    def grouped_tree(self) -> List[Dict[str, object]]:
        """
        대구분 → 소구분 → 개별 공사 계층 트리 + 각 단계별 자동 건수 집계 반환.
        기존 시트의 '대구분 소계 / 소구분 소계' 역할을 100% 정확하게 대체합니다.
        """
        majors: "OrderedDict[str, OrderedDict[str, List[Project]]]" = OrderedDict()
        for p in self._projects:
            majors.setdefault(p.major_group, OrderedDict()).setdefault(p.minor_group, []).append(p)

        result: List[Dict[str, object]] = []
        for major_name, minors in majors.items():
            major_all = [p for plist in minors.values() for p in plist]
            minor_nodes = []
            for minor_name, plist in minors.items():
                minor_nodes.append({
                    "minor_group": minor_name,
                    "counts": self._counts(plist),
                    "projects": [p.to_dict() for p in plist],
                })
            result.append({
                "major_group": major_name,
                "counts": self._counts(major_all),
                "minors": minor_nodes,
            })
        return result
