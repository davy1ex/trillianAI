# Trillian Web — Documentation

## Architecture overview

React 19 + Vite 8 + Zustand 5. SSE-чат с single-stream agent loop (pi.dev): LLM детектит и выполняет тулы inline за один вызов. Прогрессивное раскрытие скиллов (name+description → `skill_load` → полное тело). Синхронизация настроек с бэкендом, polling при обрыве SSE.

## Contents

- [Onboarding](onboarding.md) — tech stack, project structure, data flow, entities, API endpoints, SSE events, tool pipeline, streaming state, conventions
- [Changelog](changelog.md) — project change log
