# 食品の補正前後の確認

対象者だけの food_master、menu_master、recipe_master、daily_logs をテーブル名別の配列にしたJSONを用意する。取得件数はDBの総件数と照合し、ページ上限による欠落を除く。スキーマは実環境の列型・NULL制約を確認し、特に熱量の整数型とPFCの小数桁制限に注意する。所有者と食品名で照合し、id 列の存在には依存しない。

非公開の計画ファイルの例（単位対応後の架空データ）

```json
{
  "owner": "a",
  "foods": [{"name":"A","kind":"volume","from":{"unit":"g"},"to":{"unit":"mL"}}],
  "menus": [{"name":"S","food":"A","amount":300}]
}
```

- kind は nutrition（栄養4値・出典）、category（分類）、volume（単位・必要なら栄養4値・出典）。from と to には同じ列を指定し、変更を許す列だけを含める。対象件数は個別の計画と突き合わせる。
- `node scripts/food-preflight.mjs before.json plan.json` で検査し、pending は未適用、applied は適用済み。要確認なら中止する。検査はDBに接続しない。
- 操作直前に再取得して退避時との差分を確認する。更新は対象の所有者・名前・旧値を再照合して一括で実施し、件数差や途中変更があれば確定しない。
- `node scripts/food-preflight.mjs before.json plan.json after.json` で verified を確認する。既存料理・日別記録・予定と対象外の列も比較する。
- 復旧時は変更した行が適用直後のままか再確認してから退避した列のみを戻す。競合時は中止する。退避データはリポジトリ外の本人のみ読める場所に置き、公開するのは集計件数と判定だけにする。

## General の移行

非公開の分類ごとの名前配列を categoryPlan(owner, groups) に渡す。調味料・ふりかけ6件、ナッツ・種子3件、豆類・大豆製品1件、Vegetables 1件以外は停止する。categoryUpdate(before, plan) は未適用のときだけ所有者・食品名・旧分類を照合するSQLを返す。生成物には非公開の対象情報が含まれるのでログに出力しない。

復旧時は退避内容と移行直後の状態を照合し、categoryUpdate(before, plan, true) を同一トランザクション内で実行する。分類が競合した場合は確定しない。
