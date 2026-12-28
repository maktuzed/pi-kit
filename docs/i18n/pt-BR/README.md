# pi-kit

<p align="center">🌐 <b>Em 10 idiomas</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Seis extensões e cinco skills para [Pi](https://github.com/earendil-works/pi) 1.12+ em um único pacote.

| Recurso | Tipo | Finalidade |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | extensão | Compactação handoff no motor do Pi + remoção de `read` obsoletos e poda de saídas antigas. |
| [`handoff`](../../../handoff/index.ts) | extensão | Comando `/handoff`: cria uma nova sessão com um resumo handoff no formato do compaction-plus. |
| [`prompt`](../../../prompt/index.ts) | extensão | System prompt enxuto e skill `pi` apontando para a documentação viva do Pi. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | extensão | Timeout de conexão TCP de 60 s em vez de 10 s. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | extensão | Mostra apenas os níveis de raciocínio que o modelo selecionado suporta de fato. |
| [`roi`](../../../roi/index.ts) | extensão | Telemetria dos eventos nativos do Pi: tokens, cache, turnos, chamadas; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | skill | Desenvolvimento orientado a resultado: cartão, tarefas, cenários, rastreador `todo.py`. |
| [`ponytail`](../../../ponytail/SKILL.md) | skill | Diff mínimo e completo sem abstrações desnecessárias. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | skill, manual | Como escrever skills para Pi: ≥90% scripts para ferramentas, 0% para receitas. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | skill, ferramenta | Despachante de `blk-*` com validação e códigos de saída; 26 testes. |
| [`blood`](../../../blood/SKILL.md) | skill, referência | Referência de linguagem, pacotes, erros e armadilhas do Blood 0.0.25 com referências e exemplos. |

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
