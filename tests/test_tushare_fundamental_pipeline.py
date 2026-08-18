# -*- coding: utf-8 -*-

from datetime import datetime
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pandas as pd
import pytest

from data_provider.base import DataFetcherManager, RateLimitError
from data_provider.tushare_fetcher import TushareFetcher


def _fetcher() -> TushareFetcher:
    TushareFetcher.reset_supplemental_source_health_for_tests()
    with patch.object(TushareFetcher, "_init_api", return_value=None):
        fetcher = TushareFetcher()
    fetcher._api = object()
    return fetcher


def test_tushare_fundamental_bundle_normalizes_financial_and_holder_data() -> None:
    fetcher = _fetcher()
    frames = {
        "fina_indicator": pd.DataFrame([
            {
                "end_date": "20260630",
                "ann_date": "20260815",
                "tr_yoy": 12.5,
                "netprofit_yoy": 8.2,
                "roe": 17.4,
                "grossprofit_margin": 42.1,
            }
        ]),
        "income": pd.DataFrame([
            {
                "end_date": "20260630",
                "ann_date": "20260815",
                "revenue": 1200.0,
                "n_income_attr_p": 240.0,
            }
        ]),
        "cashflow": pd.DataFrame([
            {"end_date": "20260630", "ann_date": "20260815", "n_cashflow_act": 300.0}
        ]),
        "stk_holdernumber": pd.DataFrame([
            {"end_date": "20260630", "ann_date": "20260815", "holder_num": 900.0},
            {"end_date": "20260331", "ann_date": "20260420", "holder_num": 1000.0},
        ]),
    }

    with patch.object(
        fetcher,
        "_call_api_with_rate_limit",
        side_effect=lambda method_name, **_kwargs: frames[method_name],
    ):
        result = fetcher.get_fundamental_bundle("600519")

    assert result["status"] == "ok"
    assert result["growth"]["revenue_yoy"] == 12.5
    assert result["earnings"]["financial_report"]["operating_cash_flow"] == 300.0
    assert result["institution"]["shareholder_count_change_pct"] == -10.0
    assert {item["result"] for item in result["source_chain"]} == {"ok"}


def test_tushare_capital_flow_uses_recent_net_flow_and_margin_data() -> None:
    fetcher = _fetcher()
    frames = {
        "moneyflow": pd.DataFrame([
            {"trade_date": "20260815", "net_mf_amount": 20.0},
            {"trade_date": "20260817", "net_mf_amount": -10.0},
            {"trade_date": "20260814", "net_mf_amount": 5.0},
        ]),
        "margin_detail": pd.DataFrame([
            {
                "trade_date": "20260817",
                "rzye": 1000.0,
                "rqye": 20.0,
                "rzmre": 50.0,
                "rqmcl": 3.0,
            }
        ]),
    }

    with patch.object(
        fetcher,
        "_call_api_with_rate_limit",
        side_effect=lambda method_name, **_kwargs: frames[method_name],
    ):
        result = fetcher.get_capital_flow("600519")

    assert result["status"] == "ok"
    assert result["stock_flow"]["main_net_inflow"] == -10.0
    assert result["stock_flow"]["inflow_5d"] == 15.0
    assert result["stock_flow"]["margin"]["financing_balance"] == 1000.0


def test_tushare_capital_flow_cache_is_reused_without_leaking_mutations() -> None:
    fetcher = _fetcher()
    frames = {
        "moneyflow": pd.DataFrame([{"trade_date": "20260817", "net_mf_amount": 10.0}]),
        "margin_detail": pd.DataFrame(),
    }
    api_call = Mock(side_effect=lambda method_name, **_kwargs: frames[method_name])

    with patch.object(fetcher, "_call_api_with_rate_limit", api_call):
        first = fetcher.get_capital_flow("600519")
        first["stock_flow"]["main_net_inflow"] = 999.0
        second = fetcher.get_capital_flow("600519")

    assert api_call.call_count == 2
    assert second["stock_flow"]["main_net_inflow"] == 10.0
    assert second["cache_status"] == "fresh"


def test_tushare_rate_limit_fails_fast_without_sleeping() -> None:
    with patch.object(TushareFetcher, "_init_api", return_value=None):
        fetcher = TushareFetcher(rate_limit_per_minute=1)

    fetcher._check_rate_limit()
    with patch("data_provider.tushare_fetcher.time.sleep") as sleep_mock, pytest.raises(
        RateLimitError,
        match="rate limit",
    ):
        fetcher._check_rate_limit()

    sleep_mock.assert_not_called()


def test_tushare_optional_endpoint_opens_circuit_after_repeated_failures() -> None:
    fetcher = _fetcher()
    api_call = Mock(side_effect=RuntimeError("upstream unavailable"))

    with patch.object(fetcher, "_call_api_with_rate_limit", api_call):
        for _ in range(3):
            fetcher._query_optional_api("moneyflow", [], [])
        source_chain = []
        errors = []
        result = fetcher._query_optional_api("moneyflow", source_chain, errors)

    assert result.empty
    assert api_call.call_count == 3
    assert source_chain[0]["result"] == "circuit_open"
    assert errors == ["circuit_open:moneyflow"]


