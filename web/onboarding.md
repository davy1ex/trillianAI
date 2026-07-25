# SimpleAgent Web — Onboarding

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | React 19 |
| Build | Vite 8 + TypeScript 6 |
| Routing | react-router-dom 7 |
| State | Zustand 5 + persist |
| Styling | CSS Modules |
| Lint | ESLint 10 + typescript-eslint |
| API | `fetch` (SSE for streaming) |
| Markdown | react-markdown + remark-gfm + rehype-highlight |

## Quick start

```bash
cd web
npm install
npm run dev        # → http://localhost:5173
```

Backend must be running on `:3001` — Vite proxies `/api/*` there.

| Script | Purpose |
|---|---|
| `npm run dev` | Dev server with HMR |
| `npm run build` | `tsc -b && vite build` |
| `npm run lint` | ESLint check |
| `npm run preview` | Serve production build |

## Project structure

```
src/
  app/              # Bootstrap, routing, global styles
  pages/            # Route-level pages
    chat/           #   ChatPage
      ui.tsx         #     Presentational component
      ui.module.css
      model/store.ts #     Page-level state (loading)
      api/init.ts    #     Initial data orchestration
    settings/       #   SettingsPage
      ui.tsx         #     Two-column: nav (Model, System) + form
      ui.module.css
      index.ts       #     Re-export
  widgets/          # Reusable composition units
    Chat/            # Main conversation area (messages + input)
    ChatPrompt/      # Input prompt + send/stop button
    Sidebar/         # Conversation list + new/rename + settings link
  entities/         # Domain models + state
    conversation/    # Conversation type + zustand store
    message/         # Message type + zustand store
    provider/        # Provider types + model lists
      model/store.ts #   Provider labels, OpenRouter model presets
    settings/        # Settings store (persisted to localStorage)
      model/store.ts #   zustand + persist: provider, baseUrl, modelName, reasoningLevel, systemPrompt
  shared/
    api/             # HTTP clients (chat SSE, conversations CRUD, models)
    ui/              # Reusable UI primitives
      Markdown.tsx    #   Markdown renderer with GFM + code highlighting
      CodeBlock.tsx   #   Code fence block with language label + copy button
      CopyButton.tsx  #   Clipboard copy button with "Copied!" feedback
```

Following **Feature-Sliced Design**: `app → pages → widgets → entities → shared`. Dependencies flow strictly top-down.

## Data flow

```
ChatPage mounts
  └→ api/init.ts: fetchConversations()
      └→ conversation store: setConversations + setActiveConversation

Sidebar click
  └→ conversation store: setActiveConversation(id)
      └→ Chat: useEffect → fetchMessages(id)
          └→ message store: setMessages(id, msgs)

User types + sends
  └→ Chat.handleSend → addMessage(user) + addMessage(assistant)
  └→ sendChatMessageSSE(prompt, conversationId, handlers,
           reasoningLevel, baseUrl, modelName, systemPrompt, provider)
         └→ POST /api/chat { prompt, conversationId, reasoningLevel,
              baseUrl, modelName, systemPrompt, provider }
              └→ SSE stream: content / reasoning events
                  └→ appendChunk → message store (reactive re-render)

Settings changed
  └→ /settings page → zustand store updates → persisted to localStorage
  └→ next chat request picks up new values (provider, reasoningLevel,
       systemPrompt, baseUrl, modelName)
```

## Entity schemas

### Conversation

```typescript
interface Conversation {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}
```

### Message

```typescript
type MessageRole = 'user' | 'assistant'

interface Message {
  id: string
  role: MessageRole
  content: string
  reasoning: string | null   // chain-of-thought from LLM
  createdAt: string
}
```

Messages are stored keyed by conversation ID:

```typescript
messagesByConversation: Record<string, Message[]>
```

### Settings (persisted to localStorage)

