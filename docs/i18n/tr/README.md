# pi-kit

<p align="center">🌐 <b>10 dilde</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

[Pi](https://github.com/earendil-works/pi) 1.12+ için tek pakette altı uzantı ve beş skill.

| Kaynak | Tür | Amaç |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | uzantı | Pi motorunda handoff sıkıştırma + eski `read` sonuçlarını atma ve komut çıktılarını budama. |
| [`handoff`](../../../handoff/index.ts) | uzantı | Komut `/handoff`: compaction-plus biçiminde handoff özetiyle yeni bir oturum oluşturur. |
| [`prompt`](../../../prompt/index.ts) | uzantı | Kısa sistem istemi ve canlı Pi belgelerine yönelen `pi` skill'i. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | uzantı | TCP bağlantı zaman aşımı 10 s yerine 60 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | uzantı | Menüde yalnızca seçili modelin gerçekten desteklediği akıl yürütme düzeylerini gösterir. |
| [`roi`](../../../roi/index.ts) | uzantı | Pi'nin yerel olaylarından telemetri: token, önbellek, tur, araç çağrıları; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Sonuç Odaklı Geliştirme: sonuç kartı, görevler, senaryolar, `todo.py` izleyici. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Gereksiz soyutlamasız, en küçük tam diff. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, elle | Pi skill yazma: araçlar için ≥90% betik, tarifler için 0%. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | skill, araç | Argüman doğrulamalı ve çıkış kodlu `blk-*` dağıtıcısı; 26 test. |
| [`blood`](../../../blood/SKILL.md) | skill, referans | Blood 0.0.25 dili, paketleri, hataları ve tuzakları; `references/` ve `examples/` ile. |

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
