"""日次集計・予測・バックテストで共通の所有者確認と日次ログ取得。"""

import logging
import os
from uuid import UUID

logger = logging.getLogger(__name__)


def get_client():
    """バッチ実行時にだけ Supabase を読み込む。"""
    url = os.environ.get("SUPABASE_URL")
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        logger.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY")
        raise SystemExit(1)

    try:
        from supabase import create_client
    except ImportError:
        logger.error("supabase が未導入です。バッチ用の依存関係を確認してください。")
        raise SystemExit(1) from None

    # HTTP のリクエスト URL には user_id の検索条件が含まれる。
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
    try:
        return create_client(url, key)
    except Exception:
        logger.error("Supabase クライアントを初期化できません。")
        raise SystemExit(1) from None


def require_ml_owner(client, *, expected: str | None = None) -> str:
    """閲覧用 RLS と同じ登録先を確認する。保存前には取得時の所有者と照合する。"""
    try:
        value = client.rpc("get_ml_owner_id", {}).execute().data
    except Exception:
        logger.error("ML 所有者の設定を取得できないため処理を中止します。")
        raise SystemExit(1) from None

    try:
        if not isinstance(value, str):
            raise ValueError
        owner = UUID(value)
        if not owner.int or str(owner) != value:
            raise ValueError
    except ValueError:
        logger.error("ML 所有者が未登録または不正なため処理を中止します。")
        raise SystemExit(1) from None

    if expected is not None and value != expected:
        logger.error("処理中に ML 所有者が変わったため保存を中止します。")
        raise SystemExit(1)
    return value


def fetch_owner_daily_logs(client, owner_id: str, columns: str) -> list[dict]:
    """他の利用者や帰属不明の行を取得せず、必要な列だけを日付順に返す。"""
    try:
        rows = []
        total = None
        page_size = 1000
        while total is None or len(rows) < total:
            page = (
                client.table("daily_logs")
                .select(columns, count="exact")
                .eq("user_id", owner_id)
                .order("log_date")
                .range(len(rows), len(rows) + page_size - 1)
                .execute()
            )
            if page.count is None or (total is not None and total != page.count):
                raise ValueError("daily_logs count changed")
            total = page.count
            if (not page.data and len(rows) < total) or len(rows) + len(page.data) > total:
                raise ValueError("incomplete daily_logs")
            rows.extend(page.data)
        return rows
    except Exception:
        # 通信例外にはフィルター値が含まれ得るため本文を記録しない。
        logger.error("daily_logs を取得できないため処理を中止します。")
        raise SystemExit(1) from None
