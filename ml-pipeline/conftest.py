"""ML バッチの入出力を、実際の接続や認証情報なしで確認する。"""
import logging
import sys
from collections import defaultdict
from contextlib import contextmanager
from datetime import date, timedelta
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest


@pytest.fixture
def batch_client(monkeypatch, caplog):
    # 通信ログの出力設定をテストごとに復元する。
    for name in ("httpx", "httpcore"):
        caplog.set_level(logging.INFO, logger=name)

    owner = "79800000-0000-0000-0000-000000000001"
    other = "79800000-0000-0000-0000-000000000002"
    rows = [
        dict(user_id=owner, log_date=str(date(2026, 1, 1) + timedelta(days=i)),
             weight=70.0, calories=2300, nutrition_status=None, is_cheat_day=False, is_travel_day=False)
        for i in range(70)
    ]
    rows.extend([
        dict(rows[0], user_id=other, log_date="2025-12-31", weight=98.0, calories=3500),
        dict(rows[0], user_id=None, log_date="2026-03-12", weight=99.0, calories=3800),
    ])
    tables = defaultdict(MagicMock)

    def select(columns, *, count):
        assert count == "exact"
        query = MagicMock()

        def eq(key, value):
            filtered = [{k: r[k] for k in columns.split(",")} for r in rows if r[key] == value]
            def page(start, end):
                result = SimpleNamespace(data=filtered[start:end + 1], count=len(filtered))
                return SimpleNamespace(execute=lambda: result)

            query.order.return_value.range.side_effect = page
            return query

        query.eq.side_effect = eq
        return query

    tables["daily_logs"].select.side_effect = select
    client = SimpleNamespace(
        owner=owner, other=other, rows=rows, rpc=MagicMock(),
        table=tables.__getitem__, from_=tables.__getitem__,
    )
    client.rpc.return_value.execute.return_value.data = owner
    # Simulate a database that has not enabled the weekly rollout yet.
    client.rpc.side_effect = lambda name, args: (
        SimpleNamespace(execute=lambda: SimpleNamespace(data="off"))
        if name == "weekly_forecast_mode" else client.rpc.return_value
    )
    monkeypatch.setitem(sys.modules, "supabase", SimpleNamespace(create_client=lambda url, key: client))
    monkeypatch.setenv("SUPABASE_URL", "https://example.invalid")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "synthetic")
    monkeypatch.setattr(sys, "argv", ["batch"])
    return client


@pytest.fixture
def neuralprophet_runtime(monkeypatch):
    """重い依存を導入せずに fit 中の許可範囲を記録する。"""
    import pandas as pd

    torch = MagicMock()
    original_load = torch.load
    module = MagicMock()
    model = module.NeuralProphet.return_value
    events = []

    @contextmanager
    def safe_globals(allowed):
        assert module.configure.ConfigSeasonality in allowed
        events.append("enter")
        try:
            yield
        finally:
            events.append("exit")

    def fit(*args, **kwargs):
        assert torch.load is original_load
        events.append("fit")

    def predict(future):
        events.append("predict")
        return pd.DataFrame({"ds": [pd.Timestamp("2026-01-01")], "yhat1": [74.0]})

    torch.serialization.safe_globals.side_effect = safe_globals
    model.fit.side_effect = fit
    model.predict.side_effect = predict
    monkeypatch.setitem(sys.modules, "torch", torch)
    monkeypatch.setitem(sys.modules, "neuralprophet", module)
    monkeypatch.setitem(sys.modules, "neuralprophet.df_utils", MagicMock())
    yield SimpleNamespace(module=module, model=model, events=events)
    assert torch.load is original_load
