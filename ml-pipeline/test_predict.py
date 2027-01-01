"""
test_predict.py — predict.py の単体テスト

対象: fetch_daily_logs() の DataFrame 変換・run_model() の出力フォーマット

実行: pytest ml-pipeline/test_predict.py -v
依存: pandas (requirements-ci.txt に含まれる)
      torch / neuralprophet / supabase は不要 —
      import predict 時にこれらを要求しないことを保証する

■ テスト方針:
    run_model() は CI では NeuralProphet / torch をモックして検証する。
    fetch_daily_logs() の DataFrame 変換ロジックと
    main() の record 組み立てロジックは pandas のみで検証可能な部分を抽出して確認する。
    import 境界テストは本ファイルで一元管理する。
"""

import math
import sys

import pandas as pd
import pytest

_OWNER_ID = "79800000-0000-0000-0000-000000000001"


# ── import 境界テスト ─────────────────────────────────────────────────────────


class TestImportBoundary:
    """
    各モジュールが重い依存 (supabase / torch / neuralprophet) なしで import できることを確認する。

    requirements-ci.txt には supabase / torch / neuralprophet が含まれないため、
    CI でこれらのテストが通ることで「import 時副作用がない」ことを保証する。
    """

    def test_import_predict_without_supabase(self):
        """import predict が supabase なしで成功する。"""
        # predict が既に sys.modules にある場合は再 import して副作用が起きないことを確認
        if "predict" in sys.modules:
            del sys.modules["predict"]
        import predict  # noqa: F401 — import できることを確認するだけ
        assert "predict" in sys.modules

    def test_import_enrich_without_supabase(self):
        """import enrich が supabase なしで成功する。"""
        if "enrich" in sys.modules:
            del sys.modules["enrich"]
        import enrich  # noqa: F401
        assert "enrich" in sys.modules

    def test_import_predict_without_torch(self):
        """import predict が torch なしで成功する（torch は run_model() 内で遅延 import）。"""
        # torch を一時的に sys.modules から除外して import を試みる
        torch_backup = sys.modules.pop("torch", None)
        predict_backup = sys.modules.pop("predict", None)
        try:
            import predict  # noqa: F401
            assert "predict" in sys.modules
        finally:
            if torch_backup is not None:
                sys.modules["torch"] = torch_backup
            if predict_backup is not None:
                sys.modules["predict"] = predict_backup

    def test_import_predict_without_neuralprophet(self):
        """import predict が neuralprophet なしで成功する（neuralprophet は run_model() 内で遅延 import）。"""
        np_backup = sys.modules.pop("neuralprophet", None)
        predict_backup = sys.modules.pop("predict", None)
        try:
            import predict  # noqa: F401
            assert "predict" in sys.modules
        finally:
            if np_backup is not None:
                sys.modules["neuralprophet"] = np_backup
            if predict_backup is not None:
                sys.modules["predict"] = predict_backup


# ── fetch_daily_logs の DataFrame 変換ロジックのテスト ──────────────────────


