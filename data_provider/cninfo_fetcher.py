# -*- coding: utf-8 -*-
"""CNInfo announcement data source for A-share analysis.

Derived in part from ``simonlin1212/a-stock-data`` SKILL.md revision
``4e06e5be7a76039ba2c7e723d48ae47e0646077c`` (Apache-2.0), then modified
for DSA's normalized context, caching, diagnostics, and fail-open contracts.
"""

from __future__ import annotations

import html
import re
import time
from datetime import datetime, timedelta, timezone
from threading import RLock
from typing import Any, Dict, List, Mapping, Optional
from zoneinfo import ZoneInfo

import requests

from .base import normalize_stock_code


_CNINFO_MAP_URL = "https://www.cninfo.com.cn/new/data/szse_stock.json"
_CNINFO_QUERY_URL = "https://www.cninfo.com.cn/new/hisAnnouncement/query"
_CNINFO_DETAIL_URL = "https://www.cninfo.com.cn/new/disclosure/detail?annoId={}"
_CNINFO_PDF_BASE_URL = "https://static.cninfo.com.cn/"
_TITLE_TAG_RE = re.compile(r"<[^>]+>")
_SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")


def _clean_title(value: Any) -> str:
    text = html.unescape(str(value or ""))
    return " ".join(_TITLE_TAG_RE.sub("", text).split())


def _announcement_date(value: Any) -> str:
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value / 1000, tz=timezone.utc).astimezone(_SHANGHAI_TZ).date().isoformat()
    return str(value or "").strip()[:10]


def _announcement_category(title: str, upstream_type: Any = None) -> str:
    explicit = str(upstream_type or "").strip()
    if explicit:
        return explicit
    rules = (
        ("风险事项", ("立案", "处罚", "诉讼", "仲裁", "退市", "风险提示", "质押", "冻结", "减持")),
        ("定期报告", ("年度报告", "半年度报告", "季度报告", "年报", "半年报", "季报")),
        ("业绩披露", ("业绩预告", "业绩快报", "盈利预测", "业绩说明会")),
        ("权益分派", ("权益分派", "利润分配", "分红", "派息")),
        ("资本运作", ("回购", "增持", "并购", "重组", "重大资产", "定向增发")),
        ("经营事项", ("重大合同", "中标", "投资", "项目进展", "经营情况")),
        ("公司治理", ("董事会", "监事会", "股东大会", "独立董事", "公司章程")),
    )
    for category, keywords in rules:
        if any(keyword in title for keyword in keywords):
            return category
    return "其他公告"


