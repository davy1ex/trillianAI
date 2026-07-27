# Backend

Express 5 API сервер для Trillian.

## Хранение данных

SQLite через `better-sqlite3`. БД находится в `backend/data/Trillian.db` (создаётся автоматически). WAL mode.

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

## Tools API

### POST /api/tools/search

Поиск в DuckDuckGo. Возвращает сырые результаты (title, url, snippet).

**Request:**
```json
{
  "query": "последние новости AI 2026",
  "limit": 10
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `query` | `string` | — | Поисковый запрос, min 2 символа (обязательно) |
| `limit` | `number` | `10` | Количество результатов, 1–20 |

**Response:**
```json
{
  "results": [
    {
      "title": "Rust (programming language)",
      "url": "https://en.wikipedia.org/wiki/Rust_(programming_language)",
      "snippet": "Rust is a general-purpose programming language which emphasizes performance..."
    }
  ]
}
```

**Ошибки:**
- `400` — `query` отсутствует или < 2 символов
- `502` — ошибка поиска (DuckDuckGo недоступен, таймаут и т.д.)

**Пример curl:**
```bash
curl -s -X POST http://localhost:3001/api/tools/search \
  -H 'Content-Type: application/json' \
  -d '{"query":"Rust vs Go 2026"}' | jq .
```

---

### POST /api/tools/rag

Форматирует результаты поиска в контекст для LLM. Использует **семантический поиск** (all-MiniLM-L6-v2, локально в Node.js, ~80MB модель) для ранжирования чанков по релевантности. Если эмбеддинги недоступны — fallback на keyword scoring (TF-IDF).

Логика:
1. `content` разбивается на параграфы (чанки по 500–3000 символов)
2. Query + все чанки векторизуются через `@xenova/transformers`
3. Cosine similarity между вектором query и каждым чанком
4. Чанки сортируются по убыванию similarity (> 0.15), форматируются в контекст

**Request:**
```json
{
  "query": "programming",
  "results": [
    {
      "title": "Rust vs Go in 2026",
      "url": "https://example.com/rust-vs-go",
      "content": "Rust is a systems programming language focused on safety and performance.\n\nGo is a statically typed language designed for simplicity."
    }
  ],
  "maxTokens": 4000
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `query` | `string` | — | Поисковый запрос (обязательно) |
| `results` | `array` | — | Массив `{ title, url, content }` или `{ title, url, snippet }` (обязательно). `content` — полный текст статьи, `snippet` — запасной вариант |
| `maxTokens` | `number` | `4000` | Максимальная длина контекста в символах |

**Response:**
```json
{
  "context": "Web search results for query: \"programming\"\n\n1. Rust vs Go in 2026 (similarity: 0.3552)\n   URL: https://example.com/rust-vs-go\n   Rust is a systems programming language focused on safety and performance.\n\n2. Rust vs Go in 2026 (similarity: 0.2593)\n   URL: https://example.com/rust-vs-go\n   Go is a statically typed language designed at Google for simplicity.\n\n"
}
```

Каждый чанк содержит `similarity: N.NNNN` — косинусная близость к query (0..1). Фильтрация: чанк проходит если similarity > 0.4 ИЛИ содержит хотя бы одно слово из query (регистронезависимо).

**Ошибки:**
- `400` — `query` отсутствует или `results` пустой/не массив
- `502` — ошибка RAG

**Пример curl:**
```bash
curl -s -X POST http://localhost:3001/api/tools/rag \
  -H 'Content-Type: application/json' \
  -d '{"query":"programming","results":[{"title":"Rust vs Go","url":"https://ex.com","content":"Rust is a systems programming language..."}]}' | jq .
```

**Примечание:** первый запрос может выполняться 5–10 секунд (загрузка модели `all-MiniLM-L6-v2` в кеш HuggingFace). Последующие — 100–500ms.

---


### POST /api/tools/scrape

Извлекает очищенный текст одной или нескольких веб-страниц. Использует Readability (как Reader View в браузере).

**Request:**
```json
{
  "urls": ["https://habr.com/ru/articles/986682/"]
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `urls` | `string[]` | — | Массив URL, 1–10 штук. Вместо `urls` можно передать `url` — строку. |

**Response:**
```json
{
  "results": [
    {
      "url": "https://habr.com/ru/articles/986682/",
      "title": "Что нас ждёт с AI в 2026 году — выжимка из 50+ отчётов",
      "content": "Goldman Sachs считает: капитальные расходы на AI...",
      "excerpt": "Goldman Sachs считает: капитальные расходы на AI...",
      "textLength": 12453
    }
  ]
}
```

| Field | Type | Description |
|-------|------|-------------|
| `url` | `string` | Исходный URL |
| `title` | `string` | Заголовок страницы |
| `content` | `string` | Очищенный текст статьи |
| `excerpt` | `string` | Первые ~300 символов content |
| `textLength` | `number` | Длина content в символах |
| `error` | `string` | `null` если успех, иначе описание ошибки |

**Ошибки:**
- `400` — `urls` не передан или пустой
- `502` — ошибка при скрапинге (общая, если упали все URL)

**Пример curl:**
```bash
curl -s -X POST http://localhost:3001/api/tools/scrape   -H 'Content-Type: application/json'   -d '{"urls":["https://habr.com/ru/articles/986682/"]}' | jq .
```

**Pipeline search -> scrape -> rag:**
```bash
# 1. Ищем
SEARCH=$(curl -s -X POST http://localhost:3001/api/tools/search   -d '{"query":"последние новости AI 2026"}')
# 2. Берём первый URL из результатов
URL=$(echo $SEARCH | python3 -c "import json,sys; print(json.load(sys.stdin)['results'][0]['url'])")
# 3. Скрапим
SCRAPE=$(curl -s -X POST http://localhost:3001/api/tools/scrape   -d "{\"urls\":[\"$URL\"]}")
# 4. Форматируем в контекст для LLM
RAG_INPUT=$(echo $SCRAPE | python3 -c "
import json,sys
d = json.load(sys.stdin)
r = d['results'][0]
print(json.dumps({'query':'последние новости AI 2026','results':[r]}))
")
curl -s -X POST http://localhost:3001/api/tools/rag   -H 'Content-Type: application/json'   -d "$RAG_INPUT" | jq .context
```

Примечание: каждый URL загружается параллельно, таймаут 15 сек на страницу. Если один URL падает — остальные обрабатываются.

---


### Примечания

- Поиск выполняется через DuckDuckGo (Python `ddgs` библиотека, вызывается как subprocess). Требуется `python3` и `pip install ddgs`.
- Rate limit: ~1 запрос в 1.5 секунды (настраивается в `search.ts`).
- RAG использует `@xenova/transformers` с моделью `all-MiniLM-L6-v2` (локально, без внешних API). Модель скачивается один раз в `~/.cache/huggingface/` (~80MB) при первом запросе.
- Fallback RAG: при ошибке эмбеддингов (ONNX, модель не загрузилась) используется keyword scoring (TF-IDF).
- Tools не используют БД — stateless.