class TestFetchDailyLogsTransform:
    """
    fetch_daily_logs() が Supabase レスポンスを正しく変換することを検証する。
    Supabase client をモックして純粋な変換ロジックを確認する。
    """

    def _make_mock_client(self, data: list[dict]):
        """Supabase client の select().eq().order().execute() を模倣するモック。"""
        class _Response:
            def __init__(self, d):
                self.data = d

        class _Query:
            def __init__(self, d):
                self._data = d
            def select(self, *_, count):
                assert count == "exact"
                return self
            def eq(self, column, value):
                assert (column, value) == ("user_id", _OWNER_ID)
                return self
            def order(self, *_):
                return self
            def range(self, start, end):
                self._page = self._data[start:end + 1]
                return self
            def execute(self):
                result = _Response(self._page)
                result.count = len(self._data)
                return result

        class _Client:
            def __init__(self, d):
                self._data = d
            def table(self, _):
                return _Query(self._data)

        return _Client(data)

    def _make_row(self, log_date: str, weight, cheat: bool = False, travel: bool = False) -> dict:
        return {"log_date": log_date, "weight": weight, "is_cheat_day": cheat, "is_travel_day": travel}

    def test_returns_expected_columns(self):
        """返り値は 'ds', 'y', 'is_cheat_day', 'is_travel_day' の4列を持つ。"""
        from predict import fetch_daily_logs
        client = self._make_mock_client([
            self._make_row("2026-01-01", 65.0),
            self._make_row("2026-01-02", 64.8),
        ])
        df = fetch_daily_logs(client, _OWNER_ID)
        assert list(df.columns) == ["ds", "y", "is_cheat_day", "is_travel_day"]

    def test_ds_is_datetime(self):
        """ds 列が datetime 型になっている。"""
        from predict import fetch_daily_logs
        client = self._make_mock_client([self._make_row("2026-01-01", 65.0)])
        df = fetch_daily_logs(client, _OWNER_ID)
        assert pd.api.types.is_datetime64_any_dtype(df["ds"])

    def test_y_is_float(self):
        """y 列が float 型になっている。"""
        from predict import fetch_daily_logs
        client = self._make_mock_client([self._make_row("2026-01-01", 65)])  # int として渡す
        df = fetch_daily_logs(client, _OWNER_ID)
        assert df["y"].dtype == float

    @pytest.mark.parametrize("missing_day", [1, 3, 5])
    @pytest.mark.parametrize("broken_tag", [False, True])
    def test_missing_weight_does_not_break_travel(self, missing_day, broken_tag, caplog):
        from predict import build_clean_series, fetch_daily_logs
        from backtest import fetch_weight_history, build_long_event_exclusion_dates, observed_weights

        rows = [
            self._make_row(f"2026-01-{day:02d}", None if day == missing_day else 65.0,
                           travel=day <= 5 and not (broken_tag and day == 3))
            for day in range(1, 12)
        ]
        logs = fetch_daily_logs(self._make_mock_client(rows), _OWNER_ID)
        history = fetch_weight_history(self._make_mock_client(rows), _OWNER_ID)
        excluded = build_long_event_exclusion_dates(history, 5, 5, [])
        expected = set() if broken_tag else set(pd.date_range("2026-01-01", periods=10).date)
        assert excluded == expected
        observed = observed_weights(history)
        assert len(observed) == 10 and not observed["weight"].isna().any()
        with caplog.at_level("INFO"):
            clean = build_clean_series(logs)
        assert set(clean["ds"].dt.date) == set(observed["log_date"].dt.date) - expected
        if not broken_tag:
            assert "10 calendar days, 9 observations excluded" in caplog.text

    def test_invalid_weights_never_become_observations(self):
        from predict import build_clean_series, fetch_daily_logs
        from backtest import fetch_weight_history, observed_weights

        rows = [self._make_row(f"2026-01-0{i}", w, travel=True)
                for i, w in enumerate([None, 0, -1, float("inf"), "invalid"], 1)]
        logs = fetch_daily_logs(self._make_mock_client(rows), _OWNER_ID)
        assert len(logs) == 5 and build_clean_series(logs).empty
        assert observed_weights(fetch_weight_history(self._make_mock_client(rows), _OWNER_ID)).empty

    def test_empty_response_returns_empty_dataframe_with_expected_columns(self):
        """daily_logs が完全に空でも KeyError にならず空 DataFrame を返す。"""
        from predict import fetch_daily_logs
        client = self._make_mock_client([])
        df = fetch_daily_logs(client, _OWNER_ID)
        assert isinstance(df, pd.DataFrame)
        assert list(df.columns) == ["ds", "y", "is_cheat_day", "is_travel_day"]
        assert len(df) == 0


# ── build_clean_series のテスト ──────────────────────────────────────────────


def _make_df(rows: list[dict]) -> pd.DataFrame:
    """テスト用 DataFrame を生成する。rows は log_date / weight / is_cheat_day / is_travel_day を含む。"""
    df = pd.DataFrame(rows)
    df["ds"] = pd.to_datetime(df["log_date"])
    df["y"] = df["weight"].astype(float)
    return df[["ds", "y", "is_cheat_day", "is_travel_day"]]


