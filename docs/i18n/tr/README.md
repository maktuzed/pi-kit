# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../pt-BR/README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../../../README.md)

[Pi](https://github.com/earendil-works/pi) 1.12+ için tek pakette dört uzantı ve üç skill.

| Kaynak | Tür | Amaç |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | uzantı | Pi motorunda handoff sıkıştırma + eski `read` sonuçlarını atma ve komut çıktılarını budama. |
| [`prompt`](../../../prompt/index.ts) | uzantı | Kısa sistem istemi ve canlı Pi belgelerine yönelen `pi` skill'i. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | uzantı | TCP bağlantı zaman aşımı 10 s yerine 60 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | uzantı | Menüde yalnızca seçili modelin gerçekten desteklediği akıl yürütme düzeylerini gösterir. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Sonuç Odaklı Geliştirme: sonuç kartı, görevler, senaryolar, `todo.py` izleyici. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Gereksiz soyutlamasız, en küçük tam diff. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, elle | Pi skill yazma: araçlar için ≥90% betik, tarifler için 0%. |

## Kurulum

```bash
pi install git:github.com/maktuzed/pi-kit
# Pi içinde: /reload
pi update --extensions        # güncelleme
pi config                     # yalnızca gerekli kaynakları etkinleştir
```

Paketle birlikte `~/.pi/agent/extensions/` veya `~/.pi/agent/skills/` içinde yerel kopya bulundurmayın — Pi ikisini de yükler.

## Geliştirme

```bash
npm test                      # uzantı testleri
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Lisans — **GPL-3.0-only**. Atıflar [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md) dosyasında.
