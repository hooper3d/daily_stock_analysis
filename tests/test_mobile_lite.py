from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from api.v1.endpoints.backtest import _validate_mobile_lite_code
from api.v1.endpoints.screening import _mobile_lite_market
from api.v1.endpoints.analysis import trigger_analysis, trigger_market_review
from api.v1.endpoints.stocks import add_to_watchlist, get_watchlist
from api.v1.schemas.analysis import AnalyzeRequest, MarketReviewRequest
from api.v1.schemas.history import WatchlistRequest
from src.services.mobile_lite import is_a_share_analysis_target, mobile_lite_enabled
from src.config import Config


@pytest.mark.parametrize("code", ["600519", "000001", "BJ430047", "600519.SH"])
def test_a_share_targets_are_allowed(code: str) -> None:
    assert is_a_share_analysis_target(code)


@pytest.mark.parametrize("code", ["AAPL", "hk00700", "MARKET", ""])
def test_non_a_share_targets_are_rejected(code: str) -> None:
    assert not is_a_share_analysis_target(code)


def test_mobile_lite_profile_defaults_to_disabled_when_attribute_is_missing() -> None:
    assert not mobile_lite_enabled(SimpleNamespace())


def test_mobile_lite_screening_rejects_non_cn_market() -> None:
    config = SimpleNamespace(mobile_lite_mode=True)

    with pytest.raises(HTTPException) as exc_info:
        _mobile_lite_market(config, "us")

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "unsupported_market"


def test_mobile_lite_backtest_rejects_non_a_share_code() -> None:
    config = SimpleNamespace(mobile_lite_mode=True)

    with pytest.raises(HTTPException) as exc_info:
        _validate_mobile_lite_code(config, "AAPL")

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "unsupported_market"


def test_mobile_lite_analysis_rejects_non_a_share_code() -> None:
    config = SimpleNamespace(mobile_lite_mode=True)

    with pytest.raises(HTTPException) as exc_info:
        trigger_analysis(AnalyzeRequest(stock_code="AAPL"), config)

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "unsupported_market"


def test_mobile_lite_analysis_rejects_batch_requests() -> None:
    config = SimpleNamespace(mobile_lite_mode=True)

    with pytest.raises(HTTPException) as exc_info:
        trigger_analysis(
            AnalyzeRequest(stock_codes=["600519", "000001"], async_mode=True),
            config,
        )

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "validation_error"


def test_mobile_lite_market_review_rejects_non_cn_region() -> None:
    config = SimpleNamespace(mobile_lite_mode=True, report_language="zh", market_review_region="cn")

    with pytest.raises(HTTPException) as exc_info:
        trigger_market_review(MarketReviewRequest(region="us"), config)

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "unsupported_market"


def test_mobile_lite_watchlist_rejects_non_a_share_code() -> None:
    config = SimpleNamespace(mobile_lite_mode=True)

    with pytest.raises(HTTPException) as exc_info:
        add_to_watchlist(WatchlistRequest(stock_code="AAPL"), SimpleNamespace(), config)

    assert exc_info.value.status_code == 400
    assert exc_info.value.detail["error"] == "unsupported_market"


def test_mobile_lite_watchlist_returns_stock_names(monkeypatch: pytest.MonkeyPatch) -> None:
    service = SimpleNamespace(
        get_config=lambda include_schema=False: {
            "items": [{"key": "STOCK_LIST", "value": "002648"}],
        },
    )
    monkeypatch.setattr(
        "api.v1.endpoints.stocks.get_index_stock_name",
        lambda code: "卫星化学" if code == "002648" else None,
    )

    response = get_watchlist(service, SimpleNamespace(mobile_lite_mode=True))

    assert response.stock_codes == ["002648"]
    assert response.items[0].stock_code == "002648"
    assert response.items[0].stock_name == "卫星化学"


def test_mobile_lite_runtime_forces_personal_profile_switches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MOBILE_LITE_MODE", "true")
    monkeypatch.setenv("SCREENING_ENABLED", "false")
    monkeypatch.setenv("SCHEDULE_ENABLED", "true")
    monkeypatch.setenv("FEISHU_STREAM_ENABLED", "true")
    monkeypatch.setenv("DINGTALK_STREAM_ENABLED", "true")

    config = Config._load_from_env()

    assert config.mobile_lite_mode
    assert config.screening_enabled
    assert not config.schedule_enabled
    assert not config.feishu_stream_enabled
    assert not config.dingtalk_stream_enabled