class TestBuildCleanSeries:
    """build_clean_series() の長期イベント除外ロジックを検証する。"""

    def test_no_events_returns_all_rows(self):
        """イベントフラグが全て False なら全行をそのまま返す。"""
        from predict import build_clean_series
        df = _make_df([
            {"log_date": "2026-01-01", "weight": 65.0, "is_cheat_day": False, "is_travel_day": False},
            {"log_date": "2026-01-02", "weight": 64.8, "is_cheat_day": False, "is_travel_day": False},
        ])
        clean = build_clean_series(df, long_event_threshold=5, long_event_recovery_days=5)
        assert len(clean) == 2
        assert list(clean.columns) == ["ds", "y"]

    def test_short_event_not_excluded(self):
        """threshold 未満の短期イベントは除外されない (3日 < threshold=5)。"""
        from predict import build_clean_series
        rows = [
            {"log_date": f"2026-01-{d:02d}", "weight": 65.0,
             "is_cheat_day": (3 <= d <= 5), "is_travel_day": False}
            for d in range(1, 11)
        ]
        df = _make_df(rows)
        clean = build_clean_series(df, long_event_threshold=5, long_event_recovery_days=5)
        assert len(clean) == 10  # 除外なし

    def test_long_event_block_excluded(self):
        """threshold 以上 (5日) の連続イベントはブロック + 回復期間が除外される。"""
        from predict import build_clean_series
        # 1/05 〜 1/09 (5日連続) = ブロック + 回復 5日 (1/10〜1/14) → 計 10日除外
        rows = [
            {"log_date": f"2026-01-{d:02d}", "weight": 65.0,
             "is_cheat_day": (5 <= d <= 9), "is_travel_day": False}
            for d in range(1, 21)
        ]
        df = _make_df(rows)
        clean = build_clean_series(df, long_event_threshold=5, long_event_recovery_days=5)
        # 20行 - 10行(ブロック5日+回復5日) = 10行残る
        assert len(clean) == 10
        remaining_dates = clean["ds"].dt.strftime("%Y-%m-%d").tolist()
        # 1/01〜1/04 は残る
        assert "2026-01-04" in remaining_dates
        # 1/05〜1/14 は除外される
        assert "2026-01-05" not in remaining_dates
        assert "2026-01-14" not in remaining_dates
        # 1/15〜1/20 は残る
        assert "2026-01-15" in remaining_dates

    def test_travel_day_flag_also_triggers_exclusion(self):
        """is_travel_day フラグも長期ブロックの検出に含まれる。"""
        from predict import build_clean_series
        rows = [
            {"log_date": f"2026-01-{d:02d}", "weight": 65.0,
             "is_cheat_day": False, "is_travel_day": (3 <= d <= 9)}  # 7日連続
            for d in range(1, 16)
        ]
        df = _make_df(rows)
        clean = build_clean_series(df, long_event_threshold=5, long_event_recovery_days=3)
        # ブロック 1/03〜1/09 (7日) + 回復 1/10〜1/12 (3日) = 10日除外
        assert len(clean) == 5

    def test_mixed_flags_merged_into_single_block(self):
        """is_cheat_day と is_travel_day が隣接している場合、1つの連続ブロックとして扱われる。"""
        from predict import build_clean_series
        rows = [
            {"log_date": f"2026-01-{d:02d}", "weight": 65.0,
             "is_cheat_day": (d in [5, 6, 7]), "is_travel_day": (d in [8, 9])}
            for d in range(1, 16)
        ]
        df = _make_df(rows)
        clean = build_clean_series(df, long_event_threshold=5, long_event_recovery_days=2)
        # ブロック 1/05〜1/09 (5日) + 回復 1/10〜1/11 (2日) = 7日除外
        assert len(clean) == 8

    def test_no_flag_columns_returns_ds_y_only(self):
        """フラグカラムが存在しない場合は全行を ds/y 列のみで返す。"""
        from predict import build_clean_series
        df = pd.DataFrame({
            "ds": pd.to_datetime(["2026-01-01", "2026-01-02"]),
            "y": [65.0, 64.8],
        })
        clean = build_clean_series(df)
        assert len(clean) == 2
        assert list(clean.columns) == ["ds", "y"]

    def test_returns_only_ds_y_columns(self):
        """返り値には ds と y のみが含まれる (フラグカラムは除去される)。"""
        from predict import build_clean_series
        rows = [
            {"log_date": f"2026-01-{d:02d}", "weight": 65.0,
             "is_cheat_day": False, "is_travel_day": False}
            for d in range(1, 6)
        ]
        df = _make_df(rows)
        clean = build_clean_series(df)
        assert list(clean.columns) == ["ds", "y"]

    def test_constants_match_backtest_defaults(self):
        """_LONG_EVENT_THRESHOLD と _LONG_EVENT_RECOVERY_DAYS が backtest.py のデフォルト値と一致する。"""
        from predict import _LONG_EVENT_THRESHOLD, _LONG_EVENT_RECOVERY_DAYS
        assert _LONG_EVENT_THRESHOLD == 5
        assert _LONG_EVENT_RECOVERY_DAYS == 5


# ── 学習時のチェックポイント互換処理 ─────────────────────────────────────────

