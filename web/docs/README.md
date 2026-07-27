# Trillian Web — Documentation

## Architecture overview

React 19 + Vite 8 + Zustand 5. SSE-чат с agent loop: множество тулов за один turn, стриминг контента файлов, план с completed/cancelled статусами. Синхронизация настроек с бэкендом, polling при обрыве SSE.

## Contents

- [Onboarding](onboarding.md) — tech stack, project structure, data flow, entities, API endpoints, SSE events, tool pipeline, streaming state, conventions
- [Changelog](changelog.md) — project change log
