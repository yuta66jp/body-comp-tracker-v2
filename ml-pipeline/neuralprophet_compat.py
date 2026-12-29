"""NeuralProphet 0.9.0 の学習率探索で使う一時チェックポイントの互換処理。"""

from contextlib import AbstractContextManager


def neuralprophet_checkpoint_scope(torch_module) -> AbstractContextManager:
    """fit 中だけ復元に必要な型を許可し、torch.load の既定動作は維持する。"""
    import numpy as np
    from neuralprophet import configure
    from neuralprophet.df_utils import ShiftScale
    from numpy._core.multiarray import _reconstruct, scalar
    from pandas._libs.tslibs.timedeltas import _timedelta_unpickle
    from pandas._libs.tslibs.timestamps import _unpickle_timestamp

    # このバッチが生成する設定・正規化情報だけを対象にする。
    # 許可リストはチェックポイントの内容から動的に拡張しない。
    return torch_module.serialization.safe_globals([
        configure.AR, configure.ConfigFutureRegressors, configure.ConfigSeasonality,
        configure.Normalization, configure.Season, configure.Train, configure.Trend,
        ShiftScale, _reconstruct, scalar,
        np.dtype, np.ndarray, np.dtypes.Float64DType, np.dtypes.Int64DType,
        _timedelta_unpickle, _unpickle_timestamp, torch_module.nn.SmoothL1Loss,
        torch_module.optim.AdamW, torch_module.optim.lr_scheduler.OneCycleLR,
    ])