class TestNeuralProphetCheckpoint:
    def test_scope_ends_before_forecast(self, neuralprophet_runtime):
        from predict import run_model

        runtime = neuralprophet_runtime
        result = run_model(pd.DataFrame({"ds": [pd.Timestamp("2025-12-31")], "y": [73.5]}))

        assert runtime.events == ["enter", "fit", "exit", "predict"]
        assert runtime.module.NeuralProphet.call_args.kwargs["epochs"] == 500
        assert runtime.model.make_future_dataframe.call_args.kwargs["periods"] == 180
        assert list(result.columns) == ["ds", "yhat"]
        assert result["yhat"].tolist() == [74.0]

    def test_scope_ends_on_fit_failure(self, neuralprophet_runtime):
        from predict import run_model

        runtime = neuralprophet_runtime
        runtime.model.fit.side_effect = RuntimeError("fit failed")
        with pytest.raises(RuntimeError, match="fit failed"):
            run_model(pd.DataFrame())
        assert runtime.events == ["enter", "exit"]


# ── record 組み立てロジックのテスト ─────────────────────────────────────────


class TestRecordAssembly:
    """
    main() 内の record 組み立てロジックを predict.py の定数と照合して確認する。
    NeuralProphet / Supabase に依存しない純粋な変換部分を抽出して検証する。
    """

    def test_model_version_constant(self):
        """MODEL_VERSION 定数が期待値を持つ。"""
        from predict import MODEL_VERSION
        assert MODEL_VERSION == "neuralprophet-v1"

    def test_forecast_days_constant(self):
        """FORECAST_DAYS 定数が 180 以上である。"""
        from predict import FORECAST_DAYS
        assert FORECAST_DAYS >= 180

    def test_min_rows_constant(self):
        """MIN_ROWS 定数が 14 である。"""
        from predict import MIN_ROWS
        assert MIN_ROWS == 14


def test_predict_only_trains_on_owner_and_keeps_upsert_format(batch_client, monkeypatch):
    import predict

    def forecast(df):
        assert list(df.columns) == ["ds", "y"]
        assert df["ds"].tolist() == list(pd.date_range("2026-01-01", periods=70))
        assert df["y"].tolist() == [70.0] * 70
        return pd.DataFrame({"ds": pd.date_range("2026-03-12", periods=predict.FORECAST_DAYS), "yhat": 70.1234})

    monkeypatch.setattr(predict, "run_model", forecast)
    predict.main()
    batch_client.table("daily_logs").select.assert_called_once_with("log_date,weight,is_cheat_day,is_travel_day", count="exact")
    saved = batch_client.table("predictions").upsert.call_args
    assert saved.kwargs == {"on_conflict": "ds"}
    rows = saved.args[0]
    assert len(rows) == 180 and len({r["created_at"] for r in rows}) == 1
    assert rows[0] == dict(ds="2026-03-12", yhat=70.123, model_version=predict.MODEL_VERSION,
                           created_at=rows[0]["created_at"])
    batch_client.table("predictions").upsert.assert_called_once()


@pytest.mark.parametrize("problem", ["empty", "missing", "duplicate", "shifted", "nan", "inf"])
def test_predict_keeps_previous_run_if_forecast_is_incomplete(batch_client, monkeypatch, problem):
    import predict

    def forecast(df):
        result = pd.DataFrame({"ds": pd.date_range("2026-03-12", periods=predict.FORECAST_DAYS), "yhat": 70.0})
        if problem == "empty":
            return result.iloc[:0]
        if problem == "missing":
            return result.iloc[1:]
        if problem == "duplicate":
            result.loc[1, "ds"] = result.loc[0, "ds"]
        elif problem == "shifted":
            result["ds"] += pd.Timedelta(days=1)
        else:
            result.loc[2, "yhat"] = float(problem)
        return result

    monkeypatch.setattr(predict, "run_model", forecast)
    with pytest.raises(SystemExit):
        predict.main()
    batch_client.table("predictions").upsert.assert_not_called()


def test_predict_stops_if_owner_changes_during_training(batch_client, monkeypatch, caplog):
    import predict

    def forecast(df):
        batch_client.rpc.return_value.execute.return_value.data = batch_client.other
        return pd.DataFrame({"ds": pd.date_range("2026-03-12", periods=predict.FORECAST_DAYS), "yhat": 70.1234})

    monkeypatch.setattr(predict, "run_model", forecast)
    with pytest.raises(SystemExit):
        predict.main()
    batch_client.table("predictions").upsert.assert_not_called()
    assert batch_client.owner not in caplog.text and batch_client.other not in caplog.text

def test_weekly_calendar():
    import json
    from datetime import datetime
    from pathlib import Path
    from weekly import forecast_day, representative, target_week

    cases = Path(__file__).with_name("weekly_cases.json")
    for time, day, main, horizon, start, end in json.loads(cases.read_text()):
        origin = forecast_day(datetime.fromisoformat(time.replace("Z", "+00:00")))
        assert origin.isoformat() == day
        assert representative(origin) == main
        assert [d.isoformat() for d in target_week(origin, horizon)] == [start, end]
    with pytest.raises(ValueError):
        target_week(origin, 90)
    with pytest.raises(ValueError):
        forecast_day(datetime(2030, 1, 6))

