# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../../../README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

[Pi](https://github.com/earendil-works/pi) 1.12+ 向けの 4 つの拡張と 3 つのスキルを 1 パッケージに収録。

| リソース | 種別 | 用途 |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | 拡張 | Pi エンジンによる handoff 圧縮 + 古い `read` の破棄とコマンド出力の刈り込み。 |
| [`prompt`](../../../prompt/index.ts) | 拡張 | コンパクトなシステムプロンプトと、最新 Pi ドキュメントを指す `pi` スキル。 |
| [`connect-timeout`](../../../connect-timeout/index.ts) | 拡張 | TCP 接続タイムアウトを 10 秒から 60 秒へ。 |
| [`thinking-levels`](../../../thinking-levels/index.ts) | 拡張 | 選択中のモデルが実際に支える推論レベルだけを表示。 |
| [`rdd`](../../../rdd/SKILL.md) | スキル | 結果駆動開発：結果カード、タスク、シナリオ、`todo.py` トラッカー。 |
| [`ponytail`](../../../ponytail/SKILL.md) | スキル | 不要な抽象化なしの、最小かつ完全な差分。 |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | スキル・手動 | Pi スキルの書き方：ツール系はスクリプト ≥90%、レシピ系は 0%。 |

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
