# Web — Changelog

## HashRouter

`BrowserRouter` заменён на `HashRouter` (`app/main.tsx:12`) для совместимости с Electron (file:// протокол в production).

## Vite config

- Фиксированный порт `5173` с `strictPort: true`
- Прокси `/api/*` → `http://localhost:3001`

## Провайдер по умолчанию

В `entities/settings/model/store.ts`:

- `provider` по умолчанию: `openrouter` (было `lmstudio`)
- `modelName` по умолчанию: `openai/gpt-4o-mini` (было `qwen/qwen3-4b-2507`)

## Настройки через API

Настройки синхронизируются с бэкендом: `loadFromApi()` при инициализации, `saveToApi()` при каждом изменении. Бэкенд хранит их в SQLite (`settings` table). localStorage остаётся как fallback/cache.

## Model validation on provider switch

`setProvider` проверяет `modelName` при смене на `openrouter`. Если модель не в `OPENROUTER_DEFAULT_MODELS` — сбрасывается на первую валидную. Та же валидация в `loadFromApi()`.

## SSE Tool events

Добавлены обработчики для инструментального пайплайна:
- `tool_call`, `searching_done`, `scraping_start`, `scraping_done`, `rag_start`, `rag_done`, `tool_result`
- Каждый диспатчится в `ToolCall` на сообщении ассистента через `setToolCall` / `updateToolCallStatus`

## ToolCallBlock redesign

Новый компонент `widgets/Chat/ui/ToolCallBlock.tsx` с:
- Collapsible секции для поисковых результатов, скрапинга, RAG и инференса
- Кликабельные URL (открываются в новой вкладке)
- Спиннеры на активном этапе
- Scrape previews (title + textLength), RAG metadata (totalChunks, keptChunks, method)

## Streaming indicator

Добавлен `streamingConversationId` в `conversation/model/store.ts`. Sidebar показывает пульсирующую точку на активном стриме. Цвет заголовка меняется на accent.

## Sidebar sorting

Conversation list сортируется по `updatedAt` descending (самые свежие сверху). Реализовано через `sortByUpdatedAt()` в store.

## Abort streaming

Stop button вызывает `controller.abort()` на клиенте. Backend проверяет `res.destroyed` в циклах стриминга и прерывает LLM запрос.

## Unmount resilience

SSE соединение не обрывается при уходе со страницы. Эффект очистки был удалён. При возврате `useEffect` проверяет `streamingConversationId` в store и восстанавливает `isStreaming = true`.

## Tool call polling

Добавлен polling `fetchMessages()` каждые 2.5с для сообщений с `toolCall`, у которых нет контента и статус не `'done'` — защита от разрыва SSE посередине пайплайна.
