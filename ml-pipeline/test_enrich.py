"""
test_enrich.py — enrich.py の平滑化・頑健化ロジックのテスト

改善後の TDEE 推定 (weight_sma7.diff() + rolling median) が以下を満たすことを検証する:
  1. 単日の体重スパイク (水分変動) が TDEE に過度に反映されない
  2. 体重・カロリー欠損があってもクラッシュしない
  3. 出力値が生理的に妥当な範囲に収まる
  4. 冪等性が保たれる

実行: pytest ml-pipeline/test_enrich.py -v
依存: pandas, numpy (requirements-ci.txt に含まれる)
      supabase は不要 — import enrich 時に supabase を要求しないことを保証する
"""
import math

import pandas as pd
import pytest

from enrich import enrich_data, build_enriched_payload


def _make_df(
    n: int = 30,
    base_weight: float = 65.0,
    base_cal: float = 2000.0,
) -> pd.DataFrame:
    """テスト用日次ログの生成 (周期的変動を含む)"""
    dates = pd.date_range("2026-01-01", periods=n, freq="D")
    weights = [base_weight - i * 0.05 + 0.15 * math.sin(i * 0.5) for i in range(n)]
    calories = [base_cal + 100 * math.cos(i * 0.3) for i in range(n)]
    return pd.DataFrame({"log_date": dates, "weight": weights, "calories": calories})


# ── 出力の基本確認 ─────────────────────────────────────────────────────────────

def test_output_columns_exist():
    df = enrich_data(_make_df())
    assert "tdee_estimated" in df.columns
    assert "weight_sma7" in df.columns


def test_output_length_unchanged():
    raw = _make_df(30)
    df = enrich_data(raw)
    assert len(df) == 30


# ── 平滑化の効果: 単日体重スパイクへの耐性 ────────────────────────────────────

def test_single_weight_spike_does_not_cause_extreme_tdee():
    """体重が1日で+3 kg 急増 (水分) しても TDEE が生理的範囲を大きく逸脱しない"""
    df_raw = _make_df(30)
    # 15日目に水分貯留を模倣した体重スパイクを注入
    df_raw.loc[14, "weight"] = df_raw.loc[14, "weight"] + 3.0
    df = enrich_data(df_raw)

    for i in [13, 14, 15, 16]:
        v = df.loc[i, "tdee_estimated"]
        if v is None or (isinstance(v, float) and not math.isfinite(v)):
            continue
        assert abs(v) < 6000, f"TDEE too extreme on day {i}: {v:.0f} kcal"


def test_smoothed_tdee_less_volatile_than_raw():
    """SMA7 ベースの TDEE は前日比差分ベースより変動幅が小さい"""
    df_raw = _make_df(30)
    # 何日かに意図的な体重ジャンプを入れる
    df_raw.loc[10, "weight"] += 2.0
    df_raw.loc[11, "weight"] -= 1.5
    df_raw.loc[20, "weight"] += 2.5

    df = enrich_data(df_raw)

    # 旧手法 (raw diff) と比較
    weight_raw_delta = df["weight"].diff()
    tdee_old = (df["calories"] - weight_raw_delta * 7200).dropna()

    tdee_new = df["tdee_estimated"].dropna()
    if len(tdee_old) > 3 and len(tdee_new) > 3:
        assert tdee_new.std() < tdee_old.std(), (
            f"新手法 (σ={tdee_new.std():.0f}) が旧手法 (σ={tdee_old.std():.0f}) より変動大"
        )


# ── 生理的妥当範囲 ──────────────────────────────────────────────────────────

def test_tdee_physiological_range():
    """通常の条件下で TDEE が 500〜5000 kcal に収まる"""
    df = enrich_data(_make_df())
    finite_values = [
        v for v in df["tdee_estimated"].tolist()
        if v is not None and isinstance(v, float) and math.isfinite(v)
    ]
    assert len(finite_values) >= 5, "TDEE の有効値が少なすぎます"
    for v in finite_values:
        assert 500 < v < 5000, f"TDEE out of physiological range: {v:.0f} kcal"


