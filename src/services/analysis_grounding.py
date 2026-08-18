# -*- coding: utf-8 -*-
"""Post-generation grounding for factual and actionable report numbers."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from typing import Any, Dict, Optional


_CURRENCY_PRICE_RE = re.compile(
    r"(?:[¥￥$]\s*)?(-?\d+(?:\.\d+)?)\s*(?:元|港元|美元|CNY|RMB|USD|HKD)",
    re.IGNORECASE,
)
_PREFIX_PRICE_RE = re.compile(r"[¥￥$]\s*(-?\d+(?:\.\d+)?)")


def apply_analysis_grounding_guardrail(
    result: Any,
    trend_result: Any,
    realtime_quote: Any,
    fundamental_context: Any = None,
) -> Dict[str, Any]:
    """Correct sourced facts and suppress internally invalid actionable prices."""
    dashboard = result.dashboard if isinstance(getattr(result, "dashboard", None), dict) else {}
    result.dashboard = dashboard
    data_perspective = dashboard.get("data_perspective")
    if not isinstance(data_perspective, dict):
        data_perspective = {}
        dashboard["data_perspective"] = data_perspective
    price_position = data_perspective.get("price_position")
    if not isinstance(price_position, dict):
        price_position = {}
        data_perspective["price_position"] = price_position

    trend = _to_mapping(trend_result)
    quote = _to_mapping(realtime_quote)
    expected = {
        "current_price": _first_number(quote.get("price"), trend.get("current_price")),
        "ma5": _number(trend.get("ma5")),
        "ma10": _number(trend.get("ma10")),
        "ma20": _number(trend.get("ma20")),
        "bias_ma5": _number(trend.get("bias_ma5")),
    }
    corrected_fields: list[str] = []
    filled_fields: list[str] = []
    checked_fields: list[str] = []
    for key, expected_value in expected.items():
        if expected_value is None:
            continue
        field = f"dashboard.data_perspective.price_position.{key}"
        checked_fields.append(field)
        actual_value = _number(price_position.get(key))
        if actual_value is None:
            price_position[key] = expected_value
            filled_fields.append(field)
        elif not _close_enough(actual_value, expected_value, 0.005):
            price_position[key] = expected_value
            corrected_fields.append(field)

    invalid_fields: list[str] = []
    battle_plan = dashboard.get("battle_plan")
    sniper_points = battle_plan.get("sniper_points") if isinstance(battle_plan, dict) else None
    current_price = expected.get("current_price")
    if isinstance(sniper_points, dict) and current_price is not None and current_price > 0:
        rules = {
            "ideal_buy": (0.5, 1.5),
            "secondary_buy": (0.5, 1.5),
            "stop_loss": (0.5, 1.02),
            "take_profit": (0.98, 2.0),
        }
        for key, (minimum_ratio, maximum_ratio) in rules.items():
            price = _action_price(sniper_points.get(key))
            if price is None:
                continue
            field = f"dashboard.battle_plan.sniper_points.{key}"
            checked_fields.append(field)
            ratio = price / current_price
            if price <= 0 or ratio < minimum_ratio or ratio > maximum_ratio:
                sniper_points[key] = _unavailable_text(getattr(result, "report_language", "zh"))
                invalid_fields.append(field)

    references = _reference_values(quote, fundamental_context)
    status = "degraded" if invalid_fields else (
        "corrected" if corrected_fields or filled_fields else "passed"
    )
    summary = {
        "status": status,
        "source": "analysis_input_snapshot",
        "checked_fields": checked_fields,
        "filled_fields": filled_fields,
        "corrected_fields": corrected_fields,
        "invalid_fields": invalid_fields,
        "reference_values": references,
    }
    dashboard["data_grounding"] = summary

    if invalid_fields:
        result.confidence_level = _low_confidence(getattr(result, "report_language", "zh"))
        warning = _grounding_warning(getattr(result, "report_language", "zh"))
        existing = str(getattr(result, "risk_warning", "") or "").strip()
        if warning not in existing:
            result.risk_warning = f"{existing}；{warning}" if existing else warning
    elif corrected_fields and str(getattr(result, "confidence_level", "")).strip() in {"高", "High", "high", "높음"}:
        result.confidence_level = _medium_confidence(getattr(result, "report_language", "zh"))
    return summary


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


def _first_number(*values: Any) -> Optional[float]:
    for value in values:
        number = _number(value)
        if number is not None:
            return number
    return None


def _action_price(value: Any) -> Optional[float]:
    number = _number(value)
    if number is not None:
        return number
    match = _CURRENCY_PRICE_RE.search(str(value or ""))
    if match:
        return _number(match.group(1))
    prefix_match = _PREFIX_PRICE_RE.search(str(value or ""))
    return _number(prefix_match.group(1)) if prefix_match else None


def _reference_values(quote: Mapping[str, Any], fundamental_context: Any) -> Dict[str, Any]:
    context = _to_mapping(fundamental_context)
    valuation = _to_mapping(context.get("valuation"))
    valuation_data = _to_mapping(valuation.get("data"))
    growth_data = _to_mapping(_to_mapping(context.get("growth")).get("data"))
    earnings_data = _to_mapping(_to_mapping(context.get("earnings")).get("data"))
    financial_report = _to_mapping(earnings_data.get("financial_report"))
    values = {
        "current_price": _number(quote.get("price")),
        "change_pct": _number(quote.get("change_pct")),
        "pe_ratio": _number(valuation_data.get("pe_ratio")),
        "pb_ratio": _number(valuation_data.get("pb_ratio")),
        "financial_report_date": growth_data.get("report_date") or financial_report.get("report_date"),
    }
    return {key: value for key, value in values.items() if value not in (None, "")}


def _close_enough(left: float, right: float, tolerance: float) -> bool:
    return abs(left - right) / max(abs(left), abs(right), 0.01) <= tolerance


def _unavailable_text(language: str) -> str:
    if str(language).lower().startswith("en"):
        return "Unavailable: failed data validation"
    if str(language).lower().startswith("ko"):
        return "데이터 검증 실패로 제공하지 않음"
    return "数据校验未通过，暂不提供"


def _grounding_warning(language: str) -> str:
    if str(language).lower().startswith("en"):
        return "Key price validation failed; do not use the invalid levels for trading."
    if str(language).lower().startswith("ko"):
        return "핵심 가격 검증에 실패했으므로 해당 가격을 매매에 사용하지 마세요"
    return "关键价位校验未通过，请勿依据无效价位交易"


def _low_confidence(language: str) -> str:
    if str(language).lower().startswith("en"):
        return "Low"
    if str(language).lower().startswith("ko"):
        return "낮음"
    return "低"


def _medium_confidence(language: str) -> str:
    if str(language).lower().startswith("en"):
        return "Medium"
    if str(language).lower().startswith("ko"):
        return "중간"
    return "中"
