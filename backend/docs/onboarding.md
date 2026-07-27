# Trillian Backend — Onboarding

## Tech Stack

| Layer | Choice |
|---|---|
| Runtime | Node.js 26 |
| Framework | Express 5 |
| Language | TypeScript 7 |
| Database | SQLite via `better-sqlite3` (WAL mode) |
| LLM Providers | LM Studio (local), OpenRouter (cloud) |
| Tools | DuckDuckGo search (Python), Readability (Mozilla), @xenova/transformers |

## Quick start

```bash
cd backend
cp .env.example .env   # edit OPENROUTER_API_KEY if needed
npm install
npm run dev            # → http://localhost:3001
```

| Script | Purpose |
|---|---|
| `npm run dev` | Dev with `tsx watch` |
| `npm run build` | `tsc` → CommonJS, output to `dist/` |
| `npm run preview` | Run compiled `dist/index.js` |
| `npm run start` | Run with `tsx` (no watch) |

`.env` is loaded manually at startup (`src/index.ts` lines 1-16) instead of `dotenv/config` for compatibility with CJS build.

## Project structure

```
src/
  index.ts              # Express app setup, middleware, route mounting
  db/
    connection.ts       # SQLite singleton (better-sqlite3, WAL mode)
    schema.ts           # DDL init, default data seeding
  entities/
    conversation/
      types.ts          # Conversation interface
      store.ts          # CRUD operations on conversations table
      routes.ts         # REST routes for /api/conversations
    message/
      types.ts          # Message, ToolCall, MessageRole interfaces
      store.ts          # CRUD + appendChunk + updateToolCallStatus
      routes.ts         # REST routes for /api/:conversationId/messages
    model/
      routes.ts         # GET /api/models, GET /api/models/active
    settings/
      store.ts          # getSettings + saveSettings (key/value in SQLite)
      routes.ts         # GET/PUT /api/settings
  sandbox/
    manager.ts          # FS operations on ~/.trillian/sessions/<id>/artifacts/
    routes.ts           # REST routes for /api/sandbox/:conversationId/artifacts
  chat/
    routes.ts           # POST /api/chat — SSE streaming + tool pipeline (web_search + sandbox tools)
    providers/
      lmstudio.ts       # LM Studio provider (stream + non-stream)
      openrouter.ts     # OpenRouter provider (stream + non-stream)
  tools/
    types.ts            # Shared types: SearchResult, ScrapeResult, RagOptions
    ddg_search.py       # DuckDuckGo text search (Python subprocess)
    search.ts           # searchDuckDuckGo wrapper
    scrape.ts           # scrapeUrls — fetch + Readability extraction
    rag.ts              # formatContext — chunk + embed + score
    embeddings.ts       # Sentence embedding (all-MiniLM-L6-v2)
```

## Data flow

```
POST /api/chat
  │
  ├─ 1. detectToolCall()
  │      invokes LLM (non-streaming) with web_search tool definition
  │      returns { query } or null
  │
  ├─ [no tool] → delegate to provider:
  │      handleLmStudioChat / handleOpenRouterChat
  │      → SSE stream: reasoning / content / done
  │
  └─ [tool detected] → execute pipeline:
         addMessage(user) + addMessage(assistant, toolCall)
         setSSEHeaders → SSE stream starts
         │
         ├─ searchDuckDuckGo(query, 10)
         │   → searching_done event
         │
         ├─ scrapeUrls(top 5 URLs)
         │   → scraping_start → scraping_done events
         │
         ├─ formatContext(query + scraped content)
         │   → rag_start → rag_done events
         │
         └─ stream LLM with context in system prompt
             → tool_result event → reasoning / content / done
```

## Entity schemas

### Conversation

```typescript
interface Conversation {
  id: string
  title: string
  systemPrompt: string | null
  createdAt: string
  updatedAt: string
}
```

SQL: `conversations` table. Listed by `updatedAt DESC`.

### Message

```typescript
type MessageRole = 'user' | 'assistant'

interface ToolCall {
  tool: string       // e.g. 'web_search'
  query: string      // search query
  status: string     // 'searching' | 'scraping' | 'rag' | 'inferencing' | 'done'
}

interface Message {
  id: string
  conversationId: string
  role: MessageRole
  content: string
  reasoning: string | null
  toolCall: ToolCall | null
  createdAt: string
}
```

SQL: `messages` table. `toolCall` is JSON-serialised in the `toolCall` column (TEXT). FK → `conversations(id)` with CASCADE delete.

### Settings

Stored as key/value in `settings` table.

| Key | Default | Description |
|---|---|---|
| `provider` | `'openrouter'` | LLM provider |
| `baseUrl` | `'http://localhost:1234'` | LM Studio server URL |
| `modelName` | `'openai/gpt-4o-mini'` | Active model |
| `reasoningLevel` | `'on'` | Reasoning effort |
| `systemPrompt` | `'You are a helpful assistant.'` | System prompt |