def test_weight_sma7_between_min_and_max():
    """weight_sma7 が元の体重の最小〜最大の範囲に収まる"""
    df = enrich_data(_make_df())
    w_min = df["weight"].min()
    w_max = df["weight"].max()
    sma = df["weight_sma7"].dropna()
    assert (sma >= w_min - 0.1).all()
    assert (sma <= w_max + 0.1).all()


# ── 欠損・頑健性 ──────────────────────────────────────────────────────────

def test_missing_weight_no_crash():
    """体重欠損があってもクラッシュしない"""
    df_raw = _make_df(20)
    df_raw.loc[[3, 5, 10], "weight"] = None
    df = enrich_data(df_raw)
    assert "tdee_estimated" in df.columns


def test_missing_calories_no_crash():
    """カロリー欠損があってもクラッシュしない"""
    df_raw = _make_df(20)
    df_raw.loc[[2, 6, 11], "calories"] = None
    df = enrich_data(df_raw)
    assert "tdee_estimated" in df.columns


def test_zero_calories_are_excluded_as_missing():
    """0 kcal は絶食日ではなく未記録として TDEE 候補に含めない"""
    df_raw = pd.DataFrame({
        "log_date": pd.date_range("2026-09-01", periods=4, freq="D"),
        "weight": [65.0] * 4,
        "calories": [2000.0, 2000.0, 0.0, 2000.0],
    })
    df = enrich_data(df_raw)
    assert pd.isna(df.loc[3, "tdee_estimated"])


def test_all_missing_weight_no_crash():
    """体重が全欠損でもクラッシュしない"""
    df_raw = _make_df(10)
    df_raw["weight"] = None
    df = enrich_data(df_raw)
    assert "tdee_estimated" in df.columns


def test_few_rows_no_crash():
    """行数が少なくてもクラッシュしない (min_periods=3 のため null になる場合がある)"""
    df = enrich_data(_make_df(n=5))
    assert "tdee_estimated" in df.columns


# ── 冪等性 ──────────────────────────────────────────────────────────────

def test_idempotent():
    """enrich_data を 2 回呼んでも結果が同一 (冪等性)"""
    df_raw = _make_df(30)
    result1 = enrich_data(df_raw)
    result2 = enrich_data(result1.copy())

    for i in range(len(result1)):
        v1 = result1["tdee_estimated"].iloc[i]
        v2 = result2["tdee_estimated"].iloc[i]
        if v1 is None or (isinstance(v1, float) and not math.isfinite(v1)):
            continue
        assert abs(v1 - v2) < 1e-6, f"Not idempotent at index {i}: {v1:.2f} vs {v2:.2f}"


# ── min_periods=3 の挙動確認 ────────────────────────────────────────────────

def test_early_rows_may_be_null():
    """先頭付近 (min_periods=3 未満) は TDEE が null/NaN でも許容"""
    df = enrich_data(_make_df(30))
    # 先頭の行は None または NaN が含まれても問題ない
    first_val = df["tdee_estimated"].iloc[0]
    assert first_val is None or (isinstance(first_val, float) and not math.isfinite(first_val)) or isinstance(first_val, float)


def test_sufficient_data_produces_estimates():
    """30 日分あれば後半に十分な有限 TDEE 値が得られる"""
    df = enrich_data(_make_df(30))
    # 後半 20 行のうち過半が有限値であること
    tail = df.tail(20)["tdee_estimated"].tolist()
    finite_count = sum(
        1 for v in tail
        if v is not None and isinstance(v, float) and math.isfinite(v)
    )
    assert finite_count >= 10, f"後半の有限 TDEE 値が少なすぎます: {finite_count}"


# ── build_enriched_payload のテスト ───────────────────────────────────────────

