# -*- coding: utf-8 -*-
"""Persistence access for asynchronous analysis task lifecycle state."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import desc, select, update

from src.storage import AnalysisTaskRecord, DatabaseManager


class AnalysisTaskRepository:
    """Store and restore lightweight task state without persisting report payloads."""

    _INFLIGHT_STATUSES = ("pending", "processing", "cancel_requested")

    def __init__(self, db_manager: Optional[DatabaseManager] = None):
        self.db = db_manager or DatabaseManager.get_instance()

    def upsert(self, task: Any) -> None:
        fields = task.to_persistence_dict()
        skills = fields.pop("skills", None)
        fields["skills_json"] = json.dumps(skills, ensure_ascii=False) if skills is not None else None
        fields["updated_at"] = datetime.now()

        with self.db.get_session() as session:
            row = session.get(AnalysisTaskRecord, fields["task_id"])
            if row is None:
                session.add(AnalysisTaskRecord(**fields))
            else:
                for key, value in fields.items():
                    setattr(row, key, value)
            session.commit()

    def get(self, task_id: str) -> Optional[Dict[str, Any]]:
        with self.db.get_session() as session:
            row = session.get(AnalysisTaskRecord, task_id)
            return self._serialize(row) if row is not None else None

    def list_recent(self, limit: int = 100) -> List[Dict[str, Any]]:
        safe_limit = max(1, min(int(limit), 500))
        with self.db.get_session() as session:
            rows = session.execute(
                select(AnalysisTaskRecord)
                .order_by(desc(AnalysisTaskRecord.created_at))
                .limit(safe_limit)
            ).scalars().all()
            return [self._serialize(row) for row in rows]

    def reconcile_inflight(self, *, message: str, error: str) -> int:
        completed_at = datetime.now()
        with self.db.get_session() as session:
            result = session.execute(
                update(AnalysisTaskRecord)
                .where(AnalysisTaskRecord.status.in_(self._INFLIGHT_STATUSES))
                .values(
                    status="interrupted",
                    message=message,
                    error=error,
                    completed_at=completed_at,
                    updated_at=completed_at,
                )
            )
            session.commit()
            return int(result.rowcount or 0)

    def delete(self, task_id: str) -> None:
        with self.db.get_session() as session:
            row = session.get(AnalysisTaskRecord, task_id)
            if row is not None:
                session.delete(row)
                session.commit()

    @staticmethod
    def _serialize(row: AnalysisTaskRecord) -> Dict[str, Any]:
        skills = None
        if row.skills_json:
            try:
                parsed = json.loads(row.skills_json)
                if isinstance(parsed, list):
                    skills = [str(item) for item in parsed]
            except (TypeError, ValueError):
                skills = None
        return {
            "task_id": row.task_id,
            "trace_id": row.trace_id or row.task_id,
            "stock_code": row.stock_code,
            "stock_name": row.stock_name,
            "status": row.status,
            "progress": row.progress,
            "message": row.message,
            "error": row.error,
            "report_type": row.report_type,
            "analysis_phase": row.analysis_phase,
            "created_at": row.created_at,
            "started_at": row.started_at,
            "completed_at": row.completed_at,
            "original_query": row.original_query,
            "selection_source": row.selection_source,
            "query_source": row.query_source,
            "skills": skills,
            "report_language": row.report_language,
            "region": row.region,
        }
