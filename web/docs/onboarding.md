# Trillian Web — Onboarding

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | React 19 |
| Build | Vite 8 + TypeScript 7 |
| Routing | react-router-dom 7 with HashRouter |
| State | Zustand 5 + persist middleware |
| Styling | CSS Modules |
| Lint | ESLint 10 + typescript-eslint |
| API | `fetch` + `ReadableStream` (SSE) |
| Markdown | react-markdown + remark-gfm + rehype-highlight |

## Quick start

```bash
cd web
npm install
npm run dev        # → http://localhost:5173
```

Backend must be running on `:3001` — Vite proxies `/api/*` there (`vite.config.ts:10`).

| Script | Purpose |
|---|---|
| `npm run dev` | Dev server with HMR |
| `npm run build` | `tsc -b && vite build` |
| `npm run lint` | ESLint check |
| `npm run preview` | Serve production build |

## Project structure

```
src/
  app/                          # Bootstrap, routing, global styles
    main.tsx                    #   Entry: StrictMode + HashRouter + App
    App.tsx                     #   Routes: / → ChatPage, /settings → SettingsPage
    index.css                   #   Global styles, CSS variables, code highlighting
  pages/                        # Route-level pages
    chat/
      ui.tsx                    #   ChatPage layout (Sidebar + Chat), loading state
      api/init.ts               #   initializePage() — fetch conversations + settings
      model/store.ts            #   Page-level state (if any)
    settings/
      ui.tsx                    #   SettingsPage: two-column nav + form
  widgets/                      # Reusable composition units
    Chat/
      ui/
        Chat.tsx                #   Main chat: messages, streaming, send/stop, auto-scroll
        Chat.module.css
        ToolCallBlock.tsx        #   Pipeline UI: search results, scrape status, RAG, inference
    ChatPrompt/
      ui/
        ChatPrompt.tsx           #   Input textarea + send/stop button
        ChatPrompt.module.css
    Sidebar/
      ui/
        Sidebar.tsx              #   Conversation list, new/rename, streaming dot, settings link
        Sidebar.module.css
  entities/                     # Domain models + state
    conversation/
      model/
        types.ts                 #   Conversation interface
        store.ts                 #   Zustand: conversations, activeConversationId, streamingConversationId
    message/
      model/
        types.ts                 #   Message, ToolCall, ToolCallStatus, MessageRole
        store.ts                 #   Zustand: messagesByConversation, appendChunk, setToolCall
    provider/
      model/
        store.ts                 #   Provider labels + OPENROUTER_DEFAULT_MODELS
    settings/
      model/
        store.ts                 #   Zustand + persist + API sync: provider, baseUrl, modelName, etc.
  shared/                       # Reusable utilities
    api/
      chat.ts                   #   sendChatMessageSSE() — fetch + SSE parser + abort
      conversations.ts           #   CRUD: fetchConversations, createConversation, updateConversationTitle
      messages.ts                #   fetchMessages(conversationId)
      models.ts                  #   fetchModels(provider), fetchActiveModel(provider)
    ui/
      Markdown.tsx               #   react-markdown wrapper with custom renderers
      CodeBlock.tsx              #   Code fence with language label + copy button
      CopyButton.tsx             #   Clipboard button with "Copied!" feedback
```

Following **Feature-Sliced Design**: `app → pages → widgets → entities → shared`. 37 files total.

## Data flow