class TestBuildEnrichedPayload:
    """
    build_enriched_payload() の純粋変換ロジックを検証する。
    supabase なしで動作することをこのクラスが間接的に保証する。
    analytics_cache.payload["enriched_logs"] の構造仕様を文書化する役割も持つ。
    """

    def _make_enriched(self, n: int = 20) -> pd.DataFrame:
        return enrich_data(_make_df(n=n))

    def test_returns_list_of_dicts(self):
        """出力はリストであり、各要素が dict である。"""
        records = build_enriched_payload(self._make_enriched())
        assert isinstance(records, list)
        assert all(isinstance(r, dict) for r in records)

    def test_length_equals_input_rows(self):
        """出力レコード数が入力行数と一致する。"""
        df = self._make_enriched(30)
        records = build_enriched_payload(df)
        assert len(records) == 30

    def test_each_record_has_required_keys(self):
        """各レコードに log_date / weight_sma7 / tdee_estimated / avg_tdee_7d / avg_tdee_14d / avg_calories_7d が存在する。"""
        records = build_enriched_payload(self._make_enriched())
        for r in records:
            assert "log_date" in r
            assert "weight_sma7" in r
            assert "tdee_estimated" in r
            assert "avg_tdee_7d" in r
            assert "avg_tdee_14d" in r
            assert "avg_calories_7d" in r

    def test_avg_tdee_14d_min_periods(self):
        """avg_tdee_14d は min_periods=7 のため、
        有限な tdee_estimated が 7 件揃うまで None になる。"""
        records = build_enriched_payload(self._make_enriched(30))
        # 先頭付近は None、後半には有限値が出る
        later_values = [r["avg_tdee_14d"] for r in records[-10:]]
        finite_later = [v for v in later_values if v is not None]
        assert len(finite_later) >= 1, "30日分入力して後半に 14日平均が 1 件も出ていない"

    def test_avg_calories_7d_excludes_zero_as_missing(self):
        """0 kcal を週平均の分母・分子に含めない。"""
        df_raw = pd.DataFrame({
            "log_date": pd.date_range("2026-09-01", periods=7, freq="D"),
            "weight": [65.0] * 7,
            "calories": [2000.0, 2000.0, 0.0, 2000.0, 2000.0, 2000.0, 2000.0],
        })
        records = build_enriched_payload(enrich_data(df_raw))
        assert records[-1]["avg_calories_7d"] == pytest.approx(2000.0)

    def test_avg_tdee_14d_less_volatile_than_7d(self):
        """14日平均は 7日平均より変動が小さい (安定した基準線として機能する)。"""
        df_raw = _make_df(40)
        # 中盤に体重スパイクを注入してノイズを増やす
        df_raw.loc[15, "weight"] += 2.0
        df_raw.loc[25, "weight"] -= 1.5
        enriched = enrich_data(df_raw)
        records = build_enriched_payload(enriched)
        vals_7d = [r["avg_tdee_7d"] for r in records if r["avg_tdee_7d"] is not None]
        vals_14d = [r["avg_tdee_14d"] for r in records if r["avg_tdee_14d"] is not None]
        # 両方揃う後半だけで標準偏差を比較する
        if len(vals_7d) > 5 and len(vals_14d) > 5:
            import statistics

            std_7d = statistics.pstdev(vals_7d[-len(vals_14d):])
            std_14d = statistics.pstdev(vals_14d)
            assert std_14d <= std_7d + 1e-6, (
                f"14日平均 (σ={std_14d:.1f}) が 7日平均 (σ={std_7d:.1f}) より変動大"
            )

    def test_log_date_is_yyyy_mm_dd_string(self):
        """log_date が "YYYY-MM-DD" 形式の文字列になっている。"""
        records = build_enriched_payload(self._make_enriched())
        import re
        pattern = re.compile(r"^\d{4}-\d{2}-\d{2}$")
        for r in records:
            assert pattern.match(r["log_date"]), f"Bad log_date format: {r['log_date']}"

    def test_inf_values_become_none(self):
        """inf / -inf を含む列は None になる。"""
        df = self._make_enriched(10)
        df.loc[5, "tdee_estimated"] = float("inf")
        df.loc[6, "tdee_estimated"] = float("-inf")
        records = build_enriched_payload(df)
        assert records[5]["tdee_estimated"] is None
        assert records[6]["tdee_estimated"] is None

    def test_nan_values_become_none(self):
        """NaN を含む列は None になる。"""
        df = self._make_enriched(10)
        df.loc[3, "weight_sma7"] = float("nan")
        records = build_enriched_payload(df)
        assert records[3]["weight_sma7"] is None

    def test_does_not_mutate_input(self):
        """入力 DataFrame を変更しない。"""
        df = self._make_enriched(10)
        original_log_date_dtype = df["log_date"].dtype
        build_enriched_payload(df)
        assert df["log_date"].dtype == original_log_date_dtype

    def test_early_rows_tdee_may_be_none(self):
        """先頭付近 (min_periods=3 未満) の tdee_estimated は None でも許容。"""
        records = build_enriched_payload(self._make_enriched(10))
        # 1行目は None または float — クラッシュしないことを確認
        first = records[0]["tdee_estimated"]
        assert first is None or isinstance(first, float)


