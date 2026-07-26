# Backend

Express 5 API сервер для SimpleAgent.

## Хранение данных

SQLite через `better-sqlite3`. БД находится в `backend/data/simpleagent.db` (создаётся автоматически). WAL mode.

### Таблицы

- `conversations` — id, title, systemPrompt, createdAt, updatedAt
- `messages` — id, conversationId, role, content, reasoning, createdAt (FK → conversations, CASCADE)
- `settings` — key/value для настроек провайдера

### Настройки

`GET/PUT /api/settings` — чтение и сохранение всех настроек (provider, baseUrl, modelName, reasoningLevel, systemPrompt).

## Изменения

### env

Ручная загрузка `.env` из `backend/.env` вместо `dotenv/config` для совместимости с CJS сборкой.

### Сборка

TypeScript компилируется в CommonJS (`tsc`, `module: commonjs`). Выходной файл — `dist/index.js`.

- `npm run build` — компиляция
- `npm run preview` — запуск скомпилированной версии
- `npm run dev` — разработка через `tsx watch`

### LM Studio: обработка ошибок reasoning

Исправлена обработка случая, когда модель LM Studio не поддерживает `reasoning`:

1. Запрос с `reasoning` как указано в настройках
2. Если ошибка `reasoning` → повтор с `reasoning: "on"` (было и раньше)
3. Если всё ещё ошибка reasoning → повтор **без поля `reasoning`**
4. Если всё ещё ошибка → 502

### OpenRouter

Провайдер по умолчанию изменён с `lmstudio` на `openrouter`. Читает `OPENROUTER_API_KEY` из `.env`.
