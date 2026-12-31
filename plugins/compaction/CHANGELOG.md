# Changelog

## [Unreleased]

### Added

- Детерминированная сводка-архив в `beforeCompact` без вызова модели: user/assistant текст дословно, thinking выбрасывается, вызовы инструментов и результаты сжимаются head+tail, прошлая сводка переносится без вложенности, размер ограничен долей окна модели с head+tail обрезкой при переполнении.
- Тесты архива и реальной компакции `Conversation.compact` на синтетическом диалоге через `testServer` + `testHarness` с faux-моделью.

## [0.1.0]

### Added

- Начальный каркас плагина `maktuzed.compaction`: worker-фасет, always-installed расширение с `beforeCompact`-хуком на `CompactionTask` и pass-through решение `decideCompaction` (пока не меняет встроенную компакцию).