def test_enrich_only_saves_owner_rows(batch_client):
    import enrich

    enrich.main()
    batch_client.table("daily_logs").select.assert_called_once_with("log_date,weight,calories,nutrition_status", count="exact")
    saved = batch_client.table("analytics_cache").upsert.call_args.args[0]
    assert set(saved) == {"metric_type", "payload", "updated_at"}
    assert saved["metric_type"] == "enriched_logs"
    expected = pd.DataFrame([r for r in batch_client.rows if r["user_id"] == batch_client.owner])
    assert saved["payload"] == build_enriched_payload(enrich_data(expected))
    assert saved["payload"][-1]["tdee_estimated"] == 2300


def test_fetch_error_does_not_log_query_or_overwrite_cache(batch_client, caplog):
    import logging
    import enrich

    def failed_request(columns, **kwargs):
        url = "https://example.invalid/daily_logs?user_id=eq." + batch_client.owner
        logging.getLogger("httpx").info("GET %s", url)
        raise RuntimeError(url)

    batch_client.table("daily_logs").select.side_effect = failed_request
    with caplog.at_level(logging.INFO), pytest.raises(SystemExit) as exc:
        enrich.main()
    assert exc.value.code == 1
    assert "daily_logs" in caplog.text
    assert batch_client.owner not in caplog.text and "example.invalid" not in caplog.text
    batch_client.table("analytics_cache").upsert.assert_not_called()


def test_missing_service_config_stops_before_rpc(batch_client, monkeypatch):
    import enrich

    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY")
    with pytest.raises(SystemExit) as exc:
        enrich.main()
    assert exc.value.code == 1
    batch_client.rpc.assert_not_called()
    batch_client.table("analytics_cache").upsert.assert_not_called()


@pytest.mark.parametrize("module", ["enrich", "predict", "backtest"])
@pytest.mark.parametrize("problem", ["missing", "invalid", "ambiguous", "rpc_error", "no_rows"])
def test_no_writes_without_owner_input(batch_client, caplog, module, problem):
    import importlib

    execute = batch_client.rpc.return_value.execute
    if problem == "rpc_error":
        execute.side_effect = RuntimeError(batch_client.owner)
    elif problem == "no_rows":
        batch_client.rows[:] = [r for r in batch_client.rows if r["user_id"] != batch_client.owner]
    else:
        execute.return_value.data = {
            "missing": None, "invalid": "invalid-id",
            "ambiguous": [batch_client.owner, batch_client.other],
        }[problem]

    batch = importlib.import_module(module)
    if problem == "no_rows":
        batch.main()
    else:
        with pytest.raises(SystemExit) as exc:
            batch.main()
        assert exc.value.code == 1
        batch_client.table("daily_logs").select.assert_not_called()
        assert "ML 所有者" in caplog.text
    if module == "predict" and problem == "no_rows":
        from unittest.mock import call
        assert batch_client.rpc.call_args_list == [call("get_ml_owner_id", {}), call("weekly_forecast_mode", {})]
    else:
        batch_client.rpc.assert_called_once_with("get_ml_owner_id", {})
    assert batch_client.owner not in caplog.text and batch_client.other not in caplog.text
    assert "invalid-id" not in caplog.text
    batch_client.table("analytics_cache").upsert.assert_not_called()
    batch_client.table("predictions").upsert.assert_not_called()
    for suffix in ("runs", "metrics", "predictions"):
        batch_client.table("forecast_backtest_" + suffix).insert.assert_not_called()