def weekly_case(values, tags=()):
    from datetime import datetime, timedelta, timezone
    from weekly_inputs import calendar

    cutoff = datetime(2026, 3, 1, tzinfo=timezone.utc)
    rows = [dict(log_date=str(cutoff.date() - timedelta(days=len(values) - i - 1)),
                 user_id=_OWNER_ID, weight=value, is_cheat_day=i in tags)
            for i, value in enumerate(values)]
    return calendar(rows[::-1], _OWNER_ID, cutoff)


def test_weekly_cutoff_and_coverage():
    from datetime import datetime, timezone
    from weekly_inputs import calendar

    data = weekly_case([60, 70, 72, 74, 76, None, None, None], [5])
    assert data.mean == 73 and data.hold is None and data.gap == 3 and len(data.events) == 1
    assert weekly_case([60, 70, 72, 74, None, None, None, None]).hold == "too_few"
    assert weekly_case([70] + [None] * 6).hold == "too_few"
    assert weekly_case([70] + [None] * 7).hold == "stale"
    assert weekly_case([0, -1, float("nan"), True, "inf", None]).hold == "no_weight"
    assert weekly_case([70] * 6 + [None]).gap == 1
    cutoff = datetime(2026, 3, 1, tzinfo=timezone.utc)
    row = dict(user_id=_OWNER_ID, log_date="2026-03-02", is_travel_day=True, weight=90)
    assert calendar([row], _OWNER_ID, cutoff) == weekly_case([])
    planned = dict(user_id=_OWNER_ID, log_date="2026-03-01", weight=None, calories=420, nutrition_status="draft")
    assert calendar([planned], _OWNER_ID, cutoff).hold == "no_weight"
    assert calendar([dict(planned, weight=70)], _OWNER_ID, cutoff).mean == 70
    row["log_date"] = "2026-03-01"
    for rows in ([row, row], [dict(row, user_id="other")],
                 [dict(row, updated_at="2026-03-01T00:01:00+00:00")]):
        with pytest.raises(ValueError):
            calendar(rows, _OWNER_ID, cutoff)

def test_weekly_damped_filter():
    from weekly_kalman import State, kalman, event_noise, DAY

    x = State(70).step(71)
    var = .25 + .96 ** 2 * .0025 + .14 ** 2
    assert x.level == pytest.approx(70 + var / (var + .25))
    assert x.slope == pytest.approx(.96 ** 2 * .0025 / (var + .25))
    assert x.step(None).level == pytest.approx(x.level + .96 * x.slope)
    assert State(70).step(90) == State(70).step(85)
    for direction in (-1, 0, 1):
        data = weekly_case([70 + direction * i / 50 for i in range(50)] + [None] * 30)
        results = kalman(data)
        assert results == kalman(data)
        assert all(math.isfinite(y) for y in results.values())
        assert (results[30] - results[7]) * direction > 0 if direction else results[30] == 70
    tagged = weekly_case([70, None, None], [1, 2])
    assert [event_noise(tagged, tagged.day + i * DAY) for i in range(-1, 5)] == [1, 9, 9, 5, 2, 1]
    steady = [70] * 21
    assert kalman(weekly_case(steady + [71], [20]))[7] < kalman(weekly_case(steady + [71]))[7]
    assert kalman(weekly_case(steady + [71], [21])) == kalman(weekly_case(steady + [71]))
    assert kalman(weekly_case(steady + [72]))[7] < kalman(weekly_case(steady + [72] * 5))[7]

def test_weekly_theta(monkeypatch):
    from statsmodels.tsa.forecasting.theta import ThetaModel
    from weekly_models import theta, carry_forward, full_week

    assert carry_forward(weekly_case([None, 70, None, 72, None])) == [70, 70, 72, 72]
    assert theta(weekly_case([70] * 13)).reason == "short_history"
    assert theta(weekly_case([70] * 28)).value == pytest.approx(70, abs=.01)
    for values in ([70 + i * .02 for i in range(56)], [69, 70, None, 71, 70, 70, 70] * 8):
        data = weekly_case(values)
        actual = theta(data)
        assert actual == theta(data)
        assert actual.value is not None and 69 < actual.value < 72
    assert full_week([71] * 6).reason == "incomplete"
    assert full_week([float("nan")] * 7).reason == "invalid"
    assert theta(data).value == pytest.approx(70)
    data = weekly_case([70 + i * .02 for i in range(56)])
    monkeypatch.setattr(ThetaModel, "fit", lambda self: 1 / 0)
    assert theta(data).reason == "theta_failed"

