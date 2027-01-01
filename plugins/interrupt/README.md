# Interrupt

Плагин `maktuzed.interrupt` для Pi Roam: в занятой сессии (когда агент уже работает) обычный Enter в поле ввода сначала останавливает текущий запуск — как кнопка Stop, — а затем сразу отправляет набранное сообщение новым запуском, а не ставит его в очередь steer/follow-up. `Alt+Enter` (Queue) продолжает ставить в очередь, Enter в покое работает как раньше, а отправка людям в режиме чата не меняется.

## Как работает

- В слот `below` композера (`ComposerParts`, `composerPart`) добавляется невидимый мост `InterruptBridge`. Он монтируется только в композере сессии, где `where.session` и `where.conversation` заданы.
- Мост держит `AgentConversation` с чтением `view` и `useAction`, и по busy-состоянию (`docs["pi.live"].run !== undefined`) понимает, идёт ли запуск. Capture-фазный `keydown` listener вешается на `[data-composer]` панель этого композера: `below`-ряд лежит рядом с панелью под общим родителем (`data-main-foot`), поэтому панель ищется через общего родителя (или как ближайший предок).
- На обычном Enter (без Shift/Alt/Ctrl/Meta, не IME, не открытый попап подсказок, не touch-экран, не пустой/disabled/read-only черновик, не chat mode `data-composer-chat-mode="on"`):
  - если запуск идёт — событие отменяется и глушится до встроенного композера; вызывается тот же `abort` через `action.overlap`, что и у кнопки Stop;
  - после завершения abort (успешного или с ошибкой) на то же поле ввода (`[data-message]`) отправляется синтетический `keydown` Enter (помеченный в `WeakSet`, чтобы мост его пропустил). Встроенный путь отправки получает исходный черновик со всеми чипами, вложениями, упоминаниями и выбранной моделью и отправляет его как новый запуск (`steer`, который на уже остановленной сессии стартует новый run);
  - если abort не удался, синтетический Enter всё равно отправляется: сообщение не теряется.
- Пока abort в полёте, повторные обычные Enter глушатся, чтобы не отправить дубль.
- На тач-экранах (`(pointer: coarse)`) Enter остаётся переводом строки, как во встроенном композере. В режиме чата, когда сообщения уходят людям, вмешательства нет. `Alt+Enter` не перехватывается и остаётся Queue.

## Файлы

- `plugin.json` — манифест `maktuzed.interrupt` `0.1.0`.
- `plugin.ts` — `interruptPlugin` (создатель имён).
- `keys.ts` — чистые проверки `isPlainEnter` и `isBusyView`.
- `web.tsx` — веб-фасет: `composerPart` со слотом `below` и `InterruptBridge`.
- `test/keys.test.ts` — юнит-тесты распознавания Enter и busy-состояния.
- `test/browser.test.ts` — реальный браузерный тест (`openPage`): занятая сессия с faux-моделью и долгим `bash`-вызовом; Enter прерывает и сразу отправляет новое сообщение, idle Enter работает, Alt+Enter ставит в очередь без abort.

## Сборка и проверки

Из корня репозитория:

```sh
npm run format
npm run check
npm test
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/path/to/chromium \
  node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register \
  --test --test-timeout=120000 "plugins/interrupt/test/browser.test.ts"
```

Нужен Node >= 26.15.1.
