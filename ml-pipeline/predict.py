"""
predict.py — NeuralProphet 体重予測バッチ
旧: logic.py の run_neural_model() / run_metabolic_simulation() を移植

実行: python ml-pipeline/predict.py

■ モジュール構成 (責務分離):
    トップレベル import: 軽量標準ライブラリ + pandas + ml_owner + neuralprophet_compat
    torch          : run_model() 内で遅延 import（学習時のみ必要）
    neuralprophet  : run_model() 内で遅延 import（torch 依存のため実行時のみ必要）
    supabase       : get_client() 内で遅延 import（I/O 実行時のみ必要）

    純粋ロジック層 (ファイル I/O・外部依存なし):
        run_model()        — NeuralProphet 学習・予測（torch/neuralprophet は内部で遅延 import）

    外部 I/O 層 (supabase 依存):
        fetch_daily_logs() — daily_logs テーブルから体重データを取得
        save_predictions() — predictions テーブルへ upsert

    実行入口:
        main()             — 環境変数解決・エラーハンドリング・各層の呼び出し
"""

import logging
import math
from datetime import date, datetime, timedelta, timezone

import pandas as pd

from ml_owner import fetch_owner_daily_logs, get_client, require_ml_owner
from neuralprophet_compat import neuralprophet_checkpoint_scope

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

MODEL_VERSION = "neuralprophet-v1"
FORECAST_DAYS = 180  # 大会日が半年先でもカバーできるよう拡張（旧版は90日）
ADAPTATION_FACTOR = 30  # 代謝適応係数 (日数)

# 長期イベント除外の定数 (backtest.py の _DEFAULT_LONG_EVENT_THRESHOLD と同値で同期する)
# 5日以上連続するイベント区間 + 終了後 5日間の回復期間を学習から除外する
_LONG_EVENT_THRESHOLD = 5
_LONG_EVENT_RECOVERY_DAYS = 5

# 本番予測バッチを成立させるための最低データ数。
# weekly_seasonality=True の NeuralProphet が学習を完了できる実用的な下限。
# 意図的に低めに設定し、データ蓄積初期でも予測バッチが稼働し続けるよう「継続性」を優先している。
# バックテスト評価用の下限 (backtest.py: _MIN_TRAIN_ROWS_NP=30) とは目的が異なる:
#   predict.py (14): 本番予測の継続性 — 14行未満でも予測不能にならないことを優先
#   backtest.py (30): 評価の安定性 — 複数の週次サイクルを確保し評価メトリクスの信頼性を担保
MIN_ROWS = 14


# ── 純粋ロジック層 ─────────────────────────────────────────────────────────────


