# compaction-plus

<p align="center">🌐 <b>10개 언어</b></p>
<p align="center">
<a href="../../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

Handoff 압축과 실시간 컨텍스트 정리를 하나의 확장으로. 설정 없음; 저장소 루트에서 `npm test`.

## 1. Handoff — `session_before_compact`

8개 섹션 템플릿으로 Pi의 공개 `compact()`를 호출합니다:

`Goal` -> `Constraints & Preferences` -> `Progress` -> `Failed Attempts` -> `Verified State` -> `Key Decisions` -> `Critical Context` -> `Next Steps`.

정확한 시그니처와 짧은 핵심 코드 조각(최대 10줄, 전체 목록 제외), 실패 시도의 정확한 오류, 실제 검증 결과를 보존합니다 — 후속 인스턴스가 같은 실수를 반복하거나 파일을 맹목적으로 다시 읽지 않도록.

- **요약기 입력:** 내용으로 필터링하지 않습니다; Pi가 각 도구 출력을 2000자로 자릅니다. 플러그인은 객체가 아닌 `toolCall.arguments`를 `{}`로 정규화할 뿐입니다(그렇지 않으면 Pi의 `Object.entries`가 예외).
- **호출 인자:** `thinkingLevel: "low"`, 300초 타임아웃, `settings.retry` 재시도 정책, `generation hit the token cap`에서만 1회 재시도. 세션의 `max` 추론은 사용하지 않습니다 — 토큰 예산을 소모했기 때문입니다.
- **결과:** 요약 앞의 인계 문구와 `details.method: "handoff"` (＋ 네이티브 `readFiles` / `modifiedFiles`).
- **폴백:** 실패 시 조용히 기본 Pi 압축으로 넘깁니다(수동 `/compact`에서는 UI 경고). 취소하지 않습니다.

## 2. 컨텍스트 정리 — `turn_end`

`outcome === "completed"`에서만 실행. 로그 또는 들어온 `event.entries` 초안에서 이미 교체된 대상은 건드리지 않으며, 대상당 턴 최대 1개 초안.

### 오래된 `read` 제거

다음 경우 짧은 사유와 함께 오래된 `read` 결과를 교체합니다:
- 이후 성공한 `edit` 또는 `write`로 파일이 변경됨(`modified`, `nestedCalls`의 중첩 호출 포함);
- 이전 범위를 덮는 범위로 다시 읽힘(`reread`; 부분 읽기는 전체 읽기를 제거하지 않음);
- 읽은 뒤 `mtime`으로 디스크에서 변경 또는 삭됨(`modifiedOnDisk` — 아직 활성인 읽기만 검사).

경로는 `cwd` 기준 `realpath`로 정규화(상대 경로, `~`, 심볼릭 링크). 범위는 Pi의 출력 절단을 반영합니다.

### 오래된 명령 출력 가지치기

- `read`는 **제외** — 위 제거 로직만 담당. 보호 구간은 로그 끝부터 약 **40,000** 토큰.
- **50** 토큰 이상의 오래된 출력은 `[Output truncated - N tokens; command: "..."]` + 본문 **마지막 약 800자**로 교체. `bash`의 꼬리에 테스트 요약, `Command exited with code N`, `Full output: <파일>`(Pi가 큰 출력에 추가)이 남습니다.
- **순 절감 토큰**(`원본 − 교체`) 순 정렬, 절감 없는 교체는 생략. 순 절감 ≥ **20,000** 토큰 및 턴당 최대 **120**건일 때 커밋.
- 보호 대상: `skill` 호출, `SKILL.md` / `skills/*` 경로(중첩 포함), `<skill ...>` 포함 텍스트, 이미 교체된 알림.

## 상태와 안전

편집 이력은 매 턴 세션 로그에서 도출(상태 없음). 메모리의 `capturedInputs` Map(FIFO, 최대 2048) 하나만이 `read`/`edit`/`write`/`skill`/`bash`의 실효 `input`을 보관 — Pi가 큰 중첩 인자를 생략하거나 `tool_call` 훅이 `input`을 바꾼 경우 대비. `/reload` 후 비워지고 도구 호출 시 다시 채워집니다.

`cancel: true`를 반환하지 않고, `ctx.abort()`를 호출하지 않으며, 막다른 표식을 쓰지 않습니다; 내부 오류는 잡혀 턴을 막지 않습니다.