def test_primary_mix_and_exceptions():
    from weekly_models import Estimate, primary, switch_reason

    normal = weekly_case([70] * 21)
    k, t = Estimate(70), Estimate(70.4)
    assert primary(normal, 7, k, t)["value"] == pytest.approx(70.2)
    for h in (14, 30):
        assert primary(normal, h, Estimate(h), t)["value"] == (70 + h) / 2
    for tail, tags, expected in [([None], [], "normal"), ([None, None], [], "gap"),
                                 ([71.5], [], "normal"), ([71.51], [], "jump"),
                                 ([72], [18], "event"), ([72], [17], "jump")]:
        data = weekly_case([70] * 21 + tail, tags)
        assert switch_reason(data) == expected
        value = primary(data, 7, k, t)["value"]
        assert value == pytest.approx((70 + data.mean) / 2 if expected in ("gap", "jump") else 70.2)
    assert switch_reason(weekly_case([70] * 7)) == "unknown"
    assert primary(weekly_case([70] * 3), 7, k, t)["reason"] == "too_few"
    assert primary(normal, 7, k, Estimate(reason="theta_failed"))["status"] == "failed"
    assert primary(normal, 14, Estimate(float("inf")), t)["status"] == "failed"

def test_weekly_candidate_dates():
    from weekly_models import Estimate, comparisons, DAY

    data = weekly_case([70] * 30)
    def compare(h, daily):
        return comparisons(data, h, Estimate(72), Estimate(70), daily, "np-v1")

    daily = [(data.day + i * DAY, 69. + i) for i in range(-5, 31)]
    short = compare(7, daily)
    assert short["hybrid"]["value"] == 71.5 and short["np"]["value"] == 73
    assert compare(14, daily)["np"]["value"] == 80
    assert compare(30, daily)["np"]["value"] == 96
    assert "hybrid" not in compare(30, daily)
    assert compare(30, daily[:-1])["np"]["reason"] == "np:incomplete"
    assert compare(30, daily + daily[-1:])["np"]["reason"] == "np:duplicate_date"
    assert compare(7, [])["mean"]["value"] == 70
    assert compare(7, [])["hybrid"]["status"] == "failed"
    assert compare(7, [(data.day + DAY, None)] + daily[7:])["np"]["reason"] == "np:invalid"

def test_weekly_trends(monkeypatch):
    from types import SimpleNamespace
    from statsmodels.tsa.holtwinters import Holt
    from weekly_models import trends, Estimate

    data = weekly_case([70] * 28)
    k = Estimate(71)
    assert not trends(data, 7, k, "normal")
    for phase in ("transition", "unknown"):
        assert trends(data, 14, k, phase)["k_holt"]["status"] == "ineligible"
    assert trends(data, 14, k, "normal")["k_holt"]["value"] == 70.5
    rows = trends(data, 30, k, "transition")
    assert set(rows) == {"k_local", "k_holt"}
    assert all(x["value"] == 70.5 for x in rows.values())
    assert trends(weekly_case([70] * 10), 30, k, "normal")["k_local"]["status"] == "held"
    for slope in (-.02, .02):
        data = weekly_case([70 + i * slope + math.sin(i) * .1 for i in range(60)])
        result = trends(data, 30, Estimate(70), "normal")
        assert (result["k_holt"]["value"] - 70) * slope > 0
        assert result["k_local"]["status"] in ("ready", "failed")
        assert result["k_local"].get("reason") in (None, "local:not_converged")
    monkeypatch.setattr(Holt, "fit", lambda self: SimpleNamespace(mle_retvals=SimpleNamespace(success=False)))
    assert trends(data, 14, k, "normal")["k_holt"]["reason"] == "holt:not_converged"

def test_frozen_weekly_plan():
    from datetime import datetime, timezone
    from weekly_context import snapshot, membership
    from weekly_inputs import DAY

    now = datetime(2026, 1, 15, tzinfo=timezone.utc)
    first = dict(id=1, user_id=_OWNER_ID, start_date="2025-10-01", phase="Cut",
                 end_date="2026-01-01", updated_at=now.isoformat())
    plan = dict(first, id=2, phase="Bulk", start_date="2026-01-02", end_date=None,
                monthly_plan_start_date="2026-01-05", monthly_plan_overrides=[{"targetWeight": 70}])
    read = lambda: snapshot(_OWNER_ID, now, [], [first, plan])
    a = read()
    assert a.input_version == read().input_version
    assert a.context["stage"] == "transition" and a.context["elapsed"] == 13
    assert membership(a.seasons, now.date() + DAY)["stage"] == "normal"
    assert membership([plan, plan], now.date())["kind"] == "ambiguous"
    assert membership([], now.date())["stage"] == "unknown"
    plan["monthly_plan_overrides"][0]["targetWeight"] = 71
    assert read().input_version != a.input_version
    assert read().data == a.data
    assert a.context["season"]["monthly_plan_overrides"][0]["targetWeight"] == 70
    assert a.context["season"]["target_date"] is None
    plan["updated_at"] = (now + DAY).isoformat()
    with pytest.raises(ValueError):
        read()

