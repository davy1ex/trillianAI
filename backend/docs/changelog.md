# Backend — Changelog

## Environment

Ручная загрузка `.env` из `backend/.env` вместо `dotenv/config` для совместимости с CJS сборкой.

## Build

TypeScript компилируется в CommonJS (`tsc`, `module: commonjs`). Выходной файл — `dist/index.js`.

- `npm run build` — компиляция
- `npm run preview` — запуск скомпилированной версии
- `npm run dev` — разработка через `tsx watch`

## LM Studio: обработка ошибок reasoning

Исправлена обработка случая, когда модель LM Studio не поддерживает `reasoning`:

1. Запрос с `reasoning` как указано в настройках
2. Если ошибка `reasoning` → повтор с `reasoning: "on"` (было и раньше)
3. Если всё ещё ошибка reasoning → повтор **без поля `reasoning`**
4. Если всё ещё ошибка → 502

## OpenRouter

Провайдер по умолчанию изменён с `lmstudio` на `openrouter`. Читает `OPENROUTER_API_KEY` из `.env`.

## Tools API

Добавлены endpoints для web search pipeline:
- `POST /api/tools/search` — DuckDuckGo поиск
- `POST /api/tools/scrape` — извлечение текста через Readability
- `POST /api/tools/rag` — chunking + embedding + scoring

## Abort streaming

Добавлена проверка `res.destroyed` в циклах стриминга обоих провайдеров. При отключении клиента (Stop) loop прерывается, LLM API запрос освобождается.
