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

## Message: toolCall → toolCalls (array)

`Message.toolCall: ToolCall | null` заменён на `Message.toolCalls: ToolCall[]`. `setToolCall` в store принимает `Partial<ToolCall>`, добавляет новый элемент по `id` или мержит в существующий/последний. `updateToolCallStatus` обновляет статус всем тулам.

## File content streaming

Добавлен `onFileContent` handler в SSE-парсер и Chat.tsx. Контент `file_write` стримится чанками и аккумулируется в `fileBuffersRef` по ключу `tool:path`. Обновляется toolCall по `id` через `setToolCall({ id, content })`. После `done` буфер очищается.

## Thinking phases

Добавлен `onThinking` handler с `{ phase: 'loading'|'deciding'|'planning' }`. `thinkingPhase` отображается в `MessageBubble` пока нет контента. `onContent` и `onPlan` сбрасывают фазу в `null`.

## Multi-tool per turn

`onToolCall` проверяет `last.toolCalls.every(t => t.status === 'done')` — если все тулы предыдущего turn завершены, создаётся новое assistant сообщение. Иначе тул добавляется в массив существующего сообщения.

## Plan: cancelled status

`updatePlanTask` принимает `'completed' | 'cancelled'`. `plan_update` SSE передаёт `status` из бэкенда. Невыполненные задачи маркируются как `'cancelled'`.

## ToolCallBlock: turn label + streaming

Добавлен `turnLabel` в `FileOperationStatus` — отображает `[turn/maxTurn]`. Добавлен `isStreamingWrite` — контент отображается в реальном времени во время стриминга (без иконки спойлера). После `'done'` контент сворачивается в спойлер.

## SSE: id в tool_call/tool_result/file_content

`tool_call`, `tool_result`, `file_content` и `file_*` события передают `id` тула. `onFileOp` передаёт `id` в store. `setToolCall` по `id` находит и обновляет конкретный элемент в массиве `toolCalls`.

## Store: setMessages нормализация

`setMessages` принимает `Message[]` от бэкенда (где может быть старый `toolCall` поле) и нормализует: если `toolCalls` отсутствует, читает `toolCall` и оборачивает в массив.

## Skill activated event

Добавлен `onSkillActivated` handler (`websocket/chat.ts:77-83`):
- SSE парсер распознаёт `event: skill_activated` с `{ skillName, description }`
- Chat.tsx: стейт `activeSkill` обновляется при получении
- MessageBubble показывает `🧠 name — description` badge если `activeSkill` задан

## Thinking: turn-based

`onThinking` в Chat.tsx создаёт новое assistant сообщение если `turn = 2+`:
- `onThinking({turn})` — первый раз (turn 1) показывает `thinkingPhase` на том же сообщении
- При turn 2: `addMessage(cid, 'assistant', '')` + инициализация `toolCalls: []`
- `historyMessages` вычисляется ПОСЛЕ `addMessage` — гарантирует что user сообщение есть в истории для второго turn

## Plan: только для multi-tool или non-search

План больше не генерируется для single `web_search` запросов. Условие: `firstTools.length > 1 || !firstTools.some(t => t.name === 'web_search')`. Для простого поискового запроса план не показывается.