def test_tushare_risk_events_distinguishes_verified_empty_from_permission_denied() -> None:
    fetcher = _fetcher()
    with patch.object(fetcher, "_get_china_now", return_value=datetime(2026, 8, 17)), patch.object(
        fetcher,
        "_call_api_with_rate_limit",
        return_value=pd.DataFrame(),
    ):
        empty_result = fetcher.get_risk_events("600519")

    assert empty_result["status"] == "ok"
    assert empty_result["events"] == []
    assert empty_result["source_chain"][0]["result"] == "empty"

    denied_fetcher = _fetcher()
    with patch.object(
        denied_fetcher,
        "_call_api_with_rate_limit",
        side_effect=Exception("您没有接口访问权限"),
    ):
        denied_result = denied_fetcher.get_risk_events("600519")

    assert denied_result["status"] == "not_supported"
    assert denied_result["source_chain"][0]["result"] == "permission_denied"


def test_tushare_risk_events_aggregate_unlock_rows_by_date() -> None:
    fetcher = _fetcher()
    rows = pd.DataFrame([
        {
            "float_date": "20260824",
            "float_share": 100.0,
            "float_ratio": 2.0,
            "holder_name": "股东甲",
            "share_type": "首发原始股",
        },
        {
            "float_date": "20260824",
            "float_share": 200.0,
            "float_ratio": 3.0,
            "holder_name": "股东乙",
            "share_type": "首发原始股",
        },
        {
            "float_date": "20260901",
            "float_share": 50.0,
            "float_ratio": 1.0,
            "holder_name": "股东丙",
            "share_type": "股权激励",
        },
    ])
    with patch.object(fetcher, "_get_china_now", return_value=datetime(2026, 8, 17)), patch.object(
        fetcher,
        "_call_api_with_rate_limit",
        return_value=rows,
    ):
        result = fetcher.get_risk_events("920118")

    assert result["upcoming_count"] == 3
    assert len(result["events"]) == 2
    assert result["events"][0]["float_share"] == 300.0
    assert result["events"][0]["float_ratio"] == 5.0
    assert result["events"][0]["holder_count"] == 2


class _TushareFundamentalStub:
    name = "TushareFetcher"
    priority = -1

    @staticmethod
    def is_available() -> bool:
        return True

    @staticmethod
    def get_fundamental_bundle(_stock_code: str):
        return {
            "status": "ok",
            "growth": {"revenue_yoy": 10.0},
            "earnings": {"financial_report": {"report_date": "2026-06-30"}},
            "institution": {"shareholder_count": 1000.0},
            "source_chain": [{"provider": "tushare.fina_indicator", "result": "ok", "duration_ms": 1}],
            "errors": [],
        }


def test_manager_prefers_complete_tushare_bundle_without_akshare_retry() -> None:
    manager = DataFetcherManager(fetchers=[_TushareFundamentalStub()])
    cfg = SimpleNamespace(
        enable_fundamental_pipeline=True,
        fundamental_cache_ttl_seconds=0,
        fundamental_stage_timeout_seconds=2.0,
        fundamental_fetch_timeout_seconds=1.0,
        fundamental_retry_max=1,
    )
    quote = SimpleNamespace(pe_ratio=10.0, pb_ratio=2.0, total_mv=1.0, circ_mv=0.8)

    with patch("src.config.get_config", return_value=cfg), patch.object(
        manager, "get_realtime_quote", return_value=quote
    ), patch.object(
        manager._fundamental_adapter,
        "get_fundamental_bundle",
        side_effect=AssertionError("AkShare fallback should not run"),
    ), patch.object(
        manager, "get_capital_flow_context", return_value={"status": "not_supported", "errors": [], "source_chain": []}
    ), patch.object(
        manager, "get_risk_event_context", return_value={"status": "not_supported", "errors": [], "source_chain": []}
    ), patch.object(
        manager, "get_dragon_tiger_context", return_value={"status": "not_supported", "errors": [], "source_chain": []}
    ), patch.object(
        manager, "get_board_context", return_value={"status": "not_supported", "errors": [], "source_chain": []}
    ):
        context = manager.get_fundamental_context("600519")

    assert context["growth"]["data"]["revenue_yoy"] == 10.0
    assert context["institution"]["data"]["shareholder_count"] == 1000.0


def test_manager_supplemental_circuit_rejects_failed_payloads_without_worker_calls() -> None:
    manager = DataFetcherManager(fetchers=[_TushareFundamentalStub()])
    task = Mock(return_value={"status": "failed", "errors": ["upstream unavailable"]})
    cfg = SimpleNamespace(fundamental_retry_max=1)

    with patch.object(manager, "_get_fundamental_config", return_value=cfg):
        for _ in range(3):
            result, error, _ = manager._run_with_retry(task, 1.0, "capital_flow_tushare")
            assert result is None
            assert error == "upstream unavailable"
        result, error, duration_ms = manager._run_with_retry(
            task,
            1.0,
            "capital_flow_tushare",
        )

    assert result is None
    assert error == "capital_flow_tushare circuit open"
    assert duration_ms == 0
    assert task.call_count == 3
