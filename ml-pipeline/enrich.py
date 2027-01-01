"""
enrich.py — TDEE逆算・SMA計算・データ加工バッチ
旧: logic.py の enrich_data() を移植

実行: python ml-pipeline/enrich.py

■ モジュール構成 (責務分離):
    トップレベル import: 軽量標準ライブラリ + numpy + pandas + ml_owner
    supabase : get_client() 内で遅延 import（I/O 実行時のみ必要）

    純粋ロジック層 (ファイル I/O・外部依存なし):
        enrich_data()             — SMA7・TDEE逆算計算
        build_enriched_payload()  — enriched DataFrame → analytics_cache 形式

    外部 I/O 層 (supabase 依存):
        fetch_daily_logs()        — 所有者の日付・体重・摂取カロリーを取得
        save_analytics_cache()    — analytics_cache テーブルへ upsert

    実行入口:
        main()                    — 環境変数解決・エラーハンドリング・各層の呼び出し

── TDEE 推定仕様 ────────────────────────────────────────────────────────────
canonical source: このファイル (batch)
window:  後方7暦日（当日を含む）
平滑化:  実測日の移動平均差を経過日数で日割りし、有効な候補が7暦日に3日以上なら中央値を採用
係数:    KCAL_PER_KG_FAT = 7200 kcal/kg (Hall et al., 2012)
front 側でこの値を再計算・再平滑化しないこと。
front は analytics_cache["enriched_logs"] の tdee_estimated を表示・fallback・整形するだけにすること。
─────────────────────────────────────────────────────────────────────────────
"""

import logging
import math
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from ml_owner import fetch_owner_daily_logs, get_client, require_ml_owner

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)

KCAL_PER_KG_FAT = 7_200  # Hall et al., 2012 (旧6800から統一)
# ⚠ フロント側にも同名定数 (src/lib/utils/calcTdee.ts) が存在する。
#   canonical 計算はこちら (enrich.py) が担う。TS 側は theoretical 関数・helper 関数用。
#   この値を変更する場合は calcTdee.ts の KCAL_PER_KG_FAT も同時に更新すること。
SMA_WINDOW = 7  # 7日窓: 体重の週間周期変動（週1トレーニング・曜日による食事パターン）をならすため採用。
                # 水分・塩分・便通による単日±2 kg ノイズの影響を 1/7 に分散させる。
                # これより短いと週次リズムがノイズとして残り、長いと月次の実トレンドへの追従が遅れる。


# ── 純粋ロジック層 ─────────────────────────────────────────────────────────────


def eligible_calories(frame: pd.DataFrame) -> pd.Series:
    """確定と状態のない旧記録だけを集計する。体重の観測日は減らさない。"""
    calories = pd.to_numeric(frame["calories"], errors="coerce")
    if "nutrition_status" in frame:
        status = frame["nutrition_status"]
        calories = calories.where(status.isna() | status.eq("confirmed"))
    return calories.where(np.isfinite(calories) & (calories > 0))


def enrich_data(df: pd.DataFrame, *, as_of: date | None = None) -> pd.DataFrame:
    """TDEE逆算・SMA等を追加して返す。冪等性のため既存列を先に削除する。"""
    for col in ["weight_sma7", "tdee_estimated"]:
        if col in df.columns:
            df = df.drop(columns=[col])

    df = df.copy()
    df["log_date"] = pd.to_datetime(df["log_date"])
    cutoff = as_of or datetime.now(ZoneInfo("Asia/Tokyo")).date()
    df = df.loc[df["log_date"] <= pd.Timestamp(cutoff)]
    df = df.sort_values("log_date").reset_index(drop=True)

    # 時間窓は (当日 - 7日, 当日]。欠測行を追加せず、値のない日も観測に数えない。
    df = df.set_index("log_date")
    weights = pd.to_numeric(df["weight"], errors="coerce")
    weights = weights.where(np.isfinite(weights) & (weights > 0))
    window = f"{SMA_WINDOW}D"
    df["weight_sma7"] = weights.rolling(window, min_periods=1).mean()

    # 実測日の移動平均同士の差を経過日数で日割りする。前の実測が窓外なら比較しない。
    observed = df.loc[weights.notna(), "weight_sma7"]
    elapsed = observed.index.to_series().diff().dt.days
    per_day = observed.diff() / elapsed.where((elapsed > 0) & (elapsed < SMA_WINDOW))
    recorded = eligible_calories(df)
    candidates = recorded - per_day.reindex(df.index) * KCAL_PER_KG_FAT
    # 欠測と、入力が揃っても推定が成立しない日を区別する。
    df["tdee_invalid"] = candidates.notna() & (~np.isfinite(candidates) | (candidates <= 0))
    candidates = candidates.mask(df["tdee_invalid"])

    # 外れ値対策の中央値は有効な候補が7暦日に3日以上ある場合のみ。
    # 当日に候補がない行へ以前の推定を転記すると、後方平均の標本数が水増しされる。
    df["tdee_estimated"] = candidates.rolling(window, min_periods=3).median().where(candidates.notna())
    return df.reset_index()