def test_atomic_weekly_attempts():
    from unittest.mock import MagicMock
    from datetime import datetime, timezone
    from weekly_context import snapshot
    from weekly_store import attempts, save_attempts

    now = datetime(2026, 3, 1, tzinfo=timezone.utc)
    logs = [dict(user_id=_OWNER_ID, log_date=str(d), weight=w)
            for d, w in weekly_case([70] * 21).weights.items()]
    snap = snapshot(_OWNER_ID, now, logs, [])
    rows = attempts(snap, [], "np-test", None, publish=True)
    assert [r["mode"] for r in rows] == ["served"] * 3
    assert rows[0]["models"]["theta_k"]["value"] == 70
    assert rows[1]["models"]["np"]["status"] == "failed"
    assert all(r["mode"] == "preview" for r in attempts(snap, [], "test", None, publish=False))
    client = MagicMock()
    client.rpc.return_value.execute.return_value.data = _OWNER_ID
    save_attempts(client, snap, rows)
    client.rpc.assert_called_with("append_forecast_weeks", {"batch": rows})
    with pytest.raises(ValueError):
        save_attempts(client, snap, rows[:-1])
    client.rpc.return_value.execute.return_value.data = None
    with pytest.raises(SystemExit):
        save_attempts(client, snap, rows)

def test_weekly_score_corrections():
    from datetime import datetime, timezone
    from weekly_context import snapshot
    from weekly_score import revision, errors

    row = dict(id="one", user_id=_OWNER_ID, origin="2026-01-04", horizon=7, mode="served",
               week_start="2026-01-05", week_end="2026-01-11", forecast_week_scores=[])
    logs = [dict(user_id=_OWNER_ID, log_date=f"2026-01-{i:02}", weight=70.5, is_travel_day=i == 6)
            for i in range(5, 12)]

    def score(day, n):
        return revision(snapshot(_OWNER_ID, datetime(2026, 1, day, tzinfo=timezone.utc),
                                 logs[:n], []), row)

    assert score(10, 5)["status"] == "pending"
    assert score(11, 7)["actual"] is None
    assert score(12, 5)["status"] == "insufficient"
    for i, count in enumerate([7, 7, 6, 7]):
        logs[-1]["weight"] = 71 if i == 1 else 70.5
        current = score(12, count)
        assert current["revision"] == i + 1 and current["events"] == ["travel"]
        assert (current["actual"] is None) == (count == 6)
        row["forecast_week_scores"] = [current]
        assert score(13, count) is None
    models = {"a": dict(status="ready", value=70.2), "b": dict(status="failed")}
    assert errors(models, None) == {}
    assert errors(models, current["actual"])["a"] == pytest.approx({"error": -.3, "absolute": .3})

@pytest.mark.parametrize("mode,scenario", [("preview","ok"), ("served","ok"), ("served","failure"),
                                           ("served","score"), ("served","insufficient")])
def test_daily_and_weekly_batch(batch_client, monkeypatch, mode, scenario):
    from datetime import datetime, timezone
    from unittest.mock import Mock
    import predict
    import weekly_store
    import weekly_score
    import weekly_context

    owner = batch_client.owner
    logs = batch_client.rows[:70] if scenario != "insufficient" else []
    snap = weekly_context.snapshot(owner, datetime(2026, 3, 11, tzinfo=timezone.utc), logs, [])
    monkeypatch.setattr(predict, "weekly_mode", lambda client: mode)
    monkeypatch.setattr(weekly_context, "read_snapshot", lambda *args: snap)
    scores, saved = Mock(), Mock()
    monkeypatch.setattr(weekly_score, "score_history", scores)
    monkeypatch.setattr(weekly_store, "save_attempts", saved)
    forecast = Mock(return_value=pd.DataFrame({"ds": pd.date_range("2026-03-12", periods=180), "yhat": 70.1}))
    monkeypatch.setattr(predict, "run_model", forecast)
    if scenario == "failure":
        forecast.side_effect = RuntimeError
        with pytest.raises(SystemExit):
            predict.main()
    else:
        predict.main(score_only=scenario == "score")
    scores.assert_called_once()
    assert forecast.call_count == int(scenario not in ("score", "insufficient"))
    assert batch_client.table("predictions").upsert.call_count == int(scenario == "ok")
    if scenario == "score":
        saved.assert_not_called()
        return
    rows = saved.call_args.args[-1]
    assert len(rows) == 3
    assert rows[0]["mode"] == ("attempt" if not logs else mode)
    if logs:
        assert rows[0]["models"]["theta_k"]["value"] == 70
        assert rows[0]["models"]["np"]["status"] == ("ready" if scenario == "ok" else "failed")


