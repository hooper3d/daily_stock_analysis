# -*- coding: utf-8 -*-

from __future__ import annotations

from unittest.mock import Mock

import pytest
import requests

from data_provider.base import DataFetcherManager
from data_provider.cninfo_fetcher import CninfoAnnouncementFetcher, format_cninfo_announcements


class _Response:
    def __init__(self, payload, status_code: int = 200):
        self._payload = payload
        self.status_code = status_code

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise requests.HTTPError(f"status={self.status_code}")

    def json(self):
        return self._payload


def _session() -> Mock:
    session = Mock()
    session.get.return_value = _Response(
        {"stockList": [{"code": "600519", "orgId": "gssh0600519"}]}
    )
    session.post.return_value = _Response(
        {
            "announcements": [
                {
                    "secCode": "600519",
                    "announcementId": "a-1",
                    "announcementTitle": "贵州茅台<em>2026年半年度报告</em>",
                    "announcementTime": 1786723200000,
                    "adjunctUrl": "finalpage/2026-08-15/a-1.PDF",
                },
                {
                    "secCode": "600519",
                    "announcementId": "a-1",
                    "announcementTitle": "重复公告",
                    "announcementTime": 1786723200000,
                },
                {
                    "secCode": "000858",
                    "announcementId": "other-code",
                    "announcementTitle": "其他股票公告",
                    "announcementTime": 1786723200000,
                },
            ]
        }
    )
    return session


def test_cninfo_fetcher_normalizes_exact_stock_and_caches() -> None:
    CninfoAnnouncementFetcher.clear_shared_cache_for_tests()
    session = _session()
    fetcher = CninfoAnnouncementFetcher(session=session)

    first = fetcher.get_announcements("SH600519", limit=8)
    second = fetcher.get_announcements("600519", limit=8)

    assert first == second
    assert len(first) == 1
    assert first[0]["title"] == "贵州茅台2026年半年度报告"
    assert first[0]["category"] == "定期报告"
    assert first[0]["date"] == "2026-08-15"
    assert first[0]["source"] == "cninfo"
    assert first[0]["pdf_url"].endswith("a-1.PDF")
    assert session.get.call_count == 1
    assert session.post.call_count == 1


def test_cninfo_fetcher_rejects_non_a_share_code() -> None:
    fetcher = CninfoAnnouncementFetcher(session=_session())
    with pytest.raises(ValueError, match="six-digit A-share"):
        fetcher.get_announcements("AAPL")


def test_cninfo_fetcher_uses_stale_cache_when_refresh_fails() -> None:
    CninfoAnnouncementFetcher.clear_shared_cache_for_tests()
    session = _session()
    fetcher = CninfoAnnouncementFetcher(
        session=session,
        cache_ttl_seconds=0,
        stale_if_error_seconds=3600,
        min_request_interval_seconds=0,
    )
    first = fetcher.get_announcements("600519")
    with fetcher._cache_lock:
        cached_at, rows = fetcher._cache["600519"]
        fetcher._cache["600519"] = (cached_at - 1, rows)
    session.post.side_effect = requests.Timeout("timeout")

    second = fetcher.get_announcements("600519")

    assert second == first
    assert fetcher.get_cache_state("600519") == "stale"
    assert session.post.call_count == 2


def test_format_cninfo_announcements_only_renders_successful_rows() -> None:
    context = {
        "status": "ok",
        "announcements": [
            {"date": "2026-08-15", "category": "定期报告", "title": "2026年半年度报告"}
        ],
    }
    rendered = format_cninfo_announcements(context)
    assert rendered == "## 巨潮公告（官方披露）\n- 2026-08-15｜定期报告｜2026年半年度报告"
    assert format_cninfo_announcements({"status": "failed", "announcements": []}) is None
    assert format_cninfo_announcements(context, max_age_days=1) is None


def test_manager_announcement_context_is_fail_open() -> None:
    manager = DataFetcherManager.__new__(DataFetcherManager)
    manager._cninfo_announcement_fetcher = Mock(
        name="BrokenCninfo",
        get_announcements=Mock(side_effect=requests.Timeout("timeout")),
    )
    manager._cninfo_announcement_fetcher.name = "BrokenCninfo"

    context = manager.get_announcement_context("600519")

    assert context["status"] == "failed"
    assert context["announcements"] == []
    assert context["record_count"] == 0
    assert context["errors"] == ["timeout"]


def test_manager_exposes_stale_announcement_cache_as_usable_context() -> None:
    CninfoAnnouncementFetcher.clear_shared_cache_for_tests()
    session = _session()
    fetcher = CninfoAnnouncementFetcher(
        session=session,
        cache_ttl_seconds=0,
        stale_if_error_seconds=3600,
        min_request_interval_seconds=0,
    )
    manager = DataFetcherManager.__new__(DataFetcherManager)
    manager._cninfo_announcement_fetcher = fetcher
    assert manager.get_announcement_context("600519")["status"] == "ok"
    with fetcher._cache_lock:
        cached_at, rows = fetcher._cache["600519"]
        fetcher._cache["600519"] = (cached_at - 1, rows)
    session.post.side_effect = requests.Timeout("timeout")

    context = manager.get_announcement_context("600519")

    assert context["status"] == "ok"
    assert context["cache_status"] == "stale"
    assert context["record_count"] == 1
    assert context["errors"] == ["announcement_stale_cache"]


def test_manager_announcement_circuit_opens_after_repeated_failures() -> None:
    fetcher = Mock(
        name="BrokenCninfo",
        get_announcements=Mock(side_effect=requests.Timeout("timeout")),
    )
    fetcher.name = "BrokenCninfo"
    manager = DataFetcherManager.__new__(DataFetcherManager)
    manager._cninfo_announcement_fetcher = fetcher

    for _ in range(3):
        assert manager.get_announcement_context("600519")["status"] == "failed"
    context = manager.get_announcement_context("600519")

    assert context["status"] == "failed"
    assert context["source_chain"][0]["result"] == "circuit_open"
    assert fetcher.get_announcements.call_count == 3
