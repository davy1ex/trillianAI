# Backend — Documentation

## Architecture overview

Express 5 сервер с SSE-чатом и agent loop. При запросе LLM детектит тулы (web_search, file_write и т.д.), возвращает массив тулов, они выполняются за один turn в цикле до 10 раундов. Поддерживаются LM Studio (локально) и OpenRouter (облако).

## Contents

- [Onboarding](onboarding.md) — tech stack, project structure, data flow, entity schemas, API endpoints, tools pipeline, providers, SSE events, conventions
- [Sandbox](sandbox.md) — `~/.trillian` sandbox architecture, REST endpoints, LLM tools, SSE events
- [Changelog](changelog.md) — project change log