```typescript
type Provider = 'lmstudio' | 'openrouter'
type ReasoningLevel = 'off' | 'low' | 'medium' | 'high' | 'on'

interface SettingsState {
  provider: Provider          // LLM provider (default: 'lmstudio')
  baseUrl: string             // LM Studio server URL (default: http://localhost:1234)
  modelName: string           // Model identifier (default: qwen/qwen3-4b-2507)
  reasoningLevel: ReasoningLevel  // Reasoning effort (default: 'on')
  systemPrompt: string        // System prompt (default: "You are a helpful assistant.")
}
```

## API endpoints (backend at localhost:3001)

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/conversations` | List all conversations |
| `POST` | `/api/conversations` | Create `{ title }` |
| `PATCH` | `/api/conversations/:id` | Rename `{ title }` |
| `GET` | `/:conversationId/messages` | List messages |
| `GET` | `/api/models?provider=lmstudio\|openrouter` | List available models |
| `GET` | `/api/models/active?provider=...` | Get active model |
| `POST` | `/api/chat` | SSE stream — see body schema below |

### POST /api/chat body schema

| Field | Type | Default | Description |
|---|---|---|---|
| `prompt` | `string` | — | User message (required) |
| `conversationId` | `string` (uuid) | — | Existing conversation; omitted → auto-create |
| `provider` | `'lmstudio' \| 'openrouter'` | `'lmstudio'` | LLM provider to use |
| `reasoningLevel` | `string` | `'on'` | Reasoning effort: `off`, `low`, `medium`, `high`, `on` |
| `baseUrl` | `string` | — | LM Studio server HTTP URL (provider: lmstudio only) |
| `modelName` | `string` | — | Model identifier (overrides default/env) |
| `systemPrompt` | `string` | — | System prompt sent to the LLM API |

### SSE event format (POST /api/chat)

```
event: reasoning
data: {"content":"thinking..."}

event: content
data: {"content":"answer fragment"}

event: done
data: {"conversationId":"...","messageId":"..."}
```

The backend supports two LLM providers:

- **LM Studio** (`provider: "lmstudio"`) — proxies `POST /api/v1/chat` to a local LM Studio server. Reasoning is detected natively via LM Studio's `reasoning.delta` SSE events. Falls back to `'on'` level if a model doesn't support the selected `reasoningLevel`.
- **OpenRouter** (`provider: "openrouter"`) — uses the `@openrouter/sdk` to call OpenAI-compatible chat completions. Requires `OPENROUTER_API_KEY` env var on the backend. Reasoning comes from `delta.reasoning` in streaming chunks. Reasoning effort maps: `off→none`, `low→low`, `medium→medium`, `high→high`, `on→high`.

Both providers emit the same SSE event format so the frontend is provider-agnostic.

## Settings page

Located at `/settings` (linked from Sidebar). Two-column layout:

- **Model** — Provider selector (LM Studio / OpenRouter), then conditional fields:
  - LM Studio: Base URL (text input), model name (text input)
  - OpenRouter: model name (select dropdown with popular models)
  - Reasoning level (common to both providers)
- **System** — System prompt textarea

All values are stored in a zustand store with `persist` middleware (localStorage key `simpleagent-settings`). Changes take effect on the next chat request — no restart needed.

## Key conventions

- **CSS Modules**: files `*.module.css`, imported as `import styles from './X.module.css'`
- **Zustand**: selectors used in components to minimise re-renders
- **Data fetching**: in `useEffect` at the page or widget level, populating entity stores
- **Streaming**: `appendChunk` appends to the last assistant message (content + reasoning)
- **Markdown**: message content and reasoning are rendered via `react-markdown` with GFM (tables, lists, checkboxes) and syntax-highlighted code blocks
- **Reasoning UI**: collapsible section styled like Grok — sparkle icon, "Thinking"/"Reasoned" label, animated chevron, auto-opens during streaming, auto-closes after 1.5s delay
- **Streaming cursor**: blinking `|` appended to the last assistant message while streaming
- **Code blocks**: dark background, language label in header, copy-to-clipboard button
- **Auto-title**: first user message sets conversation title as a slug of the prompt
- **Inline rename**: double-click conversation in sidebar to edit
