# ЛР3 — Контейнеризація та Remote Config (варіант B07)

Міграція застосунку з ЛР2 у контейнерне середовище Node.js на Render з інтеграцією Firebase Remote Config (Server).

- **Сервіс Render:** `https://lr3-book-club.onrender.com`
- **Порівняння з Worker:** `https://lr1-book-club.pashchenko-dev.workers.dev`
- **Конфігурація:** публічні параметри в `config.env`, ключ сервісного акаунта передається через `GCP_SA_KEY` у змінних середовища Render.
- **Параметр Remote Config:** `default_sort` (String), умова `lang_de` (`language == de` → `pages`), базове значення перевірялося на `meets_on` і змінювалося на `created_at` без редеплою.

## Підсумки перевірок

- **Remote Config (`rc-before.txt` / `rc-after.txt`):** `source=remote`; базові запити змінили `default_sort` з `meets_on` на `created_at`, запити з `de` стабільно повертали `pages`.
- **Затримки (`cold.mjs`):**
  - Render (`/healthz/` повернув `404` через завершальний слеш): перший запит `167 мс`, теплі `62–68 мс` (медіана `63 мс`).
  - Cloudflare Worker (`/login/`): перший запит `554 мс`, теплі `126–159 мс` (медіана `143 мс`).