def test_weekly_deployment_modes():
    from unittest.mock import Mock
    from predict import weekly_mode

    client = Mock()
    exc = RuntimeError("public.weekly_forecast_mode missing")
    exc.code = "PGRST202"
    client.rpc.side_effect = exc
    assert weekly_mode(client) == "off"
    exc.code = "other"
    with pytest.raises(RuntimeError):
        weekly_mode(client)

@pytest.mark.parametrize("events", range(4))
def test_weekly_rolling_scenarios(events):
    """A six-month fixture; deliberately no ranking or minimum accuracy claim."""
    from datetime import date, datetime, timedelta, timezone
    from random import Random
    from statistics import fmean
    from weekly import DEFINITION, HORIZONS, target_week
    from weekly_context import snapshot
    from weekly_models import primary, theta, Estimate
    from weekly_kalman import kalman
    from weekly_score import actual_phase
    from weekly_store import attempts

    rng = Random(9100 + events)
    day = date(2026, 1, 4)
    logs, weight = [], 72
    spikes = set([27, 80, 134][:events])
    dates = [day + timedelta(days=i) for i in range(180)]
    for i, d in enumerate(dates):
        weight += -.04 if i < 57 or i >= 128 else .018 if i < 96 else 0
        y = weight + rng.uniform(-.12, .12) + (2 if i-1 in spikes or i == 103 else 0)
        logs.append(dict(log_date=str(d), user_id=_OWNER_ID, weight=None if 90 <= i <= 97 else y,
                         is_cheat_day=i in spikes, is_travel_day=events == 3 and 68 <= i <= 70))
    seasons = [dict(user_id=_OWNER_ID, id=a, start_date=str(dates[a]), phase=p, updated_at="2025-12-31T00:00Z",
                    end_date=str(dates[b]) if b else None)
               for a, b, p in [(0, 55, "Cut"), (56, 118, "Bulk"), (119, None, "Cut")]]
    def snap(i, rows):
        return snapshot(_OWNER_ID, datetime.combine(dates[i], datetime.min.time(), timezone.utc), rows, seasons)
    final = snap(179, logs)
    groups = {}
    for i in range(21, 148, 7):
        a = snap(i, logs)
        assert a == snap(i, logs[:i+1])
        assert a == snap(i, logs[:i+1] + [dict(logs[-1], weight=111, is_cheat_day=True)])
        if i == 70:
            opts = dict(daily=[], daily_version="fixture", trained=None, publish=True)
            assert attempts(a, **opts) == attempts(snap(i, logs[:i+1]), **opts)
        ks, t = kalman(a.data), theta(a.data)
        for h in HORIZONS:
            start, end = target_week(dates[i], h)
            phase = actual_phase(final, dates[i], start, end)
            key = h, "cross" if phase["crosses"] else "recent" if phase["transition"] else "normal"
            by_day = groups.setdefault(key, {})
            model = primary(a.data, h, Estimate(ks[h]), t)
            assert DEFINITION["primary"][str(h)] == ("theta_k" if h == 7 else "k_mean")
            actuals = [final.data.weights.get(start + timedelta(days=j)) for j in range(7)]
            if model["status"] == "ready":
                assert math.isfinite(model["value"])
            by_day[dates[i]] = (model.get("value"), a.data.mean,
                               fmean(actuals) if None not in actuals else None)
    assert {stage for h, stage in groups} == {"cross", "recent", "normal"}
    for rows in groups.values():
        common = [r for r in rows.values() if None not in r]
        coverage = sum(r[0] is not None for r in rows.values()) / len(rows)
        assert 0 <= coverage <= 1
        for index in (0, 1):
            diffs = [r[index] - r[2] for r in common]
            if diffs:
                mae = fmean(map(abs, diffs))
                p90 = sorted(map(abs, diffs))[math.ceil(.9 * len(diffs)) - 1]
                assert mae + 1e-10 >= abs(fmean(diffs)) and math.isfinite(p90)