```
App mounts (HashRouter)
  └→ / → ChatPage
       └→ pages/chat/api/init.ts: initializePage()
           ├→ fetchConversations() → conversation store: setConversations + setActiveConversation
           └→ useSettingsStore.loadFromApi() → GET /api/settings → zustand (localStorage fallback)

Sidebar click conversation
  └→ conversation store: setActiveConversation(id)
      └→ Chat.tsx:131 useEffect → fetchMessages(id)
          └→ message store: setMessages(id, msgs)

User types + sends (Chat.tsx:175 handleSend)
  └→ addMessage(cid, 'user', text)
  └→ addMessage(cid, 'assistant', '')
  └→ setIsStreaming(true) + setStreamingConversation(cid)
  └→ sendChatMessageSSE(prompt, cid, handlers, ...)
      └→ POST /api/chat { prompt, conversationId, reasoningLevel, ... }
          └→ SSE stream → ReadableStream parser (chat.ts:48-103)
              ├→ onThinking → setThinkingPhase(phase)           # 'loading' | 'inferencing'
              ├→ onContent → appendChunk(cid, content)
              ├→ onReasoning → appendChunk(cid, '', reasoning)
              ├→ onToolCall (×N per turn) → setToolCall(cid, toolCall)
              ├→ onFileContent (chunks) → accumulate in fileBuffersRef → setToolCall(id, content)
              ├→ onSearchingDone → setToolCall with results[]
              ├→ onScrapingStart → setToolCall with urls[]
              ├→ onScrapingDone → setToolCall with scrapedPages[]
              ├→ onRagStart → updateToolCallStatus('rag')
              ├→ onRagDone → updateToolCallStatus + totalChunks/keptChunks/method
              ├→ onFileOp → setToolCall(id, metadata, status:'done')
              ├→ onSkillActivated → setActiveSkill({ name, description })
              ├→ onToolResult → setToolCall(id, status:'done')
              ├→ onDone → setIsStreaming(false), setStreamingConversation(null), clear activeSkill
              └→ onError → setIsStreaming(false), setStreamingConversation(null), clear activeSkill
  └→ toolCalls[] растёт с каждым tool_call SSE, сообщение содержит массив тулов
  └→ Agent loop: LLM → tool_calls → execute → LLM → ... → text (single-stream, no separate detection)
  └→ Skill badge отображается если `skill_activated` был получен

Auto-title (Chat.tsx:188)
  └→ if conversation.title === 'Новый чат', slug first prompt → PATCH /api/conversations/:id

Tool call polling (Chat.tsx:136-145)
  └→ if last message has toolCalls but no content and not all done → poll fetchMessages() every 2.5s
      (covers cases where SSE disconnects mid-pipeline)

Settings page
  └→ useSettingsStore.set* → zustand state update → saveToApi() → PUT /api/settings
```

## Entity schemas

### Conversation (`entities/conversation/model/types.ts:1`)

```typescript
interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}
```

Store (`entities/conversation/model/store.ts:21`): zustand, no persistence. State: `conversations[]`, `activeConversationId`, `streamingConversationId`. Always sorted by `updatedAt` descending via `sortByUpdatedAt()`.

### Message (`entities/message/model/types.ts:17`)

```typescript
type MessageRole = 'user' | 'assistant'
type ToolCallStatus = 'searching' | 'scraping' | 'rag' | 'inferencing' | 'done'

interface ToolCall {
  id?: string                      // unique per tool_call SSE event
  tool: string
  query: string
  status: ToolCallStatus
  turn?: number                    // round number in agent loop
  maxTurn?: number                 // MAX_TURNS limit (currently 10)
  path?: string                    // sandbox: file name
  content?: string                 // sandbox: streamed file content (full)
  language?: string                // sandbox: detected language
  size?: number                    // sandbox: file size in bytes
  changes?: number                 // sandbox: edit count
  files?: { path: string; language: string }[]  // sandbox: file_list result
  results?: { title: string; url: string; snippet: string }[]
  urls?: string[]
  scrapedPages?: { url: string; title: string; textLength: number }[]
  totalChunks?: number
  keptChunks?: number
  method?: string
}

interface Message {
  id: string
  role: MessageRole
  content: string
  reasoning: string | null
  toolCalls: ToolCall[]            // array of tool calls, grows per tool_call SSE event
  plan: PlanTask[] | null          // plan tasks with status
  createdAt: string
}
```

Store (`entities/message/model/store.ts`): zustand, keyed by `conversationId → Message[]`. Actions: `setMessages` (нормализует старый `toolCall` → `toolCalls`), `addMessage` (auto UUID + timestamp, `toolCalls: []`), `appendChunk` (concatenates to last assistant message content/reasoning), `setToolCall` (принимает `Partial<ToolCall>`, добавляет/обновляет по `id` в массиве), `updateToolCallStatus` (обновляет статус всем тулам), `setPlan`, `updatePlanTask` (c `'completed'`/`'cancelled'`).