def build_clean_series(
    df: pd.DataFrame,
    long_event_threshold: int = _LONG_EVENT_THRESHOLD,
    long_event_recovery_days: int = _LONG_EVENT_RECOVERY_DAYS,
) -> pd.DataFrame:
    """長期イベント区間を除いた学習用系列を返す。

    is_cheat_day / is_travel_day フラグが連続して long_event_threshold 日以上続く区間を
    「長期イベントブロック」とみなし、そのブロック本体 + 終了後 long_event_recovery_days 日間を
    学習対象から除外した DataFrame を返す。

    短期イベント (1〜long_event_threshold-1 日) は除外しない点が
    backtest.py の exclude_flagged_plus_recovery ポリシーと異なる。
    体重の長期的なトレンド学習への影響が小さい短期変動は除外しない方が
    データ量確保の観点から有利なため。

    Args:
        df: "ds" (datetime), "y" (float), 任意で "is_cheat_day" / "is_travel_day" (bool) を含む DataFrame。
        long_event_threshold: 長期イベントブロックとみなす最小連続日数。
        long_event_recovery_days: ブロック終了後の回復期間 (日数)。

    Returns:
        除外後の DataFrame ("ds", "y" 列のみ)。元の df は変更しない。
    """
    # 体重がない日のタグも連続日判定に使い、学習には観測だけを渡す。
    observed = df.loc[df["y"].gt(0) & df["y"].lt(math.inf), ["ds", "y"]].copy()
    if observed.empty:
        return observed
    # フラグカラムが存在しない場合は観測を返す (テスト用 / フラグ未取得環境への安全対策)
    if "is_cheat_day" not in df.columns and "is_travel_day" not in df.columns:
        return observed

    # イベント候補日を収集
    event_days: set[date] = set()
    if "is_cheat_day" in df.columns:
        for d in df.loc[df["is_cheat_day"] == True, "ds"].dt.date:  # noqa: E712
            event_days.add(d)
    if "is_travel_day" in df.columns:
        for d in df.loc[df["is_travel_day"] == True, "ds"].dt.date:  # noqa: E712
            event_days.add(d)

    if not event_days:
        return observed

    # 連続ブロックを検出
    sorted_days = sorted(event_days)
    blocks: list[tuple[date, date]] = []
    block_start = sorted_days[0]
    block_end = sorted_days[0]
    for d in sorted_days[1:]:
        if d == block_end + timedelta(days=1):
            block_end = d
        else:
            blocks.append((block_start, block_end))
            block_start = d
            block_end = d
    blocks.append((block_start, block_end))

    # 長期ブロック (>= threshold) のみ除外対象にする
    excluded: set[date] = set()
    long_block_count = 0
    for b_start, b_end in blocks:
        n_days = (b_end - b_start).days + 1
        if n_days < long_event_threshold:
            continue
        long_block_count += 1
        cur = b_start
        while cur <= b_end:
            excluded.add(cur)
            cur += timedelta(days=1)
        for i in range(1, long_event_recovery_days + 1):
            excluded.add(b_end + timedelta(days=i))

    if not excluded:
        return observed

    mask = observed["ds"].dt.date.isin(excluded)
    logger.info(
        "build_clean_series: %d long-event block(s), %d calendar days, %d observations excluded.",
        long_block_count,
        len(excluded),
        mask.sum(),
    )
    return observed.loc[~mask].copy()


def run_model(df: pd.DataFrame) -> pd.DataFrame:
    """NeuralProphet で予測を実行して予測 DataFrame を返す。

    torch / neuralprophet はこの関数内で遅延 import する（重い依存かつ実行時のみ必要）。
    import predict 時に torch / neuralprophet が要求されないよう意図的に遅延させている。

    Args:
        df: "ds" (datetime) と "y" (float) 列を持つ DataFrame。

    Returns:
        "ds" と "yhat" 列を持つ予測 DataFrame。
    """
    try:
        import torch as _torch
    except ImportError as e:
        raise ImportError(
            "torch が未導入です。ml-pipeline/requirements.txt をインストールしてください。"
        ) from e

    try:
        from neuralprophet import NeuralProphet
    except ImportError as e:
        raise ImportError(
            "neuralprophet が未導入です。ml-pipeline/requirements.txt をインストールしてください。"
        ) from e

    model = NeuralProphet(
        n_lags=0,
        epochs=500,
        weekly_seasonality=True,
        daily_seasonality=False,
    )
    with neuralprophet_checkpoint_scope(_torch):
        model.fit(df, freq="D", progress=None)

    future = model.make_future_dataframe(df, periods=FORECAST_DAYS, n_historic_predictions=0)
    forecast = model.predict(future)
    return forecast[["ds", "yhat1"]].rename(columns={"yhat1": "yhat"})


# ── 外部 I/O 層 ───────────────────────────────────────────────────────────────


def fetch_daily_logs(client, owner_id: str) -> pd.DataFrame:
    """Supabase から daily_logs を取得して予測用 DataFrame で返す。

    is_cheat_day / is_travel_day は長期イベント除外 (build_clean_series) のために取得する。
    """
    rows = fetch_owner_daily_logs(client, owner_id, "log_date,weight,is_cheat_day,is_travel_day")
    df = pd.DataFrame(rows)
    if df.empty:
        return pd.DataFrame(columns=["ds", "y", "is_cheat_day", "is_travel_day"])
    df["ds"] = pd.to_datetime(df["log_date"])
    df["y"] = pd.to_numeric(df["weight"], errors="coerce").astype(float)
    return df[["ds", "y", "is_cheat_day", "is_travel_day"]]


