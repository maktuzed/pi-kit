# pi-kit

<p align="center">🌐 <b>10 言語</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

[Pi](https://github.com/earendil-works/pi) 1.12+ 向けの 6 つの拡張と 5 つのスキルを 1 パッケージに収録。

| リソース | 種別 | 用途 |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | 拡張 | Pi エンジンによる handoff 圧縮 + 古い `read` の破棄とコマンド出力の刈り込み。 |
| [`handoff`](../../../handoff/index.ts) | 拡張 | コマンド `/handoff`：compaction-plus 形式の handoff 要約を持つ新しいセッションを作成。 |
| [`prompt`](../../../prompt/index.ts) | 拡張 | コンパクトなシステムプロンプトと、最新 Pi ドキュメントを指す `pi` スキル。 |
| [`connect-timeout`](../../../connect-timeout/index.ts) | 拡張 | TCP 接続タイムアウトを 10 秒から 60 秒へ。 |
| [`thinking-levels`](../../../thinking-levels/index.ts) | 拡張 | 選択中のモデルが実際に支える推論レベルだけを表示。 |
| [`roi`](../../../roi/index.ts) | 拡張 | Pi ネイティブイベントのテレメトリ：トークン、キャッシュ、ターン、ツール呼び出し；JSONL + `npm run roi`。 |
| [`rdd`](../../../rdd/SKILL.md) | スキル | 結果駆動開発：結果カード、タスク、シナリオ、`todo.py` トラッカー。 |
| [`ponytail`](../../../ponytail/SKILL.md) | スキル | 不要な抽象化なしの、最小かつ完全な差分。 |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | スキル・手動 | Pi スキルの書き方：ツール系はスクリプト ≥90%、レシピ系は 0%。 |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | スキル・ツール | 引数検証と exit コード付き `blk-*` ディスパッチャ；26 テスト。 |
| [`blood`](../../../blood/SKILL.md) | スキル・リファレンス | Blood 0.0.25 の言語・パッケージ・エラー・罠のリファレンス（参考文献と例付き）。 |

## インストール

```bash
pi install git:github.com/maktuzed/pi-kit
# Pi 内で: /reload
pi update --extensions        # 更新
pi config                     # 必要なリソースだけを有効化
```

パッケージと同時に `~/.pi/agent/extensions/` や `~/.pi/agent/skills/` にローカルコピーを置かないでください。Pi が二重読み込みします。

## 開発

```bash
npm test                      # 拡張のテスト
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

ライセンス — **GPL-3.0-only**。出典は [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md) に記載。
