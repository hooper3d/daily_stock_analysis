# -*- coding: utf-8 -*-
"""Deterministic correctness checks for A-share analysis inputs."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any, Mapping, Optional, Tuple


@dataclass(frozen=True)
class DataIntegrityIssue:
    code: str
    block: str
    severity: str
    detail: str


@dataclass(frozen=True)
class DataIntegrityResult:
    segment: str
    score: int
    issues: Tuple[DataIntegrityIssue, ...]
    block_scores: Mapping[str, int]


def evaluate_a_share_snapshot(
    *,
    code: str,
    realtime_quote: Any,
    base_context: Mapping[str, Any],
    enhanced_context: Mapping[str, Any],
    trend_result: Any,
    as_of: Optional[datetime] = None,
) -> DataIntegrityResult:
    """Validate cross-layer A-share facts without fetching any additional data."""
    normalized_code = _normalize_code(code)
    segment = _segment(normalized_code)
    quote = _to_mapping(realtime_quote)
    trend = _to_mapping(trend_result)
    base = dict(base_context or {})
    enhanced = dict(enhanced_context or {})
    issues: list[DataIntegrityIssue] = []

    if len(normalized_code) != 6 or not normalized_code.isdigit():
        issues.append(DataIntegrityIssue("a_share_code_invalid", "quote", "error", normalized_code))

    quote_price = _number(quote.get("price"))
    if quote and (quote_price is None or quote_price <= 0):
        issues.append(DataIntegrityIssue("realtime_price_invalid", "quote", "error", str(quote.get("price"))))

    change_pct = _number(quote.get("change_pct"))
    if change_pct is not None and abs(change_pct) > 50:
        issues.append(DataIntegrityIssue("realtime_change_pct_out_of_range", "quote", "error", str(change_pct)))

    now = as_of or datetime.now(timezone.utc)
    timestamp = _datetime(quote.get("provider_timestamp") or quote.get("fetched_at"))
    if timestamp is not None:
        comparable_now = now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
        comparable_timestamp = timestamp if timestamp.tzinfo is not None else timestamp.replace(tzinfo=timezone.utc)
        if comparable_timestamp > comparable_now.astimezone(comparable_timestamp.tzinfo):
            issues.append(DataIntegrityIssue("realtime_timestamp_future", "quote", "error", timestamp.isoformat()))

    today = _to_mapping(base.get("today"))
    yesterday = _to_mapping(base.get("yesterday"))
    for label, bar in (("today", today), ("yesterday", yesterday)):
        if bar and not _valid_ohlc(bar):
            issues.append(DataIntegrityIssue("daily_bar_ohlc_invalid", "daily_bars", "error", label))

    today_date = _date(today.get("date") or base.get("date"))
    yesterday_date = _date(yesterday.get("date"))
    if today_date is not None and yesterday_date is not None and yesterday_date >= today_date:
        issues.append(
            DataIntegrityIssue(
                "daily_bar_date_order_invalid",
                "daily_bars",
                "error",
                f"{yesterday_date.isoformat()}>={today_date.isoformat()}",
            )
        )

    enhanced_today = _to_mapping(enhanced.get("today"))
    if quote_price is not None and _is_realtime_overlay(enhanced_today):
        overlay_close = _number(enhanced_today.get("close"))
        if overlay_close is not None and not _close_enough(overlay_close, quote_price, 0.01):
            issues.append(
                DataIntegrityIssue(
                    "realtime_overlay_price_mismatch",
                    "daily_bars",
                    "error",
                    f"quote={quote_price},overlay={overlay_close}",
                )
            )

    technical_price = _number(trend.get("current_price"))
    if quote_price is not None and technical_price is not None and not _close_enough(
        technical_price, quote_price, 0.01
    ):
        issues.append(
            DataIntegrityIssue(
                "technical_current_price_mismatch",
                "technical",
                "error",
                f"quote={quote_price},technical={technical_price}",
            )
        )

    invalid_indicators = [
        key
        for key in ("ma5", "ma10", "ma20")
        if key in trend and (_number(trend.get(key)) is None or _number(trend.get(key)) <= 0)
    ]
    if invalid_indicators:
        issues.append(
            DataIntegrityIssue(
                "technical_indicator_invalid",
                "technical",
                "error",
                ",".join(invalid_indicators),
            )
        )

    block_penalties = {"quote": 0, "daily_bars": 0, "technical": 0}
    for issue in issues:
        block_penalties[issue.block] = min(
            75,
            block_penalties.get(issue.block, 0) + (25 if issue.severity == "error" else 10),
        )
    block_scores = {key: 100 - penalty for key, penalty in block_penalties.items()}
    score = int(round(sum(block_scores.values()) / len(block_scores)))
    return DataIntegrityResult(
        segment=segment,
        score=score,
        issues=tuple(issues),
        block_scores=block_scores,
    )


def _segment(code: str) -> str:
    if code.startswith(("15", "16", "50", "51", "56", "58")):
        return "etf"
    if code.startswith(("43", "83", "87", "88", "92")):
        return "bse"
    if code.startswith("30"):
        return "chinext"
    if code.startswith("68"):
        return "star"
    return "main_board"


def _normalize_code(code: Any) -> str:
    value = str(code or "").strip().upper()
    for suffix in (".SH", ".SZ", ".BJ"):
        if value.endswith(suffix):
            return value[: -len(suffix)]
    for prefix in ("SH.", "SZ.", "BJ.", "SH", "SZ", "BJ"):
        if value.startswith(prefix):
            return value[len(prefix):]
    return value


def _to_mapping(value: Any) -> dict[str, Any]:
    if isinstance(value, Mapping):
        return dict(value)
    to_dict = getattr(value, "to_dict", None)
    if callable(to_dict):
        converted = to_dict()
        return dict(converted) if isinstance(converted, Mapping) else {}
    value_dict = getattr(value, "__dict__", None)
    return dict(value_dict) if isinstance(value_dict, dict) else {}


def _number(value: Any) -> Optional[float]:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def _datetime(value: Any) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value
    text = str(value or "").strip()
    if not text or "T" not in text:
        return None
    try:
        return datetime.fromisoformat(text[:-1] + "+00:00" if text.endswith("Z") else text)
    except ValueError:
        return None


def _date(value: Any) -> Optional[date]:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    try:
        return date.fromisoformat(str(value or "")[:10])
    except ValueError:
        return None


def _valid_ohlc(bar: Mapping[str, Any]) -> bool:
    values = {key: _number(bar.get(key)) for key in ("open", "high", "low", "close")}
    present = [value for value in values.values() if value is not None]
    if not present:
        return True
    if any(value <= 0 for value in present):
        return False
    if values["high"] is None or values["low"] is None:
        return True
    if values["low"] > values["high"]:
        return False
    return all(
        value is None or values["low"] <= value <= values["high"]
        for key, value in values.items()
        if key in {"open", "close"}
    )


def _is_realtime_overlay(bar: Mapping[str, Any]) -> bool:
    source = str(bar.get("data_source") or "").lower()
    return source.startswith("realtime:") or bool(bar.get("is_partial_bar") or bar.get("is_estimated"))


def _close_enough(left: float, right: float, tolerance: float) -> bool:
    scale = max(abs(left), abs(right), 0.01)
    return abs(left - right) / scale <= tolerance
