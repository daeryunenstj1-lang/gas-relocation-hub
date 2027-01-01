"""
공급시설 이설공사 통합시스템 - 사내 웹서버 (app.py)

외부 패키지 설치 0개 (Python 기본 표준 라이브러리만 사용) → 보안 검토/사내 배포 용이
실행:
  python3 server/app.py
접속:
  http://localhost:8080
"""
from __future__ import annotations

import json
import os
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, urlparse

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BASE_DIR)
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from domain import ExportService
from repository import HubRepository

DB_PATH = os.path.join(ROOT_DIR, "data", "hub_demo.db")
WEB_INDEX = os.path.join(ROOT_DIR, "web", "index.html")
REPO = HubRepository(DB_PATH)


class HubHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        return  # Keep terminal output quiet

    def _send_json(self, payload: object, status: int = 200) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _send_bytes(self, content: bytes, content_type: str, download_name: str = "") -> None:
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        if download_name:
            self.send_header("Content-Disposition", f"attachment; filename*=UTF-8''{quote(download_name)}")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        qs = parse_qs(parsed.query)

        if path in ("/", "/index.html"):
            with open(WEB_INDEX, "rb") as f:
                self._send_bytes(f.read(), "text/html; charset=utf-8")
            return

        if path == "/api/health":
            self._send_json({"status": "ok", "mode": "internal_demo_sqlite", "oracle_schema": "db/oracle_schema.sql"})
            return

        if path == "/api/bootstrap":
            self._send_json(REPO.get_bootstrap())
            return

        if path == "/api/folders/tree":
            axis = qs.get("axis", ["project"])[0]
            scope = qs.get("scope", ["ALL"])[0]
            self._send_json({"tree": REPO.get_folder_tree(axis=axis, scope_filter=scope)})
            return

        if path == "/api/export/ics":
            boot = REPO.get_bootstrap()
            ics = ExportService.build_ics(boot["projects"]).encode("utf-8")
            self._send_bytes(ics, "text/calendar; charset=utf-8", "이설공사_일정_아웃룩용.ics")
            return

        if path == "/api/export/process.csv":
            boot = REPO.get_bootstrap()
            csv_data = ExportService.build_process_csv(boot["projects"]).encode("utf-8")
            self._send_bytes(csv_data, "text/csv; charset=utf-8", "공급시설_공정표_태핑공유용.csv")
            return

        if path == "/api/costs/summary":
            pid = qs.get("project_id", ["P001"])[0]
            ver = qs.get("version", ["초기설계"])[0]
            self._send_json(REPO.get_cost_summary(pid, ver))
            return

        self._send_json({"error": "Not found"}, 404)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json()

            if path == "/api/projects":
                self._send_json(REPO.create_project(body), 201)
                return
            if path == "/api/projects/move":
                self._send_json(REPO.move_project(body["project_id"], body.get("direction", "up")))
                return
            if path == "/api/progress":
                self._send_json(REPO.update_progress(body["project_id"], body["field_key"], body))
                return
            if path == "/api/templates":
                self._send_json(REPO.add_template(body.get("label", ""), body.get("group", "서류")), 201)
                return
            if path == "/api/files":
                res = REPO.add_file(body)
                self._send_json(res, 201 if res.get("allowed") else 403)
                return
            if path == "/api/files/toggle-scope":
                self._send_json(REPO.toggle_file_scope(body["file_id"]))
                return
            if path == "/api/gate/transfer":
                res = REPO.attempt_transfer(body)
                self._send_json(res, 200 if res.get("allowed") else 403)
                return
            if path == "/api/memos":
                self._send_json(REPO.add_memo(body), 201)
                return
            if path == "/api/reviews":
                self._send_json(REPO.update_review(body["review_id"], body["status"], body.get("note", "")))
                return
            if path == "/api/reviews/send-revision":
                self._send_json(REPO.send_revision_notice(body["project_id"]))
                return
            if path == "/api/costs":
                self._send_json(REPO.add_cost_item(body), 201)
                return
            if path == "/api/costs/update":
                self._send_json(REPO.update_cost_item(body["cost_id"], float(body["qty"]), float(body["unit_price"])))
                return
            if path == "/api/costs/delete":
                self._send_json(REPO.delete_cost_item(body["cost_id"]))
                return

            self._send_json({"error": "Not found"}, 404)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 400)


def main() -> None:
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), HubHandler)
    print(f"공급시설 이설공사 통합시스템 실행 중: http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버를 종료합니다.")


if __name__ == "__main__":
    main()