## API endpoints

All routes mounted under Express 5 at `localhost:3001`.

| Method | Path | Source | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | `src/index.ts:50` | Health check |
| `GET` | `/api-docs` | Swagger UI | OpenAPI docs from `openapi.yaml` |
| `GET` | `/api/openapi.yaml` | `src/index.ts:39` | Raw OpenAPI spec |
| `GET` | `/api/sandbox/:conversationId/artifacts` | sandbox/routes | List artifact files |
| `GET` | `/api/sandbox/:conversationId/artifacts/*path` | sandbox/routes | Read artifact file |
| `PUT` | `/api/sandbox/:conversationId/artifacts/*path` | sandbox/routes | Write artifact file (no extension → `.md`) |
| `PATCH` | `/api/sandbox/:conversationId/artifacts/*path` | sandbox/routes | Edit artifact file |
| `DELETE` | `/api/sandbox/:conversationId/artifacts/*path` | sandbox/routes | Delete artifact file |
| `GET` | `/api/conversations` | conversations/routes | List all conversations |
| `POST` | `/api/conversations` | conversations/routes | Create `{ title }` |
| `GET` | `/api/conversations/:id` | conversations/routes | Get single |
| `PATCH` | `/api/conversations/:id` | conversations/routes | Rename `{ title }` |
| `DELETE` | `/api/conversations/:id` | conversations/routes | Delete + cascade messages |
| `GET` | `/:conversationId/messages` | message/routes | List messages |
| `POST` | `/:conversationId/messages` | message/routes | Add message |
| `DELETE` | `/messages/:messageId` | message/routes | Delete single (query: `conversationId`) |
| `GET` | `/api/settings` | settings/routes | Get all settings |
| `PUT` | `/api/settings` | settings/routes | Save settings |
| `GET` | `/api/models` | model/routes | List models (`?provider=lmstudio\|openrouter`) |
| `GET` | `/api/models/active` | model/routes | Get active model |
| `POST` | `/api/chat` | chat/routes | SSE chat stream |
| `POST` | `/api/tools/search` | tools/routes | DuckDuckGo search |
| `POST` | `/api/tools/scrape` | tools/routes | Fetch + Readability extract |
| `POST` | `/api/tools/rag` | tools/routes | Chunk + embed + score |

### POST /api/chat body

| Field | Type | Default | Description |
|---|---|---|---|
| `prompt` | `string` | — | User message (required) |
| `conversationId` | `string` | — | Existing conversation; omitted → auto-create |
| `provider` | `'lmstudio' \| 'openrouter'` | `'lmstudio'` | LLM provider |
| `reasoningLevel` | `string` | `'on'` | Reasoning effort |
| `baseUrl` | `string` | — | LM Studio URL (provider only) |
| `modelName` | `string` | — | Model override |
| `systemPrompt` | `string` | — | System prompt override |

## SSE event format

Each event has an `event:` line followed by one or more `data:` lines. Backend sets SSE headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`, `X-Accel-Buffering: no`.

### Plan / Todo events

The plan/todo feature is active only for **tool call paths** (web_search or sandbox tools). For no-tool queries (simple text responses), no plan is shown — the provider streams directly as before.

**Flow (tool path only):**

1. `detectToolCall()` runs first (no SSE yet — user sees nothing)
2. If tool detected: `setSSEHeaders`, try LLM-based plan generation with `PLAN_GENERATION_PROMPT`; on failure → `fallbackPlan(toolName, args)` derives steps from the detected tool (e.g. `file_write` → "Write file X / Confirm result", `web_search` → "Search for X / Extract / Rank / Answer")
3. `event: plan` emitted with the task list
4. For `web_search`: `plan_update` events mark each pipeline stage (`searching_done`, `scraping_done`, `rag_done`, `tool_result`)
5. The plan is injected into the final LLM system prompt via `planToContext()` so the model follows its own steps

```
event: plan
data: {"tasks":[{"description":"Search for relevant information","status":"pending"},{"description":"Fetch and extract content","status":"pending"},{"description":"Analyze and rank context","status":"pending"},{"description":"Formulate the final answer","status":"pending"}]}

event: plan_update                                            (web_search only)
data: {"completedTaskIndex":0,"status":"completed"}

event: plan_update
data: {"completedTaskIndex":1,"status":"completed"}
```

### Basic events

```
event: reasoning
data: {"content":"thinking..."}

event: content
data: {"content":"answer fragment"}

event: done
data: {"conversationId":"...","messageId":"..."}

event: error
data: {"error":"message"}
```

### Tool pipeline events

```
event: tool_call
data: {"tool":"web_search","query":"..."}

