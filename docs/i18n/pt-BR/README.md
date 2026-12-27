# pi-kit

🌐 **Languages:** 🇬🇧 [English](../en/README.md) · 🇨🇳 [简体中文](../zh-CN/README.md) · 🇪🇸 [Español](../es/README.md) · 🇯🇵 [日本語](../ja/README.md) · 🇧🇷 [Português (BR)](../../../README.md) · 🇩🇪 [Deutsch](../de/README.md) · 🇫🇷 [Français](../fr/README.md) · 🇰🇷 [한국어](../ko/README.md) · 🇷🇺 [Русский](../ru/README.md) · 🇹🇷 [Türkçe](../tr/README.md)

Quatro extensões e três skills para [Pi](https://github.com/earendil-works/pi) 1.12+ em um único pacote.

| Recurso | Tipo | Finalidade |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extensão | Compactação handoff no motor do Pi + remoção de `read` obsoletos e poda de saídas antigas. |
| [`prompt`](../../../prompt/index.ts) | extensão | System prompt enxuto e skill `pi` apontando para a documentação viva do Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extensão | Timeout de conexão TCP de 60 s em vez de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extensão | Mostra apenas os níveis de raciocínio que o modelo selecionado suporta de fato. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Desenvolvimento orientado a resultado: cartão, tarefas, cenários, rastreador `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff mínimo e completo sem abstrações desnecessárias. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | Como escrever skills para Pi: ≥90% scripts para ferramentas, 0% para receitas. |

## Instalação

```bash
pi install git:github.com/maktuzed/pi-kit
# no Pi: /reload
pi update --extensions        # atualizar
pi config                     # habilitar só os recursos necessários
```

Não mantenha cópias locais em `~/.pi/agent/extensions/` ou `~/.pi/agent/skills/` junto ao pacote — o Pi carregará ambas.

## Desenvolvimento

```bash
npm test                      # testes das extensões
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

Licença — **GPL-3.0-only**. Atribuições em [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md).
