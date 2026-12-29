"""依存更新時の実モデル検証。requirements.txt と pytest を導入した環境で実行する。

python -m pytest -q ml-pipeline/smoke_neuralprophet.py
"""
import math

import pandas as pd
import pytest
import torch
from neuralprophet import configure

import backtest
import predict


@pytest.fixture
def history(tmp_path, monkeypatch):
    # 一時チェックポイントは各テストの作業ディレクトリで生成する。
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("TORCH_FORCE_WEIGHTS_ONLY_LOAD", "1")
    assert torch.version.cuda is None
    original_load = torch.load
    # NeuralProphet の import 時に PyTorch 自身が登録する型を含めて比較する。
    allowed = set(torch.serialization.get_safe_globals())
    assert configure.ConfigSeasonality not in allowed
    yield pd.DataFrame({
        "log_date": pd.date_range("2025-01-01", periods=120),
        "weight": [70 + 0.003 * i + 0.22 * math.sin(2 * math.pi * i / 7) for i in range(120)],
    })
    assert torch.load is original_load
    assert set(torch.serialization.get_safe_globals()) == allowed


def test_daily_forecast(history):
    forecast = predict.run_model(history.rename(columns={"log_date": "ds", "weight": "y"}))
    start = history["log_date"].iloc[-1] + pd.Timedelta(days=1)
    assert list(forecast.columns) == ["ds", "yhat"]
    assert forecast["ds"].tolist() == list(pd.date_range(start, periods=180))
    assert forecast["yhat"].map(math.isfinite).all()


@pytest.mark.parametrize("series", ["daily", "sma7"])
def test_backtest(history, series):
    config = backtest.BacktestConfig(series_type=series, max_origins=1, np_epochs=3)
    weights = history.set_index("log_date")["weight"]
    reference = weights.rolling(7).mean() if series == "sma7" else weights
    results = backtest.run_backtest(history, config)["NeuralProphet"]
    assert set(results) == {7, 14, 30}
    for days, rows in results.items():
        # 学習失敗時のスキップを見落とさないよう、各期間で予測を必須とする。
        assert len(rows) == 1
        error, actual, prediction, origin, target = rows[0]
        assert (target - origin).days == days
        assert actual == pytest.approx(reference.loc[pd.Timestamp(target)])
        assert math.isfinite(prediction)
        assert error == pytest.approx(prediction - actual)
        assert backtest.compute_metrics([error], [actual]) == pytest.approx({
            "mae": abs(error), "rmse": abs(error),
            "mape": abs(error / actual) * 100, "bias": error,
        })
