# pi-kit

<p align="center">🌐 <b>10개 언어</b></p>
<p align="center">
<a href="../en/README.md"><img src="https://flagcdn.com/w80/gb.png" width="42" alt="en" title="English"/></a> <a href="../zh-CN/README.md"><img src="https://flagcdn.com/w80/cn.png" width="42" alt="zh-CN" title="简体中文"/></a> <a href="../es/README.md"><img src="https://flagcdn.com/w80/es.png" width="42" alt="es" title="Español"/></a> <a href="../ja/README.md"><img src="https://flagcdn.com/w80/jp.png" width="42" alt="ja" title="日本語"/></a> <a href="../pt-BR/README.md"><img src="https://flagcdn.com/w80/br.png" width="42" alt="pt-BR" title="Português (BR)"/></a> <a href="../de/README.md"><img src="https://flagcdn.com/w80/de.png" width="42" alt="de" title="Deutsch"/></a> <a href="../fr/README.md"><img src="https://flagcdn.com/w80/fr.png" width="42" alt="fr" title="Français"/></a> <a href="../ko/README.md"><img src="https://flagcdn.com/w80/kr.png" width="42" alt="ko" title="한국어"/></a> <a href="../ru/README.md"><img src="https://flagcdn.com/w80/ru.png" width="42" alt="ru" title="Русский"/></a> <a href="../tr/README.md"><img src="https://flagcdn.com/w80/tr.png" width="42" alt="tr" title="Türkçe"/></a>
</p>

[Pi](https://github.com/earendil-works/pi) 1.12+용 확장 6개와 스킬 5개를 하나의 패키지로 제공합니다.

| 리소스 | 유형 | 용도 |
|---|---|---|
| [`compaction-plus`](../../../compaction-plus/README.md) | 확장 | Pi 엔진 기반 handoff 압축 + 오래된 `read` 제거 및 명령 출력 가지치기. |
| [`handoff`](../../../handoff/index.ts) | 확장 | 명령 `/handoff`: compaction-plus 형식의 handoff 요약으로 새 세션을 생성합니다. |
| [`prompt`](../../../prompt/index.ts) | 확장 | 간결한 시스템 프롬프트와 최신 Pi 문서를 가리키는 `pi` 스킬. |
| [`connect-timeout`](../../../connect-timeout/index.ts) | 확장 | TCP 연결 타임아웃을 10초에서 60초로 증가. |
| [`thinking-levels`](../../../thinking-levels/index.ts) | 확장 | 선택한 모델이 실제로 지원하는 추론 수준만 표시. |
| [`roi`](../../../roi/index.ts) | 확장 | Pi 네이티브 이벤트 텔레메트리: 토큰, 캐시, 턴, 도구 호출; JSONL + `npm run roi`. |
| [`rdd`](../../../rdd/SKILL.md) | 스킬 | 결과 중심 개발: 결과 카드, 작업, 시나리오, `todo.py` 추적기. |
| [`ponytail`](../../../ponytail/SKILL.md) | 스킬 | 불필요한 추상화 없는 최소 완전 diff. |
| [`write-a-skill`](../../../write-a-skill/SKILL.md) | 스킬, 수동 | Pi 스킬 작성법: 도구형 ≥90% 스크립트, 레시피형 0%. |
| [`blk-toolkit`](../../../blk-toolkit/SKILL.md) | 스킬, 도구 | 인자 검증 및 exit 코드가 있는 `blk-*` 디스패처; 26개 테스트. |
| [`blood`](../../../blood/SKILL.md) | 스킬, 레퍼런스 | Blood 0.0.25 언어·패키지·오류·함정 레퍼런스(참고 문서와 예제 포함). |

## 설치

```bash
pi install git:github.com/maktuzed/pi-kit
# Pi에서: /reload
pi update --extensions        # 업데이트
pi config                     # 필요한 리소스만 활성화
```

패키지와 함께 `~/.pi/agent/extensions/` 또는 `~/.pi/agent/skills/`에 로컬 사본을 두지 마세요. Pi가 둘 다 불러옵니다.

## 개발

```bash
npm test                      # 확장 테스트
(cd rdd && python3 scripts/todo.py validate && python3 -m unittest discover -s scripts -p 'test_todo.py')
```

라이선스 — **GPL-3.0-only**. 출처는 [`THIRD_PARTY_NOTICES.md`](../../../THIRD_PARTY_NOTICES.md)에 있습니다.