def save_predictions(client, records: list[dict]) -> None:
    """predictions テーブルに予測結果を upsert する。"""
    client.table("predictions").upsert(records, on_conflict="ds").execute()


# ── 実行入口 ──────────────────────────────────────────────────────────────────


def weekly_mode(client) -> str:
    try:
        result = client.rpc("weekly_forecast_mode", {}).execute().data
    except Exception as exc:
        if getattr(exc, "code", "") == "PGRST202" and "weekly_forecast_mode" in str(exc):
            return "off"
        raise
    if result not in ("off", "preview", "served"):
        raise ValueError("invalid weekly mode")
    return result


def prediction_frame(snap) -> pd.DataFrame:
    # Keep unmeasured event days for long-event exclusion.
    days = sorted(set(snap.data.weights) | set(snap.data.events))
    return pd.DataFrame({
        "ds": pd.to_datetime(days),
        "y": [snap.data.weights.get(d, float("nan")) for d in days],
        "is_cheat_day": ["cheat" in snap.data.events.get(d, ()) for d in days],
        "is_travel_day": ["travel" in snap.data.events.get(d, ()) for d in days],
    })


def daily_batch(client, owner_id, df_clean):
    if len(df_clean) < MIN_ROWS:
        logger.warning("Insufficient clean data. Skipping daily prediction.")
        return []
    forecast = run_model(df_clean)
    expected = pd.date_range(df_clean["ds"].max() + timedelta(days=1), periods=FORECAST_DAYS)
    if (not expected.equals(pd.DatetimeIndex(forecast["ds"]))
            or not all(math.isfinite(y) for y in forecast["yhat"])):
        raise ValueError("incomplete forecast")
    created_at = datetime.now(timezone.utc).isoformat()
    daily = [(row.ds.date(), float(row.yhat)) for row in forecast.itertuples(index=False)]
    records = [{"ds": str(day), "yhat": round(y, 3), "model_version": MODEL_VERSION,
                "created_at": created_at} for day, y in daily]
    require_ml_owner(client, expected=owner_id)
    save_predictions(client, records)
    logger.info("Upserted %d daily predictions.", len(records))
    return daily


def main(*, score_only: bool = False) -> None:
    from weekly_context import read_snapshot
    from weekly_score import score_history
    from weekly_store import attempts, save_attempts

    client = get_client()
    owner = require_ml_owner(client)
    cutoff = datetime.now(timezone.utc)
    failed = False
    snap = None
    try:
        mode = weekly_mode(client)
        if mode != "off":
            snap = read_snapshot(client, owner, cutoff)
            score_history(client, snap)
        else:
            logger.info("Weekly forecast unavailable or disabled.")
    except Exception:
        logger.error("Weekly setup or scoring failed.")
        failed = True

    if not score_only:
        daily = []
        trained = None
        try:
            frame = prediction_frame(snap) if snap else fetch_daily_logs(client, owner)
            clean = build_clean_series(frame)
            if len(clean) >= MIN_ROWS:
                trained = clean["ds"].max().date()
            daily = daily_batch(client, owner, clean)
        except Exception:
            logger.error("Daily prediction failed.")
            failed = True

        if snap:
            try:
                rows = attempts(snap, daily, MODEL_VERSION, trained, publish=mode == "served")
                if weekly_mode(client) != mode or read_snapshot(client, owner, cutoff) != snap:
                    raise ValueError("weekly input changed")
                save_attempts(client, snap, rows)
                logger.info("Saved weekly forecasts (%s).", mode)
            except Exception:
                logger.error("Weekly forecast failed.")
                failed = True
    if failed:
        raise SystemExit(1)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--score-only", action="store_true")
    main(score_only=parser.parse_args().score_only)