@pytest.mark.parametrize("size", [999, 1000, 1001, 2001])
def test_owner_daily_pages(batch_client, size):
    from ml_owner import fetch_owner_daily_logs

    dates = pd.date_range("2020-01-01", periods=size).strftime("%Y-%m-%d").tolist()
    batch_client.rows[:] = [dict(user_id=batch_client.owner, log_date=d) for d in dates]
    batch_client.rows.append(dict(user_id=batch_client.other, log_date="2030-01-01"))
    rows = fetch_owner_daily_logs(batch_client, batch_client.owner, "log_date")
    assert [r["log_date"] for r in rows] == dates


def test_owner_daily_page_error_stops_batch(batch_client):
    from ml_owner import fetch_owner_daily_logs
    from unittest.mock import MagicMock

    first = MagicMock()
    page = first.eq.return_value.order.return_value.range.return_value.execute.return_value
    page.data, page.count = [{"log_date": "2026-01-01"}], 2
    select = batch_client.table("daily_logs").select
    select.side_effect = [first, RuntimeError("offline")]
    with pytest.raises(SystemExit):
        fetch_owner_daily_logs(batch_client, batch_client.owner, "log_date")
    assert select.call_count == 2


def test_weekly_weight_does_not_turn_a_week_into_one_day():
    raw = pd.DataFrame({
        "log_date": pd.date_range("2026-01-01", periods=14, freq="7D"),
        "weight": [70 - 0.5 * i for i in range(14)],
        "calories": [2200] * 14,
    })
    rows = build_enriched_payload(enrich_data(raw.iloc[::-1]))
    assert len(rows) == 14
    assert rows[-1]["weight_sma7"] == 63.5
    assert all(r["tdee_estimated"] is r["avg_tdee_7d"] is r["avg_tdee_14d"] is None for r in rows)


def test_alternate_days_use_elapsed_days_and_skip_missing_observations():
    raw = pd.DataFrame({
        "log_date": pd.date_range("2026-01-01", periods=20, freq="2D"),
        "weight": [70 - 0.2 * i for i in range(20)],
        "calories": [2200] * 20,
    })
    sparse = build_enriched_payload(enrich_data(raw))
    # 2日で0.2 kg変化。7日窓に4回、14日窓に7回の実測。
    assert sparse[-1]["weight_sma7"] == pytest.approx(66.5)
    for key in ("tdee_estimated", "avg_tdee_7d", "avg_tdee_14d"):
        assert sparse[-1][key] == pytest.approx(2920)
    dense = raw.set_index("log_date").asfreq("D").reset_index()
    with_gaps = build_enriched_payload(enrich_data(dense))
    assert with_gaps[::2] == sparse
    assert all(row["tdee_estimated"] is None for row in with_gaps[1::2])


def test_sufficient_daily_records_preserve_the_previous_calculation():
    raw = _make_df(40)
    rows = build_enriched_payload(enrich_data(raw))
    sma = raw.weight.rolling(7, min_periods=1).mean()
    estimates = (raw.calories - sma.diff() * 7200).rolling(7, min_periods=3).median()
    for key, expected in [
        ("weight_sma7", sma), ("tdee_estimated", estimates),
        ("avg_tdee_7d", estimates.rolling(7, min_periods=3).mean()),
        ("avg_tdee_14d", estimates.rolling(14, min_periods=7).mean()),
    ]:
        for row, value in zip(rows, expected):
            if pd.isna(value):
                assert row[key] is None
            else:
                assert row[key] == pytest.approx(value)


def test_non_positive_candidates_are_excluded_before_the_median():
    raw = _make_df(30)
    raw["calories"] = 2300
    raw["weight"] = [70] * 20 + [73] * 10
    rows = build_enriched_payload(enrich_data(raw))
    assert all(r["tdee_invalid"] and r["tdee_estimated"] is None for r in rows[20:27])
    assert rows[-1]["avg_tdee_7d"] is None
    assert rows[-1]["avg_tdee_14d"] is None
    assert rows[-1]["tdee_estimated"] == pytest.approx(2300)


