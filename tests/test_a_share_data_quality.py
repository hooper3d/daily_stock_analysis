# -*- coding: utf-8 -*-
"""Deterministic correctness checks for representative A-share inputs."""

from __future__ import annotations

import pytest

from src.services.a_share_data_quality import evaluate_a_share_snapshot


@pytest.mark.parametrize(
    ("code", "expected_segment"),
    (
        ("600519", "main_board"),
        ("300750", "chinext"),
        ("688981", "star"),
        ("920001", "bse"),
        ("159611", "etf"),
    ),
)
def test_representative_a_share_snapshot_passes_correctness_baseline(
    code: str,
    expected_segment: str,
) -> None:
    result = evaluate_a_share_snapshot(
        code=code,
        realtime_quote={"price": 10.2, "change_pct": 2.0},
        base_context={
            "date": "2026-08-18",
            "today": {"date": "2026-08-18", "open": 10.0, "high": 10.3, "low": 9.9, "close": 10.2},
            "yesterday": {"date": "2026-08-17", "open": 9.8, "high": 10.1, "low": 9.7, "close": 10.0},
        },
        enhanced_context={
            "today": {
                "date": "2026-08-18",
                "close": 10.2,
                "data_source": "realtime:tencent",
            }
        },
        trend_result={"current_price": 10.2, "ma5": 10.0, "ma10": 9.9, "ma20": 9.8},
    )

    assert result.segment == expected_segment
    assert result.score == 100
    assert result.issues == ()


def test_a_share_snapshot_detects_invalid_ohlc_and_cross_layer_price_conflicts() -> None:
    result = evaluate_a_share_snapshot(
        code="300750",
        realtime_quote={"price": 200.0, "change_pct": 3.0},
        base_context={
            "date": "2026-08-18",
            "today": {"date": "2026-08-18", "open": 190.0, "high": 180.0, "low": 195.0, "close": 200.0},
            "yesterday": {"date": "2026-08-19", "close": 194.0},
        },
        enhanced_context={
            "today": {"close": 180.0, "data_source": "realtime:tencent"},
        },
        trend_result={"current_price": 175.0, "ma5": -1.0},
    )

    codes = {issue.code for issue in result.issues}
    assert {
        "daily_bar_ohlc_invalid",
        "daily_bar_date_order_invalid",
        "realtime_overlay_price_mismatch",
        "technical_current_price_mismatch",
        "technical_indicator_invalid",
    }.issubset(codes)
    assert result.score < 70
