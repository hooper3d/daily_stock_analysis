# -*- coding: utf-8 -*-
"""Regression tests for durable analysis task lifecycle state."""

from concurrent.futures import Future
from datetime import datetime
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from api.v1.endpoints.analysis import get_analysis_status
from src.repositories.analysis_task_repo import AnalysisTaskRepository
from src.services.task_queue import AnalysisTaskQueue, TaskInfo, TaskStatus
from src.storage import DatabaseManager


class _MemoryTaskRepository:
    def __init__(self, rows=None):
        self.rows = {row["task_id"]: dict(row) for row in (rows or [])}
        self.saved = []

    def reconcile_inflight(self, *, message, error):
        count = 0
        for row in self.rows.values():
            if row["status"] in {"pending", "processing", "cancel_requested"}:
                row.update(status="interrupted", message=message, error=error, completed_at=datetime.now())
                count += 1
        return count

    def list_recent(self, limit=100):
        return list(self.rows.values())[:limit]

    def upsert(self, task):
        payload = task.to_persistence_dict()
        self.rows[task.task_id] = payload
        self.saved.append(payload)

    def delete(self, task_id):
        self.rows.pop(task_id, None)


def _task_row(*, task_id="task-restart", status="processing"):
    return {
        "task_id": task_id,
        "trace_id": task_id,
        "stock_code": "600519",
        "stock_name": "贵州茅台",
        "status": status,
        "progress": 48,
        "message": "正在生成报告",
        "error": None,
        "report_type": "detailed",
        "analysis_phase": "intraday",
        "created_at": datetime(2026, 8, 18, 10, 0, 0),
        "started_at": datetime(2026, 8, 18, 10, 0, 1),
        "completed_at": None,
        "original_query": "茅台",
        "selection_source": "manual",
        "query_source": "api",
        "skills": None,
        "report_language": "zh",
        "region": None,
    }


def test_repository_reconciles_inflight_task_after_restart():
    DatabaseManager.reset_instance()
    try:
        db = DatabaseManager(db_url="sqlite:///:memory:")
        repo = AnalysisTaskRepository(db)
        task_fields = _task_row()
        task_fields["status"] = TaskStatus(task_fields["status"])
        repo.upsert(TaskInfo(**task_fields))

        changed = repo.reconcile_inflight(
            message="任务因服务重启中断",
            error="服务重启时任务仍在执行，请重新提交分析",
        )

        restored = repo.get("task-restart")
        assert changed == 1
        assert restored is not None
        assert restored["status"] == "interrupted"
        assert restored["completed_at"] is not None
        assert "重新提交" in restored["error"]
    finally:
        DatabaseManager.reset_instance()


def test_queue_restores_interrupted_task_and_persists_new_progress():
    original = AnalysisTaskQueue._instance
    AnalysisTaskQueue._instance = None
    queue = AnalysisTaskQueue(max_workers=1)
    repository = _MemoryTaskRepository([_task_row()])
    queue._executor = SimpleNamespace(submit=lambda *_args, **_kwargs: Future())
    try:
        queue.enable_persistence(repository)

        restored = queue.get_task("task-restart")
        assert restored is not None
        assert restored.status == TaskStatus.INTERRUPTED
        assert "重新提交" in (restored.error or "")

        submitted = queue.submit_task("000858")
        assert repository.saved[-1]["status"] == "pending"

        queue.update_task_progress(submitted.task_id, 55, "正在生成报告")
        assert repository.saved[-1]["progress"] == 55
        assert repository.saved[-1]["message"] == "正在生成报告"
    finally:
        AnalysisTaskQueue._instance = original


def test_completed_task_without_result_or_history_is_not_reported_as_success():
    task = TaskInfo(
        task_id="task-no-report",
        stock_code="300037",
        stock_name="新宙邦",
        status=TaskStatus.COMPLETED,
        progress=100,
        result=None,
        message="分析完成",
    )
    queue = MagicMock()
    queue.get_task.return_value = task
    db = MagicMock()
    db.get_analysis_history.return_value = []

    with patch("api.v1.endpoints.analysis.get_task_queue", return_value=queue), patch(
        "src.storage.DatabaseManager.get_instance",
        return_value=db,
    ):
        response = get_analysis_status("task-no-report")

    assert response.status.value == "failed"
    assert response.result is None
    assert "报告结果不可用" in (response.error or "")