event: searching_done
data: {"tool":"web_search","query":"...","total":10,"results":[...]}

event: scraping_start
data: {"tool":"web_search","query":"...","urls":["https://..."]}

event: scraping_done
data: {"tool":"web_search","query":"...","pages":3,"results":[...]}

event: rag_start
data: {"tool":"web_search","query":"..."}

event: rag_done
data: {"tool":"web_search","query":"...","totalChunks":30,"keptChunks":12,"method":"semantic"}

event: tool_result
data: {"tool":"web_search","query":"...","status":"inferencing"}
```

On pipeline failure, `searching_done` is emitted with `total: 0, results: []` and a fallback system prompt tells the LLM to answer from its own knowledge.

### Sandbox tool events

```
event: file_written
data: {"tool":"file_write","path":"index.ts","size":1234,"content":"console.log('hello')…"}

event: file_read
data: {"tool":"file_read","path":"index.ts","content":"...","language":"typescript"}

event: file_edited
data: {"tool":"file_edit","path":"index.ts","changes":1}

event: file_deleted
data: {"tool":"file_delete","path":"index.ts"}

event: file_listed
data: {"tool":"file_list","files":[{"path":"index.ts","language":"typescript"}]}
```

Emitted by the sandbox tool pipeline when the LLM calls a file operation tool. The `tool_result` event for sandbox tools also includes the same metadata (`path`, `size`, `content`, `language`, `changes`, `files`) alongside `status: 'inferencing'`.

If a filename in `file_write` has no extension, `.md` is appended automatically.

## Tool pipeline

### 1. Search — `POST /api/tools/search` / `src/tools/search.ts`

Executes a DuckDuckGo text search via Python subprocess (`ddgs` library).

```python
# ddg_search.py — called as: python3 ddg_search.py "query" 10
```

- Calls `execFileAsync('python3', [script, query, limit], { timeout: 15000 })`
- Returns array of `{ title, url, snippet }`
- Rate limit: ~1 request per 1.5 seconds (configurable in `search.ts`)
- Requires `python3` and `pip install ddgs`

**REST API:**

```
POST /api/tools/search
{"query": "latest AI news 2026", "limit": 10}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `query` | `string` | — | Min 2 characters (required) |
| `limit` | `number` | `10` | 1–20 |

**Response:** `{ "results": [{ title, url, snippet }] }`

### 2. Scrape — `POST /api/tools/scrape` / `src/tools/scrape.ts`

Fetches URLs and extracts clean article text using Mozilla Readability.

- Parallel fetch with `Promise.allSettled`
- 15s timeout per URL, max 10 URLs
- User-Agent: Chrome 125 macOS
- Falls back to `{ error }` per URL; other URLs still processed

**REST API:**

```
POST /api/tools/scrape
{"urls": ["https://example.com/article"]}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `urls` | `string[]` | — | 1–10 URLs. Accepts `url` (string) as alternative. |

**Response:** `{ "results": [{ url, title, content, excerpt, textLength, error }] }`

### 3. RAG — `POST /api/tools/rag` / `src/tools/rag.ts`

Chunks content, scores against query, returns ranked context for LLM.

Process:
1. Split content on paragraph boundaries into chunks (max 5KB, max 30 chunks)
2. Vectorize query + all chunks via `@xenova/transformers` (`all-MiniLM-L6-v2`, ~80MB model in `~/.cache/huggingface/`)
3. Compute cosine similarity between query and each chunk
4. Fallback to TF-IDF keyword scoring if embeddings fail
5. Filter: score > 0.4 OR chunk contains a query word
6. Sort by score descending, cap at `maxTokens` (~4000 chars)

**REST API:**

```
POST /api/tools/rag
{"query": "programming", "results": [{ title, url, content }], "maxTokens": 4000}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `query` | `string` | — | Search query (required) |
| `results` | `array` | — | `{ title, url, content\|snippet }` (required) |
| `maxTokens` | `number` | `4000` | Max context length in characters |

**Response:** `{ "context": "...", "totalChunks": N, "keptChunks": N, "method": "semantic"|"keyword" }`

First request takes ~5-10s (model download to HuggingFace cache). Subsequent: 100-500ms.

### 4. Sandbox tools (`file_write`, `file_read`, `file_edit`, `file_delete`, `file_list`)

Handled in the same `POST /api/chat` pipeline. When `detectToolCall` returns a sandbox tool name, the pipeline dispatches to the sandbox module instead of the search pipeline. The operation executes against `~/.trillian/sessions/<conversation_id>/artifacts/`, emits a sandbox SSE event, and the LLM streams a response acknowledging the result.

**Note:** `file_write` automatically appends `.md` to filenames without an extension. The `tool_result` SSE event includes file metadata (`path`, `size`, `content` preview, etc.).

