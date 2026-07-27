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
              ├→ onContent → appendChunk(cid, content)
              ├→ onReasoning → appendChunk(cid, '', reasoning)
              ├→ onToolCall → setToolCall(cid, toolCall)
              ├→ onSearchingDone → setToolCall with results[]
              ├→ onScrapingStart → setToolCall with urls[]
              ├→ onScrapingDone → setToolCall with scrapedPages[]
              ├→ onRagStart → updateToolCallStatus('rag')
              ├→ onRagDone → updateToolCallStatus + totalChunks/keptChunks/method
              ├→ onToolResult → updateToolCallStatus('inferencing')
              ├→ onDone → setIsStreaming(false), setStreamingConversation(null), status='done'
              └→ onError → setIsStreaming(false), setStreamingConversation(null), status='done'
  └→ AppendChunk → message store (reactive re-render via React)

Auto-title (Chat.tsx:188)
  └→ if conversation.title === 'Новый чат', slug first prompt → PATCH /api/conversations/:id

Tool call polling (Chat.tsx:136-145)
  └→ if last message has toolCall but no content and not 'done' → poll fetchMessages() every 2.5s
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
  tool: string
  query: string
  status: ToolCallStatus
  path?: string                    // sandbox: file name
  content?: string                 // sandbox: content preview (100 chars)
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
  toolCall: ToolCall | null
  createdAt: string
}
```

Store (`entities/message/model/store.ts`): zustand, keyed by `conversationId → Message[]`. Actions: `setMessages`, `addMessage` (auto UUID + timestamp), `appendChunk` (concatenates to last assistant message content/reasoning), `setToolCall`, `updateToolCallStatus`.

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
  onToolCall: (toolCall: ToolCall) => void
  onSearchingDone: (data: { results: [...] }) => void
  onScrapingStart: (data: { urls: string[] }) => void
  onScrapingDone: (data: { pages: number; results: [...] }) => void
  onRagStart: (data: { chunks: number }) => void
  onRagDone: (data: { totalChunks: number; keptChunks: number; method: string }) => void
  onToolResult: (toolCall: ToolCall) => void
  onFileOp: (data: { tool, path?, size?, content?, language?, changes?, files? }) => void
  onDone: (payload: DonePayload) => void
  onError: (error: string) => void
}
```

Returns an abort function (`() => controller.abort()`).

### SSE event types

| Event | Payload | Handler |
|---|---|---|---|
| `plan` | `{ tasks: [{ description: string, status: 'pending' }] }` | `onPlan` → store plan on the last assistant message. Emitted twice: first with `Analyzing your request...` (immediate), then with the real tasks after tool detection |
| `plan_update` | `{ completedTaskIndex: number, status: 'completed' }` | `onPlanUpdate` → mark task index as `[x]` completed (web_search stages only) |
| `content` | `{ content: string }` | `onContent` → `appendChunk(cid, content)` |
| `reasoning` | `{ content: string }` | `onReasoning` → `appendChunk(cid, '', reasoning)` |
| `tool_call` | `{ tool, query }` | `onToolCall` → `setToolCall(cid, { tool, query, status:'searching' })` |
| `searching_done` | `{ total, results: [...] }` | `onSearchingDone` → `setToolCall(cid, { ...tc, results })` |
| `scraping_start` | `{ urls: [...] }` | `onScrapingStart` → `setToolCall(cid, { ...tc, status:'scraping', urls })` |
| `scraping_done` | `{ pages, results: [...] }` | `onScrapingDone` → `setToolCall(cid, { ...tc, status:'rag', scrapedPages })` |
| `rag_start` | `{ chunks }` | `onRagStart` → `updateToolCallStatus(cid, 'rag')` |
| `rag_done` | `{ totalChunks, keptChunks, method }` | `onRagDone` → `setToolCall(cid, { ...tc, status:'inferencing', totalChunks, keptChunks, method })` |
| `tool_result` | `{ status, path?, size?, content?, ... }` | `onToolResult` → merge в toolCall + `updateToolCallStatus` |
| `file_written` | `{ tool, path, size, content }` | `onFileOp` → `setToolCall(cid, { ...tc, path, size, content, status:'done' })` |
| `file_read` | `{ tool, path, content, language }` | `onFileOp` → `setToolCall(cid, { ...tc, path, content, language, status:'done' })` |
| `file_edited` | `{ tool, path, changes }` | `onFileOp` → `setToolCall(cid, { ...tc, path, changes, status:'done' })` |
| `file_deleted` | `{ tool, path }` | `onFileOp` → `setToolCall(cid, { ...tc, path, status:'done' })` |
| `file_listed` | `{ tool, files }` | `onFileOp` → `setToolCall(cid, { ...tc, files, status:'done' })` |
| `done` | `{ conversationId, messageId }` | `onDone` → `setIsStreaming(false)`, `setStreamingConversation(null)`, `status='done'` |
| `error` | `{ error }` | `onError` → `setIsStreaming(false)`, `setStreamingConversation(null)`, `status='done'` |

## Tool pipeline

