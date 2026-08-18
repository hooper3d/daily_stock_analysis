# -*- coding: utf-8 -*-
"""Grounding guardrails for LLM-produced actionable report numbers."""

from __future__ import annotations

from types import SimpleNamespace

from src.analyzer import AnalysisResult
from src.services.analysis_grounding import apply_analysis_grounding_guardrail


def _result() -> AnalysisResult:
    return AnalysisResult(
        code="600519",
        name="贵州茅台",
        sentiment_score=72,
        trend_prediction="看多",
        operation_advice="买入",
        decision_type="buy",
        confidence_level="高",
        dashboard={
            "data_perspective": {
                "price_position": {
                    "current_price": 999.0,
                    "ma5": 888.0,
                }
            },
            "battle_plan": {
                "sniper_points": {
                    "ideal_buy": "理想买入点：9.8元",
                    "secondary_buy": "次优买入点：9.5元",
                    "stop_loss": "止损位：25元",
                    "take_profit": "目标位：2元",
                }
            },
        },
        risk_warning="注意波动",
        report_language="zh",
    )


def test_grounding_corrects_factual_fields_and_hides_invalid_action_prices() -> None:
    result = _result()
    realtime = SimpleNamespace(price=10.0, volume_ratio=1.2, turnover_rate=0.8)
    trend = {"current_price": 10.0, "ma5": 9.9, "ma10": 9.8, "ma20": 9.7}

    summary = apply_analysis_grounding_guardrail(
        result,
        trend,
        realtime,
        {
            "valuation": {"data": {"pe_ratio": 20.5, "pb_ratio": 3.1}},
            "growth": {"data": {"report_date": "2026-06-30"}},
        },
    )

    price_position = result.dashboard["data_perspective"]["price_position"]
    assert price_position["current_price"] == 10.0
    assert price_position["ma5"] == 9.9
    assert price_position["ma10"] == 9.8
    assert price_position["ma20"] == 9.7
    sniper = result.dashboard["battle_plan"]["sniper_points"]
    assert sniper["stop_loss"] == "数据校验未通过，暂不提供"
    assert sniper["take_profit"] == "数据校验未通过，暂不提供"
    assert result.confidence_level == "低"
    assert "关键价位校验未通过" in result.risk_warning
    assert summary["status"] == "degraded"
    assert summary["reference_values"] == {
        "current_price": 10.0,
        "pe_ratio": 20.5,
        "pb_ratio": 3.1,
        "financial_report_date": "2026-06-30",
    }
    assert summary == result.dashboard["data_grounding"]


def test_grounding_passes_consistent_report_without_downgrade() -> None:
    result = _result()
    result.dashboard["data_perspective"]["price_position"] = {
        "current_price": 10.0,
        "ma5": 9.9,
        "ma10": 9.8,
        "ma20": 9.7,
    }
    result.dashboard["battle_plan"]["sniper_points"] = {
        "ideal_buy": "理想买入点：9.8元",
        "secondary_buy": "次优买入点：9.5元",
        "stop_loss": "止损位：9.2元",
        "take_profit": "目标位：11.5元",
    }

    summary = apply_analysis_grounding_guardrail(
        result,
        {"current_price": 10.0, "ma5": 9.9, "ma10": 9.8, "ma20": 9.7},
        {"price": 10.0},
    )

    assert summary["status"] == "passed"
    assert result.confidence_level == "高"
    assert result.risk_warning == "注意波动"