### Settings (`entities/settings/model/store.ts:8`)

```typescript
type Provider = 'lmstudio' | 'openrouter'
type ReasoningLevel = 'off' | 'low' | 'medium' | 'high' | 'on'

interface SettingsState {
  provider: Provider
  baseUrl: string
  modelName: string
  reasoningLevel: ReasoningLevel
  systemPrompt: string
  loaded: boolean
}
```

Defaults: `provider='openrouter'`, `baseUrl='http://localhost:1234'`, `modelName='openai/gpt-4o-mini'`, `reasoningLevel='on'`, `systemPrompt='You are a helpful assistant.'`.

Store: zustand + `persist` middleware (localStorage key `Trillian-settings`). Auto-syncs to backend via `saveToApi()` (PUT `/api/settings`) on every change. Loaded at startup via `loadFromApi()` (GET `/api/settings`), falls back to localStorage on error.

#### Model validation on provider switch (`store.ts:34`)

When switching to `openrouter`, `setProvider` checks if `modelName` is in `OPENROUTER_DEFAULT_MODELS`. If not (e.g. LM Studio model), resets to first valid model (`deepseek/deepseek-v4-flash`). Same validation in `loadFromApi()` for both localStorage and API-loaded values.

## API endpoints

Vite proxies `/api/*` → `http://localhost:3001` (`vite.config.ts:10`).

All frontend API calls go through `shared/api/`:

| File | Function | Endpoint |
|---|---|---|
| `conversations.ts` / `conversations.ts` | `fetchConversations()` | `GET /api/conversations` |
| | `createConversation(title)` | `POST /api/conversations` |
| | `updateConversationTitle(id, title)` | `PATCH /api/conversations/:id` |
| `messages.ts` | `fetchMessages(conversationId)` | `GET /:conversationId/messages` |
| `chat.ts` | `sendChatMessageSSE(...)` | `POST /api/chat` (SSE) |
| `models.ts` | `fetchModels(provider)` | `GET /api/models?provider=...` |
| | `fetchActiveModel(provider)` | `GET /api/models/active?provider=...` |
| `settings` (store) | `loadFromApi()` | `GET /api/settings` |
| | `saveToApi()` | `PUT /api/settings` |

Full list of backend endpoints:
- `GET/POST /api/conversations`, `GET/PATCH/DELETE /api/conversations/:id`
- `GET/POST /:conversationId/messages`, `DELETE /messages/:messageId`
- `GET/PUT /api/settings`
- `GET /api/models`, `GET /api/models/active`
- `POST /api/chat` — SSE stream
- `POST /api/tools/search`, `POST /api/tools/scrape`, `POST /api/tools/rag`
- `GET /api/health`
- `GET /api-docs` (Swagger UI)

## SSE events (`shared/api/chat.ts:22`)

The `sendChatMessageSSE` function POSTs JSON to `/api/chat`, reads the response as a `ReadableStream`, parses `event:` / `data:` lines, and dispatches to typed handlers.

### `ChatEventHandlers` interface (`chat.ts:8`)

```typescript
interface ChatEventHandlers {
  onContent: (content: string) => void
  onReasoning: (content: string) => void
  onThinking: (data: { phase: string; turn?: number }) => void       // 'loading' | 'inferencing'
  onToolCall: (toolCall: ToolCall) => void            // includes id, turn, maxTurn
  onFileContent: (data: { id, tool, path, content, done, total, streamed }) => void
  onSearchingDone: (data: { results: [...] }) => void
  onScrapingStart: (data: { urls: string[] }) => void
  onScrapingDone: (data: { pages: number; results: [...] }) => void
  onRagStart: (data: { chunks: number }) => void
  onRagDone: (data: { totalChunks: number; keptChunks: number; method: string }) => void
  onToolResult: (toolCall: ToolCall) => void          // includes id, status: 'done'
  onFileOp: (data: { id?, tool, path?, size?, content?, language?, changes?, files? }) => void
  onSkillActivated: (data: { name: string; description: string }) => void
  onDone: (payload: DonePayload) => void
  onError: (error: string) => void
}
```