The LLM can call two categories of tools, detected server-side by `detectToolCall`. The pipeline dispatches by tool name.

### Web search pipeline (`web_search`)

```
tool_call → SEARCH → scraping_start / scraping_done → rag_start / rag_done → tool_result → INFERENCE
```

1. DuckDuckGo text search → `searching_done` event
2. Top 5 URLs fetched + Readability extraction → `scraping_start` / `scraping_done`
3. Content chunked, embedded, scored (semantic + TF-IDF) → `rag_start` / `rag_done`
4. Context injected into system prompt → LLM streams final answer

On pipeline failure, `searching_done` with `total: 0` is emitted; LLM answers from own knowledge.

### Sandbox pipeline (`file_write`, `file_read`, `file_edit`, `file_delete`, `file_list`)

```
tool_call → FS operation → file_* event → tool_result → INFERENCE
```

1. `detectToolCall` returns `{ name, args }` — dispatched by tool name
2. FS operation executes against `~/.trillian/sessions/<conversation_id>/artifacts/`
3. Sandbox SSE event emitted (`file_written` / `file_read` / `file_edited` / `file_deleted` / `file_listed`)
4. `tool_result` event includes operation metadata (`path`, `size`, `content` preview, etc.)
5. LLM streams a response acknowledging the result

## Streaming state management (`Chat.tsx:94`)

### Key state

- `isStreaming` (`useState`, `Chat.tsx:94`) — local flag for the current chat UI
- `streamingConversationId` (zustand store, `conversation/model/store.ts:7`) — global flag for sidebar indicator
- `abortRef` (`useRef<() => void>`, `Chat.tsx:95`) — abort function from `sendChatMessageSSE`

### Start streaming (`Chat.tsx:175 handleSend`)

1. `addMessage(cid, 'user', text)` + `addMessage(cid, 'assistant', '')`
2. `setIsStreaming(true)` + `setStreamingConversation(cid)`
3. Call `sendChatMessageSSE(...)` → store abort function in `abortRef`
4. On each SSE event, update message store (reactive re-render)
5. On `onDone` / `onError`: `setIsStreaming(false)`, `setStreamingConversation(null)`, `updateToolCallStatus('done')`

### Stop streaming — ChatPrompt Stop button

1. `Chat.tsx:161 stopStreaming` → `abortRef.current?.()` → `controller.abort()` in `chat.ts:110`
2. `setIsStreaming(false)`, `setStreamingConversation(null)`
3. Backend checks `res.destroyed` in streaming loop → breaks, releases LLM API call

### Unmount resilience (`Chat.tsx:168`)

On mount, checks `useConversationStore.getState().streamingConversationId` — if it matches `activeConversationId`, restores `isStreaming = true`. The SSE connection survives navigation (cleanup effect was removed); the store continues receiving updates in the background.

### Tool call polling (`Chat.tsx:136`)

When the last message has a `toolCall` but no `content` and status is not `'done'`, a `setInterval` polls `fetchMessages()` every 2.5s. Covers edge cases where SSE disconnects mid-pipeline (e.g. user navigates away and back).

## Key components

### Chat (`widgets/Chat/ui/Chat.tsx`)

Core component, 274 lines. Contains inline `MessageBubble` and `ReasoningBlock` sub-components.

- **MessageBubble** — renders user text or assistant Markdown + ToolCallBlock + ReasoningBlock. Blinking cursor `|` on the last assistant message while streaming.
- **ReasoningBlock** — collapsible section with sparkle icon, "Thinking"/"Reasoned" label, animated chevron. Auto-opens on stream start, auto-closes after 1.5s delay on stream end (`Chat.tsx:30`).
- **Auto-scroll** — tracks whether user is near bottom; auto-scrolls on new messages (`Chat.tsx:147-158`).
- **Auto-title** — if conversation title is `'Новый чат'`, creates a slug from the first prompt and updates via API + store (`Chat.tsx:188-192`).

### ToolCallBlock (`widgets/Chat/ui/ToolCallBlock.tsx`)

Renders the tool pipeline as collapsible sections:

- **SearchResults** — list of clickable links (title + snippet), opens in new tab
- **ScrapingStatus** — spinner + list of scraped URLs with text length
- **RagStatus** — chunk scoring details (totalChunks, keptChunks, method)
- **InferencingStatus** — final generation spinner
- **FileOperationStatus** — sandbox file ops with accent left border, collapsible spoiler, shows file name + size + content preview (first 100 chars)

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
- **Markdown**: `react-markdown` + GFM (tables, lists, checkboxes) + syntax-highlighted code (highlight.js)
- **Abort pattern**: `sendChatMessageSSE` returns `() => void` cleanup function; stored in `useRef`
- **HashRouter**: used instead of BrowserRouter for Electron `file://` compatibility (`app/main.tsx:12`)
- **Auto-scroll**: tracks scroll position, only auto-scrolls when user is near bottom (40px threshold)
- **Tool call polling**: 2.5s interval for orphaned tool calls (SSE disconnected mid-pipeline)
- **Theme**: light/dark via `prefers-color-scheme` CSS media query, defined as custom properties in `index.css`
