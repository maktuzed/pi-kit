# compaction-plus

<p align="center">🌐 <b>Em 10 idiomas</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Compactação handoff e higiene de contexto vivo em uma extensão. Sem ajustes; testes com `npm test` na raiz.

## 1. Handoff — `session_before_compact`

Chama o `compact()` público do Pi com nosso modelo de 8 seções:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

O modelo preserva assinaturas exatas e trechos críticos curtos (até 10 linhas, sem listagens completas), erros exatos de tentativas falhas e resultados reais de verificação — para que o sucessor não repita erros nem releia arquivos às cegas.

- **Entrada do resumidor:** mensagens não são filtradas por conteúdo; o Pi corta cada saída em 2000 caracteres. O plugin apenas normaliza `toolCall.arguments` não-objeto para `{}` (senão `Object.entries` do Pi falha).
- **Parâmetros:** `thinkingLevel: "low"`, timeout de 300 s, política de retry de `settings.retry`, um retry apenas em `generation hit the token cap`. O raciocínio `max` da sessão não é usado — consumia o orçamento de tokens.
- **Resultado:** prefixo de passagem antes do resumo e `details.method: "handoff"` (mais `readFiles` / `modifiedFiles` nativos).
- **Fallback:** qualquer falha entrega silenciosamente a compactação ao Pi padrão (aviso na UI para `/compact` manual). Nunca cancela.

## 2. Higiene de contexto — `turn_end`

Roda apenas com `outcome === "completed"`. Destinos já editados no log ou em rascunhos `event.entries` recebidos não são tocados; um destino recebe no máximo um rascunho por turno.

### Remoção de `read` obsoletos

Um resultado `read` antigo é substituído por um aviso curto com motivo específico quando:
- o arquivo foi alterado depois por `edit` ou `write` bem-sucedido (`modified`, incluindo chamadas aninhadas em `nestedCalls`);
- foi relido depois com intervalo que cobre o anterior (`reread`; leitura parcial nunca remove a completa);
- o arquivo mudou no disco por `mtime` ou foi removido (`modifiedOnDisk` — checado só para leituras ainda ativas).

Caminhos são canonicalizados via `realpath` a partir de `cwd` (relativos, `~`, symlinks). Intervalos consideram o truncamento do Pi.

### Poda de saídas antigas de comandos

- `read` fica **fora** — gerenciado apenas pela remoção acima. Janela de proteção: ~40.000 tokens de saídas a partir do fim do log.
- Saídas antigas >= **50** tokens são substituídas por `[Output truncated - N tokens; command: "..."]` mais os **últimos ~800 caracteres**. Para `bash`, a cauda mantém resumos de testes, `Command exited with code N` e `Full output: <arquivo>` (adicionado pelo Pi).
- Ordenado por **economia líquida de tokens** (`original − substituição`); substituições sem economia são ignoradas. Lote aplicado com economia >= **20.000** tokens e no máximo **120** edições por turno.
- Protegidos: chamadas `skill`, caminhos `SKILL.md` / `skills/*` (incluindo aninhadas), texto com `<skill ...>` e avisos já substituídos.

## Estado e segurança

O histórico de edições é derivado do log da sessão a cada turno (stateless). Um único Map em memória `capturedInputs` (FIFO, máx. 2048) guarda o `input` efetivo de `read`/`edit`/`write`/`skill`/`bash` — caso o Pi omita argumentos aninhados grandes ou um hook `tool_call` muta `input`. Após `/reload` fica vazio e se reabastece conforme as ferramentas são chamadas.

Nunca retorna `cancel: true`, nunca chama `ctx.abort()`, nunca escreve marcadores de beco sem saída; erros internos são capturados e não bloqueiam o turno.