Returns an abort function (`() => controller.abort()`).

### SSE event types

| Event | Payload | Handler |
|---|---|---|---|---|
| `thinking` | `{ phase: 'loading'\|'inferencing', turn? }` | `onThinking` → set UI phase label; при `inferencing` передаёт turn для создания нового assistant сообщения |
| `content` | `{ content }` | `onContent` → `appendChunk(cid, content)` |
| `reasoning` | `{ content }` | `onReasoning` → `appendChunk(cid, '', reasoning)` |
| `tool_call` | `{ id, tool, turn, maxTurn, status, path?, query? }` | `onToolCall` → `setToolCall(cid, toolCall)` — добавляет новый тул в `toolCalls[]` |
| `file_content` | `{ id, tool, path, content, done, total, streamed }` | `onFileContent` → аккумулирует чанки в `fileBuffersRef`, обновляет toolCall по id |
| `searching_done` | `{ total, results }` | `onSearchingDone` → мержит `results` в последний toolCall |
| `scraping_start` | `{ urls }` | `onScrapingStart` → мержит `urls`, статус `'scraping'` |
| `scraping_done` | `{ pages, results }` | `onScrapingDone` → мержит `scrapedPages`, статус `'rag'` |
| `rag_start` | `{ chunks }` | `onRagStart` → `updateToolCallStatus('rag')` |
| `rag_done` | `{ totalChunks, keptChunks, method }` | `onRagDone` → мержит в toolCall |
| `skill_activated` | `{ name, description }` | `onSkillActivated` → `setActiveSkill({ name, description })` — показывает badge `🧠 name — description` |
| `file_written` | `{ id, tool, path, size }` | `onFileOp` → мержит `{id, path, size, status:'done'}` (без `content`) |
| `file_read` | `{ id, tool, path, content, language }` | `onFileOp` → мержит `{id, path, content, language, status:'done'}` |
| `file_edited` | `{ id, tool, path, changes }` | `onFileOp` → мержит `{id, path, changes, status:'done'}` |
| `file_deleted` | `{ id, tool, path }` | `onFileOp` → мержит `{id, path, status:'done'}` |
| `file_listed` | `{ id, tool, files }` | `onFileOp` → мержит `{id, files, status:'done'}` |
| `tool_result` | `{ id, tool, status, path?, size?, ... }` | `onToolResult` → `setToolCall(id, status:'done')` |
| `done` | `{ conversationId, messageId }` | `onDone` → `setIsStreaming(false)`, `setStreamingConversation(null)`, clear `activeSkill` |
| `error` | `{ error }` | `onError` → `setIsStreaming(false)`, `setStreamingConversation(null)`, clear `activeSkill` |

**Ключевые изменения:**
- `tool_call`/`tool_result`/`file_content`/`file_*` содержат `id` для точного матчинга в массиве `toolCalls`
- `file_content` стримит контент чанками; `file_written` больше не содержит `content`
- `skill_activated` — новое событие для прогрессивного раскрытия скиллов
- `plan`/`plan_update` удалены — LLM детектит тулы inline в одном stream

## Tool pipeline

Архитектура **pi.dev**: один LLM call с параметром `tools: [...]`. Модель сама решает когда и какие тулы вызывать — inline, без отдельного детектора.

### Agent loop (single-stream, multi-turn)

```
LLM stream → [tool_calls] → execute each → tool_result → LLM stream → ... → text
```

- LLM вызывается через `/v1/chat/completions` с `stream: true` и `tools`
- Если `finish_reason === 'tool_calls'` → парсим тулы, выполняем, сохраняем результат, перезапускаем stream
- Если `finish_reason === 'stop'` → финальный текст, break
- `MAX_TURNS = 10`, `MAX_SEARCHES = 2` (после 2 поисков LLM получает стоп-инструкцию)
- Reasoning: для OpenRouter `{ effort }`, для LM Studio строка `"off"|"low"|"medium"|"high"|"on"`

### Skill activation

```
system prompt: <available_skills> name + description (XML)
  → LLM решает что нужен skill → вызывает skill_load(name)
  → backend возвращает тело скилла + эмитит skill_activated
```

