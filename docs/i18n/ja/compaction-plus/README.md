# compaction-plus

<p align="center">🌐 <b>10 言語</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Handoff 圧縮とライブコンテキスト整理を 1 つの拡張に。設定なし；リポジトリ直下で `npm test`。

## 1. Handoff — `session_before_compact`

Pi の公開 `compact()` を 8 セクションのテンプレートで呼びます：

`Goal` → `Constraints & Preferences` → `Progress` → `Failed Attempts` → `Verified State` → `Key Decisions` → `Critical Context` → `Next Steps`。

正確なシグネチャと短い重要コード片（最大 10 行、全文リストなし）、失敗の正確なエラー、実際の検証結果を残します — 後継が同じ失敗を繰り返さず、ファイルを盲目的に読み直さないために。

- **要約への入力：**内容でフィルタしません；Pi が各ツール出力を 2000 文字に切り詰めます。プラグインは非オブジェクトの `toolCall.arguments` を `{}` に正規化するだけです（否则 Pi の `Object.entries` が落ちます）。
- **呼び出し引数：**`thinkingLevel: "low"`、300 秒タイムアウト、`settings.retry` のリトライ方針、`generation hit the token cap` 時のみ 1 回リトライ。セッションの `max` 推論は使いません — token 予算を食い潰したためです。
- **結果：**要約前の引き継ぎ文言と `details.method: "handoff"`（＋ネイティブの `readFiles` / `modifiedFiles`）。
- **フォールバック：**失敗時は素の Pi 圧縮へ黙って委譲（手動 `/compact` では UI 警告）。キャンセルはしません。

## 2. コンテキスト整理 — `turn_end`

`outcome === "completed"` のみ実行。ログ内または受信 `event.entries` 草稿で既に置換済みの対象は触らず、1 対象につき 1 ターン最大 1 草稿。

### 古い `read` の排除

古い `read` 結果は、具体的な理由付きの短い通知に置換されます：
- その後、成功した `edit` または `write` でファイルが変更された（`modified`、`nestedCalls` のネスト呼び出しを含む）；
- 旧範囲を覆う範囲で再読み込みされた（`reread`；部分読みは完全読みを排除しない）；
- 読み込み後に `mtime` でディスク上のファイルが変更／削除された（`modifiedOnDisk` — Still-active 読みのみ検査）。

パスは `cwd` からの `realpath` で正規化（相対パス、`~`、シンボリックリンク）。範囲は Pi の出力切り詰めを考慮します。

### 古いコマンド出力の剪定

- `read` は**対象外** — 上記の排除のみが管理。保護ウィンドウはログ末尾から約 **40,000** token。
- **50** token 以上の古い出力は `[Output truncated - N tokens; command: "..."]` と本文**最後の約 800 文字**に置換。`bash` では末尾にテスト結果、`Command exited with code N`、`Full output: <ファイル>`（大出力時に Pi が付与）が残ります。
- **純削減 token** 順（`元 − 置換`）、削減なしの置換はスキップ。純削減 ≥ **20,000** token かつ 1 ターン最大 **120** 件でコミット。
- 保護対象：`skill` 呼び出し、`SKILL.md` / `skills/*` パス（ネスト含む）、`<skill ...>` を含むテキスト、置換済み通知。

## 状態と安全性

編集履歴は毎ターンセッションログから導出（ステートレス）。メモリ上の `capturedInputs` Map（FIFO、最大 2048）だけが `read`/`edit`/`write`/`skill`/`bash` の実効 `input` を保持 — Pi が大きなネスト引数を省略したり `tool_call` フックが `input` を書き換えた場合の保険です。`/reload` 後に空になり、ツール呼び出しで再蓄積されます。

`cancel: true` は返さず、`ctx.abort()` も呼ばず、行き止まりマーカーも書きません；内部エラーは捕捉されターンを止めません。