class CninfoAnnouncementFetcher:
    """Fetch and normalize official CNInfo announcements with process-local caching."""

    name = "CninfoAnnouncementFetcher"
    _org_map: Dict[str, str] = {}
    _org_map_loaded_at = 0.0
    _org_map_lock = RLock()

    def __init__(
        self,
        *,
        session: Optional[requests.Session] = None,
        timeout_seconds: float = 6.0,
        cache_ttl_seconds: float = 900.0,
        stale_if_error_seconds: float = 21600.0,
        max_cache_entries: int = 256,
        min_request_interval_seconds: float = 0.5,
    ) -> None:
        self._session = session or requests.Session()
        self._timeout_seconds = max(0.5, float(timeout_seconds))
        self._cache_ttl_seconds = max(0.0, float(cache_ttl_seconds))
        self._stale_if_error_seconds = max(0.0, float(stale_if_error_seconds))
        self._max_cache_entries = max(1, int(max_cache_entries))
        self._min_request_interval_seconds = max(0.0, float(min_request_interval_seconds))
        self._cache: Dict[str, tuple[float, List[Dict[str, Any]]]] = {}
        self._cache_state: Dict[str, str] = {}
        self._cache_lock = RLock()
        self._request_lock = RLock()
        self._next_request_at = 0.0
        self._headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            ),
            "Referer": "https://www.cninfo.com.cn/new/disclosure",
        }

    @classmethod
    def clear_shared_cache_for_tests(cls) -> None:
        with cls._org_map_lock:
            cls._org_map = {}
            cls._org_map_loaded_at = 0.0

    def _load_org_map(self) -> Dict[str, str]:
        now = time.monotonic()
        with self._org_map_lock:
            if self._org_map and now - self._org_map_loaded_at < 86400:
                return dict(self._org_map)
            response = self._session.get(
                _CNINFO_MAP_URL,
                headers=self._headers,
                timeout=self._timeout_seconds,
            )
            response.raise_for_status()
            payload = response.json()
            stock_list = payload.get("stockList") if isinstance(payload, Mapping) else None
            if not isinstance(stock_list, list):
                raise ValueError("CNInfo stock map response is invalid")
            org_map = {
                str(item.get("code") or "").strip(): str(item.get("orgId") or "").strip()
                for item in stock_list
                if isinstance(item, Mapping) and item.get("code") and item.get("orgId")
            }
            if not org_map:
                raise ValueError("CNInfo stock map is empty")
            self.__class__._org_map = org_map
            self.__class__._org_map_loaded_at = now
            return dict(org_map)

    @staticmethod
    def _fallback_org_id(code: str) -> str:
        if code.startswith("6"):
            return f"gssh0{code}"
        if code.startswith(("4", "8", "9")):
            return f"gsbj0{code}"
        return f"gssz0{code}"

    def _org_id(self, code: str) -> str:
        try:
            return self._load_org_map().get(code) or self._fallback_org_id(code)
        except (requests.RequestException, ValueError, TypeError):
            return self._fallback_org_id(code)

    def _cached_rows(
        self,
        code: str,
        limit: int,
        *,
        allow_stale: bool,
    ) -> Optional[List[Dict[str, Any]]]:
        now = time.monotonic()
        with self._cache_lock:
            cached = self._cache.get(code)
            if cached is None:
                return None
            age = now - cached[0]
            stale_max_age = self._cache_ttl_seconds + self._stale_if_error_seconds
            if age > stale_max_age:
                self._cache.pop(code, None)
                self._cache_state.pop(code, None)
                return None
            if not allow_stale and age > self._cache_ttl_seconds:
                return None
            return [dict(item) for item in cached[1][:limit]]

    def get_cached_announcements(
        self,
        stock_code: str,
        *,
        limit: int = 10,
        allow_stale: bool = True,
    ) -> Optional[List[Dict[str, Any]]]:
        code = normalize_stock_code(stock_code)
        normalized_limit = min(30, max(1, int(limit)))
        return self._cached_rows(code, normalized_limit, allow_stale=allow_stale)

    def get_cache_state(self, stock_code: str) -> Optional[str]:
        code = normalize_stock_code(stock_code)
        with self._cache_lock:
            return self._cache_state.get(code)

    def _store_cache(self, code: str, rows: List[Dict[str, Any]], state: str) -> None:
        with self._cache_lock:
            self._cache[code] = (time.monotonic(), [dict(item) for item in rows])
            self._cache_state[code] = state
            if len(self._cache) > self._max_cache_entries:
                oldest_code = min(self._cache, key=lambda key: self._cache[key][0])
                self._cache.pop(oldest_code, None)
                self._cache_state.pop(oldest_code, None)

    def _mark_cache_state(self, code: str, state: str) -> None:
        with self._cache_lock:
            self._cache_state[code] = state

    def get_announcements(self, stock_code: str, *, limit: int = 10) -> List[Dict[str, Any]]:
        code = normalize_stock_code(stock_code)
        if not (code.isdigit() and len(code) == 6):
            raise ValueError("CNInfo announcements only support six-digit A-share codes")
        normalized_limit = min(30, max(1, int(limit)))
        cached = self._cached_rows(code, normalized_limit, allow_stale=False)
        if cached is not None:
            self._mark_cache_state(code, "fresh")
            return cached

        with self._request_lock:
            cached = self._cached_rows(code, normalized_limit, allow_stale=False)
            if cached is not None:
                self._mark_cache_state(code, "fresh")
                return cached

            wait_seconds = self._next_request_at - time.monotonic()
            if wait_seconds > 0:
                time.sleep(wait_seconds)
            self._next_request_at = time.monotonic() + self._min_request_interval_seconds

            payload = {
                "stock": f"{code},{self._org_id(code)}",
                "tabName": "fulltext",
                "pageSize": "30",
                "pageNum": "1",
                "column": "",
                "category": "",
                "plate": "",
                "seDate": "",
                "searchkey": "",
                "secid": "",
                "sortName": "",
                "sortType": "",
                "isHLtitle": "true",
            }
            headers = {
                **self._headers,
                "Origin": "https://www.cninfo.com.cn",
                "Content-Type": "application/x-www-form-urlencoded",
            }
            try:
                response = self._session.post(
                    _CNINFO_QUERY_URL,
                    data=payload,
                    headers=headers,
                    timeout=self._timeout_seconds,
                )
                response.raise_for_status()
                response_payload = response.json()
                raw_rows = response_payload.get("announcements") if isinstance(response_payload, Mapping) else None
                if raw_rows is None:
                    raw_rows = []
                if not isinstance(raw_rows, list):
                    raise ValueError("CNInfo announcement response is invalid")
            except (requests.RequestException, ValueError, TypeError):
                stale = self._cached_rows(code, normalized_limit, allow_stale=True)
                if stale is not None:
                    self._mark_cache_state(code, "stale")
                    return stale
                raise

            rows: List[Dict[str, Any]] = []
            seen: set[str] = set()
            for item in raw_rows:
                if not isinstance(item, Mapping):
                    continue
                item_code = normalize_stock_code(str(item.get("secCode") or code))
                if item_code != code:
                    continue
                title = _clean_title(item.get("announcementTitle"))
                if not title:
                    continue
                announcement_id = str(item.get("announcementId") or "").strip()
                date = _announcement_date(item.get("announcementTime"))
                dedupe_key = announcement_id or f"{date}:{title}"
                if dedupe_key in seen:
                    continue
                seen.add(dedupe_key)
                adjunct_url = str(item.get("adjunctUrl") or "").strip().lstrip("/")
                rows.append(
                    {
                        "id": announcement_id or None,
                        "code": code,
                        "title": title,
                        "category": _announcement_category(title, item.get("announcementTypeName")),
                        "date": date or None,
                        "url": _CNINFO_DETAIL_URL.format(announcement_id) if announcement_id else None,
                        "pdf_url": f"{_CNINFO_PDF_BASE_URL}{adjunct_url}" if adjunct_url else None,
                        "source": "cninfo",
                    }
                )

            self._store_cache(code, rows, "live")
            return [dict(item) for item in rows[:normalized_limit]]


def format_cninfo_announcements(
    context: Optional[Mapping[str, Any]],
    *,
    limit: int = 8,
    max_age_days: int = 365,
) -> Optional[str]:
    """Render compact official-announcement evidence for the LLM news context."""
    if not isinstance(context, Mapping) or context.get("status") != "ok":
        return None
    announcements = context.get("announcements")
    if not isinstance(announcements, list) or not announcements:
        return None
    lines = ["## 巨潮公告（官方披露）"]
    cutoff = datetime.now(_SHANGHAI_TZ).date() - timedelta(days=max(1, int(max_age_days)))
    for item in announcements:
        if not isinstance(item, Mapping):
            continue
        title = str(item.get("title") or "").strip()
        if not title:
            continue
        date = str(item.get("date") or "日期未知").strip()
        try:
            if datetime.fromisoformat(date).date() < cutoff:
                continue
        except ValueError:
            pass
        category = str(item.get("category") or "其他公告").strip()
        lines.append(f"- {date}｜{category}｜{title[:180]}")
        if len(lines) > max(1, int(limit)):
            break
    return "\n".join(lines) if len(lines) > 1 else None