- В system prompt скиллы перечислены как `<name>+<description>` (без тела)
- LLM вызывает tool `skill_load` когда решает что скилл подходит
- `skill_load` возвращает полное тело скилла (rules, инструкции)
- Никакого ctrl+f / эмбеддинг-матчинга — LLM сама выбирает

### URL pre-scraping

- Если в user prompt есть URL — backend скрапит их до первого LLM вызова
- Контент внедряется в system prompt первого turn
- LLM сразу видит содержимое страницы

### Web search pipeline (`web_search`)

```
thinking → tool_call → searching_done → scraping_start → scraping_done → rag_start → rag_done → tool_result
```

### Sandbox pipeline (`file_write`, `file_read`, `file_edit`, `file_delete`, `file_list`)

```
thinking → tool_call → file_content (chunks) → file_written → tool_result
```

1. LLM возвращает `tool_calls` массив — все тулы выполняются за один turn
2. Для `file_write`: контент стримится чанками по 20 символов через `file_content` события
3. Каждый тул получает `tool_call` с `id`, `turn`, `maxTurn`
4. После выполнения — `tool_result` с тем же `id` и `status:'done'`
5. Результаты тулов сохраняются в БД через `updateToolCallMeta`

## Streaming state management (`Chat.tsx:94`)

### Key state

- `isStreaming` (`useState`, `Chat.tsx:94`) — local flag for the current chat UI
- `streamingConversationId` (zustand store, `conversation/model/store.ts:7`) — global flag for sidebar indicator
- `abortRef` (`useRef<() => void>`, `Chat.tsx:95`) — abort function from `sendChatMessageSSE`

### Start streaming (`Chat.tsx:175 handleSend`)

1. `addMessage(cid, 'user', text)` + `addMessage(cid, 'assistant', '')`
2. `setIsStreaming(true)` + `setStreamingConversation(cid)`
3. Call `sendChatMessageSSE(...)` → store abort function in `abortRef`
4. На каждом SSE событии: `onThinking` → `setThinkingPhase`, `onToolCall` → добавляет тул в `toolCalls[]`, `onFileContent` → аккумулирует контент в `fileBuffersRef` и обновляет toolCall по `id`
5. `onThinking({ turn })` при `phase: 'inferencing'` — если turn > 1, создаёт новое assistant сообщение
6. `onToolCall` проверяет: если все предыдущие тулы `'done'` → создаёт новое assistant сообщение (новый turn)
7. `onSkillActivated` → `setActiveSkill({ name, description })` — отображает badge в MessageBubble
8. `onToolResult` обновляет конкретный тул по `id`
9. On `onDone` / `onError`: `setIsStreaming(false)`, `setStreamingConversation(null)`, clear `activeSkill`

### Stop streaming — ChatPrompt Stop button

1. `Chat.tsx:161 stopStreaming` → `abortRef.current?.()` → `controller.abort()` in `chat.ts:110`
2. `setIsStreaming(false)`, `setStreamingConversation(null)`
3. Backend checks `res.destroyed` in streaming loop → breaks, releases LLM API call

### Unmount resilience (`Chat.tsx:168`)

On mount, checks `useConversationStore.getState().streamingConversationId` — if it matches `activeConversationId`, restores `isStreaming = true`. The SSE connection survives navigation (cleanup effect was removed); the store continues receiving updates in the background.

### Tool call polling (`Chat.tsx:136`)

When the last message has `toolCalls` but no `content` and not all are `'done'`, a `setInterval` polls `fetchMessages()` every 2.5s. Covers edge cases where SSE disconnects mid-pipeline (e.g. user navigates away and back). При нормализации `setMessages` конвертирует старый `toolCall` → `toolCalls`.

## Key components

### Chat (`widgets/Chat/ui/Chat.tsx`)

Core component, 274 lines. Contains inline `MessageBubble` and `ReasoningBlock` sub-components.

