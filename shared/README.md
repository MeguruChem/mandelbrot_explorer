# 2 つのエクスプローラーで共通のコード

マンデルブロ・エクスプローラー（`mandelbrot/index.html`）とバーニングシップ・エクスプローラー（`burningship/index.html`）に共通する CSS と JavaScript です。

- ページはビルドなしで動く 1 ファイルの HTML のままにしてあり、そのままアーティファクトとして公開します。そのため、ここにあるファイルは実行時には読み込まず、`npm run build:shared`（`tools/build-shared.mjs`）が各ページの印の行の間に書き写します。

  ```
  // BEGIN shared/help.js (generated: edit shared/help.js, then npm run build:shared)
  …ここに shared/help.js の中身（印の行と同じ字下げ）…
  // END shared/help.js
  ```

- **共通部分を直すときは、このディレクトリのファイルを直してから `npm run build:shared` を実行します。** ページの印の間を直接書き換えると、次のビルドで消えます。
- `npm run check:shared` は、ページが shared/ と食い違っていないかだけを調べます（食い違っていれば終了コード 1）。
- 共通のコードは、ページの即時関数の中に書き写されるので、ページ側の変数や関数（`$`、`store`、`W`・`H`・`vals` など）をそのまま使います。各ファイルの先頭のコメントに、ページ側に必要なものを書いてあります。

| ファイル | 中身 |
|---|---|
| `explorer-controls.css` | ボタン・セレクト・スライダー・チェックボックスなどの見た目 |
| `explorer-hud.css` | 右下の座標表示（HUD） |
| `explorer-help.css` | 速さの行、ヘルプボタン、ヘルプウィンドウ、スマホでのヘルプの配置 |
| `fixed.js` | 多倍長（BigInt 固定小数点）と double・10 進文字列の変換 |
| `palette.js` | 配色の色表（LUT）を作る |
| `density.js` | 色の密度の自動調整（絵から密度を決め、なめらかに追いかける） |
| `panels.js` | パネルのたたみ・タブ・表示パネル・HUD の大きさ、スマホでの配置替え |
| `help.js` | ヘルプウィンドウ（MathJax の読み込みを含む） |

描画の本体（参照軌道、摂動論・BLA のカーネル、描画の段取り、入力の処理）は、2 つのページで式も座標の向きも違うため、それぞれのページに残しています。
