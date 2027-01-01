# skills/

Скиллы — папки с `SKILL.md` и, при необходимости, скриптами и материалами: `skills/<name>/SKILL.md`.

Сейчас здесь два скилла:

- `rdd/` — процесс RDD: `SKILL.md`, `00_index.md`, `TZ.md`, `TODO.md`, `tasks/`, `scenarios/`, `docs/`, `packs/`, `scripts/` (`todo.py` и модули);
- `write-a-skill/` — `SKILL.md` про создание и проверку скиллов (пока с путями проверки старого Pi CLI; адаптация под Pi Roam — в `../docs/OPEN-QUESTIONS.md`).

Правила:

- frontmatter: `name` (иначе имя папки), `description` (обязателен); `disable-model-invocation: true` — только по явному упоминанию;
- скиллы читаются с машины, где работает сессия: `~/.config/pi/skills/`, `~/.agents/skills/` и проектные `.pi/skills/`, `.agents/skills/` (проектные важнее); для SSH/Radius-машин установка отдельная;
- в плагин скиллы не упаковываются; установка на машину — `npm run install:pi` из корня репозитория (симлинки в `~/.config/pi/skills/`; `--copy` — копиями, `--skills-only` — без плагинов; на SSH/Radius-машинах запускается отдельно там);
- `ponytail` и остальные скиллы удалены из репозитория.