- **MessageBubble** — renders user text or assistant Markdown + ToolCallBlock + ReasoningBlock. Blinking cursor `|` on the last assistant message while streaming.
- **ReasoningBlock** — collapsible section with sparkle icon, "Thinking"/"Reasoned" label, animated chevron. Auto-opens on stream start, auto-closes after 1.5s delay on stream end (`Chat.tsx:30`).
- **Auto-scroll** — tracks whether user is near bottom; auto-scrolls on new messages (`Chat.tsx:147-158`).
- **Auto-title** — if conversation title is `'Новый чат'`, creates a slug from the first prompt and updates via API + store (`Chat.tsx:188-192`).

### ToolCallBlock (`widgets/Chat/ui/ToolCallBlock.tsx`)

Renders each tool call from `message.toolCalls[]` as a separate block:

- **SearchResults** — list of clickable links (title + snippet), opens in new tab
- **ScrapingStatus** — spinner + list of scraped URLs with text length
- **RagStatus** — chunk scoring details (totalChunks, keptChunks, method)
- **InferencingStatus** — final generation spinner
- **FileOperationStatus** — sandbox file ops с accent border, collapsible spoiler, показывает имя файла + размер. Во время стриминга контент отображается в реальном времени (каждый чанк `file_content` обновляет `toolCall.content`), после `'done'` контент сворачивается в спойлер. Номер раунда `[turn/maxTurn]` отображается в лейбле (например `Written index.html [1/10]`).

### ChatPrompt (`widgets/ChatPrompt/ui/ChatPrompt.tsx`)

116 lines. Controlled textarea with auto-resize, Enter-to-send (Shift+Enter for newline), expandable overlay. Toggle button between send (arrow icon) and stop (square icon) based on `isStreaming`.

### Sidebar (`widgets/Sidebar/ui/Sidebar.tsx`)

92 lines. Shows:

- **+ New Chat** button — calls `createConversation('Новый чат')` → `addConversation`
- **Conversation list** — sorted by `updatedAt` desc. Double-click to rename inline
- **Streaming indicator** — pulsing dot + accent color on streaming conversation
- **Settings link** — navigates to `/settings`

## Settings page (`pages/settings/ui.tsx`)

127 lines. Two-column layout:
- **Model** — Provider selector (LM Studio / OpenRouter). Conditional fields: Base URL + model name (text input for LM Studio), model name (select dropdown for OpenRouter). Reasoning level select (common).
- **System** — System prompt textarea.

All values auto-save on change via `useEffect` → `saveToApi()` (PUT `/api/settings`).

## Key conventions

- **CSS Modules**: `*.module.css`, imported as `import styles from './X.module.css'`
- **Zustand**: selectors in components for minimal re-renders. Store reads via `useConversationStore.getState()` for non-reactive access
- **Data fetching**: `useEffect` at page/widget level, populating entity stores
- **Streaming**: `appendChunk` appends to last assistant message (content + reasoning)
- **SSE parser**: line-based, buffers partial lines, dispatches by `event:` type
- **Multiple tool calls**: `message.toolCalls` — массив, каждый `tool_call` SSE добавляет/обновляет элемент по `id`
- **File content streaming**: `fileBuffersRef` аккумулирует чанки, `setToolCall({ id, content })` обновляет контент конкретного тула
- **Thinking phases**: `onThinking({ phase, turn })` — `'loading'` при старте, `'inferencing'` перед каждым turn; turn > 1 создаёт новое assistant сообщение
- **Skill badge**: `onSkillActivated({ name, description })` → `activeSkill` state → `🧠 name — description` в MessageBubble
- **Single-stream agent**: LLM один вызов с `tools: [...]`, детектит тулы inline, без отдельного `detectToolCall`
- **Markdown**: `react-markdown` + GFM (tables, lists, checkboxes) + syntax-highlighted code (highlight.js)
- **Abort pattern**: `sendChatMessageSSE` returns `() => void` cleanup function; stored in `useRef`
- **HashRouter**: used instead of BrowserRouter for Electron `file://` compatibility (`app/main.tsx:12`)
- **Auto-scroll**: tracks scroll position, only auto-scrolls when user is near bottom (40px threshold)
- **Tool call polling**: 2.5s interval for orphaned tool calls (SSE disconnected mid-pipeline)
- **Theme**: light/dark via `prefers-color-scheme` CSS media query, defined as custom properties in `index.css`