@pytest.mark.parametrize("days, minimum", [(7, 3), (14, 7)])
@pytest.mark.parametrize("invalid", [-786, 0, float("inf")])
def test_tdee_averages_count_only_valid_days(days, minimum, invalid):
    raw = _make_df(days)
    raw["weight_sma7"] = 70
    raw["tdee_estimated"] = [2300] * (minimum - 1) + [invalid] * (days - minimum + 1)
    row = build_enriched_payload(raw)[-1]
    assert row["tdee_estimated"] is None and row["tdee_invalid"]
    assert row[f"avg_tdee_{days}d"] is None
    raw.loc[minimum - 1, "tdee_estimated"] = 2300
    assert build_enriched_payload(raw)[-1][f"avg_tdee_{days}d"] == 2300


def test_missing_data_cannot_fill_the_minimum_sample_counts():
    raw = _make_df(21)
    raw.loc[14:, "calories"] = [0, math.nan, 2100, 0, 2300, math.nan, 2200]
    raw.loc[16, "weight"] = None
    rows = build_enriched_payload(enrich_data(raw))
    assert rows[-1]["avg_calories_7d"] == 2200
    # 3日分の食事記録のうち1日は体重なし。推定の有効候補は2日しかない。
    assert rows[-1]["tdee_estimated"] is None
    assert rows[-1]["avg_tdee_7d"] is None
    assert rows[16]["tdee_estimated"] is None


def test_average_windows_exclude_older_valid_values():
    dates = pd.date_range("2026-01-01", periods=15)
    raw = pd.DataFrame({"log_date": dates, "weight": 70, "calories": 2000})
    data = enrich_data(raw).iloc[[0, 1, 2, 3, 4, 5, 8, 9, 14]].copy()
    data["tdee_estimated"] = [9999, 2000, 2000, 2000, 2000, 2000, 2100, 2300, 2200]
    last = build_enriched_payload(data)[-1]
    assert last["avg_tdee_7d"] == 2200
    assert last["avg_tdee_14d"] == 2075
    # 直近7日で2件、14日で6件に減ると、古い値を補わず未算出。
    sparse = data.drop(index=[1, 8])
    last = build_enriched_payload(sparse)[-1]
    assert last["avg_tdee_7d"] is last["avg_tdee_14d"] is None


def test_meal_status_does_not_filter_weight_or_use_plans():
    from datetime import date

    raw = pd.DataFrame({
        "log_date": pd.date_range("2026-12-24", periods=8),
        "weight": [70] * 6 + [71, 90],
        "calories": [1892, 2080, 2046, None, 2080, 2043, 620, 3850],
        "nutrition_status": [None] + ["confirmed"] * 5 + ["draft", "confirmed"],
    })

    def records(frame):
        return build_enriched_payload(enrich_data(frame, as_of=date(2026, 12, 30)))

    saved = records(raw)
    assert len(saved) == 7
    assert saved[-1]["avg_calories_7d"] == pytest.approx(2028.2)
    assert saved[-1]["tdee_estimated"] is None
    assert saved[-1]["weight_sma7"] == pytest.approx(70 + 1 / 7)
    raw.loc[6, "calories"] = 4000
    assert records(raw.iloc[:-1]) == saved
    raw.loc[6, ["calories", "nutrition_status"]] = [620, "confirmed"]
    assert records(raw)[-1]["avg_calories_7d"] == 1793.5
    raw.loc[6, "nutrition_status"] = "draft"
    assert records(raw) == saved
    assert records(raw.tail(1)) == []


def test_owner_cache_excludes_future_and_draft(batch_client):
    import enrich

    for row in batch_client.rows:
        row["nutrition_status"] = "draft"
    batch_client.rows.append(dict(batch_client.rows[0], log_date="2099-01-01"))
    enrich.main()
    saved = batch_client.table("analytics_cache").upsert.call_args.args[0]["payload"]
    assert saved and all(row["log_date"] < "2099-01-01" for row in saved)
    assert all(row["avg_calories_7d"] is row["tdee_estimated"] is None for row in saved)
