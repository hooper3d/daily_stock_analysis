# -*- coding: utf-8 -*-
"""Shared Mobile Lite feature-boundary helpers."""

from __future__ import annotations

from typing import Any

from src.services.stock_list_parser import ParseStatus, parse_analysis_target


_A_SHARE_EXCHANGES = {"SH", "SZ", "BJ"}


def mobile_lite_enabled(config: Any) -> bool:
    """Return whether the supplied runtime config enables Mobile Lite."""
    return bool(getattr(config, "mobile_lite_mode", False))


def is_a_share_analysis_target(value: str) -> bool:
    """Return whether an analysis input resolves to an A-share stock, ETF, or index."""
    target = parse_analysis_target(value)
    return (
        target.asset_type != ParseStatus.UNSUPPORTED
        and target.exchange in _A_SHARE_EXCHANGES
    )