### Full pipeline (curl example)

```bash
SEARCH=$(curl -s -X POST http://localhost:3001/api/tools/search \
  -d '{"query":"latest AI news 2026"}')
URL=$(echo $SEARCH | python3 -c "import json,sys; print(json.load(sys.stdin)['results'][0]['url'])")
SCRAPE=$(curl -s -X POST http://localhost:3001/api/tools/scrape -d "{\"urls\":[\"$URL\"]}")
RAG_INPUT=$(echo $SCRAPE | python3 -c "
import json,sys
d = json.load(sys.stdin)
r = d['results'][0]
print(json.dumps({'query':'latest AI news 2026','results':[r]}))
")
curl -s -X POST http://localhost:3001/api/tools/rag \
  -H 'Content-Type: application/json' -d "$RAG_INPUT" | jq .context
```

## Providers

### LM Studio — `src/chat/providers/lmstudio.ts`

- Proxies `POST /api/v1/chat` to `{baseUrl}/api/v1/chat` (default: `http://localhost:1234`)
- Supports `system_prompt`, `reasoning` levels, `previous_response_id` for multi-turn
- Streams SSE via `event: reasoning.delta` / `event: message.delta`
- On reasoning error: retries with `reasoning: "on"`, then without `reasoning` field entirely
- Extracts `response_id` from `chat.end` event for conversation continuity

### OpenRouter — `src/chat/providers/openrouter.ts`

- Uses `@openrouter/sdk` (OpenAI-compatible API)
- Requires `OPENROUTER_API_KEY` in `.env`
- Reasoning effort mapping: `off→none`, `low→low`, `medium→medium`, `high→high`, `on→high`
- Streams via SDK async iterator, emits `reasoning` / `content` events
- Multi-turn via message history (full conversation loaded from DB)

### Abort streaming

Both providers check `res.destroyed` in each iteration of their streaming loop. When the client disconnects (Stop button in UI), the loop breaks and the LLM API call is released.

## Sandbox storage

Each conversation has a filesystem sandbox at `~/.trillian/sessions/<conversation_id>/artifacts/`. The LLM agent can create, read, edit, delete, and list text files in this directory via function-calling tools (`file_write`, `file_read`, `file_edit`, `file_delete`, `file_list`). Files are flat (no subdirectories) and text-only. Session directory is cleaned up when the conversation is deleted.

See [Sandbox docs](sandbox.md) for detailed architecture.

## Backend storage

SQLite via `better-sqlite3`. Database file: `backend/data/Trillian.db` (created automatically on first startup). WAL mode enabled for concurrent reads.

### Tables

```
conversations
  id          TEXT PRIMARY KEY
  title       TEXT NOT NULL
  systemPrompt TEXT
  createdAt   TEXT NOT NULL
  updatedAt   TEXT NOT NULL

messages
  id              TEXT PRIMARY KEY
  conversationId  TEXT NOT NULL → conversations(id) ON DELETE CASCADE
  role            TEXT NOT NULL CHECK(role IN ('user','assistant'))
  content         TEXT NOT NULL
  reasoning       TEXT
  toolCall        TEXT           (JSON-serialised ToolCall)
  createdAt       TEXT NOT NULL

settings
  key   TEXT PRIMARY KEY
  value TEXT NOT NULL
```

### Startup sequence (`src/db/schema.ts`)

1. `CREATE TABLE IF NOT EXISTS` for all tables
2. `ALTER TABLE messages ADD COLUMN toolCall TEXT` (migration for existing DBs)
3. Seed default conversation (`id: 'default'`) if table is empty
4. Seed default settings if table is empty

### Embedding model warmup

At startup (`src/index.ts:60`):

```typescript
import("./tools/embeddings").then(m => m.warmup())
```

Pre-loads `Xenova/all-MiniLM-L6-v2` into HuggingFace cache so the first RAG call doesn't block.

## Key conventions

- **Express 5**: async error handling with `try/catch` in route handlers, `Promise<void>` return type
- **SQLite**: prepared statements, no ORM, row mapping functions (`rowToConversation`, `rowToMessage`)
- **SSE**: `setSSEHeaders(res)` sets `Content-Type: text/event-stream` and related headers; `sendError(res, error)` handles both pre/post headers-sent states
- **Tool definitions**: `WEB_SEARCH_TOOL` constant with JSON Schema for function calling (OpenAI-compatible)
- **Logging**: `console.log` with timestamps and elapsed time for observability (`[HH:MM:SS] +XXXXms`)
- **Providers**: both expose a `handleXxxChat` (entry point) and `streamXxxChat` (reusable streaming core) function; `streamOpenRouterChat` is called from `chat/routes.ts` after the tool pipeline
- **Tools are stateless**: no database dependency, no caching (except HuggingFace model cache)
