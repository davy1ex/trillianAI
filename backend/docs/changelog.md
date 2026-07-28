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

## Plan: conditional generation

План генерируется только если `firstTools.length > 1 || !firstTools.some(t => t.name === 'web_search')`. Для single `web_search` запроса план не создаётся — пайплайн идёт сразу в выполнение без plan/plan_update событий.

## Message: toolCall → toolCalls (array)

`Message.toolCall: ToolCall | null` заменён на `Message.toolCalls: ToolCall[]`. В БД та же колонка `toolCall TEXT`, но теперь хранит JSON-массив. Обратная совместимость: при чтении одиночный объект оборачивается в массив.

## Agent loop

Вместо одношагового выполнения одного тула — цикл `while (turnCount < MAX_TURNS)`. За один turn выполняются все тулы, возвращённые `detectToolCall`. После выполнения LLM вызывается снова для следующего решения. Plan маркирует `Math.min(currentTools.length, plan.length - planIndex)` задач за turn.

## Multi-tool detection

`detectToolCall` возвращает `DetectedTool[]` (массив) вместо `DetectedTool | null`. Все тулы из одного LLM-ответа выполняются последовательно в одном turn.

## SSE: id, turn, file_content

- `tool_call`, `tool_result`, `file_content` содержат `id` тула для матчинга на фронтенде
- `tool_call` содержит `turn`/`maxTurn` — номер раунда и лимит
- Добавлено `event: file_content` — стриминг контента файла чанками по 20 символов с задержкой 8ms
- Добавлено `event: thinking` — фазы `loading`/`deciding`/`planning`
- `plan_update` использует `status` из SSE (может быть `completed` или `cancelled`)
- `tool_result` больше не содержит `content` файла (только метаданные: `path`, `size`)

## Pi.dev architecture

`routes.ts` полностью переписан:
- Удалены: `detectToolCall()`, `generatePlan()`, `fallbackPlan()`, `ROUTER_PROMPT`, `PLAN_GENERATION_PROMPT`
- Вместо 3+ LLM вызовов — один stream с `tools` inline (как pi.dev)
- `streamChat()` — единая функция для LM Studio и OpenRouter через `/v1/chat/completions` + `stream: true`
- Агент-цикл: stream → если `tool_calls` → выполнить → пере-стрим → пока текст

## Skill progressive disclosure

- `buildSystemPrompt()` в `skills/manager.ts`: скиллы перечислены name + description (без тела)
- Добавлен tool `skill_load`: LLM вызывает его, когда решает что скилл подходит
- `skill_load` эмитит `event: skill_activated` и возвращает полное тело скилла
- Больше никакого ctrl+f / эмбеддинг-матчинга — LLM сама решает

## Reasoning config

- `reasoningLevel` передаётся в API обоих провайдеров
- LM Studio: строка (`"off" | "low" | "medium" | "high" | "on"`)
- OpenRouter: объект `{ effort: "low"|"medium"|"high" }`, `"off"` пропускается

## URL pre-scraping

- Если в промпте есть URL — бекенд скрапит их до первого LLM вызова
- Контент внедряется в system prompt первого turn
- LLM сразу видит содержимое страницы, не тратит `web_search`

## Search limit

- `MAX_SEARCHES = 2`: после 2 поисков в последний tool result дописывается `[You have already searched enough. STOP searching and answer based on what you already know.]`
- Предотвращает бесконечные циклы поиска у многословных моделей

## Backend store: updateToolCallMeta

Добавлена `updateToolCallMeta(conversationId, messageId, toolIndex, meta)` — обновляет метаданные конкретного тула в массиве toolCalls по индексу. Используется после каждого `executeTool` для сохранения результата (путь, размер, язык и т.д.) в сообщении.
