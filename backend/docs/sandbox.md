# Trillian Sandbox

## Overview

Each conversation gets a sandbox directory on disk at `~/.trillian/sessions/<conversation_id>/artifacts/`. The LLM agent can create, read, edit, delete, and list text files in this directory during a chat session.

Files persist across messages in the same conversation and are cleaned up when the conversation is deleted.

## Directory structure

```
~/.trillian/
  sessions/
    <conversation_uuid>/
      artifacts/
        <filename>          # flat list, no subdirectories
        ...
```

- `~/.trillian/` is the root (configurable via `TRILLIAN_DIR` env var)
- Each conversation gets one session directory
- Only text files (detected by extension / binary content sniffing)
- File operations are flat — no nested directories
- If a filename has no extension, `.md` is appended automatically

## Backend components

| Module | File | Purpose |
|---|---|---|
| SandboxManager | `src/sandbox/manager.ts` | Path resolution, FS operations, path traversal protection |
| SandboxRoutes | `src/sandbox/routes.ts` | Express REST router for `/api/sandbox/:conversationId/artifacts` |

## REST endpoints

All mounted under `/api/sandbox/:conversationId/artifacts`. Uses Express 5 wildcard parameter `*path`.

| Method | Path | Body | Response | Description |
|---|---|---|---|---|
| `GET` | `/` | — | `{ files: { path, language }[] }` | List all artifact files |
| `GET` | `/*path` | — | `{ path, content, language }` | Read file content |
| `PUT` | `/*path` | `{ content }` | `{ path, size }` | Create or overwrite file (no extension → `.md`) |
| `PATCH` | `/*path` | `{ oldString, newString }` | `{ path, changes }` | Edit file (exact string replacement) |
| `DELETE` | `/*path` | — | `204` | Delete file |

All endpoints return `400` if the resolved path escapes the artifacts directory. `GET` returns `404` for non-existent files.

## LLM tool definitions

The following tools are exposed to the LLM via OpenAI-compatible function calling:

### `file_write`

```json
{
  "name": "file_write",
  "description": "Create or overwrite a text file in the sandbox. If the filename has no extension, .md is added automatically.",
  "parameters": {
    "type": "object",
    "properties": {
      "path": { "type": "string", "description": "Filename (e.g. index.ts, notes.md, story)" },
      "content": { "type": "string", "description": "Full file content" }
    },
    "required": ["path", "content"]
  }
}
```

### `file_read`

```json
{
  "name": "file_read",
  "description": "Read a text file from the sandbox",
  "parameters": {
    "type": "object",
    "properties": {
      "path": { "type": "string", "description": "Filename to read" }
    },
    "required": ["path"]
  }
}
```

### `file_edit`

```json
{
  "name": "file_edit",
  "description": "Edit a file by replacing exact text",
  "parameters": {
    "type": "object",
    "properties": {
      "path": { "type": "string", "description": "Filename to edit" },
      "oldString": { "type": "string", "description": "Exact text to replace (must exist in file)" },
      "newString": { "type": "string", "description": "Replacement text" }
    },
    "required": ["path", "oldString", "newString"]
  }
}
```

### `file_delete`

```json
{
  "name": "file_delete",
  "description": "Delete a file from the sandbox",
  "parameters": {
    "type": "object",
    "properties": {
      "path": { "type": "string", "description": "Filename to delete" }
    },
    "required": ["path"]
  }
}
```

### `file_list`

```json
{
  "name": "file_list",
  "description": "List all files in the sandbox",
  "parameters": {
    "type": "object",
    "properties": {}
  }
}
```

## SSE events

| Event | Payload | When |
|---|---|---|
| `file_written` | `{ tool, path, size, content }` | After successful file write (`content` = first 100 chars preview) |
| `file_read` | `{ tool, path, content, language }` | After file read |
| `file_edited` | `{ tool, path, changes }` | After file edit |
| `file_deleted` | `{ tool, path }` | After file delete |
| `file_listed` | `{ tool, files: { path, language }[] }` | After file list |

The `tool_result` event for sandbox tools also includes the same metadata (`path`, `size`, `content`, `language`, `changes`, `files`) alongside `status: 'inferencing'`.

## Tool pipeline integration

When the LLM calls a sandbox tool:

1. `detectToolCall` returns `{ name, args }` instead of `{ query }`
2. Pipeline dispatches by tool name:
   - Sandbox tools → execute FS operation → emit SSE event → stream LLM answer
   - `web_search` → existing search pipeline
3. The tool result is passed back to the LLM via the system prompt

## Security

- **Path traversal**: `path.relative(artifactsDir, resolved)` must not start with `..`
- **Symlinks**: not followed (resolved path must start with artifacts dir)
- **File size**: writes limited to 1 MB
- **Text only**: files with binary extensions or detected binary content are rejected
- **Cleanup**: session directory is deleted when the conversation is deleted

## Configuration

| Env var | Default | Description |
|---|---|---|
| `TRILLIAN_DIR` | `~/.trillian` | Root directory for all sandbox sessions |
| `TRILLIAN_MAX_FILE_SIZE` | `1048576` | Max file size in bytes (1 MB) |
