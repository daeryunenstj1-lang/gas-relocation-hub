"""1번 블록(공사·공정) 전체 단위 테스트."""
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from modules.project import (
    ChangeEvent,
    Project,
    ProjectBoard,
    ProjectExporter,
    SQLiteProjectRepository,
    StageCell,
    WorkSchedule,
    normalize_date,
)


class TestBlock1Project(unittest.TestCase):
    def test_date_normalization_fixes_sheet_mixed_formats(self):
        self.assertEqual(normalize_date("26.12.09"), "2026-12-09")
        self.assertEqual(normalize_date("2026. 12. 19"), "2026-12-19")
        self.assertEqual(normalize_date("2026/1/5"), "2026-01-05")
        self.assertEqual(normalize_date("46380.0"), "2026-12-24")  # Excel serial
        self.assertEqual(normalize_date(""), "")
        with self.assertRaises(ValueError):
            normalize_date("2026-02-30")

    def test_work_schedule_validation(self):
        s = WorkSchedule("연결", 1, "26.12.28", "26.12.29", "야/신청")
        self.assertEqual(s.field_key, "conn_1")
        self.assertEqual(s.start_date, "2026-12-28")
        # 종료일이 시작일보다 빠르면 차단
        with self.assertRaises(ValueError):
            WorkSchedule("배관", 1, "2026-12-20", "2026-12-10", "주/확정")
        # 연결은 5차까지만 허용
        with self.assertRaises(ValueError):
            WorkSchedule("연결", 6, "2026-12-20", "2026-12-21", "주/확정")

    def test_stage_cell_badge_and_cycle(self):
        c = StageCell("d_des", "완료", file_count=2)
        self.assertEqual(c.display_text, "완료 (2)")
        c2 = StageCell("d_des", "")
        self.assertEqual(c2.cycle_next(), "요청")
        self.assertEqual(c2.cycle_next(), "진행")
        self.assertEqual(c2.cycle_next(), "완료")
        self.assertEqual(c2.cycle_next(), "")

    def test_project_clean_name_and_change_events(self):
        events = []
        p = Project("P1", "2. 서울(대규모)", "1) 샘플 A구역", "샘플 A구역 본관 이설공사 📝2", code="EX-26-001")
        self.assertEqual(p.name, "샘플 A구역 본관 이설공사")
        p.on_change(lambda ev: events.append(ev))

        p.set_status("공사진행", actor="박담당")
        p.set_stage("d_des", "완료", actor="박담당", file_count=2)
        p.set_schedule("연결", 1, "26.12.28", "26.12.29", "야/신청", actor="박담당")

        self.assertEqual(len(events), 3)
        self.assertIsInstance(events[0], ChangeEvent)
        self.assertEqual(events[0].old_value, "접수")
        self.assertEqual(events[0].new_value, "공사진행")
        self.assertEqual(events[1].field_label, "서류 › 전공 › 설계")
        self.assertEqual(p.completion_rate(), 100)

    def test_board_hierarchy_counts_reorder_and_contractor_scope(self):
        p1 = Project("P1", "2. 서울(대규모)", "1) A구역", "A 본관", status="공사진행", region="서울")
        p2 = Project("P2", "2. 서울(대규모)", "1) A구역", "A 정압기", status="공사완료", region="서울")
        p3 = Project("P3", "3. 경기(대규모)", "1) B도로", "B 공급관", status="접수", region="경기")
        board = ProjectBoard([p1, p2, p3])

        # 전체 집계 정확성
        self.assertEqual(board.summary(), {"total": 3, "in_progress": 1, "completed": 1, "waiting": 1})

        # 계층 트리 소계 정확성 (행 밀림 없음)
        tree = board.grouped_tree()
        self.assertEqual(len(tree), 2)
        self.assertEqual(tree[0]["counts"], {"total": 2, "in_progress": 1, "completed": 1, "waiting": 0})

        # 행 이동 & 맞바꾸기
        self.assertTrue(board.move_up("P2"))
        self.assertEqual([p.project_id for p in board.all()], ["P2", "P1", "P3"])
        self.assertTrue(board.swap("P2", "P3"))
        self.assertEqual([p.project_id for p in board.all()], ["P3", "P1", "P2"])

        # 협력사 1건 전용 필터
        contractor_view = board.filter(allowed_project_ids=["P1"])
        self.assertEqual([p.project_id for p in contractor_view.all()], ["P1"])

    def test_sqlite_repository_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = SQLiteProjectRepository(os.path.join(tmp, "block1.db"))
            p = Project("P100", "2. 서울(대규모)", "1) 샘플 A구역", "샘플 본관", code="EX-100", region="서울")
            p.set_stage("d_des", "완료", file_count=3)
            p.set_schedule("배관", 1, "26.12.10", "26.12.14", "주/확정")
            p.set_schedule("연결", 1, "26.12.28", "26.12.29", "야/신청")
            repo.save(p)

            loaded = repo.find_by_id("P100")
            self.assertIsNotNone(loaded)
            self.assertEqual(loaded.name, "샘플 본관")
            self.assertEqual(loaded.stages["d_des"].display_text, "완료 (3)")
            self.assertEqual(loaded.schedules["conn_1"].work_type, "야/신청")

            board = repo.load_board()
            self.assertEqual(board.summary()["total"], 1)
            self.assertTrue(repo.delete("P100"))
            self.assertIsNone(repo.find_by_id("P100"))

    def test_exporters_ics_tapping_and_full_csv(self):
        p1 = Project("P1", "2. 서울(대규모)", "1) A구역", "A 본관", code="EX-01", region="서울", status="공사진행")
        p1.set_stage("d_des", "완료", file_count=1)
        p1.set_schedule("연결", 1, "26.12.28", "26.12.29", "야/신청")
        p2 = Project("P2", "3. 경기(대규모)", "1) B도로", "B 공급관", code="EX-02", region="경기", status="공사준비")
        p2.set_schedule("연결", 1, "27.01.05", "27.01.06", "주/확정")

        # 서울 권역만 Outlook ICS 추출 (DTEND는 12/29 + 1일 = 20261230)
        ics_seoul = ProjectExporter.to_outlook_ics([p1, p2], region="서울")
        self.assertIn("DTSTART;VALUE=DATE:20261228", ics_seoul)
        self.assertIn("DTEND;VALUE=DATE:20261230", ics_seoul)
        self.assertIn("A 본관", ics_seoul)
        self.assertNotIn("B 공급관", ics_seoul)

        # 태핑파트 공유 CSV
        tap_csv = ProjectExporter.to_tapping_csv([p1, p2])
        self.assertIn("연결 1차", tap_csv)
        self.assertIn("야/신청", tap_csv)
        self.assertIn("B 공급관", tap_csv)

        # 전체 공정표 CSV
        full_csv = ProjectExporter.to_full_board_csv([p1, p2])
        self.assertIn("완료 (1)", full_csv)
        self.assertIn("EX-01", full_csv)


if __name__ == "__main__":
    unittest.main(verbosity=2)