def build_enriched_payload(df: pd.DataFrame) -> list[dict]:
    """enrich_data() 済みの DataFrame を analytics_cache.payload 形式のリストに変換する。

    log_date を "YYYY-MM-DD" 文字列、inf / NaN を None に正規化する。
    入力 df を変更しない。supabase を必要としない純粋変換。

    生成フィールド:
      - log_date        : YYYY-MM-DD 文字列
      - weight_sma7     : 7日単純移動平均体重 (kg)
      - tdee_estimated  : 推定 TDEE (kcal/日)。canonical source はこのバッチ。
      - tdee_invalid    : 非正値・非有限値を除外した日。収支と信頼度を保留する。
      - avg_tdee_7d     : 後方 SMA_WINDOW (7) 日の推定 TDEE 平均 (kcal/日)
                          短期変化確認の補助指標。front 側で再平均しない。
      - avg_tdee_14d    : 後方 14 日の推定 TDEE 平均 (kcal/日)
                          傾向判断用の基準線。7日平均より日次ノイズに強く、安定した水準を読む用途。
                          front 側で再平均しない。
      - avg_calories_7d : 後方 SMA_WINDOW (7) 日の摂取カロリー平均 (kcal/日)
                          front 側の週平均カロリー表示に使う場合はこの値を利用すること。
    """
    work = df.copy().sort_values("log_date").set_index("log_date")
    window = f"{SMA_WINDOW}D"
    # 有効な日次推定が7暦日に3日、14暦日に7日以上あれば平均を表示する。
    estimates = work["tdee_estimated"]
    invalid = estimates.notna() & (~np.isfinite(estimates) | (estimates <= 0))
    work["tdee_invalid"] = invalid | work.get("tdee_invalid", False)
    estimates = work["tdee_estimated"] = estimates.mask(work["tdee_invalid"])
    work["avg_tdee_7d"] = estimates.rolling(window, min_periods=3).mean()
    work["avg_tdee_14d"] = estimates.rolling("14D", min_periods=7).mean()

    if "calories" in work.columns:
        recorded = eligible_calories(work)
        work["avg_calories_7d"] = recorded.rolling(window, min_periods=1).mean()
    else:
        work["avg_calories_7d"] = np.nan
    work = work.reset_index()
    work["log_date"] = work["log_date"].dt.strftime("%Y-%m-%d")

    payload = work[[
        "log_date",
        "weight_sma7",
        "tdee_estimated",
        "tdee_invalid",
        "avg_tdee_7d",
        "avg_tdee_14d",
        "avg_calories_7d",
    ]].copy()
    # inf → NaN → None の順で正規化
    payload = payload.replace([np.inf, -np.inf], np.nan)
    payload = payload.where(pd.notna(payload), None)

    # to_dict() が None を NaN に戻すため、dict 変換後にも非有限値を除去する
    def sanitize(record: dict) -> dict:
        return {
            k: (None if isinstance(v, float) and not math.isfinite(v) else v)
            for k, v in record.items()
        }

    return [sanitize(r) for r in payload.to_dict(orient="records")]


# ── 外部 I/O 層 ───────────────────────────────────────────────────────────────


def fetch_daily_logs(client, owner_id: str) -> pd.DataFrame:
    """所有者の日次集計に必要な列だけを取得する。"""
    rows = fetch_owner_daily_logs(client, owner_id, "log_date,weight,calories,nutrition_status")
    return pd.DataFrame(rows)


def save_analytics_cache(client, records: list[dict]) -> None:
    """analytics_cache テーブルに enriched_logs を upsert する。"""
    client.table("analytics_cache").upsert(
        {
            "metric_type": "enriched_logs",
            "payload": records,
            "updated_at": datetime.now(timezone.utc).isoformat(),
        }
    ).execute()


# ── 実行入口 ──────────────────────────────────────────────────────────────────


def main() -> None:
    client = get_client()
    owner_id = require_ml_owner(client)
    df = fetch_daily_logs(client, owner_id)
    logger.info("Fetched %d rows from daily_logs.", len(df))

    if df.empty:
        logger.warning("No data found in daily_logs. Skipping.")
        return

    logger.info("Enriching data (%d rows)...", len(df))
    enriched = enrich_data(df)

    records = build_enriched_payload(enriched)

    require_ml_owner(client, expected=owner_id)
    logger.info("Saving enriched_logs (%d records) to 'analytics_cache'...", len(records))
    try:
        save_analytics_cache(client, records)
    except Exception:
        logger.error("Failed to save analytics_cache.")
        raise SystemExit(1) from None

    logger.info("Done. Saved %d enriched records to 'analytics_cache'.", len(records))


if __name__ == "__main__":
    main()
